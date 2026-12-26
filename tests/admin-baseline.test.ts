// PUT /__admin/baseline (ADR 0014): a users file, validated by the same loader as USERS_FILE with
// the same bounds (ADR 0016), replaces the baseline and resets to it; a later reset returns to it,
// and a file that fails changes nothing.
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  setDefaultTimeout,
  test,
} from "bun:test";
import { MAX_ISSUES, MAX_PUT_CODE, MAX_RECORD_VALUES } from "../src/fixtures/schema";
import { STARTER_USERS_FILE } from "../src/fixtures/starter";
import { MAX_REQUEST_BODY_BYTES } from "../src/server";
import { spawnServerProcess, startTestServer, type TestServer } from "./harness";
import {
  authorizeAs,
  authorizeUrl,
  CLIENTS,
  clientCredentials,
  exchangeCode,
  REDIRECT_URI,
} from "./helpers/oauth";
import { createAfterPutCode } from "./helpers/put-codes";

// Two cases send bodies of several megabytes; each must still answer within five seconds.
setDefaultTimeout(60_000);
const FIVE_SECONDS = 5_000;
const STARTER_COUNTS = { status: "ok", users: 3, clients: 2 };

interface Problem {
  error: string;
  issues?: Array<{ path: string; message: string }>;
}
interface FixtureUser {
  orcid: string;
  name: { given_names: string };
}

let server: TestServer;
beforeAll(async () => {
  server = await startTestServer();
}, 10_000);
afterAll(() => server.stop());

const UPLOADED = {
  clients: [
    {
      client_id: "APP-BASELINE00001",
      client_secret: "baseline-secret",
      redirect_uris: ["http://localhost:4000/callback"],
    },
  ],
  users: [
    { name: { given_names: "Rowan", visibility: "public" } },
    { orcid: "0000-0002-1825-0097", name: { given_names: "Josiah", visibility: "public" } },
  ],
};

async function upload(body: unknown) {
  return server.admin<Partial<Problem> & { status?: string; users?: number; clients?: number }>(
    "PUT",
    "/baseline",
    body,
  );
}

/** Sends `text` as the body of PUT /__admin/baseline and times the answer. */
async function uploadText(text: string): Promise<{ status: number; body: Problem; ms: number }> {
  expect(text.length).toBeLessThan(MAX_REQUEST_BODY_BYTES);
  const started = performance.now();
  const response = await fetch(`${server.baseUrl}/__admin/baseline`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: text,
  });
  const body = (await response.json()) as Problem;
  return { status: response.status, body, ms: performance.now() - started };
}

async function givenNames(): Promise<string[]> {
  const users = await server.admin<FixtureUser[]>("GET", "/users");
  return users.body.map((user) => user.name.given_names);
}

// An upload survives a reset, so every test starts by uploading the starter back.
beforeEach(async () => {
  expect(await upload(STARTER_USERS_FILE)).toEqual({ status: 200, body: STARTER_COUNTS });
});

/** Reads a record with a bearer token: 200 while the token is live. */
async function readWith(token: string): Promise<number> {
  const response = await fetch(`${server.baseUrl}/v3.0/0000-0002-1825-0097/person`, {
    headers: { accept: "application/json", authorization: `Bearer ${token}` },
  });
  await response.arrayBuffer();
  return response.status;
}

