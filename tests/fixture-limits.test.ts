// Fixture validation is bounded (ADR 0016): a user or client of more than MAX_RECORD_VALUES JSON
// values gets one issue before Zod parses it, and a validation reports at most MAX_ISSUES issues,
// then one root issue saying it stopped. Before the limits, a body under the 8 MiB request cap made
// Zod collect one issue per element: about 450 MB of memory for 1 MB, and a 500 from 2 MB up.
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  setDefaultTimeout,
  test,
} from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createMockApp } from "../src/bootstrap";
import { countJsonValues, FixtureError, parseUsersFile, zodIssues } from "../src/fixtures/load";
import {
  crossRecordIssues,
  crossUserIssues,
  deprecationIssues,
  MAX_ISSUES,
  MAX_RECORD_VALUES,
  UsersFile,
} from "../src/fixtures/schema";
import { mintOrcidId } from "../src/orcid-id";
import { MAX_REQUEST_BODY_BYTES } from "../src/server";
import { spawnCli, startTestServer, type TestServer } from "./harness";

// The cases build bodies of several megabytes; each one still has to answer within five seconds.
setDefaultTimeout(60_000);
const FIVE_SECONDS = 5_000;
const STOP = `Validation stopped after ${MAX_ISSUES} issues`;

interface Issue {
  path: string;
  message: string;
}
interface Problem {
  error: string;
  issues?: Issue[];
}

let server: TestServer;
beforeAll(async () => {
  server = await startTestServer();
}, 10_000);
beforeEach(() => server.reset());
afterAll(() => server.stop());

const dirs: string[] = [];
afterEach(async () => {
  for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true });
});

/** `n` zeros separated by commas: the elements of a JSON array of `n` numbers. */
function zeros(n: number): string {
  return `${"0,".repeat(n - 1)}0`;
}

const NAME = '"name":{"given_names":"Big","visibility":"public"}';

/** Sends `text` as a JSON body and times the answer. */
async function send(
  method: string,
  path: string,
  text: string,
): Promise<{ status: number; body: Problem; ms: number }> {
  expect(text.length).toBeLessThan(MAX_REQUEST_BODY_BYTES);
  const started = performance.now();
  const response = await fetch(`${server.baseUrl}/__admin${path}`, {
    method,
    headers: { "content-type": "application/json" },
    body: text,
  });
  const body = (await response.json()) as Problem;
  return { status: response.status, body, ms: performance.now() - started };
}

/** A 400 with exactly one issue, at the root, that names the value limit. */
function expectOneSizeIssue(answer: { status: number; body: Problem }): void {
  expect(answer.status).toBe(400);
  expect(answer.body.error).toBe("invalid_fixture");
  expect(answer.body.issues).toHaveLength(1);
  expect(answer.body.issues?.[0]?.path).toBe("");
  expect(answer.body.issues?.[0]?.message).toContain("5,000");
}

async function health(): Promise<{ status: number; users: number }> {
  const response = await server.admin<{ users: number }>("GET", "/health");
  return { status: response.status, users: response.body.users };
}

const keyword = (content: string) => ({ content, visibility: "public" });

/**
 * A valid user of exactly MAX_RECORD_VALUES values: the root, `name` and its two strings, the
 * `keywords` array, and keywords of three values each (the object and its two strings).
 */
function userOfLimitSize(): Record<string, unknown> {
  const count = (MAX_RECORD_VALUES - 5) / 3;
  return {
    name: { given_names: "Exact", visibility: "public" },
    keywords: Array.from({ length: count }, (_, k) => keyword(`k${k}`)),
  };
}

