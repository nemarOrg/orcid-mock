// The self-hosted Worker entry (path 3) and the real-runtime portability gate from ADR 0002: the
// entry is bundled exactly as a deploy would bundle it and then run inside workerd, with its
// Durable Object on SQLite-backed storage, through Miniflare (tests/helpers/workerd.ts). Requests go
// to the real workerd process; nothing here imports a handler or stands in for the runtime.
// Storage that outlives a restart is tested in tests/worker-persistence.test.ts.
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Json } from "miniflare";
import { STARTER_USERS_FILE } from "../src/fixtures/starter";
import { CLIENTS, REDIRECT_URI } from "./helpers/oauth";
import {
  bundleWorker,
  loggedLines,
  REQUEST_HOST,
  type RunningWorker,
  readWranglerConfig,
  startWorker,
  type WorkerRequestInit,
  type WorkerResponse,
  type WranglerConfig,
} from "./helpers/workerd";

setDefaultTimeout(60_000);

const PUBLIC_BASE_URL = "https://orcid-mock.example.test";
/** A test value, 40 visible ASCII characters; never a real secret. */
const ADMIN_TOKEN = "worker-test-admin-token-0123456789abcdef";
const BINDINGS = { PUBLIC_BASE_URL, ADMIN_TOKEN };
const AUTH = { authorization: `Bearer ${ADMIN_TOKEN}` };
/** The Worker's request-body cap, 2 MiB (ADR 0014). */
const WORKER_CAP = 2 * 1024 * 1024;

let workDir: string;
let bundle: string;
let wrangler: WranglerConfig;
/** Read from wrangler.toml, so the test runs the Worker under the date a deploy would use. */
let compatibilityDate: string;
let worker: RunningWorker;

const start = (bindings: Record<string, Json>, extra: { tenant?: false; quiet?: boolean } = {}) =>
  startWorker({ bundle, compatibilityDate, bindings, ...extra });

