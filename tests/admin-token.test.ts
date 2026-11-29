// The optional admin token (ADR 0014). Off by default, so the admin API answers as it always has.
// Set, every admin path except `GET /__admin/health` needs `Authorization: Bearer <token>`, after
// the `Origin` and `Host` rules of ADR 0009. The check runs in a `fetch` wrapper in front of Hono,
// on the path as Hono's router decodes it, and again in the admin router's middleware.
// The path variants go over a raw socket, because `fetch` normalizes the target.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { getPath } from "hono/utils/url";
import { withAdminGate } from "../src/admin-gate";
import { createMockApp, digestAdminToken } from "../src/bootstrap";
import { adminTokenFromFile, ConfigError, type CoreConfig, resolveConfig } from "../src/config";
import { STARTER_USERS_FILE } from "../src/fixtures/starter";
import { silentLogger } from "../src/log";
import { startServer } from "../src/server";
import { spawnCli, spawnServerProcess, startTestServer, type TestServer } from "./harness";
import { CLIENTS } from "./helpers/oauth";
import { rawRequest } from "./helpers/record";

// 40 characters; the wrong ones differ in the last character, or are shorter.
const TOKEN = "orcid-mock-admin-token-0123456789abcdefg";
const SAME_LENGTH_WRONG = `${TOKEN.slice(0, -1)}h`;
const CHALLENGE = 'Bearer realm="orcid-mock-admin"';
const UNAUTHORIZED = { error: "unauthorized" };
const FOREIGN_HOST = "evil.example.test";
const FOREIGN_ORIGIN = "https://evil.example.test";

let open: TestServer;
let guarded: TestServer;
/** The starter users' iDs, which no refused request may reveal. */
let userIds: string[];

beforeAll(async () => {
  open = await startTestServer();
  guarded = await startTestServer({ adminToken: TOKEN });
  const users = await guarded.admin<Array<{ orcid: string }>>("GET", "/users");
  userIds = users.body.map((user) => user.orcid);
}, 10_000);
beforeEach(async () => {
  await open.reset();
  // A test below uploads a baseline, which outlives a reset, so the starter goes back each time.
  const restored = await guarded.admin("PUT", "/baseline", STARTER_USERS_FILE);
  if (restored.status !== 200) throw new Error(`the baseline upload answered ${restored.status}`);
});
afterAll(async () => {
  await open.stop();
  await guarded.stop();
});

const dirs: string[] = [];
afterEach(async () => {
  for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true });
});

async function tokenFile(contents: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "orcid-mock-token-"));
  dirs.push(dir);
  const path = join(dir, "admin-token");
  await writeFile(path, contents);
  return path;
}

const NEW_USER = { name: { given_names: "Intruder", visibility: "public" } };

/** Every admin route, with a body its handler would accept, so that a slip would show. */
function adminRoutes(): Array<{ method: string; path: string; body?: unknown }> {
  const id = userIds[0] ?? "";
  return [
    { method: "POST", path: "/__admin/reset" },
    { method: "PUT", path: "/__admin/baseline", body: { clients: [], users: [NEW_USER] } },
    { method: "GET", path: "/__admin/users" },
    { method: "POST", path: "/__admin/users", body: NEW_USER },
    { method: "GET", path: `/__admin/users/${id}` },
    { method: "PUT", path: `/__admin/users/${id}`, body: NEW_USER },
    { method: "DELETE", path: `/__admin/users/${id}` },
    { method: "POST", path: "/__admin/clock", body: { advance_seconds: 3600 } },
    { method: "GET", path: "/__admin/clients" },
    { method: "GET", path: `/__admin/clients/${CLIENTS.public.client_id}` },
    {
      method: "PUT",
      path: "/__admin/clients/APP-EVIL",
      body: { client_secret: "s", redirect_uris: ["https://evil.example.test/cb"] },
    },
    // Health is exempt only for GET; HEAD, which Hono routes to the GET handler, is not.
    { method: "POST", path: "/__admin/health" },
    { method: "HEAD", path: "/__admin/health" },
    { method: "GET", path: "/__admin" },
    { method: "GET", path: "/__admin/" },
    { method: "GET", path: "/__admin/no-such-route" },
  ];
}

