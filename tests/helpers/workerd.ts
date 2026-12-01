// Runs a Worker entry in workerd, the runtime Cloudflare Workers use, through Miniflare, for
// tests/worker.test.ts, tests/worker-persistence.test.ts, the tests/hosted-*.test.ts files, and the
// scripts that write tests/fixtures/do-storage-v1/ and tests/fixtures/do-storage-v1-key/. The entry
// is bundled exactly as a deploy bundles it (`wrangler deploy --dry-run` with the repository's
// wrangler.toml, or wrangler.hosted.toml for the hosted mode, no `nodejs_compat`), and every
// request goes to the real workerd process; nothing here imports a handler or stands in for the
// runtime.
//
// Miniflare 4 is used on purpose: wrangler 4.117 and later pin Miniflare 5, a beta with a new
// options shape whose `dispatchFetch` does not work under Bun
// (.memory/miniflare5-dispatchfetch-under-bun.md). wrangler 4.116.0 pins the stable Miniflare 4
// line, and the version of each is exact in package.json.
import { readFile } from "node:fs/promises";
import { basename, extname, join } from "node:path";
import { type Json, Miniflare } from "miniflare";

export const ROOT = join(import.meta.dir, "..", "..");

/** A `[[ratelimits]]` entry: a rate-limit binding (wrangler.hosted.toml). */
export interface WranglerRateLimit {
  name: string;
  namespace_id: string;
  simple: { limit: number; period: number };
}

/** The keys of one environment of a Wrangler configuration that the tests read. */
export interface WranglerEnvironment {
  name?: string;
  workers_dev?: boolean;
  vars?: Record<string, Json>;
  observability?: { enabled?: boolean; logs?: { invocation_logs?: boolean } };
  durable_objects?: { bindings?: Array<{ name?: string; class_name?: string }> };
  ratelimits?: WranglerRateLimit[];
  migrations?: Array<{ tag?: string; new_sqlite_classes?: string[] }>;
}

export interface WranglerConfig extends WranglerEnvironment {
  main?: string;
  compatibility_date?: string;
  compatibility_flags?: string[];
  env?: Record<string, WranglerEnvironment>;
}

/** A Wrangler configuration of the repository (or of `root`), `wrangler.toml` by default. */
export async function readWranglerConfig(
  file = "wrangler.toml",
  root = ROOT,
): Promise<WranglerConfig> {
  return Bun.TOML.parse(await Bun.file(join(root, file)).text()) as WranglerConfig;
}

export interface BundleOptions {
  /** The Wrangler configuration, relative to `root`; wrangler.toml when absent. */
  config?: string;
  /** The environment of that configuration; the top level when absent. */
  env?: string;
  /** The checkout to bundle, such as a worktree of a release tag; this repository when absent. */
  root?: string;
}

/**
 * Bundles a Worker entry (src/worker.ts with wrangler.toml) the way `wrangler deploy` does, without
 * uploading anything, with the Wrangler that `root` pins.
 */
