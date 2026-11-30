// The self-hosted Worker keeps its state in its Durable Object's SQLite storage, so state outlives
// the workerd process (ADR 0012). Miniflare persists that storage in a directory: one instance
// writes through the admin and OAuth routes, is disposed of, and a new instance on the same
// directory, a cold start like the first request after a deploy, finds everything again.
// The second part opens tests/fixtures/do-storage-v1/, storage that this release's code wrote
// (generate.ts there), which every later release must still open.
import { Database } from "bun:sqlite";
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { cp, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { STARTER_USERS_FILE } from "../src/fixtures/starter";
import { SCHEMA_VERSION } from "../src/store/durable-object";
import { CLIENTS, REDIRECT_URI } from "./helpers/oauth";
import {
  bundleWorker,
  loggedLines,
  type RunningWorker,
  readWranglerConfig,
  startWorker,
  type WorkerRequestInit,
} from "./helpers/workerd";

setDefaultTimeout(60_000);

const PUBLIC_BASE_URL = "https://orcid-mock.example.test";
/** A test value, 40 visible ASCII characters; never a real secret. */
const ADMIN_TOKEN = "worker-test-admin-token-0123456789abcdef";
const AUTH = { authorization: `Bearer ${ADMIN_TOKEN}` };
const FIXTURE = join(import.meta.dir, "fixtures", "do-storage-v1");

/** A baseline unlike the starter: one user of its own and the starter's clients. */
const BASELINE = {
  clients: STARTER_USERS_FILE.clients,
  users: [{ orcid: "", name: { given_names: "Baseline", visibility: "public" } }],
};

let workDir: string;
let bundle: string;
let compatibilityDate: string;

beforeAll(async () => {
  workDir = await mkdtemp(join(tmpdir(), "orcid-mock-worker-persist-"));
  compatibilityDate = (await readWranglerConfig()).compatibility_date as string;
  bundle = await bundleWorker(join(workDir, "out"));
});

afterAll(async () => {
  await rm(workDir, { recursive: true, force: true });
});

/** Starts the Worker with its objects' storage in `persistDir`, kept after it stops. */
const startOn = (persistDir: string, opts: { quiet?: boolean } = {}) =>
  startWorker({
    bundle,
    compatibilityDate,
    bindings: { PUBLIC_BASE_URL, ADMIN_TOKEN },
    persistDir,
    quiet: opts.quiet ?? false,
  });

/** The object's own SQLite database in a persist directory, beside Miniflare's metadata one. */
async function objectDatabase(persistDir: string): Promise<string> {
  const files = (await readdir(persistDir, { recursive: true })).filter(
    (file) => file.endsWith(".sqlite") && !file.endsWith("metadata.sqlite"),
  );
  expect(files).toHaveLength(1);
  return join(persistDir, files[0] as string);
}

/** A request with the admin token, answered with its status and parsed JSON body. */
async function admin(
  worker: RunningWorker,
  method: string,
  path: string,
  body?: unknown,
): Promise<{ status: number; json: unknown }> {
  const init: WorkerRequestInit =
    body === undefined
      ? { method, headers: AUTH }
      : {
          method,
          headers: { ...AUTH, "content-type": "application/json" },
          body: JSON.stringify(body),
        };
  const response = await worker.fetch(path, init);
  const text = await response.text();
  return { status: response.status, json: text === "" ? undefined : JSON.parse(text) };
}

const orcidsOf = (users: unknown) => (users as Array<{ orcid: string }>).map((user) => user.orcid);

async function userinfo(worker: RunningWorker, accessToken: string) {
  return worker.fetch("/oauth/userinfo", { headers: { authorization: `Bearer ${accessToken}` } });
}

describe("the Worker's storage outlives the workerd process", () => {
  test("a baseline, a created user, a token, and the signing key survive a restart", async () => {
    const persistDir = join(workDir, "restart");

    const first = await startOn(persistDir);
    let baselineIds: string[];
    let created: string;
    let accessToken: string;
    let kid: string;
    try {
      const uploaded = await admin(first, "PUT", "/__admin/baseline", BASELINE);
      expect(uploaded).toEqual({ status: 200, json: { status: "ok", users: 1, clients: 2 } });
      baselineIds = orcidsOf((await admin(first, "GET", "/__admin/users")).json);
      expect(baselineIds).toHaveLength(1);

      const user = await admin(first, "POST", "/__admin/users", {
        name: { given_names: "Persisted", visibility: "public" },
      });
      expect(user.status).toBe(201);
      created = (user.json as { orcid: string }).orcid;

      const query = new URLSearchParams({
        client_id: CLIENTS.public.client_id,
        response_type: "code",
        scope: "openid",
        redirect_uri: REDIRECT_URI,
        login_as: created,
      });
      const signIn = await first.fetch(`/oauth/authorize?${query}`, { redirect: "manual" });
      expect(signIn.status).toBe(302);
      const code = new URL(signIn.headers.get("location") ?? "").searchParams.get("code") ?? "";
      const exchanged = await first.fetch("/oauth/token", {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          grant_type: "authorization_code",
          code,
          redirect_uri: REDIRECT_URI,
          client_id: CLIENTS.public.client_id,
          client_secret: CLIENTS.public.client_secret,
        }).toString(),
      });
      expect(exchanged.status).toBe(200);
      accessToken = ((await exchanged.json()) as { access_token: string }).access_token;
      expect((await userinfo(first, accessToken)).status).toBe(200);
      const jwks = (await (await first.fetch("/oauth/jwks")).json()) as {
        keys: Array<{ kid: string }>;
      };
      kid = jwks.keys[0]?.kid ?? "";
      expect(kid).not.toBe("");
    } finally {
      await first.stop();
    }

    const second = await startOn(persistDir);
    try {
      // The starter is seeded only into empty storage, so the uploaded baseline is still there.
      expect((await admin(second, "GET", `/__admin/users/${created}`)).status).toBe(200);
      expect(orcidsOf((await admin(second, "GET", "/__admin/users")).json)).toEqual([
        ...baselineIds,
        created,
      ]);
      const info = await userinfo(second, accessToken);
      expect(info.status).toBe(200);
      expect(((await info.json()) as { sub: string }).sub).toBe(created);
      const jwks = (await (await second.fetch("/oauth/jwks")).json()) as {
        keys: Array<{ kid: string }>;
      };
      expect(jwks.keys.map((key) => key.kid)).toEqual([kid]);

      // Reset returns to the uploaded baseline, not to the starter users.
      const reset = await admin(second, "POST", "/__admin/reset");
      expect(reset).toEqual({ status: 200, json: { status: "ok", users: 1, clients: 2 } });
      expect(orcidsOf((await admin(second, "GET", "/__admin/users")).json)).toEqual(baselineIds);
      // Reset clears tokens, and userinfo refuses an unknown token with 403, as ORCID does.
      expect((await userinfo(second, accessToken)).status).toBe(403);
    } finally {
      await second.stop();
    }
  });
});

