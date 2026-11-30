// Runs the Worker entry in workerd, the runtime Cloudflare Workers use, through Miniflare, for
// tests/worker.test.ts, tests/worker-persistence.test.ts, and the script that writes
// tests/fixtures/do-storage-v1/. The entry is bundled exactly as a deploy bundles it
// (`wrangler deploy --dry-run` with the repository's wrangler.toml, no `nodejs_compat`), and every
// request goes to the real workerd process; nothing here imports a handler or stands in for the
// runtime.
//
// Miniflare 4 is used on purpose: wrangler 4.117 and later pin Miniflare 5, a beta with a new
// options shape whose `dispatchFetch` does not work under Bun
// (.memory/miniflare5-dispatchfetch-under-bun.md). wrangler 4.116.0 pins the stable Miniflare 4
// line, and the version of each is exact in package.json.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { type Json, Miniflare } from "miniflare";

export const ROOT = join(import.meta.dir, "..", "..");

/** The parts of wrangler.toml that the tests read, so they run the Worker as a deploy would. */
export interface WranglerConfig {
  name?: string;
  main?: string;
  compatibility_date?: string;
  compatibility_flags?: string[];
  workers_dev?: boolean;
  durable_objects?: { bindings?: Array<{ name?: string; class_name?: string }> };
  migrations?: Array<{ tag?: string; new_sqlite_classes?: string[] }>;
}

export async function readWranglerConfig(): Promise<WranglerConfig> {
  return Bun.TOML.parse(await Bun.file(join(ROOT, "wrangler.toml")).text()) as WranglerConfig;
}

/** Bundles src/worker.ts the way `wrangler deploy` does, without uploading anything. */
export async function bundleWorker(outDir: string): Promise<string> {
  const child = Bun.spawn(
    [process.execPath, "--bun", "x", "wrangler", "deploy", "--dry-run", "--outdir", outDir],
    {
      cwd: ROOT,
      env: {
        PATH: process.env.PATH ?? "",
        HOME: process.env.HOME ?? "",
        WRANGLER_SEND_METRICS: "false",
        WRANGLER_LOG_PATH: join(outDir, "logs"),
      },
      stdout: "pipe",
      stderr: "pipe",
      stdin: "ignore",
    },
  );
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  if (exitCode !== 0) {
    throw new Error(`wrangler deploy --dry-run exited ${exitCode}\n${stdout}${stderr}`);
  }
  return readFile(join(outDir, "worker.js"), "utf8");
}

// Only what these tests use of a request and a response: Miniflare's own types differ from the
// global ones in details that do not matter here.
export interface WorkerRequestInit {
  method?: string;
  headers?: Record<string, string>;
  body?: string | ReadableStream<Uint8Array>;
  /** "follow" by default, as in `fetch`; "manual" keeps a 302 so its `Location` can be read. */
  redirect?: "follow" | "manual";
}
export interface WorkerResponse {
  status: number;
  headers: { get(name: string): string | null };
  json(): Promise<unknown>;
  text(): Promise<string>;
}

export interface RunningWorker {
  /** Sends a request to the Worker; the host in the URL is irrelevant to it. */
  fetch(path: string, init?: WorkerRequestInit): Promise<WorkerResponse>;
  /** Every line the Worker logged so far, in order, as workerd reported it. */
  logs: string[];
  stop(): Promise<void>;
}

/**
 * The lines `worker` logged that `matches`, once `atLeast` of them have arrived (workerd reports
 * them after the response) and a little longer, so that one more would have arrived too.
 */
export async function loggedLines(
  worker: RunningWorker,
  matches: (line: string) => boolean,
  atLeast = 1,
): Promise<string[]> {
  const count = () => worker.logs.filter(matches).length;
  for (let waited = 0; waited < 2000 && count() < atLeast; waited += 25) {
    await Bun.sleep(25);
  }
  await Bun.sleep(200);
  return worker.logs.filter(matches);
}

/** Where requests are addressed; the Worker never derives anything from it. */
export const REQUEST_HOST = "http://worker.test";

export interface StartOptions {
  bundle: string;
  compatibilityDate: string;
  /** Text bindings, or any JSON value, as an unquoted `[vars]` entry in wrangler.toml would be. */
  bindings: Record<string, Json>;
  /** The Durable Object binding, as wrangler.toml declares it; `false` leaves it out. */
  tenant?: { binding: string; className: string } | false;
  /** A directory for the objects' SQLite storage, kept across instances; in memory without one. */
  persistDir?: string;
  /** Keeps the Worker's error lines out of the test output, for a test that expects them. */
  quiet?: boolean;
}

/** The worker's name, which with the class name keys the objects' persisted storage. */
const WORKER_NAME = "orcid-mock";

export async function startWorker(opts: StartOptions): Promise<RunningWorker> {
  const tenant = opts.tenant ?? { binding: "TENANT", className: "OrcidMockTenant" };
  const logs: string[] = [];
  const mf = new Miniflare({
    name: WORKER_NAME,
    modules: true,
    script: opts.bundle,
    compatibilityDate: opts.compatibilityDate,
    bindings: opts.bindings,
    ...(tenant === false
      ? {}
      : { durableObjects: { [tenant.binding]: { className: tenant.className, useSQLite: true } } }),
    ...(opts.persistDir === undefined ? {} : { durableObjectsPersist: opts.persistDir }),
    logRequests: false,
    // orcid-mock logs one JSON line per request through console.error, which workerd reports at
    // its error level; show everything except those info lines, so a real problem stays visible.
    handleStructuredLogs: ({ message }: { message: string }) => {
      logs.push(message);
      if (!opts.quiet && !message.includes('"level":"info"')) console.error(message);
    },
  });
  await mf.ready;
  return {
    fetch: (path, init) => {
      const streamed = init?.body instanceof ReadableStream;
      return mf.dispatchFetch(new URL(path, REQUEST_HOST).href, {
        ...init,
        ...(streamed ? { duplex: "half" } : {}),
      } as Parameters<typeof mf.dispatchFetch>[1]);
    },
    logs,
    stop: () => mf.dispose(),
  };
}