beforeAll(async () => {
  workDir = await mkdtemp(join(tmpdir(), "orcid-mock-worker-"));
  wrangler = await readWranglerConfig();
  expect(wrangler.compatibility_date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  // The flag that would let Node's built-ins in; ADR 0002 keeps it off.
  expect(wrangler.compatibility_flags ?? []).not.toContain("nodejs_compat");
  compatibilityDate = wrangler.compatibility_date as string;
  bundle = await bundleWorker(join(workDir, "out"));
  worker = await start(BINDINGS);
});

afterAll(async () => {
  await worker?.stop();
  await rm(workDir, { recursive: true, force: true });
});

const get = (path: string, init?: WorkerRequestInit) => worker.fetch(path, init);
/** A request with the admin token. */
const admin = (path: string, init: WorkerRequestInit = {}) =>
  worker.fetch(path, { ...init, headers: { ...AUTH, ...init.headers } });
/**
 * Sends a body the Worker refuses for its size. The Worker answers before it reads the body, and
 * workerd may then close the connection while the client is still sending, which the client
 * reports as `ECONNRESET` instead of the answer (about once in 20 runs of these files). A reset is
 * sent again once, with a fresh body from `send`; the answer that does arrive must still be a 413.
 */
async function sendTooLarge(send: () => Promise<WorkerResponse>): Promise<WorkerResponse> {
  try {
    return await send();
  } catch (error) {
    if ((error as { code?: unknown }).code !== "ECONNRESET") throw error;
    return send();
  }
}

const userCount = async () =>
  ((await (await get("/__admin/health")).json()) as { users: number }).users;

async function alderId(): Promise<string> {
  const users = (await (await admin("/__admin/users")).json()) as Array<{
    orcid: string;
    name: { given_names: string };
  }>;
  const alder = users.find((user) => user.name.given_names === "Alder");
  if (alder === undefined) throw new Error("the starter users have no Alder");
  return alder.orcid;
}

describe("the bundled Worker in workerd", () => {
  test("the bundle has no Node or Bun imports, which nodejs_compat would be needed for", () => {
    expect(bundle).not.toMatch(/from\s*["'](?:node|bun):/);
    expect(bundle).not.toMatch(/require\(\s*["'](?:node|bun):/);
  });

  test("wrangler.toml binds TENANT to OrcidMockTenant, SQLite-backed, as these tests do", () => {
    expect(wrangler.durable_objects?.bindings).toEqual([
      { name: "TENANT", class_name: "OrcidMockTenant" },
    ]);
    expect(wrangler.migrations).toEqual([{ tag: "v1", new_sqlite_classes: ["OrcidMockTenant"] }]);
    expect(wrangler.workers_dev).toBe(false);
  });

  test("GET /__admin/health answers 200 with the starter's counts", async () => {
    const response = await get("/__admin/health");
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      status: "ok",
      users: STARTER_USERS_FILE.users.length,
      clients: STARTER_USERS_FILE.clients.length,
    });
  });

  test("an unrouted /v3.0 path answers 404 in ORCID's error shape", async () => {
    // `/v3.0/x` is a read path since the record API: an unknown iD, and 406 for this request's
    // default `Accept`. A path no read route matches is the 9001.
    const response = await get("/v3.0/x/nope");
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({
      "response-code": 404,
      "error-code": 9001,
      "more-info": "https://members.orcid.org/api/resources/troubleshooting",
    });
  });

  test("a record read runs in workerd: personal-details, with URIs from the binding", async () => {
    const alder = await alderId();
    const response = await get(`/v3.0/${alder}/personal-details`, {
      headers: { accept: "application/json" },
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/json;charset=UTF-8");
    expect(response.headers.get("cache-control")).toBe(
      "no-cache, no-store, max-age=0, must-revalidate",
    );
    const body = (await response.json()) as {
      name: { "given-names": { value: string }; "family-name": { value: string } };
      "other-names": { "other-name": Array<{ source: { "source-orcid": { uri: string } } }> };
    };
    expect(body.name["given-names"].value).toBe("Alder");
    expect(body.name["family-name"].value).toBe("Fennimore");
    expect(body["other-names"]["other-name"][0]?.source["source-orcid"].uri).toBe(
      `${PUBLIC_BASE_URL}/${alder}`,
    );
    // No Accept header means XML at ORCID, which orcid-mock answers with its documented 406.
    expect((await get(`/v3.0/${alder}/personal-details`)).status).toBe(406);
  });

  test("state lives in the object's store across requests, and reset clears it", async () => {
    const created = await admin("/__admin/users", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: { given_names: "Worker", visibility: "public" } }),
    });
    expect(created.status).toBe(201);
    expect(await userCount()).toBe(STARTER_USERS_FILE.users.length + 1);
    expect((await admin("/__admin/reset", { method: "POST" })).status).toBe(200);
    expect(await userCount()).toBe(STARTER_USERS_FILE.users.length);
  });

  test("the base URL is the binding, never the request: Origin is checked against it", async () => {
    // The request is addressed to ${REQUEST_HOST}, so if the Worker derived its base URL from the
    // request, that origin would be accepted and the binding's would be refused.
    const own = await get("/__admin/health", { headers: { origin: PUBLIC_BASE_URL } });
    expect(own.status).toBe(200);
    const requestOrigin = await get("/__admin/health", {
      headers: { origin: REQUEST_HOST },
    });
    expect(requestOrigin.status).toBe(403);
    expect(await requestOrigin.json()).toEqual({ error: "forbidden_origin" });
  });

  test("the discovery issuer is PUBLIC_BASE_URL", async () => {
    const response = await get("/.well-known/openid-configuration");
    expect(response.status).toBe(200);
    const discovery = (await response.json()) as { issuer: string; jwks_uri: string };
    expect(discovery.issuer).toBe(PUBLIC_BASE_URL);
    expect(discovery.jwks_uri).toBe(`${PUBLIC_BASE_URL}/oauth/jwks`);
  });

  test("the admin API answers 401 without the token or with a wrong one, and 200 with it", async () => {
    const attempts: Array<Record<string, string>> = [
      {},
      { authorization: "Bearer wrong-token-0123456789abcdef0123" },
    ];
    for (const headers of attempts) {
      for (const [method, path] of [
        ["GET", "/__admin/users"],
        ["POST", "/__admin/reset"],
      ] as const) {
        const refused = await get(path, { method, headers });
        expect(refused.status).toBe(401);
        expect(refused.headers.get("www-authenticate")).toBe('Bearer realm="orcid-mock-admin"');
        expect(await refused.json()).toEqual({ error: "unauthorized" });
      }
    }
    expect((await admin("/__admin/users")).status).toBe(200);
    expect((await admin("/__admin/reset", { method: "POST" })).status).toBe(200);
  });

  test("the path and the query reach the object as they were sent", async () => {
    const alder = await alderId();
    const moved = await admin("/__admin/users", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        name: { given_names: "Moved", visibility: "public" },
        deprecated_to: alder,
      }),
    });
    expect(moved.status).toBe(201);
    const { orcid } = (await moved.json()) as { orcid: string };
    // A deprecated record's 301 repeats the raw path after the iD, still percent-encoded.
    const record = await get(`/v3.0/${orcid}/%65mail`, {
      headers: { accept: "application/json" },
      redirect: "manual",
    });
    expect(record.status).toBe(301);
    expect(record.headers.get("location")).toBe(`${PUBLIC_BASE_URL}/v3.0/${alder}/%65mail`);
    // The sign-in reads its parameters from the raw query and hands `state` back decoded once.
    const query = new URLSearchParams({
      client_id: CLIENTS.public.client_id,
      response_type: "code",
      scope: "/authenticate",
      redirect_uri: REDIRECT_URI,
      login_as: alder,
    });
    const signIn = await get(`/oauth/authorize?${query}&state=a%2Bb+c%25d%26e`, {
      redirect: "manual",
    });
    expect(signIn.status).toBe(302);
    const location = new URL(signIn.headers.get("location") ?? "");
    expect(`${location.origin}${location.pathname}`).toBe(REDIRECT_URI);
    expect(location.searchParams.get("state")).toBe("a+b c%d&e");
    expect((await admin("/__admin/reset", { method: "POST" })).status).toBe(200);
  });
});