function send(
  server: TestServer,
  route: { method: string; path: string; body?: unknown },
  headers: Record<string, string> = {},
): Promise<Response> {
  return fetch(`${server.baseUrl}${route.path}`, {
    method: route.method,
    headers: {
      ...headers,
      ...(route.body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(route.body === undefined ? {} : { body: JSON.stringify(route.body) }),
  });
}

/** What the guarded server holds, read with the token; a refused request must not change it. */
async function state(): Promise<unknown> {
  return {
    users: await guarded.admin("GET", "/users"),
    clients: await guarded.admin("GET", "/clients"),
    clock: await guarded.admin("POST", "/clock", { advance_seconds: 0 }),
  };
}

async function expectUnauthorized(response: Response, label: string): Promise<void> {
  const text = await response.text();
  expect([label, response.status, response.headers.get("www-authenticate")]).toEqual([
    label,
    401,
    CHALLENGE,
  ]);
  if (response.status === 401 && text !== "") {
    expect([label, response.headers.get("content-type"), JSON.parse(text)]).toEqual([
      label,
      "application/json",
      UNAUTHORIZED,
    ]);
  }
}

describe("without a token", () => {
  test("the admin API is open, as before, and ignores an Authorization header", async () => {
    expect((await open.admin("GET", "/users")).status).toBe(200);
    const withHeader = await fetch(`${open.baseUrl}/__admin/users`, {
      headers: { authorization: "Bearer anything" },
    });
    expect(withHeader.status).toBe(200);
    expect(withHeader.headers.get("www-authenticate")).toBeNull();
  });
});

describe("with a token", () => {
  test("every admin route refuses no header, a wrong token, a same-length wrong one, and Basic", async () => {
    const before = await state();
    const attempts: Array<[string, Record<string, string>]> = [
      ["no header", {}],
      ["a wrong token", { authorization: "Bearer wrong" }],
      ["a token of the right length but wrong", { authorization: `Bearer ${SAME_LENGTH_WRONG}` }],
      ["the token with a character more", { authorization: `Bearer ${TOKEN}x` }],
      ["the token without its last character", { authorization: `Bearer ${TOKEN.slice(0, -1)}` }],
      ["the Basic scheme", { authorization: `Basic ${btoa(`admin:${TOKEN}`)}` }],
      ["a scheme with no credentials", { authorization: "Bearer" }],
      ["no space after the scheme", { authorization: `Bearer${TOKEN}` }],
      ["a second word after the token", { authorization: `Bearer ${TOKEN} x` }],
    ];
    for (const route of adminRoutes()) {
      for (const [label, headers] of attempts) {
        await expectUnauthorized(
          await send(guarded, route, headers),
          `${route.method} ${route.path}, ${label}`,
        );
      }
    }
    expect(await state()).toEqual(before);
  });

  test("the right token is served, the scheme in any case and after more than one space", async () => {
    for (const authorization of [
      `Bearer ${TOKEN}`,
      `bearer ${TOKEN}`,
      `BEARER ${TOKEN}`,
      `bEaReR ${TOKEN}`,
      `Bearer   ${TOKEN}`,
    ]) {
      const response = await fetch(`${guarded.baseUrl}/__admin/users`, {
        headers: { authorization },
      });
      expect([authorization, response.status]).toEqual([authorization, 200]);
      expect((await response.json()) as unknown[]).toHaveLength(3);
    }
  });

  test("every admin route gets past the guard with the token", async () => {
    // The paths with no handler are the admin router's 404; everything else is its handler's answer.
    for (const route of adminRoutes()) {
      const response = await send(guarded, route, { authorization: `Bearer ${TOKEN}` });
      await response.arrayBuffer();
      const refused = response.status === 401 || response.status === 403;
      expect([route.method, route.path, response.status, refused]).toEqual([
        route.method,
        route.path,
        response.status,
        false,
      ]);
      expect(response.headers.get("www-authenticate")).toBeNull();
    }
  });

  test("GET /__admin/health needs no token, and ignores a wrong one", async () => {
    const attempts: Array<Record<string, string>> = [{}, { authorization: "Bearer wrong" }];
    for (const headers of attempts) {
      const response = await fetch(`${guarded.baseUrl}/__admin/health`, { headers });
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ status: "ok", users: 3, clients: 2 });
    }
    // Over a raw socket, from a pod address: the Host rule's exemption still holds.
    const probe = await rawRequest(guarded, "GET", "/__admin/health", {}, "10.1.2.3:9700");
    expect([probe.status, probe.json]).toEqual([200, { status: "ok", users: 3, clients: 2 }]);
  });

  test("the Origin and Host rules come first, and the right token does not get past them", async () => {
    const own = { authorization: `Bearer ${TOKEN}` };
    for (const [headers, label] of [
      [own, "with the token"],
      [{}, "without it"],
    ] as const) {
      const host = await rawRequest(guarded, "GET", "/__admin/users", headers, FOREIGN_HOST);
      expect([label, host.status, host.json]).toEqual([label, 403, { error: "forbidden_host" }]);
      expect(host.headers.get("www-authenticate")).toBeNull();
      const origin = await rawRequest(guarded, "GET", "/__admin/users", {
        ...headers,
        Origin: FOREIGN_ORIGIN,
      });
      expect([label, origin.status, origin.json]).toEqual([
        label,
        403,
        { error: "forbidden_origin" },
      ]);
    }
    // Health is exempt from the Host rule and the token, never from the Origin rule.
    const health = await rawRequest(guarded, "GET", "/__admin/health", {
      Origin: FOREIGN_ORIGIN,
    });
    expect([health.status, health.json]).toEqual([403, { error: "forbidden_origin" }]);
  });

  test("the rest of the mock needs no token", async () => {
    const discovery = await fetch(`${guarded.baseUrl}/.well-known/openid-configuration`);
    expect(discovery.status).toBe(200);
    const token = await fetch(`${guarded.baseUrl}/oauth/token`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "client_credentials",
        client_id: CLIENTS.public.client_id,
        client_secret: CLIENTS.public.client_secret,
      }),
    });
    expect(token.status).toBe(200);
  });
});

