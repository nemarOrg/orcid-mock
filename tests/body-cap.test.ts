// The portable request-body cap (ADR 0014): `createMockApp` takes it as a code option, 8 MiB by
// default, and its `fetch` refuses a larger body with 413 {"error":"payload_too_large",
// "max_bytes":N}, by a declared `Content-Length` before reading it, and by counting every body as
// it streams, for every path, routed or not. These tests build the app with a 1,024-byte cap and
// serve it with `Bun.serve` on a free port, as an entry does, so the requests are real HTTP.
// Two cases call the app's `fetch` in this process instead, because no HTTP client can produce
// them through Bun: a body longer than its `Content-Length` (Bun frames the body by that header,
// and refuses one with `Transfer-Encoding` too), and a body that fails part way (Bun answers a
// broken chunk itself). A Worker entry hands the app `Request` objects in the same way.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { connect } from "node:net";
import { createMockApp, DEFAULT_MAX_REQUEST_BODY_BYTES, type MockApp } from "../src/bootstrap";
import type { CoreConfig } from "../src/config";
import { STARTER_USERS_FILE } from "../src/fixtures/starter";
import { type LogFields, type Logger, silentLogger } from "../src/log";
import { MAX_REQUEST_BODY_BYTES, startServer } from "../src/server";
import { CLIENTS } from "./helpers/oauth";

const CAP = 1024;
const TOO_LARGE = { error: "payload_too_large", max_bytes: CAP };

let server: ReturnType<typeof Bun.serve>;
let baseUrl: string;
let mock: MockApp;

/** The lines a real Logger would write, kept instead of printed. */
const logged: Array<{ event: string } & LogFields> = [];
const keep = (event: string, fields?: LogFields): void => {
  logged.push({ event, ...fields });
};
const keepingLogger: Logger = { debug: keep, info: keep, warn: keep, error: keep };

beforeAll(async () => {
  const config: CoreConfig = { publicBaseUrl: "", logLevel: "error" };
  mock = await createMockApp({
    users: STARTER_USERS_FILE,
    config,
    nowMs: Date.now(),
    log: keepingLogger,
    maxRequestBodyBytes: CAP,
  });
  server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: mock.fetch });
  baseUrl = `http://127.0.0.1:${server.port}`;
  config.publicBaseUrl = baseUrl;
});
beforeEach(async () => {
  expect((await fetch(`${baseUrl}/__admin/reset`, { method: "POST" })).status).toBe(200);
});
afterAll(() => server.stop(true));

const TOKEN_FORM = new URLSearchParams({
  grant_type: "client_credentials",
  client_id: CLIENTS.public.client_id,
  client_secret: CLIENTS.public.client_secret,
}).toString();

/** A valid client-credentials form of exactly `size` bytes, padded with one more parameter. */
function tokenForm(size: number): Uint8Array<ArrayBuffer> {
  const prefix = `${TOKEN_FORM}&padding=`;
  return new TextEncoder().encode(prefix + "a".repeat(size - prefix.length));
}

/** `bytes` as a stream of 100-byte chunks, which `fetch` sends chunked, without `Content-Length`. */
function chunked(bytes: Uint8Array): ReadableStream<Uint8Array> {
  return new ReadableStream({
    start(controller) {
      for (let at = 0; at < bytes.length; at += 100) controller.enqueue(bytes.slice(at, at + 100));
      controller.close();
    },
  });
}

async function post(
  path: string,
  body: Uint8Array | ReadableStream<Uint8Array>,
  contentType: string,
): Promise<{ status: number; json: unknown; contentType: string | null }> {
  const response = await fetch(`${baseUrl}${path}`, {
    method: "POST",
    headers: { "content-type": contentType },
    body,
    ...(body instanceof ReadableStream ? { duplex: "half" } : {}),
  } as RequestInit);
  const text = await response.text();
  return {
    status: response.status,
    json: text === "" ? undefined : JSON.parse(text),
    contentType: response.headers.get("content-type"),
  };
}