describe("the value limit on an admin body", () => {
  test("the limits are 5,000 values and 100 issues", () => {
    expect(MAX_RECORD_VALUES).toBe(5000);
    expect(MAX_ISSUES).toBe(100);
  });

  for (const count of [4_000_000, 500_000]) {
    test(`POST /__admin/users with ${count} numbers in keywords is one issue, and the server carries on`, async () => {
      const before = await health();
      const answer = await send("POST", "/users", `{${NAME},"keywords":[${zeros(count)}]}`);
      expectOneSizeIssue(answer);
      expect(answer.ms).toBeLessThan(FIVE_SECONDS);
      expect(await health()).toEqual({ status: 200, users: before.users });
    });
  }

  test("PUT /__admin/users/{iD} with an oversized body is one issue", async () => {
    const answer = await send(
      "PUT",
      "/users/0000-0002-1825-0097",
      `{${NAME},"keywords":[${zeros(10_000)}]}`,
    );
    expectOneSizeIssue(answer);
  });

  test("PUT /__admin/clients/{client_id} with 4,000,000 numbers in redirect_uris is one issue", async () => {
    const answer = await send(
      "PUT",
      "/clients/APP-BIG",
      `{"client_secret":"s","redirect_uris":[${zeros(4_000_000)}]}`,
    );
    expectOneSizeIssue(answer);
    expect(answer.ms).toBeLessThan(FIVE_SECONDS);
    expect((await server.admin("GET", "/clients/APP-BIG")).status).toBe(404);
  });

  test("a user of exactly 5,000 values is created, and one more value is refused", async () => {
    const user = userOfLimitSize();
    expect(countJsonValues(user)).toBe(MAX_RECORD_VALUES);
    const over = await server.admin<Problem>("POST", "/users", { ...user, locked: false });
    expectOneSizeIssue(over);
    const created = await server.admin<{ keywords: unknown[] }>("POST", "/users", user);
    expect(created.status).toBe(201);
    expect(created.body.keywords).toHaveLength((MAX_RECORD_VALUES - 5) / 3);
  });

  test("a client body is counted as sent, before the path's client_id is added", async () => {
    // The root, the secret, the array, and 4,997 URIs: 5,000 values without a client_id.
    const client = {
      client_secret: "s",
      redirect_uris: Array.from({ length: 4_997 }, (_, k) => `http://localhost/cb/${k}`),
    };
    expect(countJsonValues(client)).toBe(MAX_RECORD_VALUES);
    const over = await server.admin<Problem>("PUT", "/clients/APP-EXACT", {
      ...client,
      member: false,
    });
    expectOneSizeIssue(over);
    const created = await server.admin<{ client_id: string }>("PUT", "/clients/APP-EXACT", client);
    expect(created.status).toBe(201);
    expect(created.body.client_id).toBe("APP-EXACT");
  });

  test("keywords of 1,000,000 nested arrays is a 400, never a 500", async () => {
    const depth = 1_000_000;
    const answer = await send(
      "POST",
      "/users",
      `{${NAME},"keywords":${"[".repeat(depth)}${"]".repeat(depth)}}`,
    );
    expect(answer.status).toBe(400);
    expect(["invalid_request", "invalid_fixture"]).toContain(answer.body.error);
    expect((await health()).status).toBe(200);
  });

  test("a body that is not an object is reported by its type, even 1,000,000 arrays deep", async () => {
    const depth = 1_000_000;
    const answer = await send("POST", "/users", `${"[".repeat(depth)}${"]".repeat(depth)}`);
    expect(answer.status).toBe(400);
    expect(answer.body.error).toBe("invalid_fixture");
    expect(answer.body.issues).toEqual([
      { path: "", message: expect.stringContaining("expected object") },
    ]);
  });
});

