// The hosted Worker entry (path 4): many tenants of this mock of the Open Researcher and
// Contributor ID (ORCID) service on one deployment, each in its own SQLite-backed Durable Object,
// created by continuous integration (CI) jobs with a GitHub Actions OpenID Connect token and
// deleted when their lifetime ends (Architecture Decision Records (ADRs) 0011 to 0016).
//
// The Worker routes (src/hosted/router.ts); `OrcidMockHostedTenant` holds one tenant's app and
// store (src/hosted/tenant.ts); `OrcidMockDirectory`, one object named `directory`, holds the
// registry, the counts, and the global creation caps (src/hosted/directory.ts); and
// `OrcidMockLimiter`, one object per creator pseudonym, holds that creator's hourly quota
// (src/hosted/limiter.ts). The three class names are frozen from 1.2.0 on, because a namespace's
// objects and their storage belong to its class name (ADR 0012).
//
// The classes extend the runtime's `DurableObject`, the only way their methods can be called by
// remote procedure call (RPC), which is how the Worker provisions a tenant and talks to the
// directory (the lead's ruling lead-c1-3). That import makes this the one module under src/ that
// only workerd can load (ADR 0023), so it holds only the import, the default export, and the
// classes, which delegate; everything they use lives under src/hosted/ and is portable (ADR 0002).
//
// Workers forbid random values, outbound requests, and code generation while a module is being
// evaluated, so nothing random or asynchronous runs at module scope.
import { DurableObject } from "cloudflare:workers";
import { Directory } from "./hosted/directory";
import { createIsolate, directoryOf, tenantDestroyerOf } from "./hosted/entry";
import { type Acquired, CreatorLimiter } from "./hosted/limiter";
import { type ExecutionContextLike, handleHostedRequest } from "./hosted/router";
import { failsTombstone, type HostedEnv } from "./hosted/settings";
import { HostedTenant } from "./hosted/tenant";
import type {
  BudgetUsage,
  CreationCaps,
  DirectoryMetrics,
  FoundTenant,
  HostedState,
  ListedTenant,
  ProvisionRequest,
  Registration,
  RegistryRow,
} from "./hosted/types";

/** The isolate's state, made once when the isolate loads this module (src/hosted/entry.ts). */
const { log, deps } = createIsolate();

export default {
  fetch(request: Request, env: HostedEnv, ctx: ExecutionContextLike): Promise<Response> {
    return handleHostedRequest(request, env, deps, ctx);
  },
};

/**
 * One hosted tenant. Its `fetch` serves the requests the Worker forwards after verifying the
 * tenant id; `provision` and `destroy` are called by the Worker only, through RPC, which a
 * forwarded request cannot reach. The class name is frozen from 1.2.0 on.
 */
export class OrcidMockHostedTenant extends DurableObject<HostedEnv> {
  readonly #tenant: HostedTenant;

  constructor(ctx: HostedState, env: HostedEnv) {
    super(ctx, env);
    this.#tenant = new HostedTenant(ctx.storage, {
      directory: () => directoryOf(env),
      log,
      failTombstone: failsTombstone(env),
    });
  }

  /** A forwarded request; the tenant answers a failure itself, as a JSON 500 it logs. */
  fetch(request: Request): Promise<Response> {
    return this.#tenant.fetch(request);
  }

  alarm(): Promise<void> {
    return this.#tenant.alarm();
  }

  provision(request: ProvisionRequest): Promise<void> {
    return this.#tenant.provision(request);
  }

  destroy(): Promise<boolean> {
    return this.#tenant.destroy();
  }

  budget(): BudgetUsage | null {
    return this.#tenant.budget();
  }
}

/**
 * The registry and the counts, in one object named `directory`; called by the Worker and by the
 * tenants only, through RPC. The class name is frozen from 1.2.0 on.
 */
export class OrcidMockDirectory extends DurableObject<HostedEnv> {
  readonly #directory: Directory;

  constructor(ctx: HostedState, env: HostedEnv) {
    super(ctx, env);
    this.#directory = new Directory(ctx.storage, { log, destroyTenant: tenantDestroyerOf(env) });
  }

  /** The directory takes no request; only its methods are called. */
  fetch(): Response {
    return Response.json({ error: "not_found" }, { status: 404 });
  }

  register(row: RegistryRow, caps?: CreationCaps): Promise<Registration> {
    return this.#directory.register(row, caps);
  }

  confirmed(digest: string, refusals?: Record<string, number>): boolean {
    return this.#directory.confirmed(digest, refusals);
  }

  list(): ListedTenant[] {
    return this.#directory.list();
  }

  lookup(digest: string): FoundTenant | null {
    return this.#directory.lookup(digest);
  }

  matching(by: "owner" | "creator", pseudonym: string): FoundTenant[] {
    return this.#directory.matching(by, pseudonym);
  }

  remove(digest: string): { creator: string; owner: string | null } | null {
    return this.#directory.remove(digest);
  }

  renewed(digest: string, expiresMs: number): boolean {
    return this.#directory.renewed(digest, expiresMs);
  }

  expired(digest: string): void {
    this.#directory.expired(digest);
  }

  refused(batch: Record<string, number>): void {
    this.#directory.refused(batch);
  }

  metrics(): DirectoryMetrics {
    return this.#directory.metrics();
  }

  sweep(): Promise<number> {
    return this.#directory.sweep();
  }

  /** The hourly sweep of rows long past their expiry. */
  alarm(): Promise<void> {
    return this.#directory.alarm();
  }
}

/**
 * One creator's hourly creation quota, named by the creator pseudonym; called by the Worker only,
 * through RPC. The class name is frozen from 1.2.0 on.
 */
export class OrcidMockLimiter extends DurableObject<HostedEnv> {
  readonly #limiter: CreatorLimiter;

  constructor(ctx: HostedState, env: HostedEnv) {
    super(ctx, env);
    this.#limiter = new CreatorLimiter(ctx.storage);
  }

  /** The limiter takes no request; only its methods are called. */
  fetch(): Response {
    return Response.json({ error: "not_found" }, { status: 404 });
  }

  acquire(limit: number, windowMs: number): Promise<Acquired> {
    return this.#limiter.acquire(limit, windowMs);
  }

  release(atMs: number): void {
    this.#limiter.release(atMs);
  }

  /** Clears the storage once the creator's last creation has left the hour. */
  alarm(): Promise<void> {
    return this.#limiter.alarm();
  }
}
