// The portable request-body cap (ADR 0014): `createMockApp` takes it as a code option, 8 MiB by
// default, and its `fetch` refuses a larger body with 413 {"error":"payload_too_large",
// "max_bytes":N}, by `Content-Length` before reading it, or by counting a chunked upload, for every
// path, routed or not. These tests build the app with a 1,024-byte cap and serve it with
// `Bun.serve` on a free port, as an entry does, so every request is real HTTP.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { createMockApp, DEFAULT_MAX_REQUEST_BODY_BYTES } from "../src/bootstrap";
import type { CoreConfig } from "../src/config";
import { STARTER_USERS_FILE } from "../src/fixtures/starter";
import { silentLogger } from "../src/log";
import { MAX_REQUEST_BODY_BYTES } from "../src/server";
import { CLIENTS } from "./helpers/oauth";

const CAP = 1024;
const TOO_LARGE = { error: "payload_too_large", max_bytes: CAP };

let server: ReturnType<typeof Bun.serve>;
let baseUrl: string;

beforeAll(async () => {
  const config: CoreConfig = { publicBaseUrl: "", logLevel: "error" };
  const mock = await createMockApp({
    users: STARTER_USERS_FILE,
    config,
    nowMs: Date.now(),
    log: silentLogger,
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
function tokenForm(size: number): Uint8Array {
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
