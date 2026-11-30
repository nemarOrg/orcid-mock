// Writes this directory: the Durable Object storage of the self-hosted Worker after a scripted
// sequence, made by this release's code running in workerd, and expected.json, what the sequence
// stored. Architecture Decision Record (ADR) 0012 promises that 1.2.0 opens what 1.1.0 stored;
// tests/worker-persistence.test.ts opens this storage, and keeps doing so in every later release.
//
// Run it from the repository root, `bun tests/fixtures/do-storage-v1/generate.ts`, only to make the
// fixture of a new release's storage in a new directory, never to refresh this one: later releases
// must open the files that 1.1.0 wrote, unchanged.
//
// The sequence: the first request seeds the starter users; `PUT /__admin/baseline` replaces them
// with BASELINE below; `POST /__admin/users` creates a user; `PUT /__admin/clients/{id}` registers
// a client; the user signs in to that client with `login_as`, which also starts a session; and the
// code is exchanged for an access token and a refresh token. No signing key is made, because the
// scope is `/authenticate`, so no private key is committed.
//
// `storage/` is the `durableObjectsPersist` directory of Miniflare 4.20260730.0, the version the
// repository pins: one SQLite database per object under a directory named for the worker
// (`orcid-mock`, as in wrangler.toml) and the class (`OrcidMockTenant`), the object being
// `idFromName("default")`. The database holds the store's tables (ADR 0012) and workerd's own.
import { Database } from "bun:sqlite";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { STARTER_USERS_FILE } from "../../../src/fixtures/starter";
import { SCHEMA_VERSION } from "../../../src/store/durable-object";
import { bundleWorker, ROOT, readWranglerConfig, startWorker } from "../../helpers/workerd";

const HERE = import.meta.dir;
const STORAGE = join(HERE, "storage");
const PUBLIC_BASE_URL = "https://orcid-mock.example.test";
/** A fixed test value; the storage keeps no admin token, not even its digest. */
const ADMIN_TOKEN = "do-storage-v1-fixture-admin-token-0123456789";
const AUTH = { authorization: `Bearer ${ADMIN_TOKEN}` };

/** The uploaded baseline: one user of its own and the starter's public client. */
const BASELINE = {
  clients: STARTER_USERS_FILE.clients.slice(0, 1),
  users: [
    {
      orcid: "",
      name: { given_names: "Fixture", family_name: "Baseline", visibility: "public" },
      emails: [
        {
          email: "fixture.baseline@example.test",
          primary: true,
          verified: true,
          visibility: "public",
        },
      ],
    },
  ],
};

const CLIENT = {
  client_id: "APP-FIXTUREV1000001",
  client_secret: "do-storage-v1-client-secret",
  name: "do-storage-v1 client",
  redirect_uris: ["http://localhost:3000/callback"],
  member: true,
};

