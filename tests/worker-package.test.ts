// The self-hosted Worker as a dependency (Architecture Decision Record (ADR) 0030): a project of
// its own installs the packed package, re-exports the entry from `orcid-mock/worker`, and bundles
// with `wrangler deploy --dry-run`. The tarball is the one `bun pm pack` makes, the install is a
// real one, and the bundle then serves in workerd.
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ROOT, readWranglerConfig, startWorker } from "./helpers/workerd";

setDefaultTimeout(120_000);

/** Runs a command in `cwd` and returns its output; throws when it fails. */
async function run(cwd: string, command: string[]): Promise<string> {
  const child = Bun.spawn(command, {
    cwd,
    env: {
      PATH: process.env.PATH ?? "",
      HOME: process.env.HOME ?? "",
      NO_COLOR: "1",
      WRANGLER_SEND_METRICS: "false",
      WRANGLER_LOG_PATH: join(cwd, "logs"),
    },
    stdout: "pipe",
    stderr: "pipe",
    stdin: "ignore",
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  if (exitCode !== 0)
    throw new Error(`${command.join(" ")} exited ${exitCode}\n${stdout}${stderr}`);
  return stdout;
}

let project: string;
let compatibilityDate: string;

beforeAll(async () => {
  project = await mkdtemp(join(tmpdir(), "orcid-mock-consumer-"));
  compatibilityDate = (await readWranglerConfig()).compatibility_date as string;
  await run(ROOT, [process.execPath, "pm", "pack", "--destination", project, "--quiet"]);
  const tarball = (await readdir(project)).find((file) => file.endsWith(".tgz"));
  await writeFile(
    join(project, "package.json"),
    JSON.stringify({
      name: "consumer",
      private: true,
      dependencies: { "orcid-mock": `file:./${tarball}` },
    }),
  );
  await writeFile(
    join(project, "index.ts"),
    'export { default, OrcidMockTenant } from "orcid-mock/worker";\n',
  );
  await writeFile(
    join(project, "wrangler.toml"),
    `name = "consumer"
main = "index.ts"
compatibility_date = "${compatibilityDate}"
workers_dev = false

[vars]
PUBLIC_BASE_URL = "https://consumer.example.test"

[[durable_objects.bindings]]
name = "TENANT"
class_name = "OrcidMockTenant"

[[migrations]]
tag = "v1"
new_sqlite_classes = ["OrcidMockTenant"]
`,
  );
  await run(project, [process.execPath, "install"]);
});

afterAll(async () => {
  await rm(project, { recursive: true, force: true });
});

describe("a project that depends on the packed package", () => {
  test("re-exports the Worker and its class, bundles, and serves its own baseline", async () => {
    // The repository's pinned Wrangler, run in the project, which has none of its own.
    const wrangler = join(ROOT, "node_modules", "wrangler", "bin", "wrangler.js");
    const output = await run(project, [
      process.execPath,
      "--bun",
      wrangler,
      "deploy",
      "--dry-run",
      "--outdir",
      "dist",
    ]);
    expect(output).toMatch(/env\.TENANT \(OrcidMockTenant\)/);

    const bundle = await readFile(join(project, "dist", "index.js"), "utf8");
    // No runtime module: ADR 0023's `cloudflare:workers` import is the hosted entry's alone, and
    // Node's and Bun's would need a compatibility flag that this project does not set.
    expect(bundle).not.toMatch(/(?:from|import|require\()\s*["'](?:cloudflare|node|bun):/);
    expect(bundle).toMatch(/export \{[^}]*\bOrcidMockTenant\b[^}]*\}/);

    const worker = await startWorker({
      bundle,
      compatibilityDate,
      bindings: {
        PUBLIC_BASE_URL: "https://consumer.example.test",
        // A test value, never a real secret.
        ADMIN_TOKEN: "worker-test-admin-token-0123456789abcdef",
        BASELINE_JSON: JSON.stringify({
          clients: [],
          users: [{ name: { given_names: "Consumer", visibility: "public" } }],
        }),
      },
    });
    try {
      const health = await worker.fetch("/__admin/health");
      expect(health.status).toBe(200);
      expect(await health.json()).toEqual({ status: "ok", users: 1, clients: 0 });
    } finally {
      await worker.stop();
    }
  });
});
