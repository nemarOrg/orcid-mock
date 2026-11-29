// The request-body cap of the portable layer (ADR 0014), enforced in front of Hono so that it holds
// for every path, routed or not. The Bun server's socket has its own cap of the same default size
// (`src/server.ts`); a Worker has only this one below what Cloudflare's plan allows.
// orcid-mock's own rule, not ORCID's.
import type { FetchHandler } from "./admin-gate";
import type { Logger } from "./log";

/** The default cap: 8 MiB, the Bun server's own. */
export const DEFAULT_MAX_REQUEST_BODY_BYTES = 8 * 1024 * 1024;

function tooLarge(maxBytes: number): Response {
  return new Response(JSON.stringify({ error: "payload_too_large", max_bytes: maxBytes }), {
    status: 413,
    headers: { "Content-Type": "application/json" },
  });
}

/**
 * The body read to its end, or null as soon as it passes `maxBytes`, which cancels the rest. Memory
 * stays within the cap, since nothing is kept past it.
 */
async function readCapped(body: ReadableStream<Uint8Array>, maxBytes: number) {
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      // The answer does not wait for the client to stop sending.
      reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.byteLength;
  }
  return bytes;
}

/**
 * Wraps `next` so that a request body over `maxBytes` is `413 {"error":"payload_too_large",
 * "max_bytes":N}`: refused by its `Content-Length` before it is read and, without one (a chunked
 * upload), counted as it arrives and then handed on in full. Under HTTP/1.1, `Transfer-Encoding`
 * overrides `Content-Length` (RFC 9112, section 6.3), so a request with both is counted.
 * A `GET` or `HEAD` body is left alone: the app never reads one, Bun hands none to it, and a
 * request with that method cannot be rebuilt with a body.
 */
export function withBodyCap(next: FetchHandler, maxBytes: number, log: Logger): FetchHandler {
  const refuse = (request: Request, started: number): Response => {
    log.info("request", {
      method: request.method,
      path: new URL(request.url).pathname,
      status: 413,
      ms: Math.round((performance.now() - started) * 10) / 10,
    });
    return tooLarge(maxBytes);
  };
  return async (request, env, executionCtx) => {
    if (request.body === null || request.method === "GET" || request.method === "HEAD") {
      return next(request, env, executionCtx);
    }
    const started = performance.now();
    const declared = request.headers.get("content-length");
    const counted = request.headers.has("transfer-encoding") || !/^\d+$/.test(declared ?? "");
    if (!counted) {
      return Number(declared) > maxBytes
        ? refuse(request, started)
        : next(request, env, executionCtx);
    }
    const bytes = await readCapped(request.body, maxBytes);
    if (bytes === null) return refuse(request, started);
    return next(new Request(request, { body: bytes }), env, executionCtx);
  };
}
