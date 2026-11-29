// The admin API's guard (ADR 0009) and the record API's router-level middleware must run for every
// request target that reaches their routers. Before Hono 4.13.16, the RegExpRouter that Hono picks
// by default skipped wildcard middleware for a path with an encoded line terminator, so a route
// handler could run without the guard (GHSA-h7mg-cq63-vhpq):
// https://github.com/honojs/hono/security/advisories/GHSA-h7mg-cq63-vhpq
// This app's route set makes Hono's SmartRouter fall back to its TrieRouter, which the advisory
// does not affect, so every case here also passes on 4.13.12; they stay as guards for the day the
// route set lets RegExpRouter be chosen, or a change to the guard misses one of these shapes.
// Each admin route gets the plain path and every variant below, once with a foreign `Host` and once
// with a foreign `Origin` (a loopback `Host` with no `Origin` is allowed by design). The requests go
// over a raw socket, because `fetch` normalizes the target and always sends its own `Host`. Hono's
// router decodes the path with `decodeURI`, so the percent-encoded prefixes reach the admin router.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { adminRoutes } from "../src/routes/admin";
import { startTestServer, type TestServer } from "./harness";
import { RECORD_HEADERS, type RecordReply, rawRequest } from "./helpers/record";

let server: TestServer;
/** The starter fixture's user iDs, read once; reset mints the same ones. */
let userIds: string[];
/** The admin API's view of the store after a reset, which no refused request may change. */
let baseline: unknown;
/** What `GET /__admin/health` answers after a reset: the starter's two counts. */
let healthBody: unknown;

async function snapshot(): Promise<unknown> {
  const users = await server.admin("GET", "/users");
  const clients = await server.admin("GET", "/clients");
  const clock = await server.admin("POST", "/clock", { advance_seconds: 0 });
  return { users, clients, clock };
}

beforeAll(async () => {
  server = await startTestServer();
  const users = await server.admin<Array<{ orcid: string }>>("GET", "/users");
  userIds = users.body.map((user) => user.orcid);
  baseline = await snapshot();
  healthBody = (await server.admin("GET", "/health")).body;
}, 10_000);
beforeEach(() => server.reset());
afterAll(() => server.stop());

const TERMINATORS = ["%0A", "%0D", "%E2%80%A8", "%E2%80%A9"];

interface Variant {
  label: string;
  path: string;
}

/**
 * The plain path `/${prefix}${rest}` and its variants: each encoded line terminator appended and
 * inserted at three places inside the path, the prefix spelled with percent-encoded letters, a
 * doubled leading slash, a trailing slash, an upper-case prefix, dot segments, `;` path
 * parameters, a backslash, and `%2F` for a slash. `rest` starts with a slash. A variant that
 * repeats an earlier one's path is left out.
 */
function pathVariants(prefix: string, rest: string, encodedPrefixes: readonly string[]): Variant[] {
  const plain = `/${prefix}${rest}`;
  // The index of the slash that ends the prefix, and of the last slash.
  const prefixSlash = prefix.length + 1;
  const lastSlash = plain.lastIndexOf("/");
  const middle = lastSlash + 1 + Math.floor((plain.length - lastSlash - 1) / 2);
  const insert = (at: number, text: string) => `${plain.slice(0, at)}${text}${plain.slice(at)}`;
  const replaceSlash = (at: number, text: string) =>
    `${plain.slice(0, at)}${text}${plain.slice(at + 1)}`;
  const variants: Variant[] = [{ label: "plain", path: plain }];
  for (const terminator of TERMINATORS) {
    variants.push(
      { label: `${terminator} appended`, path: `${plain}${terminator}` },
      { label: `${terminator} after the prefix`, path: insert(prefixSlash, terminator) },
      { label: `${terminator} before the last segment`, path: insert(lastSlash + 1, terminator) },
      { label: `${terminator} inside the last segment`, path: insert(middle, terminator) },
    );
  }
  for (const encoded of encodedPrefixes) {
    variants.push({ label: `prefix spelled ${encoded}`, path: `/${encoded}${rest}` });
  }
  variants.push(
    { label: "doubled leading slash", path: `/${plain}` },
    { label: "trailing slash", path: `${plain}/` },
    { label: "upper-case prefix", path: `/${prefix.toUpperCase()}${rest}` },
    { label: "dot-dot segment before the prefix", path: `/x/..${plain}` },
    { label: "dot segment after the prefix", path: insert(prefixSlash + 1, "./") },
    { label: "path parameter on the prefix", path: insert(prefixSlash, ";x") },
    { label: "path parameter appended", path: `${plain};x` },
    { label: "backslash after the prefix", path: replaceSlash(prefixSlash, "\\") },
    { label: "%2F after the prefix", path: replaceSlash(prefixSlash, "%2F") },
    { label: "%2F for the last slash", path: replaceSlash(lastSlash, "%2F") },
  );
  const seen = new Set<string>();
  return variants.filter((variant) => !seen.has(variant.path) && seen.add(variant.path));
}