describe("a valid users file", () => {
  test("replaces users and clients, and answers like reset", async () => {
    expect(await upload(UPLOADED)).toEqual({
      status: 200,
      body: { status: "ok", users: 2, clients: 1 },
    });
    expect(await givenNames()).toEqual(["Rowan", "Josiah"]);
    const clients = await server.admin<Array<{ client_id: string }>>("GET", "/clients");
    expect(clients.body.map((client) => client.client_id)).toEqual(["APP-BASELINE00001"]);
    // The loader minted Rowan's iD, as it does at start.
    const users = await server.admin<FixtureUser[]>("GET", "/users");
    expect(users.body[0]?.orcid).toMatch(/^0009-9\d{3}-\d{4}-\d{3}[\dX]$/);
    expect(users.body[1]?.orcid).toBe("0000-0002-1825-0097");
  });

  test("resets live state: created users, the clock offset, and issued tokens go", async () => {
    // Keep the starter's clients, so that only the reset can end a token issued to one of them.
    const sameClients = { clients: STARTER_USERS_FILE.clients, users: UPLOADED.users };
    expect((await upload(sameClients)).status).toBe(200);
    const issued = await clientCredentials(server);
    const token = String(issued.json?.access_token);
    expect(await readWith(token)).toBe(200);
    expect(
      (
        await server.admin("POST", "/users", {
          name: { given_names: "Temp", visibility: "public" },
        })
      ).status,
    ).toBe(201);
    expect((await server.admin("POST", "/clock", { advance_seconds: 60 })).status).toBe(200);

    expect((await upload(sameClients)).status).toBe(200);
    expect(await givenNames()).toEqual(["Rowan", "Josiah"]);
    expect((await server.admin("POST", "/clock", { advance_seconds: 0 })).body).toEqual({
      offset_ms: 0,
    });
    expect(await readWith(token)).toBe(401);
    const fresh = await clientCredentials(server);
    expect(await readWith(String(fresh.json?.access_token))).toBe(200);
  });

  test("ends sessions and authorization codes too", async () => {
    const sameClients = { clients: STARTER_USERS_FILE.clients, users: UPLOADED.users };
    expect((await upload(sameClients)).status).toBe(200);
    const josiah = "0000-0002-1825-0097";
    const signedIn = await authorizeAs(server, { orcid: josiah, scope: "openid" });
    const silent = () =>
      fetch(
        authorizeUrl(server.baseUrl, {
          client_id: CLIENTS.public.client_id,
          response_type: "code",
          scope: "openid",
          redirect_uri: REDIRECT_URI,
          prompt: "none",
        }),
        { redirect: "manual", headers: { cookie: signedIn.cookie ?? "" } },
      );
    // Before the upload, the session signs in silently.
    const before = await silent();
    expect(new URL(before.headers.get("location") ?? "").searchParams.get("code")).not.toBeNull();

    expect((await upload(sameClients)).status).toBe(200);
    const after = await silent();
    expect([after.status, after.headers.get("location")]).toEqual([
      302,
      `${REDIRECT_URI}#login_required`,
    ]);
    const exchanged = await exchangeCode(server, { code: signedIn.code });
    expect([exchanged.status, exchanged.json?.error]).toEqual([400, "invalid_grant"]);
  });

  test("a later reset returns to the uploaded baseline, not the starter", async () => {
    expect((await upload(UPLOADED)).status).toBe(200);
    expect(
      (
        await server.admin("POST", "/users", {
          name: { given_names: "Temp", visibility: "public" },
        })
      ).status,
    ).toBe(201);
    expect((await server.admin("DELETE", "/users/0000-0002-1825-0097")).status).toBe(204);
    expect(await givenNames()).toEqual(["Rowan", "Temp"]);
    expect(await server.admin("POST", "/reset")).toEqual({
      status: 200,
      body: { status: "ok", users: 2, clients: 1 },
    });
    expect(await givenNames()).toEqual(["Rowan", "Josiah"]);
  });
});

