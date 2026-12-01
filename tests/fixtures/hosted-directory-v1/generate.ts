// Writes this directory: the storage of the hosted Worker's directory object at its schema version
// 1, made by the code of step C3 running in workerd (the Epic C branch at 8c3145b, before step C10
// added directory migration 2), and expected.json, what that code stored. The directory's storage
// outlives deploys, so a later release must open it and migrate it forward (src/hosted/directory.ts,
// Architecture Decision Record (ADR) 0024); tests/hosted-allowlist.test.ts opens this storage.
//
// It was run once, from the repository root, `bun tests/fixtures/hosted-directory-v1/generate.ts`,
// on that commit. Never run it again to refresh this directory: it would write the storage of the
// code it runs, not version 1. A later schema version gets its own directory and generator.
//
// The sequence: one creation refused for an invalid token, three creations (two by repository
// 4000001, one by repository 4000002), the renewal of the first, and the operator's deletion of
// the third, so the registry holds two rows, both by repository 4000001, and today's counts hold
// three creations and one refusal.
//
// `storage/` keeps only the directory's class, `OrcidMockDirectory`, of the
// `durableObjectsPersist` directory of Miniflare 4.20260730.0 (the version the repository pins),
// under the worker's name `orcid-mock-hosted`; the object is `idFromName("directory")`. Its alarm,
// the hourly sweep, is kept as workerd stored it. The tenants' and the limiter's objects are left
// out: a test that opens this storage reaches the directory only.
import { Database } from "bun:sqlite";
import { cp, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { tenantDigest } from "../../../src/hosted/ids";
import { startTestIssuer } from "../../helpers/oidc-issuer";
import {
  bundleWorker,
  ROOT,
  rateLimitsOf,
  readWranglerConfig,
  startWorker,
} from "../../helpers/workerd";

const HERE = import.meta.dir;
const STORAGE = join(HERE, "storage");
const PUBLIC_BASE_URL = "https://hosted.example.test";
/** Test values, never real secrets: the same as the hosted tests'. */
const OPERATOR_TOKEN = "hosted-test-operator-token-0123456789abcdef";
const TENANT_ID_KEY = "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f";
const AUDIENCE = "orcid-mock-hosted";
const REPOSITORY_A = "4000001";
const REPOSITORY_B = "4000002";
const CLASS_DIRECTORY = "orcid-mock-hosted-OrcidMockDirectory";

async function main(): Promise<void> {
  const workDir = await mkdtemp(join(tmpdir(), "orcid-mock-hosted-directory-v1-"));
  const persistDir = join(workDir, "persist");
  const wrangler = await readWranglerConfig("wrangler.hosted.toml");
  const issuer = await startTestIssuer(AUDIENCE);
  const worker = await startWorker({
    bundle: await bundleWorker(join(workDir, "out"), { config: "wrangler.hosted.toml" }),
    compatibilityDate: wrangler.compatibility_date as string,
    workerName: wrangler.name as string,
    durableObjects: {
      HOSTED_TENANT: "OrcidMockHostedTenant",
      DIRECTORY: "OrcidMockDirectory",
      LIMITER: "OrcidMockLimiter",
    },
    ratelimits: rateLimitsOf(wrangler),
    bindings: {
      ...wrangler.vars,
      PUBLIC_BASE_URL,
      ADMIN_TOKEN: OPERATOR_TOKEN,
      TENANT_ID_KEY,
      TEST_ONLY_OIDC_ISSUER: issuer.url,
    },
    persistDir,
    quiet: true,
  });
  const operator = { authorization: `Bearer ${OPERATOR_TOKEN}` };
  try {
    const refused = await worker.fetch("/tenants", {
      method: "POST",
      headers: { authorization: `Bearer ${await issuer.token({ audience: "someone-else" })}` },
    });
    if (refused.status !== 401) throw new Error(`refused creation: ${refused.status}`);
    const ids: string[] = [];
    const tokens: string[] = [];
    for (const repositoryId of [REPOSITORY_A, REPOSITORY_A, REPOSITORY_B]) {
      const response = await worker.fetch("/tenants", {
        method: "POST",
        headers: { authorization: `Bearer ${await issuer.token({ repositoryId })}` },
      });
      const body = (await response.json()) as { base_url: string; admin_token: string };
      if (response.status !== 201) throw new Error(`creation: ${response.status}`);
      ids.push(new URL(body.base_url).pathname.slice("/t/".length));
      tokens.push(body.admin_token);
    }
    const renewed = await worker.fetch(`/t/${ids[0]}/__admin/renew`, {
      method: "POST",
      headers: { authorization: `Bearer ${tokens[0]}` },
    });
    if (renewed.status !== 200) throw new Error(`renewal: ${renewed.status}`);
    const deleted = await worker.fetch(`/tenants/${await tenantDigest(ids[2] as string)}`, {
      method: "DELETE",
      headers: operator,
    });
    if (deleted.status !== 204) throw new Error(`deletion: ${deleted.status}`);
    const listed = (await (await worker.fetch("/tenants", { headers: operator })).json()) as {
      tenants: Array<{ digest: string; creator: string; state: string }>;
    };
    const metrics = (await (
      await worker.fetch("/tenants/metrics", { headers: operator })
    ).json()) as Record<string, unknown>;

    const kept = ids.slice(0, 2);
    const expected = {
      directory_schema_version: 1,
      written_on: new Date().toISOString().slice(0, 10),
      written_by: "the Epic C branch at 8c3145b (step C3)",
      worker_name: wrangler.name,
      class_name: "OrcidMockDirectory",
      object_name: "directory",
      public_base_url: PUBLIC_BASE_URL,
      repositories: { creator_of_both_rows: REPOSITORY_A, deleted_tenant_creator: REPOSITORY_B },
      // Test tenant ids under the test TENANT_ID_KEY above, so a test can address them.
      tenant_ids: kept,
      tenant_digests: await Promise.all(kept.map((id) => tenantDigest(id))),
      registry: listed.tenants.map(({ digest, creator, state }) => ({ digest, creator, state })),
      metrics: {
        live_tenants: metrics.live_tenants,
        creations_today: metrics.creations_today,
        refusals_today: metrics.refusals_today,
      },
    };
    const expectedPath = join(HERE, "expected.json");
    await Bun.write(expectedPath, `${JSON.stringify(expected, null, 2)}\n`);
    // In the repository's own JSON style, so `bun run lint` passes on the file as written.
    const format = Bun.spawnSync(
      [process.execPath, "x", "biome", "format", "--write", expectedPath],
      { cwd: ROOT },
    );
    if (format.exitCode !== 0) throw new Error(`biome format: ${format.stderr.toString()}`);
  } finally {
    await worker.stop();
    issuer.stop();
  }
  await rm(STORAGE, { recursive: true, force: true });
  await cp(join(persistDir, CLASS_DIRECTORY), join(STORAGE, CLASS_DIRECTORY), { recursive: true });
  await rm(workDir, { recursive: true, force: true });
  await checkpoint();
  const files = await readdir(STORAGE, { recursive: true });
  console.log(files.map((file) => relative(ROOT, join(STORAGE, file))).join("\n"));
}

/**
 * workerd leaves each database in write-ahead-log mode with its log beside it. Each log is folded
 * into its database and removed, so every database is one self-contained file, and the
 * directory's schema version is read back from its database.
 */
async function checkpoint(): Promise<void> {
  const databases = (await readdir(STORAGE, { recursive: true })).filter((file) =>
    file.endsWith(".sqlite"),
  );
  let directories = 0;
  for (const file of databases) {
    const db = new Database(join(STORAGE, file));
    try {
      db.run("PRAGMA wal_checkpoint(TRUNCATE)");
      const meta = db
        .query("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'directory_meta'")
        .get();
      if (meta !== null) {
        const row = db
          .query("SELECT value FROM directory_meta WHERE key = 'schema_version'")
          .get() as { value: string } | null;
        if (row?.value !== "1") throw new Error(`${file}: schema_version ${row?.value}, not 1`);
        directories++;
      }
    } finally {
      db.close();
    }
    for (const suffix of ["-wal", "-shm"]) {
      await rm(join(STORAGE, `${file}${suffix}`), { force: true });
    }
  }
  if (directories !== 1) throw new Error(`expected one directory database, found ${directories}`);
}

await main();