describe("the issue limit on an admin body", () => {
  test("4,990 empty peer reviews, under the value limit, report 100 issues and the stop", async () => {
    const body = `{${NAME},"peer_reviews":[${Array(4_990).fill("{}").join(",")}]}`;
    expect(countJsonValues(JSON.parse(body))).toBeLessThanOrEqual(MAX_RECORD_VALUES);
    const answer = await send("POST", "/users", body);
    expect(answer.status).toBe(400);
    expect(answer.body.error).toBe("invalid_fixture");
    const issues = answer.body.issues ?? [];
    expect(issues).toHaveLength(MAX_ISSUES + 1);
    expect(issues[0]?.path).toBe("peer_reviews[0].reviewer_role");
    expect(issues[MAX_ISSUES]?.path).toBe("");
    expect(issues[MAX_ISSUES]?.message.startsWith(STOP)).toBe(true);
    expect(answer.ms).toBeLessThan(FIVE_SECONDS);
  });

  test("99 duplicate put-codes are reported in full, without the stop", async () => {
    // The first keyword takes put-code 2000, and each of the 99 after it repeats it.
    const keywords = Array.from({ length: 100 }, (_, k) => ({
      put_code: 2000,
      ...keyword(`${k}`),
    }));
    const answer = await server.admin<Problem>("POST", "/users", {
      name: { given_names: "Dup", visibility: "public" },
      keywords,
    });
    expect(answer.status).toBe(400);
    expect(answer.body.issues).toHaveLength(99);
    expect(answer.body.issues?.at(-1)?.path).toBe("keywords[99].put_code");
  });

  // Exactly 100 issues already ends in the stop: validation stopped collecting there, so it
  // cannot tell whether more would have followed.
  for (const duplicates of [100, 101, 999]) {
    test(`${duplicates} duplicate put-codes report the first 100 and the stop`, async () => {
      const keywords = Array.from({ length: duplicates + 1 }, (_, k) => ({
        put_code: 2000,
        ...keyword(`${k}`),
      }));
      const answer = await server.admin<Problem>("POST", "/users", {
        name: { given_names: "Dup", visibility: "public" },
        keywords,
      });
      expect(answer.status).toBe(400);
      const issues = answer.body.issues ?? [];
      expect(issues).toHaveLength(MAX_ISSUES + 1);
      expect(issues[MAX_ISSUES - 1]?.path).toBe("keywords[100].put_code");
      expect(issues[MAX_ISSUES]).toEqual({
        path: "",
        message:
          "Validation stopped after 100 issues; there may be more, so fix these and validate again",
      });
    });
  }

  test("a client with 4,000 invalid redirect URIs reports 100 issues and the stop", async () => {
    const client = { client_secret: "s", redirect_uris: Array(4_000).fill("not a url") };
    const answer = await server.admin<Problem>("PUT", "/clients/APP-BAD", client);
    expect(answer.status).toBe(400);
    const issues = answer.body.issues ?? [];
    expect(issues).toHaveLength(MAX_ISSUES + 1);
    expect(issues[0]?.path).toBe("redirect_uris[0]");
    expect(issues[MAX_ISSUES]?.message.startsWith(STOP)).toBe(true);
  });
});