const FOREIGN_HOST = "evil.example.test";
const FOREIGN_ORIGIN = "https://evil.example.test";
const GUARD_SECRET = "guard-paths-secret";
const STARTER_CLIENT_ID = "APP-ORCIDMOCK000001";
const STARTER_CLIENT_SECRET = "orcid-mock-secret";

// Bodies the handlers would accept, so that a request that slipped past the guard would succeed
// and show up as a 2xx or a changed store.
const NEW_USER = { name: { given_names: "Intruder", visibility: "public" } };
const NEW_CLIENT = {
  client_secret: GUARD_SECRET,
  redirect_uris: ["https://evil.example.test/callback"],
  member: true,
};
const NEW_BASELINE = { clients: [], users: [NEW_USER] };

interface AdminCase {
  method: string;
  /** The route as the admin router registers it, under /__admin. */
  route: string;
  body?: unknown;
}

// Every route the admin router registers, plus the methods on the two users paths that it does not
// (they must be refused the same way).
const ADMIN_CASES: AdminCase[] = [
  { method: "GET", route: "/health" },
  { method: "POST", route: "/reset" },
  { method: "PUT", route: "/baseline", body: NEW_BASELINE },
  { method: "GET", route: "/users" },
  { method: "POST", route: "/users", body: NEW_USER },
  { method: "PUT", route: "/users", body: NEW_USER },
  { method: "DELETE", route: "/users" },
  { method: "GET", route: "/users/:orcid" },
  { method: "POST", route: "/users/:orcid", body: NEW_USER },
  { method: "PUT", route: "/users/:orcid", body: NEW_USER },
  { method: "DELETE", route: "/users/:orcid" },
  { method: "POST", route: "/clock", body: { advance_seconds: 3600 } },
  { method: "GET", route: "/clients" },
  { method: "GET", route: "/clients/:client_id" },
  { method: "PUT", route: "/clients/:client_id", body: NEW_CLIENT },
];

function concretePath(route: string): string {
  return route.replace(":orcid", userIds[0] ?? "").replace(":client_id", STARTER_CLIENT_ID);
}

/** What a refused request must not carry: a fixture user, or any client's secret. */
function leakIn(text: string): string | undefined {
  const leaks = [
    ...userIds,
    '"given_names"',
    '"client_secret"',
    STARTER_CLIENT_SECRET,
    GUARD_SECRET,
  ];
  return leaks.find((leak) => text.includes(leak));
}

/**
 * The path the app routes on: the target resolved as a URL, which removes dot segments and turns
 * backslashes into slashes as Bun does (and `src/server.ts` when it rebuilds a request), then
 * decoded with `decodeURI` as Hono's router decodes it. The target is appended to an origin as
 * text, so a target such as `//x` stays a path instead of being read as protocol-relative.
 */
function routedPath(target: string): string {
  return decodeURI(new URL(`http://127.0.0.1${target}`).pathname);
}

/** A foreign `Host` (the DNS-rebinding rule) or a foreign `Origin` (the cross-origin rule). */
interface Shape {
  name: string;
  headers: Record<string, string>;
  /** The `Host` header, or undefined for the server's own loopback address. */
  host: string | undefined;
  guard: { error: string };
}

/**
 * The reply the guard must give. A target that routes under /__admin/ reaches the admin router,
 * whose guard runs for every path in it, so it is the guard's 403; any other target never reaches
 * that router and is the app's 404. The one exception is the `Host` rule's exemption for
 * `GET /__admin/health` (ADR 0009), which compares the decoded path: a target that routes to
 * exactly /__admin/health is health and answers its counts, and its edges (a trailing slash, a
 * line terminator, `;x`) are refused like any other path.
 */
function expectedReply(
  method: string,
  target: string,
  shape: Shape,
): { status: number; json: unknown } {
  const routed = routedPath(target);
  if (!routed.startsWith("/__admin/")) return { status: 404, json: { error: "not_found" } };
  if (shape.host !== undefined && method === "GET" && routed === "/__admin/health") {
    return { status: 200, json: healthBody };
  }
  return { status: 403, json: shape.guard };
}

/** Null when the reply is the one the guard must give, else why not. */
function guardProblem(reply: RecordReply, method: string, target: string, shape: Shape) {
  const leak = leakIn(reply.text);
  if (leak !== undefined) return `${reply.status} with ${leak} in the body`;
  const expected = expectedReply(method, target, shape);
  if (reply.status === expected.status && Bun.deepEquals(reply.json, expected.json)) return null;
  const wanted = `${expected.status} ${JSON.stringify(expected.json)}`;
  return `${reply.status} ${reply.text.slice(0, 200)} instead of ${wanted}`;
}