async function main(): Promise<void> {
  const workDir = await mkdtemp(join(tmpdir(), "orcid-mock-do-storage-v1-"));
  await rm(STORAGE, { recursive: true, force: true });
  const worker = await startWorker({
    bundle: await bundleWorker(join(workDir, "out")),
    compatibilityDate: (await readWranglerConfig()).compatibility_date as string,
    bindings: { PUBLIC_BASE_URL, ADMIN_TOKEN },
    persistDir: STORAGE,
  });
  try {
    const call = async (method: string, path: string, body?: unknown): Promise<unknown> => {
      const response = await worker.fetch(path, {
        method,
        headers: body === undefined ? AUTH : { ...AUTH, "content-type": "application/json" },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      const text = await response.text();
      if (response.status >= 300) throw new Error(`${method} ${path}: ${response.status} ${text}`);
      return text === "" ? undefined : JSON.parse(text);
    };

    await call("PUT", "/__admin/baseline", BASELINE);
    const baselineOrcids = ((await call("GET", "/__admin/users")) as Array<{ orcid: string }>).map(
      (user) => user.orcid,
    );
    const created = (await call("POST", "/__admin/users", {
      name: { given_names: "Fixture", family_name: "Created", visibility: "public" },
    })) as { orcid: string };
    await call("PUT", `/__admin/clients/${CLIENT.client_id}`, CLIENT);

    const query = new URLSearchParams({
      client_id: CLIENT.client_id,
      response_type: "code",
      scope: "/authenticate",
      redirect_uri: CLIENT.redirect_uris[0] as string,
      login_as: created.orcid,
    });
    const signIn = await worker.fetch(`/oauth/authorize?${query}`, { redirect: "manual" });
    const code = new URL(signIn.headers.get("location") ?? "").searchParams.get("code");
    if (signIn.status !== 302 || code === null) throw new Error(`sign-in: ${signIn.status}`);
    const exchanged = await worker.fetch("/oauth/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        redirect_uri: CLIENT.redirect_uris[0] as string,
        client_id: CLIENT.client_id,
        client_secret: CLIENT.client_secret,
      }).toString(),
    });
    if (exchanged.status !== 200) throw new Error(`token: ${exchanged.status}`);
    const token = (await exchanged.json()) as {
      access_token: string;
      refresh_token: string;
      orcid: string;
      scope: string;
    };

    const expected = {
      // The release that ships this code is 1.1.0; the store's own version is what a reader checks.
      store_schema_version: SCHEMA_VERSION,
      written_on: new Date().toISOString().slice(0, 10),
      worker_name: "orcid-mock",
      class_name: "OrcidMockTenant",
      object_name: "default",
      public_base_url: PUBLIC_BASE_URL,
      baseline: BASELINE,
      baseline_orcids: baselineOrcids,
      created_user: created.orcid,
      client: {
        client_id: CLIENT.client_id,
        client_secret: CLIENT.client_secret,
        redirect_uris: CLIENT.redirect_uris,
      },
      token: {
        access_token: token.access_token,
        refresh_token: token.refresh_token,
        orcid: token.orcid,
        scope: token.scope,
      },
    };
    const expectedPath = join(HERE, "expected.json");
    await Bun.write(expectedPath, `${JSON.stringify(expected, null, 2)}\n`);
    // In the repository's own JSON style, so `bun run lint` passes on the file as written.
    const format = Bun.spawnSync(
      [process.execPath, "x", "biome", "format", "--write", expectedPath],
      {
        cwd: ROOT,
      },
    );
    if (format.exitCode !== 0) throw new Error(`biome format: ${format.stderr.toString()}`);
  } finally {
    await worker.stop();
    await rm(workDir, { recursive: true, force: true });
  }
  await checkpoint();
  const files = await readdir(STORAGE, { recursive: true });
  console.log(files.map((file) => relative(ROOT, join(STORAGE, file))).join("\n"));
}

/**
 * workerd leaves each database in write-ahead-log mode with its log beside it. Each log is folded
 * into its database and removed, so every database is one self-contained file, and the store's
 * schema version is read back from the object's database.
 */
async function checkpoint(): Promise<void> {
  const databases = (await readdir(STORAGE, { recursive: true })).filter((file) =>
    file.endsWith(".sqlite"),
  );
  let storeVersions = 0;
  for (const file of databases) {
    const db = new Database(join(STORAGE, file));
    try {
      db.run("PRAGMA wal_checkpoint(TRUNCATE)");
      const meta = db
        .query("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'meta'")
        .get();
      if (meta !== null) {
        const row = db.query("SELECT value FROM meta WHERE key = 'schema_version'").get() as {
          value: string;
        } | null;
        if (row?.value !== String(SCHEMA_VERSION)) {
          throw new Error(`${file}: schema_version ${row?.value}, expected ${SCHEMA_VERSION}`);
        }
        storeVersions++;
      }
    } finally {
      db.close();
    }
    for (const suffix of ["-wal", "-shm"]) {
      await rm(join(STORAGE, `${file}${suffix}`), { force: true });
    }
  }
  if (storeVersions !== 1) throw new Error(`expected one store database, found ${storeVersions}`);
}

await main();