describe("a users file, validated directly", () => {
  const person = (given: string, extra: Record<string, unknown> = {}) => ({
    name: { given_names: given, visibility: "public" },
    ...extra,
  });
  const failed = (input: unknown) => {
    const result = parseUsersFile(input, 0);
    if (result.ok) throw new Error("expected the file to be refused");
    return result.issues;
  };

  test("users holding 1,000,000 numbers report 100 issues and the stop", () => {
    const started = performance.now();
    const issues = failed({ clients: [], users: Array(1_000_000).fill(0) });
    expect(performance.now() - started).toBeLessThan(FIVE_SECONDS);
    expect(issues).toHaveLength(MAX_ISSUES + 1);
    expect(issues[0]?.path).toBe("users[0]");
    expect(issues[MAX_ISSUES - 1]?.path).toBe(`users[${MAX_ISSUES - 1}]`);
    expect(issues[MAX_ISSUES]).toMatchObject({ path: "" });
    expect(issues[MAX_ISSUES]?.message.startsWith(STOP)).toBe(true);
  });

  test("the records after the stop are never read, not even by the envelope check", () => {
    // A programmatic caller's array that counts how many of its elements are read.
    let reads = 0;
    const users = new Proxy(Array(1_000_000).fill(0), {
      get(target, key, receiver) {
        if (typeof key === "string" && /^\d+$/.test(key)) reads++;
        return Reflect.get(target, key, receiver);
      },
    });
    expect(failed({ clients: [], users })).toHaveLength(MAX_ISSUES + 1);
    expect(reads).toBeLessThan(10 * MAX_ISSUES);
  });

  test("20,000 valid users who share one email report at most 100 issues and the stop", () => {
    const email = {
      email: "same@example.test",
      primary: true,
      verified: true,
      visibility: "private",
    };
    const users = Array.from({ length: 20_000 }, (_, i) => person(`U${i}`, { emails: [email] }));
    const started = performance.now();
    const issues = failed({ clients: [], users });
    expect(performance.now() - started).toBeLessThan(FIVE_SECONDS);
    expect(issues).toHaveLength(MAX_ISSUES + 1);
    expect(issues[0]?.path).toBe("users[1].emails[0].email");
    expect(issues[MAX_ISSUES]?.message.startsWith(STOP)).toBe(true);
  });

  test("one user over the value limit among valid users is exactly one issue, at its path", () => {
    const big = person("Big", { keywords: Array(MAX_RECORD_VALUES).fill(keyword("k")) });
    const issues = failed({ clients: [], users: [person("A"), person("B"), big, person("C")] });
    expect(issues).toHaveLength(1);
    expect(issues[0]?.path).toBe("users[2]");
    expect(issues[0]?.message).toContain("5,000");
  });

  test("a client over the value limit is one issue at its path, and users are still checked", () => {
    const client = { client_id: "APP-X", client_secret: "s", redirect_uris: Array(6_000).fill(0) };
    const issues = failed({ clients: [client], users: [person("A"), { name: 1 }] });
    expect(issues.map((issue) => issue.path)).toEqual(["clients[0]", "users[1].name"]);
    expect(issues[0]?.message).toContain("client holds at most 5,000");
  });

  test("a cyclic or deeply nested user from a programmatic caller is one issue", () => {
    const cyclic: unknown[] = [];
    cyclic.push(cyclic);
    let deep: unknown[] = [];
    for (let i = 0; i < 1_000_000; i++) deep = [deep];
    for (const keywords of [cyclic, deep]) {
      const issues = failed({ clients: [], users: [person("A", { keywords })] });
      expect(issues).toEqual([{ path: "users[0]", message: expect.stringContaining("5,000") }]);
    }
  });

  test("a record that is not an object is reported by its type, however deep", () => {
    let deep: unknown[] = [];
    for (let i = 0; i < 1_000_000; i++) deep = [deep];
    expect(failed({ clients: [], users: [deep] })).toEqual([
      { path: "users[0]", message: expect.stringContaining("expected object") },
    ]);
  });

  test("the stop issue ends the lines of a FixtureError", async () => {
    const config = { publicBaseUrl: "http://127.0.0.1:1", logLevel: "error" as const };
    const error = await createMockApp({
      users: { clients: [], users: Array(1_000_000).fill(0) },
      config,
      nowMs: 0,
    }).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(FixtureError);
    const lines = (error as FixtureError).message.split("\n");
    expect(lines).toHaveLength(1 + MAX_ISSUES + 1);
    expect(lines.at(-1)).toStartWith(`  (root): ${STOP}`);
  });

  // Below both limits the loader answers exactly what the whole-file schema answers, so the
  // envelope and the cross-record rules behave as they did before the limits.
  test("below both limits, the issues and their order are the whole-file schema's", () => {
    const email = { email: "a@example.test", primary: true, verified: true, visibility: "private" };
    const client = { client_id: "APP-X", client_secret: "s", redirect_uris: ["http://x.test/cb"] };
    const inputs: unknown[] = [
      "not an object",
      { clients: [] },
      { clients: [], users: "x", extra: 1 },
      { clients: [{ client_id: "" }], users: [person("A")], extra: 1 },
      { $schema: 5, clients: [client, client], users: [person("A", { emails: [email] })] },
      // A continuable issue (an empty given name) lets Zod run the cross-record rules too.
      { clients: [], users: [person("A", { emails: [email] }), person("", { emails: [email] })] },
      // A type issue stops them.
      { clients: [], users: [person("A", { emails: [email] }), { name: 1, emails: [email] }] },
      {
        clients: [client, client],
        users: [person("A", { emails: [email] }), person("B", { emails: [email] })],
      },
    ];
    for (const input of inputs) {
      const parsed = UsersFile.safeParse(input);
      expect(parsed.success).toBe(false);
      if (parsed.success) continue;
      expect(failed(input)).toEqual(zodIssues(parsed.error));
    }
  });
});