describe("the Worker's limits", () => {
  const TOKEN_FORM = new URLSearchParams({
    grant_type: "client_credentials",
    client_id: CLIENTS.public.client_id,
    client_secret: CLIENTS.public.client_secret,
  }).toString();

  /** A valid client-credentials form of exactly `size` bytes, padded with one more parameter. */
  function tokenForm(size: number): string {
    const prefix = `${TOKEN_FORM}&padding=`;
    return prefix + "a".repeat(size - prefix.length);
  }

  /** `text` as a stream of 64 KiB chunks, which `fetch` sends chunked, without `Content-Length`. */
  function chunked(text: string): ReadableStream<Uint8Array> {
    const bytes = new TextEncoder().encode(text);
    return new ReadableStream({
      start(controller) {
        for (let at = 0; at < bytes.length; at += 65_536) {
          controller.enqueue(bytes.slice(at, at + 65_536));
        }
        controller.close();
      },
    });
  }

  const postToken = (body: string | ReadableStream<Uint8Array>) =>
    get("/oauth/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body,
    });

  // Also the check that the object serves the app behind the cap and the gate, not `app.fetch`.
  test("a body of 2 MiB plus one byte is 413, with a Content-Length and chunked", async () => {
    const bodies = [() => tokenForm(WORKER_CAP + 1), () => chunked(tokenForm(WORKER_CAP + 1))];
    for (const body of bodies) {
      const response = await sendTooLarge(() => postToken(body()));
      expect(response.status).toBe(413);
      expect(await response.json()).toEqual({ error: "payload_too_large", max_bytes: WORKER_CAP });
    }
  });

  test("a body of exactly 2 MiB is served, with a Content-Length and chunked", async () => {
    for (const body of [tokenForm(WORKER_CAP), chunked(tokenForm(WORKER_CAP))]) {
      const response = await postToken(body);
      expect(response.status).toBe(200);
      expect(((await response.json()) as { token_type: string }).token_type).toBe("bearer");
    }
  });

  test("a baseline of 1,000,000 numbers under the cap is 400, and the object still answers", async () => {
    const users = JSON.stringify({ users: new Array(1_000_000).fill(0), clients: [] });
    expect(users.length).toBeGreaterThan(2_000_000);
    expect(users.length).toBeLessThan(WORKER_CAP);
    const response = await admin("/__admin/baseline", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: users,
    });
    expect(response.status).toBe(400);
    expect(((await response.json()) as { error: string }).error).toBe("invalid_fixture");
    const after = await get("/__admin/health");
    expect(after.status).toBe(200);
    expect(((await after.json()) as { users: number }).users).toBe(STARTER_USERS_FILE.users.length);
  });
});