describe("the gate judges the path that Hono's router routes", () => {
  // Hono decodes the path with `decodeURI` before routing (`getPath` in hono/utils/url), so a
  // percent-encoded prefix reaches the admin router. Every target below is refused without the
  // token exactly when Hono's own `getPath` puts it under /__admin, and is the app's 404
  // otherwise: a doubled leading slash, an upper-case prefix, a `%2F` for the slash, and a line
  // terminator inside the prefix route nowhere.
  const TARGETS = [
    "/__admin/users",
    "/%5F%5Fadmin/users",
    "/%5f%5fadmin/users",
    "/__%61dmin/users",
    "/__admin/%75sers",
    "/__admin/users%0A",
    "/__admin/users%0D",
    "/__admin/users%E2%80%A8",
    "/__admin/users%E2%80%A9",
    "/__admin/%0Ausers",
    "/__admin/us%0Aers",
    "/__admin",
    "/%5F%5Fadmin",
    "/__admin/",
    "/__admin/users/",
    "/__admin/./users",
    "/x/../__admin/users",
    "/__admin\\users",
    "/__admin/users;x",
    "//__admin/users",
    "//%5F%5Fadmin/users",
    "/__ADMIN/users",
    "/%5F%5FADMIN/users",
    "/__admin%2Fusers",
    "/__admin%0A/users",
    "/__admin;x/users",
    "/%2F__admin/users",
  ];

  /** Whether Hono routes `target` under /__admin, as the Bun server hands it to the app. */
  function routesToAdmin(target: string): boolean {
    const path = getPath(new Request(`http://127.0.0.1${target}`));
    return path === "/__admin" || path.startsWith("/__admin/");
  }

  // The targets Hono routes nowhere under /__admin, so the app's 404 answers them.
  const ROUTED_ELSEWHERE = [
    "//__admin/users",
    "//%5F%5Fadmin/users",
    "/__ADMIN/users",
    "/%5F%5FADMIN/users",
    "/__admin%2Fusers",
    "/__admin%0A/users",
    "/__admin;x/users",
    "/%2F__admin/users",
  ];

  test("Hono routes exactly the expected targets elsewhere", () => {
    expect(TARGETS.filter((target) => !routesToAdmin(target))).toEqual(ROUTED_ELSEWHERE);
  });

  test("every target is refused without the token exactly when it routes under /__admin", async () => {
    const problems: string[] = [];
    for (const target of TARGETS) {
      const reply = await rawRequest(guarded, "GET", target, { Accept: "application/json" });
      const leak = [...userIds, '"given_names"', '"client_secret"'].find((secret) =>
        reply.text.includes(secret),
      );
      const expected = routesToAdmin(target)
        ? { status: 401, json: UNAUTHORIZED, challenge: CHALLENGE }
        : { status: 404, json: { error: "not_found" }, challenge: null };
      const actual = {
        status: reply.status,
        json: reply.json,
        challenge: reply.headers.get("www-authenticate"),
      };
      if (leak !== undefined || !Bun.deepEquals(actual, expected)) {
        problems.push(`${target}: ${JSON.stringify(actual)} ${leak ?? ""}`);
      }
    }
    expect(problems).toEqual([]);
  });

  test("with the token, the same targets reach the admin router", async () => {
    for (const target of ["/%5F%5Fadmin/users", "/__%61dmin/users", "/__admin/%75sers"]) {
      const reply = await rawRequest(guarded, "GET", target, {
        Accept: "application/json",
        Authorization: `Bearer ${TOKEN}`,
      });
      expect([target, reply.status, (reply.json as unknown[]).length]).toEqual([target, 200, 3]);
    }
  });

  test("a percent-encoded spelling of exactly /__admin/health is health, and needs no token", async () => {
    for (const target of ["/%5F%5Fadmin/health", "/__admin/%68ealth"]) {
      const reply = await rawRequest(guarded, "GET", target);
      expect([target, reply.status, reply.json]).toEqual([
        target,
        200,
        { status: "ok", users: 3, clients: 2 },
      ]);
    }
    for (const target of ["/__admin/health/", "/__admin/health%0A", "/__admin/healthz"]) {
      const reply = await rawRequest(guarded, "GET", target);
      expect([target, reply.status, reply.json]).toEqual([target, 401, UNAUTHORIZED]);
    }
  });
});