/** `count` distinct checksum-valid iDs, minted the way the loader mints them. */
function distinctIds(count: number, seed: string): string[] {
  const ids = new Set<string>();
  for (let i = 0; ids.size < count; i++) {
    let attempt = 0;
    let id = mintOrcidId(`${seed}:${i}`, attempt);
    while (ids.has(id)) id = mintOrcidId(`${seed}:${i}`, ++attempt);
    ids.add(id);
  }
  return [...ids];
}

/** Users whose iDs are `ids`, the user at index i deprecated to `ids[to(i)]` when that is defined. */
function deprecatedUsers(ids: string[], to: (i: number) => number | undefined) {
  return ids.map((orcid, i) => {
    const target = to(i);
    return {
      orcid,
      name: { given_names: `D${i}`, visibility: "public" },
      ...(target === undefined ? {} : { deprecated_to: ids[target] }),
    };
  });
}

describe("the rules that compare records stop at 100 issues", () => {
  const email = {
    email: "same@example.test",
    primary: true,
    verified: true,
    visibility: "private",
  };

  test("crossUserIssues on 20,000 users who share one email", () => {
    const users = Array.from({ length: 20_000 }, () => ({ emails: [email] }));
    const issues = crossUserIssues(users);
    expect(issues).toHaveLength(MAX_ISSUES);
    expect(issues.at(-1)?.path).toEqual(["users", MAX_ISSUES, "emails", 0, "email"]);
  });

  test("crossUserIssues with `from` reports only the later users, against every earlier one", () => {
    const users = Array.from({ length: 3 }, () => ({ emails: [email] }));
    expect(crossUserIssues(users, { from: 2 })).toEqual([
      {
        path: ["users", 2, "emails", 0, "email"],
        message: "Duplicate email same@example.test (first used by users[0], case-insensitive)",
      },
    ]);
  });

  test("crossRecordIssues on 150 copies of one client, and on clients then users", () => {
    const client = { client_id: "APP-SAME" };
    expect(crossRecordIssues({ clients: Array(150).fill(client), users: [] })).toHaveLength(
      MAX_ISSUES,
    );
    // 59 duplicate clients leave room for 41 of the 59 duplicate emails.
    const mixed = crossRecordIssues({
      clients: Array(60).fill(client),
      users: Array.from({ length: 60 }, () => ({ emails: [email] })),
    });
    expect(mixed).toHaveLength(MAX_ISSUES);
    expect(mixed[58]?.path).toEqual(["clients", 59, "client_id"]);
    expect(mixed.at(-1)?.path).toEqual(["users", 41, "emails", 0, "email"]);
  });

  test("deprecationIssues on 150 records deprecated to themselves", () => {
    const users = distinctIds(150, "self").map((orcid) => ({ orcid, deprecated_to: orcid }));
    const issues = deprecationIssues(users);
    expect(issues).toHaveLength(MAX_ISSUES);
    expect(issues.at(-1)?.path).toEqual(["users", MAX_ISSUES - 1, "deprecated_to"]);
    expect(deprecationIssues(users, { from: 149 })).toHaveLength(1);
  });

  test("a users file of 75 two-record deprecation cycles reports 100 issues and the stop", () => {
    const users = deprecatedUsers(distinctIds(150, "pairs"), (i) => i ^ 1);
    const result = parseUsersFile({ clients: [], users }, 0);
    expect(result.ok).toBe(false);
    const issues = result.ok ? [] : result.issues;
    expect(issues).toHaveLength(MAX_ISSUES + 1);
    expect(issues[MAX_ISSUES - 1]?.path).toBe(`users[${MAX_ISSUES - 1}].deprecated_to`);
    expect(issues[MAX_ISSUES]?.message.startsWith(STOP)).toBe(true);
  });
});