describe("an invalid users file changes nothing", () => {
  // The uploaded baseline, not the starter, so that a refused upload that fell back to the
  // starter would show.
  const UPLOADED_COUNTS = { status: "ok", users: 2, clients: 1 };
  beforeEach(async () => {
    expect((await upload(UPLOADED)).body).toEqual(UPLOADED_COUNTS);
  });
  test("a fixture error is 400 invalid_fixture with its issues, and live state stays", async () => {
    expect(
      (
        await server.admin("POST", "/users", {
          name: { given_names: "Kept", visibility: "public" },
        })
      ).status,
    ).toBe(201);
    const answer = await upload({
      clients: [],
      users: [{ name: { given_names: "Bad", visibility: "public" }, orcid: "0000-0002-1825-0098" }],
    });
    expect(answer.status).toBe(400);
    expect(answer.body.error).toBe("invalid_fixture");
    expect(answer.body.issues).toEqual([{ path: "users[0].orcid", message: expect.any(String) }]);
    expect(await givenNames()).toEqual(["Rowan", "Josiah", "Kept"]);
    // The baseline is still the one uploaded before.
    expect((await server.admin("POST", "/reset")).body).toEqual(UPLOADED_COUNTS);
  });

  test("a body that is not JSON, or not sent as JSON, is 400 invalid_request", async () => {
    const malformed = await fetch(`${server.baseUrl}/__admin/baseline`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: "{",
    });
    expect([malformed.status, ((await malformed.json()) as Problem).error]).toEqual([
      400,
      "invalid_request",
    ]);
    const asText = await fetch(`${server.baseUrl}/__admin/baseline`, {
      method: "PUT",
      headers: { "content-type": "text/plain" },
      body: JSON.stringify(UPLOADED),
    });
    expect([asText.status, ((await asText.json()) as Problem).error]).toEqual([
      400,
      "invalid_request",
    ]);
    expect((await server.admin("GET", "/health")).body).toEqual(UPLOADED_COUNTS);
  });

  test("a put-code over the largest allowed is an invalid fixture", async () => {
    const keywords = [{ put_code: MAX_PUT_CODE + 1, content: "k", visibility: "public" }];
    const answer = await upload({
      clients: [],
      users: [{ name: { given_names: "Last", visibility: "public" }, keywords }],
    });
    expect([answer.status, answer.body.error]).toEqual([400, "invalid_fixture"]);
    expect(answer.body.issues?.map((issue) => issue.path)).toEqual([
      "users[0].keywords[0].put_code",
    ]);
    expect((await server.admin("GET", "/health")).body).toEqual(UPLOADED_COUNTS);
  });

  test("a file that is not an object, or has an unknown key, is an invalid fixture", async () => {
    for (const body of [[], "users", { clients: [], users: [], extra: true }]) {
      const answer = await upload(body);
      expect([JSON.stringify(body), answer.status, answer.body.error]).toEqual([
        JSON.stringify(body),
        400,
        "invalid_fixture",
      ]);
    }
    expect((await server.admin("GET", "/health")).body).toEqual(UPLOADED_COUNTS);
    expect((await server.admin("POST", "/reset")).body).toEqual(UPLOADED_COUNTS);
  });

  /** `n` zeros separated by commas: the elements of a JSON array of `n` numbers. */
  const zeros = (n: number) => `${"0,".repeat(n - 1)}0`;

  test("users holding 1,000,000 numbers is at most 101 issues, quickly", async () => {
    const answer = await uploadText(`{"clients":[],"users":[${zeros(1_000_000)}]}`);
    expect(answer.status).toBe(400);
    expect(answer.body.error).toBe("invalid_fixture");
    expect(answer.body.issues?.length).toBeLessThanOrEqual(MAX_ISSUES + 1);
    expect(answer.body.issues?.at(-1)?.message).toStartWith(
      `Validation stopped after ${MAX_ISSUES} issues`,
    );
    expect(answer.ms).toBeLessThan(FIVE_SECONDS);
    expect(await server.admin("GET", "/health")).toEqual({ status: 200, body: UPLOADED_COUNTS });
  });

  test(`one user of more than ${MAX_RECORD_VALUES} values is one issue, quickly`, async () => {
    // About 8 MB: 4,000,000 numbers in keywords, still under the 8 MiB cap.
    const answer = await uploadText(
      `{"clients":[],"users":[{"name":{"given_names":"Big","visibility":"public"},"keywords":[${zeros(4_000_000)}]}]}`,
    );
    expect(answer.status).toBe(400);
    expect(answer.body.error).toBe("invalid_fixture");
    expect(answer.body.issues).toEqual([
      { path: "users[0]", message: expect.stringContaining("5,000") },
    ]);
    expect(answer.ms).toBeLessThan(FIVE_SECONDS);
    expect(await server.admin("GET", "/health")).toEqual({ status: 200, body: UPLOADED_COUNTS });
  });
});

describe("creates after a baseline with a very large put-code", () => {
  // A server of its own process and a limit on each request: a server that stops answering fails
  // the test instead of hanging the run.
  test.each([
    ["the largest allowed", MAX_PUT_CODE, 200],
    ["one more", MAX_PUT_CODE + 1, 400],
    ["one below the last safe integer", Number.MAX_SAFE_INTEGER - 1, 400],
  ])(
    "%s: each create gets a put-code of its own, and the server still answers",
    async (_label, largest, status) => {
      const child = await spawnServerProcess(["serve", "--port", "0"]);
      try {
        const { upload: answered, created } = await createAfterPutCode(
          async (method, path, body) => {
            const response = await fetch(`${child.url}${path}`, {
              method,
              headers: { "content-type": "application/json" },
              ...(body === undefined ? {} : { body: JSON.stringify(body) }),
              signal: AbortSignal.timeout(FIVE_SECONDS),
            });
            return { status: response.status, json: await response.json() };
          },
          largest,
        );
        expect(answered).toBe(status);
        if (status === 200) expect(created).toEqual([1, 2, 3].map((n) => largest + n));
      } finally {
        child.kill("SIGKILL");
      }
    },
  );
});