describe("each layer refuses on its own", () => {
  // ADR 0014 makes the wrapper the authoritative layer, and B4's Worker relies on it, so each layer
  // is tested with the other absent: the wrapper in front of a Hono app that has no admin
  // middleware at all, and the mock's own app served without the wrapper.
  const ADMIN_TARGETS = [
    "/__admin/users",
    "/%5F%5Fadmin/users",
    "/%5f%5fadmin/users",
    "/__%61dmin/users",
    "/__admin/users%0A",
    "/__admin/users%E2%80%A8",
    "/__admin",
    "/__admin/",
    "/x/../__admin/users",
  ];
  let gateOnly: ReturnType<typeof Bun.serve>;
  let routerOnly: ReturnType<typeof Bun.serve>;
  let ordered: ReturnType<typeof Bun.serve>;

  beforeAll(async () => {
    const digest = await digestAdminToken(TOKEN);
    const config: CoreConfig = { publicBaseUrl: "http://127.0.0.1:1", logLevel: "error" };
    const bare = new Hono().all("*", (c) => c.json({ reached: c.req.path }));
    gateOnly = Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      fetch: withAdminGate(bare.fetch, {
        getPath: (request) => bare.getPath(request),
        config,
        tokenDigest: digest,
        log: silentLogger,
      }),
    });
    const opts = {
      users: STARTER_USERS_FILE,
      config,
      nowMs: Date.now(),
      log: silentLogger,
      adminTokenDigest: digest,
    };
    routerOnly = Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      fetch: (await createMockApp(opts)).app.fetch,
    });
    const capped = await createMockApp({ ...opts, maxRequestBodyBytes: 1024 });
    ordered = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: capped.fetch });
  });
  afterAll(() => {
    gateOnly.stop(true);
    routerOnly.stop(true);
    ordered.stop(true);
  });

  const at = (server: ReturnType<typeof Bun.serve>) => {
    const baseUrl = `http://127.0.0.1:${server.port}`;
    return { baseUrl, publicBaseUrl: baseUrl };
  };

  test("the wrapper alone refuses every spelling of an admin path, and lets the rest through", async () => {
    for (const target of ADMIN_TARGETS) {
      const reply = await rawRequest(at(gateOnly), "GET", target);
      expect([target, reply.status, reply.headers.get("www-authenticate"), reply.json]).toEqual([
        target,
        401,
        CHALLENGE,
        UNAUTHORIZED,
      ]);
    }
    for (const target of ["//__admin/users", "/__ADMIN/users", "/oauth/token"]) {
      const reply = await rawRequest(at(gateOnly), "GET", target);
      expect([target, reply.status]).toEqual([target, 200]);
    }
    const health = await rawRequest(at(gateOnly), "GET", "/__admin/health");
    expect([health.status, health.json]).toEqual([200, { reached: "/__admin/health" }]);
  });

  test("the admin router's middleware alone refuses every spelling of an admin path", async () => {
    for (const target of ADMIN_TARGETS) {
      const reply = await rawRequest(at(routerOnly), "GET", target);
      expect([target, reply.status, reply.headers.get("www-authenticate"), reply.json]).toEqual([
        target,
        401,
        CHALLENGE,
        UNAUTHORIZED,
      ]);
    }
    const health = await rawRequest(at(routerOnly), "GET", "/__admin/health");
    expect([health.status, health.json]).toEqual([200, { status: "ok", users: 3, clients: 2 }]);
  });

  test("the gate answers before the body cap reads an unauthenticated body", async () => {
    // At a 1,024-byte cap, a 2 KB upload without the token is the gate's 401, not the cap's 413.
    for (const body of ["x".repeat(2048), new TextEncoder().encode("x".repeat(2048))]) {
      const response = await fetch(`http://127.0.0.1:${ordered.port}/__admin/baseline`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body,
      });
      expect([response.status, await response.json()]).toEqual([401, UNAUTHORIZED]);
    }
    const authorized = await fetch(`http://127.0.0.1:${ordered.port}/__admin/baseline`, {
      method: "PUT",
      headers: { "content-type": "application/json", authorization: `Bearer ${TOKEN}` },
      body: "x".repeat(2048),
    });
    expect(authorized.status).toBe(413);
  });
});