describe("the deprecation rules are linear", () => {
  test("a valid chain of 50,000 deprecated records loads in under two seconds", () => {
    const ids = distinctIds(50_000, "chain");
    const users = deprecatedUsers(ids, (i) => (i + 1 < ids.length ? i + 1 : undefined));
    const started = performance.now();
    const result = parseUsersFile({ clients: [], users }, 0);
    expect(performance.now() - started).toBeLessThan(2_000);
    expect(result.ok).toBe(true);
  });

  test("a chain of 1,500 that ends in a two-record cycle reports only the cycle", () => {
    const ids = distinctIds(1_500, "tail");
    const last = ids.length - 1;
    const users = deprecatedUsers(ids, (i) => (i < last ? i + 1 : last - 1));
    const result = parseUsersFile({ clients: [], users }, 0);
    expect(result.ok ? [] : result.issues).toEqual([
      {
        path: `users[${last - 1}].deprecated_to`,
        message: `Deprecation cycle: ${ids[last - 1]} -> ${ids[last]} -> ${ids[last - 1]}`,
      },
      {
        path: `users[${last}].deprecated_to`,
        message: `Deprecation cycle: ${ids[last]} -> ${ids[last - 1]} -> ${ids[last]}`,
      },
    ]);
  });

  test("a cycle of 10 records is listed in full, and a longer one by its first 10", () => {
    const issuesOf = (ids: string[]) => {
      const users = deprecatedUsers(ids, (i) => (i + 1) % ids.length);
      const result = parseUsersFile({ clients: [], users }, 0);
      return result.ok ? [] : result.issues;
    };
    const ten = distinctIds(10, "ten");
    expect(issuesOf(ten)[3]?.message).toBe(
      `Deprecation cycle: ${[...ten.slice(3), ...ten.slice(0, 4)].join(" -> ")}`,
    );
    const eleven = distinctIds(11, "eleven");
    expect(issuesOf(eleven)[0]?.message).toBe(
      `Deprecation cycle of 11 records: ${eleven.slice(0, 10).join(" -> ")} -> ...`,
    );
    const huge = issuesOf(distinctIds(50_000, "huge"));
    expect(huge).toHaveLength(MAX_ISSUES + 1);
    expect(Math.max(...huge.map((issue) => issue.message.length))).toBeLessThan(300);
  });
});

describe("a users file at start", () => {
  test("USERS_FILE with a user of 4,000,000 invalid keywords exits non-zero and names the limit", async () => {
    const dir = await mkdtemp(join(tmpdir(), "orcid-mock-limits-"));
    dirs.push(dir);
    const file = join(dir, "users.json");
    await writeFile(file, `{"clients":[],"users":[{${NAME},"keywords":[${zeros(4_000_000)}]}]}`);
    const result = await spawnCli(["serve"], { env: { USERS_FILE: file, PORT: "0" } });
    expect(result.exitCode).not.toBe(0);
    expect(result.stderr).toContain("users[0]");
    expect(result.stderr).toContain("5,000");
    expect(result.stderr).not.toContain("RangeError");
  });
});
