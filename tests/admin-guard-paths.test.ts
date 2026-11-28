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
 * doubled leading slash, a trailing slash, and an upper-case prefix.
 */
function pathVariants(prefix: string, rest: string, encodedPrefixes: readonly string[]): Variant[] {
  const plain = `/${prefix}${rest}`;
  const lastSlash = plain.lastIndexOf("/");
  const middle = lastSlash + 1 + Math.floor((plain.length - lastSlash - 1) / 2);
  const insert = (at: number, text: string) => `${plain.slice(0, at)}${text}${plain.slice(at)}`;
  const variants: Variant[] = [{ label: "plain", path: plain }];
  for (const terminator of TERMINATORS) {
    variants.push(
      { label: `${terminator} appended`, path: `${plain}${terminator}` },
      { label: `${terminator} after the prefix`, path: insert(prefix.length + 1, terminator) },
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
  );
  return variants;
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

interface AdminCase {
  method: string;
  /** The route as the admin router registers it, under /__admin. */
  route: string;
  body?: unknown;
  /** `GET /__admin/health` is exempt from the `Host` rule by design (ADR 0009). */
  originOnly?: boolean;
}

// Every route the admin router registers, plus the methods on the two users paths that it does not
// (they must be refused the same way).
const ADMIN_CASES: AdminCase[] = [
  { method: "GET", route: "/health", originOnly: true },
  { method: "POST", route: "/reset" },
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

/** Null when the reply is the guard's 403 or a 404 and holds nothing it must not; else why not. */
function refusalProblem(reply: RecordReply, guard: { error: string }): string | null {
  const leak = leakIn(reply.text);
  if (leak !== undefined) return `${reply.status} with ${leak} in the body`;
  if (reply.status === 404) return null;
  if (reply.status === 403 && Bun.deepEquals(reply.json, guard)) return null;
  return `${reply.status} ${reply.text.slice(0, 200)}`;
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
      const shapes = [
        {
          name: "foreign Origin",
          headers: { ...headers, Origin: FOREIGN_ORIGIN },
          host: undefined,
          guard: { error: "forbidden_origin" },
        },
        ...(adminCase.originOnly
          ? []
          : [
              {
                name: "foreign Host",
                headers,
                host: FOREIGN_HOST,
                guard: { error: "forbidden_host" },
              },
            ]),
      ];
      const variants = pathVariants("__admin", concretePath(adminCase.route), [
        "%5F%5Fadmin",
        "%5f%5fadmin",
        "__%61dmin",
      ]);
      const problems: string[] = [];
      let sent = 0;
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
          sent++;
          const problem = refusalProblem(reply, shape.guard);
          if (problem !== null) {
            problems.push(`${variant.path} (${variant.label}, ${shape.name}): ${problem}`);
          }
        }
      }
      expect(problems).toEqual([]);
      expect(sent).toBe(variants.length * shapes.length);
      expect(await snapshot()).toEqual(baseline);
    });
  }

  test("the plain path is the guard's 403 for both shapes, not a 404", async () => {
    // A 404 is accepted for the variants that route nowhere; the plain path must meet the guard.
    const path = "/__admin/users";
    const host = await rawRequest(server, "GET", path, {}, FOREIGN_HOST);
    const origin = await rawRequest(server, "GET", path, { Origin: FOREIGN_ORIGIN });
    expect([host.status, host.json]).toEqual([403, { error: "forbidden_host" }]);
    expect([origin.status, origin.json]).toEqual([403, { error: "forbidden_origin" }]);
  });
});

describe("the record middleware runs for every variant of a record path", () => {
  // With no `Accept` header the record read is ORCID's 406 (tests/record-accept.test.ts). A variant
  // that does not route to the read is a 404; none may be a 200. Every reply from a path that
  // decodes to one under /v3.0/ carries the headers the record middleware sets, which shows that it
  // ran.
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
      if (decodeURI(variant.path).startsWith("/v3.0/")) {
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