describe("configuring the token", () => {
  test("resolveConfig reads ADMIN_TOKEN, lets --admin-token-file win, and treats an empty ADMIN_TOKEN as unset", () => {
    expect(resolveConfig({ ADMIN_TOKEN: TOKEN }).server.adminToken).toEqual({
      kind: "value",
      token: TOKEN,
    });
    expect(resolveConfig({ ADMIN_TOKEN: "" }).server).toEqual(resolveConfig({}).server);
    expect(resolveConfig({}).server.adminToken).toBeUndefined();
    // The flag wins, so a short ADMIN_TOKEN beside it is never looked at.
    const both = resolveConfig({ ADMIN_TOKEN: "short" }, { "admin-token-file": "/run/token" });
    expect(both.server.adminToken).toEqual({ kind: "file", path: "/run/token" });
  });

  test("an empty --admin-token-file is an error, not unset, even with ADMIN_TOKEN set", () => {
    for (const env of [{}, { ADMIN_TOKEN: TOKEN }]) {
      expect(() => resolveConfig(env, { "admin-token-file": "" })).toThrow(
        "ADMIN_TOKEN (--admin-token-file): must name a file",
      );
    }
  });

  test("the command line refuses an empty --admin-token-file, naming the flag", async () => {
    // As `--admin-token-file "$TOKEN_PATH"` does when the variable was never set.
    const result = await spawnCli(["serve", "--port", "0", "--admin-token-file", ""]);
    expect(result.exitCode).toBe(2);
    expect(result.stdout).toBe("");
    expect(result.stderr).toContain("--admin-token-file");
    expect(result.stderr).toContain("must name a file");
  });

  test("the server_started line says whether the token is on, never the token", async () => {
    const path = await tokenFile(`${TOKEN}\n`);
    for (const [args, expected] of [
      [["--admin-token-file", path], "on"],
      [[], "off"],
    ] as const) {
      const child = await spawnServerProcess(["serve", "--port", "0", ...args]);
      child.kill();
      await child.exited;
      const started = child
        .stderr()
        .split("\n")
        .filter((line) => line.includes('"server_started"'))
        .map((line) => JSON.parse(line) as { admin_token?: string });
      expect(started.map((line) => line.admin_token)).toEqual([expected]);
      expect(child.stderr()).not.toContain(TOKEN);
      const digest = Buffer.from(await digestAdminToken(TOKEN)).toString("hex");
      expect(child.stderr()).not.toContain(digest);
    }
  });

  test("a short ADMIN_TOKEN, or one with a space, a control character, or a non-ASCII letter, is a configuration error that does not show it", () => {
    for (const bad of [
      TOKEN.slice(0, 31),
      "x",
      `${TOKEN.slice(0, 20)} ${TOKEN.slice(0, 20)}`,
      `${TOKEN.slice(0, 20)}\t${TOKEN.slice(0, 20)}`,
      `${TOKEN}\u0007`,
      "\u00e9".repeat(40),
      `${TOKEN}\u00e9`,
    ]) {
      let error: unknown;
      try {
        resolveConfig({ ADMIN_TOKEN: bad });
      } catch (caught) {
        error = caught;
      }
      expect(error).toBeInstanceOf(ConfigError);
      expect((error as Error).message).toStartWith("ADMIN_TOKEN: ");
      expect((error as Error).message).not.toContain(bad);
    }
    expect(resolveConfig({ ADMIN_TOKEN: TOKEN.slice(0, 32) }).server.adminToken).toEqual({
      kind: "value",
      token: TOKEN.slice(0, 32),
    });
  });

  test("a token file loses exactly one trailing line ending", () => {
    expect(adminTokenFromFile(TOKEN)).toBe(TOKEN);
    expect(adminTokenFromFile(`${TOKEN}\n`)).toBe(TOKEN);
    expect(adminTokenFromFile(`${TOKEN}\r\n`)).toBe(TOKEN);
    for (const text of [`${TOKEN}\n\n`, `${TOKEN}\r\n\r\n`, `${TOKEN} `, `\n${TOKEN}`, "", "\n"]) {
      expect(() => adminTokenFromFile(text)).toThrow("ADMIN_TOKEN (--admin-token-file): ");
    }
  });

  test("the command line refuses a short ADMIN_TOKEN at start, naming it, never echoing it", async () => {
    const short = "too-short-secret-0123456789abcd"; // 31 characters
    const result = await spawnCli(["serve", "--port", "0"], { env: { ADMIN_TOKEN: short } });
    expect(result.exitCode).toBe(2);
    expect(result.stdout).toBe("");
    expect(result.stderr).toContain("ADMIN_TOKEN");
    expect(result.stderr).toContain("at least 32 characters");
    expect(result.stderr).not.toContain(short);
  });

  test("startServer refuses a short token too", async () => {
    await expect(startServer({ port: 0, quiet: true, adminToken: "short" })).rejects.toThrow(
      "ADMIN_TOKEN: must be at least 32 characters",
    );
  });

  test("--admin-token-file is read with one trailing newline removed", async () => {
    for (const ending of ["\n", "\r\n", ""]) {
      const path = await tokenFile(`${TOKEN}${ending}`);
      const child = await spawnServerProcess(["serve", "--port", "0", "--admin-token-file", path]);
      try {
        const get = (authorization?: string) =>
          fetch(`${child.url}/__admin/users`, {
            headers: authorization === undefined ? {} : { authorization },
          });
        expect([JSON.stringify(ending), (await get(`Bearer ${TOKEN}`)).status]).toEqual([
          JSON.stringify(ending),
          200,
        ]);
        expect((await get()).status).toBe(401);
        // The health check of the command line needs no token.
        expect((await spawnCli(["health", "--url", child.url])).exitCode).toBe(0);
      } finally {
        child.kill();
        await child.exited;
      }
    }
  });

  test("--admin-token-file wins over ADMIN_TOKEN", async () => {
    const other = "another-admin-token-from-the-environment";
    const path = await tokenFile(`${TOKEN}\n`);
    const child = await spawnServerProcess(["serve", "--port", "0", "--admin-token-file", path], {
      ADMIN_TOKEN: other,
    });
    try {
      const get = (token: string) =>
        fetch(`${child.url}/__admin/users`, { headers: { authorization: `Bearer ${token}` } });
      expect((await get(TOKEN)).status).toBe(200);
      expect((await get(other)).status).toBe(401);
    } finally {
      child.kill();
      await child.exited;
    }
  });

  test("only one line ending is removed, and an empty or unreadable file is refused", async () => {
    const cases: Array<[string, string]> = [
      [await tokenFile(`${TOKEN}\n\n`), "visible ASCII"],
      [await tokenFile(""), "at least 32 characters"],
      [await tokenFile("\n"), "at least 32 characters"],
      [await tokenFile(`${TOKEN.slice(0, 31)}\n`), "at least 32 characters"],
    ];
    const dir = await mkdtemp(join(tmpdir(), "orcid-mock-token-"));
    dirs.push(dir);
    cases.push([dir, "cannot read"]);
    for (const [path, message] of cases) {
      const result = await spawnCli(["serve", "--port", "0", "--admin-token-file", path]);
      expect([path, result.exitCode]).toEqual([path, 2]);
      expect(result.stderr).toContain("ADMIN_TOKEN (--admin-token-file)");
      expect(result.stderr).toContain(message);
      expect(result.stderr).not.toContain(TOKEN.slice(0, 31));
    }
  });

  test("an empty ADMIN_TOKEN leaves the admin API open", async () => {
    const child = await spawnServerProcess(["serve", "--port", "0"], { ADMIN_TOKEN: "" });
    try {
      expect((await fetch(`${child.url}/__admin/users`)).status).toBe(200);
    } finally {
      child.kill();
      await child.exited;
    }
  });

  test("createMockApp takes a digest only, of SHA-256's length", async () => {
    const opts = {
      users: STARTER_USERS_FILE,
      config: { publicBaseUrl: "http://127.0.0.1:1", logLevel: "error" as const },
      nowMs: Date.now(),
      log: silentLogger,
    };
    await expect(createMockApp({ ...opts, adminTokenDigest: new Uint8Array(16) })).rejects.toThrow(
      "32-byte SHA-256 digest",
    );
    const digest = await digestAdminToken(TOKEN);
    expect(digest).toHaveLength(32);
    expect(Buffer.from(digest).toString("hex")).toBe(
      new Bun.CryptoHasher("sha256").update(TOKEN).digest("hex"),
    );
  });
});