/** What tests/fixtures/do-storage-v1/generate.ts wrote down about the storage it made. */
interface FixtureFacts {
  baseline: {
    users: Array<{ name: unknown; emails: Array<{ email: string; visibility: string }> }>;
    clients: Array<{ client_id: string }>;
  };
  baseline_orcids: string[];
  created_user: string;
  client: { client_id: string; client_secret: string; redirect_uris: string[] };
  token: { access_token: string; refresh_token: string; orcid: string; scope: string };
}

describe("storage this release cannot open", () => {
  test("storage a later release migrated answers a JSON 500 that says so, logged once", async () => {
    const persistDir = join(workDir, "downgrade");
    const first = await startOn(persistDir);
    try {
      expect((await first.fetch("/__admin/health")).status).toBe(200);
    } finally {
      await first.stop();
    }
    // What a later release would leave behind: a schema version this code does not know.
    const db = new Database(await objectDatabase(persistDir));
    try {
      db.query("UPDATE meta SET value = ? WHERE key = 'schema_version'").run(
        String(SCHEMA_VERSION + 1),
      );
    } finally {
      db.close();
    }

    const second = await startOn(persistDir, { quiet: true });
    try {
      // Not the runtime's error page: JSON that names the problem, on every request, because a
      // failed build is not kept and the next request builds, and fails, again.
      for (const path of ["/__admin/health", "/.well-known/openid-configuration"]) {
        const response = await second.fetch(path);
        expect(response.status).toBe(500);
        expect(response.headers.get("content-type")).toBe("application/json");
        const body = (await response.json()) as { error: string; message: string };
        expect(body.error).toBe("misconfigured");
        expect(body.message).toContain(
          `schema version ${SCHEMA_VERSION + 1}, newer than version ${SCHEMA_VERSION}`,
        );
      }
      const lines = await loggedLines(second, (line) => line.includes('"event":"misconfigured"'));
      expect(lines).toHaveLength(1);
    } finally {
      await second.stop();
    }
  });
});