function jsonHeaders(body: unknown): { headers: Record<string, string>; text: string } {
  if (body === undefined) return { headers: {}, text: "" };
  const text = JSON.stringify(body);
  return {
    headers: {
      "Content-Type": "application/json",
      "Content-Length": String(new TextEncoder().encode(text).length),
    },
    text,
  };
}

describe("the admin guard holds for every variant of every admin path", () => {
  test("the cases cover every route the admin router registers", () => {
    const registered = adminRoutes()
      .routes.filter((route) => route.method !== "ALL")
      .map((route) => `${route.method} ${route.path}`);
    const covered = new Set(ADMIN_CASES.map((c) => `${c.method} ${c.route}`));
    expect(registered.filter((route) => !covered.has(route))).toEqual([]);
    expect(registered.length).toBeGreaterThan(0);
  });

  for (const adminCase of ADMIN_CASES) {
    test(`${adminCase.method} /__admin${adminCase.route}`, async () => {
      const { headers, text } = jsonHeaders(adminCase.body);
      const shapes: Shape[] = [
        {
          name: "foreign Origin",
          headers: { ...headers, Origin: FOREIGN_ORIGIN },
          host: undefined,
          guard: { error: "forbidden_origin" },
        },
        { name: "foreign Host", headers, host: FOREIGN_HOST, guard: { error: "forbidden_host" } },
      ];
      const variants = pathVariants("__admin", concretePath(adminCase.route), [
        "%5F%5Fadmin",
        "%5f%5fadmin",
        "__%61dmin",
      ]);
      const problems: string[] = [];
      for (const variant of variants) {
        for (const shape of shapes) {
          const reply = await rawRequest(
            server,
            adminCase.method,
            variant.path,
            shape.headers,
            shape.host,
            text,
          );
          const problem = guardProblem(reply, adminCase.method, variant.path, shape);
          if (problem !== null) {
            problems.push(`${variant.path} (${variant.label}, ${shape.name}): ${problem}`);
          }
        }
      }
      expect(problems).toEqual([]);
      expect(await snapshot()).toEqual(baseline);
    });
  }

  test("a foreign Host reads health only at a target that routes to exactly /__admin/health", async () => {
    // Intended: the exemption compares Hono's decoded path, so a percent-encoded spelling of
    // /__admin/health is health and answers its two counts, which is all health reveals (ADR 0009).
    for (const target of ["/%5F%5Fadmin/health", "/__admin/%68ealth"]) {
      const reply = await rawRequest(server, "GET", target, {}, FOREIGN_HOST);
      expect([target, reply.status, reply.json]).toEqual([target, 200, healthBody]);
    }
    // Anything else under /__admin/, however close to health, is the Host rule's 403.
    for (const target of [
      "/__admin/health/",
      "/__admin/health%0A",
      "/__admin/health;x",
      "/__admin/healthz",
    ]) {
      const reply = await rawRequest(server, "GET", target, {}, FOREIGN_HOST);
      expect([target, reply.status, reply.json]).toEqual([
        target,
        403,
        { error: "forbidden_host" },
      ]);
    }
  });
});

describe("the record middleware runs for every variant of a record path", () => {
  // With no `Accept` header the record read is ORCID's 406 (tests/record-accept.test.ts). A variant
  // that does not route to the read is a 404; none may be a 200. Every reply from a target that
  // routes under /v3.0/ (see `routedPath`) carries the headers the record middleware sets, which
  // shows that it ran.
  test("no Accept header: the plain path is a 406, no variant is a 200", async () => {
    const id = userIds[0] ?? "";
    const variants = pathVariants("v3.0", `/${id}/record`, ["%763.0", "v3%2E0", "v3%2e0"]);
    const problems: string[] = [];
    for (const variant of variants) {
      const reply = await rawRequest(server, "GET", variant.path);
      const expected = variant.label === "plain" ? [406] : [404, 406];
      if (!expected.includes(reply.status) || reply.text.includes(id)) {
        problems.push(`${variant.path} (${variant.label}): ${reply.status} ${reply.text}`);
        continue;
      }
      if (routedPath(variant.path).startsWith("/v3.0/")) {
        const headers = Object.fromEntries(
          Object.keys(RECORD_HEADERS).map((name) => [name, reply.headers.get(name)]),
        );
        if (!Bun.deepEquals(headers, RECORD_HEADERS)) {
          problems.push(`${variant.path} (${variant.label}): no record headers`);
        }
      }
    }
    expect(problems).toEqual([]);
  });
});
