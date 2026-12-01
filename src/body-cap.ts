// The request-body cap of the portable layer (ADR 0014), enforced in front of Hono so that it holds
// for every path, routed or not. The Bun server's socket has its own cap of the same default size
// (`src/server.ts`); a Worker has only this one below what Cloudflare's plan allows.
// orcid-mock's own rule, not ORCID's.
import type { FetchHandler } from "./app";
import type { Logger } from "./log";

/** The default cap: 8 MiB, the Bun server's own. */
export const DEFAULT_MAX_REQUEST_BODY_BYTES = 8 * 1024 * 1024;

export interface BodyCapOptions {
  /** The largest body handed on, in bytes. */
  maxBytes: number;
  /** The app's own path function, so that a refusal is logged with the path the app would log. */
  getPath: (request: Request) => string;
  /** A refused request never reaches the app's request log, so the cap logs it itself. */
  log: Logger;
}

type Capped =
  | { ok: true; bytes: Uint8Array<ArrayBuffer> }
  | { ok: false; reason: "too_large" | "unreadable" };

/**
 * The body read to its end, or a refusal: `too_large` as soon as it passes `maxBytes`, which
 * cancels the rest, or `unreadable` when the stream fails part way (a client that went away, or a
 * broken chunk). The chunks and then their copy into one array are held together for a moment,
 * so the peak is about twice the cap plus the chunk that crosses it; nothing past that is kept.
 */
async function readCapped(body: ReadableStream<Uint8Array>, maxBytes: number): Promise<Capped> {
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        // The answer does not wait for the client to stop sending.
        reader.cancel().catch(() => {});
        return { ok: false, reason: "too_large" };
      }
      chunks.push(value);
    }
  } catch {
    return { ok: false, reason: "unreadable" };
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.byteLength;
  }
  return { ok: true, bytes };
}

function refusal(status: 400 | 413, maxBytes: number): Response {
  const body =
    status === 413
      ? { error: "payload_too_large", max_bytes: maxBytes }
      : { error: "invalid_request" };
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

/**
 * Wraps `next` so that a request body over `maxBytes` is `413 {"error":"payload_too_large",
 * "max_bytes":N}`. A declared `Content-Length` over the cap is refused before anything is read,
 * and every body is counted as it streams whatever length it declares, since in a Worker this is
 * the only cap and a `Request` built in code can declare one length and carry another. A body
 * that fails part way through is `400 {"error":"invalid_request"}`. A body within the cap is
 * handed on in full, read once.
 * A `GET` or `HEAD` body is left alone: the app never reads one, Bun hands none to it, and a
 * request with that method cannot be rebuilt with a body.
 */
export function withBodyCap(next: FetchHandler, opts: BodyCapOptions): FetchHandler {
  const refuse = (request: Request, status: 400 | 413, started: number): Response => {
    opts.log.info("request", {
      method: request.method,
      path: opts.getPath(request),
      status,
      ms: Math.round((performance.now() - started) * 10) / 10,
    });
    return refusal(status, opts.maxBytes);
  };
  return async (request, env, executionCtx) => {
    if (request.body === null || request.method === "GET" || request.method === "HEAD") {
      return next(request, env, executionCtx);
    }
    const started = performance.now();
    const declared = request.headers.get("content-length");
    if (declared !== null && /^\d+$/.test(declared) && Number(declared) > opts.maxBytes) {
      return refuse(request, 413, started);
    }
    const read = await readCapped(request.body, opts.maxBytes);
    if (!read.ok) return refuse(request, read.reason === "too_large" ? 413 : 400, started);
    return next(new Request(request, { body: read.bytes }), env, executionCtx);
  };
}