describe("storage persisted by orcid-mock 1.1.0 (tests/fixtures/do-storage-v1)", () => {
  let facts: FixtureFacts;
  let worker: RunningWorker;

  beforeAll(async () => {
    facts = (await Bun.file(join(FIXTURE, "expected.json")).json()) as FixtureFacts;
    // A copy, because opening the storage writes to it; the committed files never change.
    const persistDir = join(workDir, "do-storage-v1");
    await cp(join(FIXTURE, "storage"), persistDir, { recursive: true });
    worker = await startOn(persistDir);
  });
  afterAll(async () => {
    await worker?.stop();
  });

  test("opens with its users, its client, and its token", async () => {
    expect(orcidsOf((await admin(worker, "GET", "/__admin/users")).json)).toEqual([
      ...facts.baseline_orcids,
      facts.created_user,
    ]);
    // The baseline user reads back as it was uploaded, with its minted iD.
    const [uploaded] = facts.baseline.users;
    const user = await admin(worker, "GET", `/__admin/users/${facts.baseline_orcids[0]}`);
    expect(user.status).toBe(200);
    expect(user.json).toMatchObject({
      orcid: facts.baseline_orcids[0],
      name: uploaded?.name,
      emails: uploaded?.emails,
    });

    // The stored access token is still a token: a record read with it is the public view, where
    // an unknown bearer is a 401. Read before the refresh below revokes it.
    const read = (token: string) =>
      worker.fetch(`/v3.0/${facts.baseline_orcids[0]}/email`, {
        headers: { accept: "application/json", authorization: `Bearer ${token}` },
      });
    const withToken = await read(facts.token.access_token);
    expect(withToken.status).toBe(200);
    const emails = (await withToken.json()) as { email: Array<{ email: string }> };
    expect(emails.email.map((item) => item.email)).toEqual(
      (uploaded?.emails ?? []).filter((item) => item.visibility === "public").map((i) => i.email),
    );
    expect((await read("00000000-0000-4000-8000-000000000000")).status).toBe(401);
    const client = await admin(worker, "GET", `/__admin/clients/${facts.client.client_id}`);
    expect(client.status).toBe(200);
    expect(client.json).toMatchObject(facts.client);

    // The stored refresh token rotates: the token row and its refresh index read back.
    const refreshed = await worker.fetch("/oauth/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "refresh_token",
        refresh_token: facts.token.refresh_token,
        client_id: facts.client.client_id,
        client_secret: facts.client.client_secret,
      }).toString(),
    });
    expect(refreshed.status).toBe(200);
    expect(await refreshed.json()).toMatchObject({
      orcid: facts.token.orcid,
      scope: facts.token.scope,
    });
  });

  test("resets to its uploaded baseline", async () => {
    const reset = await admin(worker, "POST", "/__admin/reset");
    expect(reset).toEqual({
      status: 200,
      json: {
        status: "ok",
        users: facts.baseline.users.length,
        clients: facts.baseline.clients.length,
      },
    });
    expect(orcidsOf((await admin(worker, "GET", "/__admin/users")).json)).toEqual(
      facts.baseline_orcids,
    );
  });
});
