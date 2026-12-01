// Writes this directory: Durable Object storage of the self-hosted Worker (path 3) written by the
// `v1.1.0` tag's own code after an `openid` sign-in, so that it holds a signing-key row, and
// expected.json, what the sequence stored. tests/fixtures/do-storage-v1/ has no key, because its
// scope was `/authenticate`; this fixture covers the key row once (the lead's ruling lead-b4-2).
// Architecture Decision Record (ADR) 0012 promises that 1.2.0 opens what 1.1.0 stored, and
// tests/worker-storage-v1-key.test.ts opens this storage, in this release and every later one.
//
// The key that the tag's code generated is then replaced, in place, by the RSA example key of
// Request for Comments (RFC) 7515, Appendix A.2 (rfc7515-key.ts), keeping the row's `kid`,
// `created_ms`, and structure, so no generated private key is committed; the database is vacuumed
// and its write-ahead log folded in, so the replaced key survives in no free page, which this script
// checks before it finishes.
//
// Run it from the repository root with a worktree of the tag, only to make a fixture in a new
// directory, never to refresh this one:
//   git worktree add --detach <dir> v1.1.0 && (cd <dir> && bun install --frozen-lockfile)
//   bun tests/fixtures/do-storage-v1-key/generate.ts <dir>
// The tag's src/worker.ts is bundled with the tag's wrangler.toml and its pinned Wrangler, and run
// in this repository's pinned Miniflare 4.20260730.0, the version the tag pins too.
import { Database } from "bun:sqlite";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import { SCHEMA_VERSION } from "../../../src/store/durable-object";
import { bundleWorker, ROOT, readWranglerConfig, startWorker } from "../../helpers/workerd";
import { RFC7515_A2_KEY } from "./rfc7515-key";

const HERE = import.meta.dir;
const STORAGE = join(HERE, "storage");
const TAG = "v1.1.0";
const PUBLIC_BASE_URL = "https://orcid-mock.example.test";
/** A fixed test value; the storage keeps no admin token, not even its digest. */
const ADMIN_TOKEN = "do-storage-v1-key-fixture-admin-token-0123456789";
const AUTH = { authorization: `Bearer ${ADMIN_TOKEN}` };
/** The starter fixture's public client and its first registered redirect URI. */
const CLIENT = {
  client_id: "APP-ORCIDMOCK000001",
  client_secret: "orcid-mock-secret",
  redirect_uri: "http://localhost:3000/callback",
};

function git(root: string, ...args: string[]): string {
  const run = Bun.spawnSync(["git", "-C", root, ...args]);
  if (run.exitCode !== 0) throw new Error(`git ${args.join(" ")}: ${run.stderr.toString()}`);
  return run.stdout.toString().trim();
}