const FORM = "application/x-www-form-urlencoded";

async function userCount(): Promise<number> {
  const health = (await (await fetch(`${baseUrl}/__admin/health`)).json()) as { users: number };
  return health.users;
}

describe("a body over the cap is a 413 before the app reads it", () => {
  test("the default cap is 8 MiB, the Bun socket's own", () => {
    expect(DEFAULT_MAX_REQUEST_BODY_BYTES).toBe(8 * 1024 * 1024);
    expect(DEFAULT_MAX_REQUEST_BODY_BYTES).toBe(MAX_REQUEST_BODY_BYTES);
  });

  test("by Content-Length: one byte over is refused, the cap itself is served", async () => {
    const over = await post("/oauth/token", tokenForm(CAP + 1), FORM);
    expect(over).toEqual({ status: 413, json: TOO_LARGE, contentType: "application/json" });
    const exact = await post("/oauth/token", tokenForm(CAP), FORM);
    expect(exact.status).toBe(200);
    expect((exact.json as { token_type: string }).token_type).toBe("bearer");
  });

  test("by counting a chunked upload: one byte over is refused, the cap itself is served", async () => {
    const over = await post("/oauth/token", chunked(tokenForm(CAP + 1)), FORM);
    expect(over).toEqual({ status: 413, json: TOO_LARGE, contentType: "application/json" });
    const exact = await post("/oauth/token", chunked(tokenForm(CAP)), FORM);
    expect(exact.status).toBe(200);
    expect((exact.json as { token_type: string }).token_type).toBe("bearer");
  });

  test("a body well under the cap is served, chunked or not", async () => {
    for (const body of [tokenForm(CAP / 2), chunked(tokenForm(CAP / 2))]) {
      expect((await post("/oauth/token", body, FORM)).status).toBe(200);
    }
  });

  test("an admin write over the cap changes nothing, and one under it is created", async () => {
    const before = await userCount();
    const big = JSON.stringify({
      name: { given_names: "x".repeat(CAP), visibility: "public" },
    });
    const bytes = new TextEncoder().encode(big);
    for (const body of [bytes, chunked(bytes)]) {
      expect(await post("/__admin/users", body, "application/json")).toEqual({
        status: 413,
        json: TOO_LARGE,
        contentType: "application/json",
      });
    }
    expect(await userCount()).toBe(before);
    const small = new TextEncoder().encode(
      JSON.stringify({ name: { given_names: "Small", visibility: "public" } }),
    );
    expect((await post("/__admin/users", chunked(small), "application/json")).status).toBe(201);
    expect(await userCount()).toBe(before + 1);
  });

  test("the cap holds for a path that routes nowhere, which would otherwise be a 404", async () => {
    expect((await post("/no-such-path", tokenForm(CAP + 1), FORM)).status).toBe(413);
    expect((await post("/no-such-path", chunked(tokenForm(CAP + 1)), FORM)).status).toBe(413);
    expect((await post("/no-such-path", tokenForm(CAP), FORM)).status).toBe(404);
  });

  test("a request without a body is untouched", async () => {
    const health = await fetch(`${baseUrl}/__admin/health`);
    expect(health.status).toBe(200);
    expect(await health.json()).toEqual({ status: "ok", users: 3, clients: 2 });
  });

  test("a declared Content-Length over the cap is answered before the body arrives", async () => {
    // Over a raw socket: the headers declare 2,048 bytes, ten follow, and the client then waits.
    // Only a refusal by the header can answer while the body is still missing.
    const head = [
      "POST /oauth/token HTTP/1.1",
      `Host: 127.0.0.1:${server.port}`,
      `Content-Type: ${FORM}`,
      `Content-Length: ${2 * CAP}`,
      "",
      "",
    ].join("\r\n");
    const reply = await new Promise<string>((resolve) => {
      const socket = connect(server.port ?? 0, "127.0.0.1", () =>
        socket.write(`${head}grant_type`),
      );
      let text = "";
      const timer = setTimeout(() => {
        socket.destroy();
        resolve(`${text} [no answer within 2 s]`);
      }, 2_000);
      socket.on("data", (data) => {
        text += data.toString("latin1");
        if (text.includes("\r\n\r\n") && text.includes("}")) {
          clearTimeout(timer);
          socket.destroy();
          resolve(text);
        }
      });
    });
    expect(reply).toStartWith("HTTP/1.1 413");
    expect(reply).toContain(JSON.stringify(TOO_LARGE));
  });

  test("a body is counted whatever Content-Length it declares", async () => {
    const declarations: Array<Record<string, string>> = [
      { "content-length": "10" },
      { "content-length": "10", "transfer-encoding": "chunked" },
      { "content-length": "not a number" },
    ];
    for (const headers of declarations) {
      const response = await mock.fetch(
        new Request(`${baseUrl}/oauth/token`, {
          method: "POST",
          headers: { "content-type": FORM, ...headers },
          body: tokenForm(2 * CAP),
        }),
      );
      expect([headers, response.status, await response.json()]).toEqual([headers, 413, TOO_LARGE]);
    }
  });

  test("a body that fails part way is 400 invalid_request, logged like a refusal", async () => {
    logged.length = 0;
    const failing = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode("grant_type="));
        controller.error(new Error("the client went away"));
      },
    });
    const response = await mock.fetch(
      new Request(`${baseUrl}/%6Fauth/token`, {
        method: "POST",
        headers: { "content-type": FORM },
        body: failing,
        duplex: "half",
      } as RequestInit),
    );
    expect([response.status, await response.json()]).toEqual([400, { error: "invalid_request" }]);
    // The path as the app decodes it, as its own request log would have it.
    expect(logged).toEqual([
      {
        event: "request",
        method: "POST",
        path: "/oauth/token",
        status: 400,
        ms: expect.any(Number),
      },
    ]);
  });

  test("a refusal by size is logged with the decoded path", async () => {
    logged.length = 0;
    expect((await post("/%6Fauth/token", tokenForm(CAP + 1), FORM)).status).toBe(413);
    expect(logged).toEqual([
      {
        event: "request",
        method: "POST",
        path: "/oauth/token",
        status: 413,
        ms: expect.any(Number),
      },
    ]);
  });

  test("the cap is a non-negative integer", async () => {
    const opts = {
      users: STARTER_USERS_FILE,
      config: { publicBaseUrl: "http://127.0.0.1:1", logLevel: "error" as const },
      nowMs: Date.now(),
      log: silentLogger,
    };
    for (const bad of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      await expect(createMockApp({ ...opts, maxRequestBodyBytes: bad })).rejects.toThrow(
        "maxRequestBodyBytes must be a non-negative integer",
      );
    }
  });
});

describe("the Bun entry serves the capped app", () => {
  test("startServer with maxRequestBodyBytes refuses a 2 KB chunked body with the app's 413", async () => {
    // The socket allows 8 MiB, so only the app's own cap can refuse this: the entry must serve
    // `fetch` from createMockApp, not `app.fetch`.
    const entry = await startServer({ port: 0, quiet: true, maxRequestBodyBytes: CAP });
    try {
      for (const body of [chunked(tokenForm(2 * CAP)), tokenForm(2 * CAP)]) {
        const response = await fetch(`http://127.0.0.1:${entry.port}/oauth/token`, {
          method: "POST",
          headers: { "content-type": FORM },
          body,
          ...(body instanceof ReadableStream ? { duplex: "half" } : {}),
        } as RequestInit);
        expect([response.status, await response.json()]).toEqual([413, TOO_LARGE]);
      }
      const under = await fetch(`http://127.0.0.1:${entry.port}/oauth/token`, {
        method: "POST",
        headers: { "content-type": FORM },
        body: tokenForm(CAP),
      });
      expect(under.status).toBe(200);
    } finally {
      await entry.stop();
    }
  });
});