export async function bundleWorker(outDir: string, opts: BundleOptions = {}): Promise<string> {
  const root = opts.root ?? ROOT;
  const config = opts.config ?? "wrangler.toml";
  const main = (await readWranglerConfig(config, root)).main ?? "src/worker.ts";
  const child = Bun.spawn(
    [
      process.execPath,
      "--bun",
      "x",
      "wrangler",
      "deploy",
      "--dry-run",
      "--config",
      config,
      ...(opts.env === undefined ? [] : ["--env", opts.env]),
      "--outdir",
      outDir,
    ],
    {
      cwd: root,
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
  // Wrangler names the bundle after the entry: src/worker.ts becomes worker.js.
  return readFile(join(outDir, `${basename(main, extname(main))}.js`), "utf8");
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
  /** The address Miniflare listens on, for a client outside this process. */
  url: URL;
  /**
   * The id `idFromName(name)` gives in a Durable Object namespace, in its 64-hexadecimal form, which
   * names the object's SQLite file in a persist directory. Making an id addresses no object.
   */
  objectId(binding: string, name: string): Promise<string>;
  /**
   * A stub of the object `idFromName(name)` whose methods call the real object by remote procedure
   * call (RPC), through Miniflare's proxy; primitive results come back as they are.
   */
  objectStub(binding: string, name: string): Promise<unknown>;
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
  /**
   * Every Durable Object binding, by binding name to class name, as a Wrangler configuration
   * declares them; when set, `tenant` is not used.
   */
  durableObjects?: Record<string, string>;
  /** The worker's name, which keys the objects' persisted storage; `orcid-mock` when absent. */
  workerName?: string;
  /** A port to listen on, for a client outside this process; any free one when absent. */
  port?: number;
  /**
   * Rate-limit bindings, by binding name, as a `[[ratelimits]]` entry declares them; Miniflare runs
   * workerd's own local implementation of the binding.
   */
  ratelimits?: Record<string, { namespace_id: string; simple: { limit: number; period: number } }>;
  /** A directory for the objects' SQLite storage, kept across instances; in memory without one. */
  persistDir?: string;
  /** Keeps the Worker's error lines out of the test output, for a test that expects them. */
  quiet?: boolean;
}

/** The worker's name, which with the class name keys the objects' persisted storage. */
const WORKER_NAME = "orcid-mock";

export async function startWorker(opts: StartOptions): Promise<RunningWorker> {
  const tenant = opts.tenant ?? { binding: "TENANT", className: "OrcidMockTenant" };
  const classes =
    opts.durableObjects ?? (tenant === false ? {} : { [tenant.binding]: tenant.className });
  const durableObjects = Object.fromEntries(
    Object.entries(classes).map(([binding, className]) => [
      binding,
      { className, useSQLite: true },
    ]),
  );
  const logs: string[] = [];
  const mf = new Miniflare({
    name: opts.workerName ?? WORKER_NAME,
    modules: true,
    script: opts.bundle,
    compatibilityDate: opts.compatibilityDate,
    bindings: opts.bindings,
    ...(Object.keys(durableObjects).length === 0 ? {} : { durableObjects }),
    ...(opts.ratelimits === undefined ? {} : { ratelimits: opts.ratelimits }),
    ...(opts.persistDir === undefined ? {} : { durableObjectsPersist: opts.persistDir }),
    ...(opts.port === undefined ? {} : { host: "127.0.0.1", port: opts.port }),
    logRequests: false,
    // orcid-mock logs one JSON line per request through console.error, which workerd reports at
    // its error level; show everything except those info lines, so a real problem stays visible.
    handleStructuredLogs: ({ message }: { message: string }) => {
      logs.push(message);
      if (!opts.quiet && !message.includes('"level":"info"')) console.error(message);
    },
  });
  const url = await mf.ready;
  return {
    fetch: (path, init) => {
      const streamed = init?.body instanceof ReadableStream;
      return mf.dispatchFetch(new URL(path, REQUEST_HOST).href, {
        ...init,
        ...(streamed ? { duplex: "half" } : {}),
      } as Parameters<typeof mf.dispatchFetch>[1]);
    },
    logs,
    url,
    objectId: async (binding, name) => {
      // Miniflare's own type for the namespace needs @cloudflare/workers-types, which the
      // repository does not use; this is the one method called.
      const namespace = (await mf.getDurableObjectNamespace(binding)) as unknown as {
        idFromName(name: string): { toString(): string };
      };
      return namespace.idFromName(name).toString();
    },
    objectStub: async (binding, name) => {
      const namespace = (await mf.getDurableObjectNamespace(binding)) as unknown as {
        idFromName(name: string): unknown;
        get(id: unknown): unknown;
      };
      return namespace.get(namespace.idFromName(name));
    },
    stop: () => mf.dispose(),
  };
}

/**
 * The rate-limit bindings of a Wrangler configuration's environment, in the shape `startWorker`
 * takes, with `limits` replacing the limit of any binding by name.
 */
export function rateLimitsOf(
  environment: WranglerEnvironment,
  limits: Record<string, number> = {},
): NonNullable<StartOptions["ratelimits"]> {
  return Object.fromEntries(
    (environment.ratelimits ?? []).map((entry) => [
      entry.name,
      {
        namespace_id: entry.namespace_id,
        simple: { ...entry.simple, limit: limits[entry.name] ?? entry.simple.limit },
      },
    ]),
  );
}