describe("a Worker whose PUBLIC_BASE_URL has a path", () => {
  const BASE = `${PUBLIC_BASE_URL}/orcid`;
  let routed: RunningWorker;

  beforeAll(async () => {
    routed = await start({ PUBLIC_BASE_URL: `${BASE}/`, ADMIN_TOKEN });
  });
  afterAll(async () => {
    await routed?.stop();
  });

  test("serves the app under the base path, with the base path in every URL", async () => {
    const discovery = await routed.fetch("/orcid/.well-known/openid-configuration");
    expect(discovery.status).toBe(200);
    expect(((await discovery.json()) as { issuer: string }).issuer).toBe(BASE);
    expect((await routed.fetch("/orcid/__admin/health")).status).toBe(200);
    const unrouted = await routed.fetch("/orcid/v3.0/x/nope");
    expect(unrouted.status).toBe(404);
    expect(await unrouted.json()).toMatchObject({ "error-code": 9001 });
  });

  test("the path after the base path reaches the object byte for byte", async () => {
    const users = (await (
      await routed.fetch("/orcid/__admin/users", { headers: AUTH })
    ).json()) as Array<{ orcid: string; name: { given_names: string } }>;
    const alder = users.find((user) => user.name.given_names === "Alder")?.orcid ?? "";
    const moved = await routed.fetch("/orcid/__admin/users", {
      method: "POST",
      headers: { ...AUTH, "content-type": "application/json" },
      body: JSON.stringify({
        name: { given_names: "Moved", visibility: "public" },
        deprecated_to: alder,
      }),
    });
    expect(moved.status).toBe(201);
    const { orcid } = (await moved.json()) as { orcid: string };
    // A deprecated record's 301 repeats the raw path after the iD, still percent-encoded.
    const record = await routed.fetch(`/orcid/v3.0/${orcid}/%65mail`, {
      headers: { accept: "application/json" },
      redirect: "manual",
    });
    expect(record.status).toBe(301);
    expect(record.headers.get("location")).toBe(`${BASE}/v3.0/${alder}/%65mail`);
    expect(
      (await routed.fetch("/orcid/__admin/reset", { method: "POST", headers: AUTH })).status,
    ).toBe(200);
  });

  test("the base path itself, with or without an empty query, is the app's root", async () => {
    // The app answers its root with the same 404 body as the Worker outside the base path, so the
    // app's request log, which the Worker does not write, shows that the request reached it as `/`.
    const atRoot = (line: string) =>
      line.includes('"event":"request"') && line.includes('"path":"/","status":404');
    const before = routed.logs.filter(atRoot).length;
    for (const path of ["/orcid", "/orcid?"]) {
      const response = await routed.fetch(path);
      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ error: "not_found" });
    }
    expect(await loggedLines(routed, atRoot, before + 2)).toHaveLength(before + 2);
    // An empty query is still a query: the sign-in reads it and finds no response_type.
    const empty = await routed.fetch("/orcid/oauth/authorize?");
    expect(empty.status).toBe(400);
    expect(await empty.json()).toEqual({
      error_description: "Missing parameter: response_type",
      error: "invalid_request",
    });
  });

  test("signs in under the base path with the query intact, and scopes the cookie to it", async () => {
    const users = (await (
      await routed.fetch("/orcid/__admin/users", { headers: AUTH })
    ).json()) as Array<{ orcid: string }>;
    const query = new URLSearchParams({
      client_id: CLIENTS.public.client_id,
      response_type: "code",
      scope: "/authenticate",
      redirect_uri: REDIRECT_URI,
      state: "a+b c",
      login_as: users[0]?.orcid ?? "",
    });
    const response = await routed.fetch(`/orcid/oauth/authorize?${query}`, { redirect: "manual" });
    expect(response.status).toBe(302);
    const location = new URL(response.headers.get("location") ?? "");
    expect(location.searchParams.get("code")).toBeTruthy();
    expect(location.searchParams.get("state")).toBe("a+b c");
    expect(response.headers.get("set-cookie")).toContain("Path=/orcid;");
  });

  test("forwards a request body under the base path, and caps it", async () => {
    const form = new URLSearchParams({
      grant_type: "client_credentials",
      client_id: CLIENTS.public.client_id,
      client_secret: CLIENTS.public.client_secret,
    }).toString();
    const headers = { "content-type": "application/x-www-form-urlencoded" };
    const token = await routed.fetch("/orcid/oauth/token", { method: "POST", headers, body: form });
    expect(token.status).toBe(200);
    expect(((await token.json()) as { token_type: string }).token_type).toBe("bearer");
    const over = await sendTooLarge(() =>
      routed.fetch("/orcid/oauth/token", {
        method: "POST",
        headers,
        body: `${form}&padding=${"a".repeat(WORKER_CAP)}`,
      }),
    );
    expect(over.status).toBe(413);
  });

  test("answers 404 itself outside the base path, matched as whole segments", async () => {
    for (const path of ["/v3.0/x/nope", "/orcidx/v3.0/x/nope", "/ORCID/v3.0/x/nope", "/"]) {
      const response = await routed.fetch(path);
      expect(response.status).toBe(404);
      // Not the app's 9001: the Worker answered without addressing the object.
      expect(await response.json()).toEqual({ error: "not_found" });
    }
  });
});