async function main(): Promise<void> {
  const tagRoot = process.argv[2];
  if (tagRoot === undefined) throw new Error("usage: generate.ts <worktree of v1.1.0>");
  const root = resolve(tagRoot);
  if (git(root, "describe", "--tags", "--exact-match", "HEAD") !== TAG) {
    throw new Error(`${root} is not at ${TAG}`);
  }
  const tagCommit = git(root, "rev-parse", "HEAD");

  const workDir = await mkdtemp(join(tmpdir(), "orcid-mock-do-storage-v1-key-"));
  await rm(STORAGE, { recursive: true, force: true });
  const config = await readWranglerConfig("wrangler.toml", root);
  const worker = await startWorker({
    bundle: await bundleWorker(join(workDir, "out"), { root }),
    compatibilityDate: config.compatibility_date as string,
    bindings: { PUBLIC_BASE_URL, ADMIN_TOKEN },
    persistDir: STORAGE,
  });
  let generated: { kid: string; d: string; p: string; q: string };
  let user: string;
  try {
    const users = (await (
      await worker.fetch("/__admin/users", { headers: AUTH })
    ).json()) as Array<{
      orcid: string;
    }>;
    user = users[0]?.orcid as string;
    const query = new URLSearchParams({
      client_id: CLIENT.client_id,
      response_type: "code",
      scope: "openid",
      redirect_uri: CLIENT.redirect_uri,
      login_as: user,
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
        redirect_uri: CLIENT.redirect_uri,
        client_id: CLIENT.client_id,
        client_secret: CLIENT.client_secret,
      }).toString(),
    });
    const token = (await exchanged.json()) as { id_token?: string };
    if (exchanged.status !== 200 || token.id_token === undefined) {
      throw new Error(`token: ${exchanged.status}, no ID token`);
    }
  } finally {
    await worker.stop();
    await rm(workDir, { recursive: true, force: true });
  }

  const database = await objectDatabase();
  const db = new Database(database);
  try {
    db.run("PRAGMA wal_checkpoint(TRUNCATE)");
    const row = db.query("SELECT value FROM meta WHERE key = 'signing_key'").get() as {
      value: string;
    } | null;
    if (row === null) throw new Error("the sign-in stored no signing key");
    const stored = JSON.parse(row.value) as {
      kid: string;
      private_jwk: Record<string, unknown>;
      public_jwk: Record<string, unknown>;
      created_ms: number;
    };
    generated = {
      kid: stored.kid,
      d: String(stored.private_jwk.d),
      p: String(stored.private_jwk.p),
      q: String(stored.private_jwk.q),
    };
    // The same objects, key order and all, with only the key material replaced.
    const replaced = {
      ...stored,
      private_jwk: Object.fromEntries(
        Object.entries(stored.private_jwk).map(([name, value]) => [
          name,
          name in RFC7515_A2_KEY ? RFC7515_A2_KEY[name as keyof typeof RFC7515_A2_KEY] : value,
        ]),
      ),
      public_jwk: Object.fromEntries(
        Object.entries(stored.public_jwk).map(([name, value]) => [
          name,
          name === "n" || name === "e" ? RFC7515_A2_KEY[name] : value,
        ]),
      ),
    };
    db.run("PRAGMA secure_delete = ON");
    db.query("UPDATE meta SET value = ? WHERE key = 'signing_key'").run(JSON.stringify(replaced));
    db.run("VACUUM");
    db.run("PRAGMA wal_checkpoint(TRUNCATE)");
    const version = db.query("SELECT value FROM meta WHERE key = 'schema_version'").get() as {
      value: string;
    };
    if (version.value !== String(SCHEMA_VERSION)) {
      throw new Error(`schema_version ${version.value}, expected ${SCHEMA_VERSION}`);
    }
  } finally {
    db.close();
  }
  await checkpointAll();

  // Nothing of the generated private key is left in any file of the storage.
  for (const file of await readdir(STORAGE, { recursive: true })) {
    if (!file.endsWith(".sqlite")) continue;
    const text = (await readFile(join(STORAGE, file))).toString("latin1");
    for (const secret of [generated.d, generated.p, generated.q]) {
      if (text.includes(secret.slice(0, 40)))
        throw new Error(`${file} still holds the generated key`);
    }
  }

  const expected = {
    written_on: new Date().toISOString().slice(0, 10),
    written_by: { tag: TAG, commit: tagCommit },
    store_schema_version: SCHEMA_VERSION,
    worker_name: "orcid-mock",
    class_name: "OrcidMockTenant",
    object_name: "default",
    public_base_url: PUBLIC_BASE_URL,
    signed_in: { orcid: user, client_id: CLIENT.client_id, scope: "openid" },
    signing_key: { kid: generated.kid, material: "RFC 7515, Appendix A.2" },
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
  const files = await readdir(STORAGE, { recursive: true });
  console.log(files.map((file) => relative(ROOT, join(STORAGE, file))).join("\n"));
}

/** The object's own database, beside Miniflare's metadata one. */
async function objectDatabase(): Promise<string> {
  const files = (await readdir(STORAGE, { recursive: true })).filter(
    (file) => file.endsWith(".sqlite") && !file.endsWith("metadata.sqlite"),
  );
  if (files.length !== 1) throw new Error(`expected one object database, found ${files.length}`);
  return join(STORAGE, files[0] as string);
}

/**
 * workerd leaves each database in write-ahead-log mode with its log beside it. Each log is folded
 * into its database and removed, so every database is one self-contained file.
 */
async function checkpointAll(): Promise<void> {
  for (const file of await readdir(STORAGE, { recursive: true })) {
    if (!file.endsWith(".sqlite")) continue;
    const db = new Database(join(STORAGE, file));
    try {
      db.run("PRAGMA wal_checkpoint(TRUNCATE)");
    } finally {
      db.close();
    }
    for (const suffix of ["-wal", "-shm"]) {
      await rm(join(STORAGE, `${file}${suffix}`), { force: true });
    }
  }
}

await main();