describe("a Worker without a usable setting answers every request 500 and names it", () => {
  async function expectMisconfigured(
    bindings: Record<string, Json>,
    message: RegExp,
    extra: { tenant?: false } = {},
  ): Promise<void> {
    const other = await start(bindings, { ...extra, quiet: true });
    const token = bindings.ADMIN_TOKEN;
    // Every piece of the token that must not appear: the text itself, or for a binding that is
    // not text, its JSON and each string inside it.
    const secrets = (value: Json | undefined): string[] => {
      if (value === undefined || value === null || value === "") return [];
      if (typeof value !== "object") return [String(value)];
      return [JSON.stringify(value), ...Object.values(value).flatMap(secrets)];
    };
    const shown = (text: string) => secrets(token).some((secret) => text.includes(secret));
    try {
      const answers: string[] = [];
      for (const path of ["/__admin/health", "/v3.0/x", "/__admin/health"]) {
        const response = await other.fetch(path);
        expect(response.status).toBe(500);
        const text = await response.text();
        const body = JSON.parse(text) as { error: string; message: string };
        expect(body.error).toBe("misconfigured");
        expect(body.message).toMatch(message);
        // The token is a secret: no answer shows it, whatever was wrong with it.
        expect(shown(text)).toBe(false);
        answers.push(body.message);
      }
      // Logged once for the deployer to find, not once per request, and without the token.
      const lines = await loggedLines(other, (line) => line.includes('"event":"misconfigured"'));
      expect(lines).toHaveLength(1);
      expect(JSON.parse(lines[0] ?? "{}")).toMatchObject({ level: "error", message: answers[0] });
      expect(shown(lines[0] ?? "")).toBe(false);
    } finally {
      await other.stop();
    }
  }

  test.each([
    ["is missing", {}, /PUBLIC_BASE_URL binding is not set/],
    ["is empty", { PUBLIC_BASE_URL: "" }, /PUBLIC_BASE_URL binding is not set/],
    ["is not a URL", { PUBLIC_BASE_URL: "orcid-mock" }, /must be an absolute http or https URL/],
    ["is a number, not text", { PUBLIC_BASE_URL: 8080 }, /PUBLIC_BASE_URL binding is a number/],
  ])("PUBLIC_BASE_URL %s", async (_label, bindings, message) => {
    await expectMisconfigured({ ADMIN_TOKEN, ...bindings }, message);
  });

  test.each([
    ["is missing", {}, /ADMIN_TOKEN binding is not set/],
    ["is empty", { ADMIN_TOKEN: "" }, /ADMIN_TOKEN binding is not set/],
    ["is too short", { ADMIN_TOKEN: "x".repeat(31) }, /ADMIN_TOKEN: must be at least 32/],
    ["holds a space", { ADMIN_TOKEN: `${"y".repeat(32)} z` }, /ADMIN_TOKEN: must be visible/],
    ["is not ASCII", { ADMIN_TOKEN: `${"w".repeat(32)}é` }, /ADMIN_TOKEN: must be visible/],
  ])("ADMIN_TOKEN %s", async (_label, bindings, message) => {
    await expectMisconfigured({ PUBLIC_BASE_URL, ...bindings }, message);
  });

  // An unquoted `[vars]` entry arrives as a number, or as an object, not as text.
  test.each([
    ["a number", 1234, /ADMIN_TOKEN binding is a number, not text/],
    ["an object", { token: "z".repeat(40) }, /ADMIN_TOKEN binding is an object, not text/],
  ])("ADMIN_TOKEN is %s, so the admin API stays closed", async (_label, token, message) => {
    await expectMisconfigured({ PUBLIC_BASE_URL, ADMIN_TOKEN: token }, message);
    const other = await start({ PUBLIC_BASE_URL, ADMIN_TOKEN: token }, { quiet: true });
    try {
      const response = await other.fetch("/__admin/users", {
        headers: { authorization: "Bearer 1234" },
      });
      expect(response.status).toBe(500);
      expect(((await response.json()) as { error: string }).error).toBe("misconfigured");
    } finally {
      await other.stop();
    }
  });

  test("a token of exactly 32 characters is accepted, and opens the admin API", async () => {
    const shortest = "s".repeat(32);
    const other = await start({ PUBLIC_BASE_URL, ADMIN_TOKEN: shortest });
    try {
      const users = await other.fetch("/__admin/users", {
        headers: { authorization: `Bearer ${shortest}` },
      });
      expect(users.status).toBe(200);
      const prefix = await other.fetch("/__admin/users", {
        headers: { authorization: `Bearer ${shortest.slice(1)}` },
      });
      expect(prefix.status).toBe(401);
    } finally {
      await other.stop();
    }
  });

  test("the TENANT binding is missing", async () => {
    await expectMisconfigured(BINDINGS, /TENANT Durable Object binding is not set/, {
      tenant: false,
    });
  });
});
