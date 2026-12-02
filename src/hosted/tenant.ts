// One hosted tenant: the app of this mock of the Open Researcher and Contributor ID (ORCID) service
// on the Durable Object store of its own object, with the base URL, the admin-token digest, and the
// expiry that its creation stored (Architecture Decision Records (ADRs) 0013 to 0015).
//
// A tenant exists only once the hosted entry has provisioned it through the `provision` remote
// procedure call (RPC), which a forwarded request can never reach (the lead's ruling lead-c1-3).
// Until then, and once its expiry has passed, every forwarded request answers 404 and writes
// nothing: the object asks whether its tables exist before it opens its store, because opening a
// store creates its schema (ADR 0012). Its alarm, set at its expiry, deletes its storage with
// `deleteAll` and then tells the directory, so a failure leaves the registry row in sight, which the
// directory's sweep removes once it is an hour past its expiry;
// `POST {base URL}/__admin/renew`, with the tenant's admin token, moves the expiry and the alarm;
// `DELETE {base URL}/__admin/tenant`, with the same token, writes a tombstone, then removes the
// registry row and deletes the storage at once, so a job that is done with its tenant frees its live
// place and the tenant never serves again (steps C12 and C14).
// While the storage is being deleted, every request answers 404 and no renewal is taken.
// Each live request but an authorized renewal or deletion counts against the tenant's budget,
// 10,000 in each 24-hour window from its creation, past which it answers 429 until the window ends
// (ADR 0015, step C3).
import { adminRefusal, refusalResponse, withAdminGate } from "../admin-gate";
import type { FetchHandler } from "../app";
import { createMockApp } from "../bootstrap";
import type { CoreConfig } from "../config";
import { FixtureError, parseUsersFile } from "../fixtures/load";
import { STARTER_USERS_FILE } from "../fixtures/starter";
import { createLogger, type LogFields, type Logger } from "../log";
import { requestTarget } from "../request-target";
import { DurableObjectStore, type SqlStorageValue } from "../store/durable-object";
import type { Snapshot } from "../store/types";
import { isoTime } from "./directory";
import { fromHex, isTenantDigest } from "./ids";
import {
  BUDGET_WINDOW_MS,
  BUDGET_WRITE_EVERY,
  budgetWindow,
  retryAfterSeconds,
  TENANT_DAILY_REQUESTS,
} from "./quotas";
import type { SelfDeleteFault } from "./settings";
import type { BudgetUsage, DirectoryStub, HostedStorage, ProvisionRequest } from "./types";

/** A hosted tenant's request-body cap, 256 KiB, under path 3's 2 MiB (ADR 0015). */
export const HOSTED_MAX_REQUEST_BODY_BYTES = 256 * 1024;

/** A hosted tenant's fixture limits, under ADR 0016's, as it allows (ADR 0015). */
export const HOSTED_FIXTURE_LIMITS = { users: 200, clients: 5 } as const;

/** The renewal route, under the tenant's base URL; orcid-mock's own, with no ORCID counterpart. */
export const RENEW_PATH = "/__admin/renew";

/**
 * The route with which a tenant deletes itself, `DELETE` under the tenant's base URL, with its own
 * admin token; orcid-mock's own, with no ORCID counterpart (step C12).
 */
export const SELF_DELETE_PATH = "/__admin/tenant";

/** Whether a request, by its method and raw path, is a tenant's renewal. */
export const isRenewal = (method: string, path: string): boolean =>
  method === "POST" && path === RENEW_PATH;

/** Whether a request, by its method and raw path, is a tenant's deletion of itself. */
export const isSelfDeletion = (method: string, path: string): boolean =>
  method === "DELETE" && path === SELF_DELETE_PATH;

/** The table that holds what the creation stored; the store's own tables are ADR 0012's. */
const TENANT_TABLE = "hosted_tenant";
const TENANT_KEY = "tenant";
/** The row, in the same table, that holds the budget count as last written. */
const USAGE_KEY = "usage";

/**
 * The header with which the object tells the hosted entry, and no one else, when a refused tenant's
 * window ends, in epoch milliseconds; the entry removes it from the answer (src/hosted/router.ts).
 */
export const BUDGET_UNTIL_HEADER = "x-orcid-mock-budget-until";
/** The prefix of the entry's internal headers, which it deletes from every incoming request. */
export const INTERNAL_HEADER_PREFIX = "x-orcid-mock-";
/**
 * The header with which the entry tells the object, on a renewal only, whether the tenant's owner
 * is still listed: `true`, or anything else for no (ADR 0024). The entry sets it after deleting
 * every incoming internal header, so no client can set it.
 */
export const OWNER_ALLOWED_HEADER = "x-orcid-mock-owner-allowed";
/**
 * The header with which the object tells the entry that it refused an authenticated renewal for
 * its owner, so the entry logs and counts it; the entry removes it from the answer.
 */
export const OWNER_REFUSED_HEADER = "x-orcid-mock-owner-refused";

/** How an owner not on the list asks to be added: an issue in the repository (ADR 0024). */
export const HOW_TO_ASK =
  "Only listed GitHub owners may create tenants. To ask for yours to be listed, open an issue " +
  "at https://github.com/nemarOrg/orcid-mock/issues naming the organization or user.";

/** The 403 of a creation or renewal whose owner is not on the list (ADR 0024). */
export function ownerNotAllowed(headers: Record<string, string> = {}): Response {
  return Response.json(
    { error: "owner_not_allowed", how_to_ask: HOW_TO_ASK },
    { status: 403, headers },
  );
}

/** What a tenant's creation stored, beside its store. */
interface TenantRecord {
  digest: string;
  base_url: string;
  /** SHA-256 of the admin token, in lowercase hexadecimal. */
  admin_token_digest: string;
  created_ms: number;
  expires_ms: number;
  ttl_ms: number;
  max_expires_ms: number;
  /** The requests the tenant may serve in each budget window (ADR 0015). */
  request_budget: number;
  budget_window_ms: number;
  /**
   * Set by a self-deletion's tombstone (step C14), so that the alarm of any later instance tells
   * the directory before it deletes the storage; a reader that predates it ignores the field and
   * still sees the expiry passed.
   */
  deleted?: true;
}

/** What the tenant has served in a budget window, as kept in memory and written now and then. */
interface Usage {
  window: number;
  used: number;
  /** `used` as last written. */
  written: number;
  /** The requests this object refused in the window, in memory only. */
  refused: number;
}

/** A positive whole number. */
const isCount = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value > 0;

const isTime = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

/** A stored or provisioned record, checked; null when any field is missing or of the wrong kind. */
function checkRecord(value: unknown): TenantRecord | null {
  if (typeof value !== "object" || value === null) return null;
  const r = value as Record<string, unknown>;
  if (
    typeof r.digest === "string" &&
    isTenantDigest(r.digest) &&
    typeof r.base_url === "string" &&
    typeof r.admin_token_digest === "string" &&
    isTenantDigest(r.admin_token_digest) &&
    isTime(r.created_ms) &&
    isTime(r.expires_ms) &&
    isTime(r.ttl_ms) &&
    isTime(r.max_expires_ms) &&
    (r.request_budget === undefined || isCount(r.request_budget)) &&
    (r.budget_window_ms === undefined || isCount(r.budget_window_ms))
  ) {
    return {
      digest: r.digest,
      base_url: r.base_url,
      admin_token_digest: r.admin_token_digest,
      created_ms: r.created_ms,
      expires_ms: r.expires_ms,
      ttl_ms: r.ttl_ms,
      max_expires_ms: r.max_expires_ms,
      // A record from before step C3 has neither, and reads as ADR 0015's values (lead-c3-1).
      request_budget: r.request_budget ?? TENANT_DAILY_REQUESTS,
      budget_window_ms: r.budget_window_ms ?? BUDGET_WINDOW_MS,
      ...(r.deleted === true ? { deleted: true as const } : {}),
    };
  }
  return null;
}

/** The answer for a tenant that does not exist, has expired, or was deleted: the router's own. */
export function tenantNotFound(): Response {
  return Response.json({ error: "not_found" }, { status: 404 });
}

/** A log field that holds an error: `error`, or a name that ends in `_error`. */
const ERROR_KEY = /(^|_)error$/;

/**
 * The logger of a tenant's app: every line carries the tenant's digest, and none carries a request
 * path, a message, or an error's message or stack, any of which can hold a fixture iD, which
 * ADR 0015 keeps out of the logs; an error is logged by its class alone, and the app's own lines
 * name the route pattern instead of the path. Below `warn`, the app would log a line per request.
 */
function tenantAppLogger(digest: string): Logger {
  const log = createLogger("warn");
  const clean = (fields: LogFields | undefined): LogFields => {
    const kept: LogFields = { tenant: digest };
    for (const [key, value] of Object.entries(fields ?? {})) {
      if (key === "path" || key === "message") continue;
      if (value instanceof Error) kept[key] = { name: value.name };
      // A string under an error key could be a message; only its kind is kept.
      else if (ERROR_KEY.test(key) && typeof value === "string") kept[key] = typeof value;
      else kept[key] = value;
    }
    return kept;
  };
  const at =
    (level: keyof Logger) =>
    (event: string, fields?: LogFields): void =>
      log[level](event, clean(fields));
  return { debug: at("debug"), info: at("info"), warn: at("warn"), error: at("error") };
}

/** An error as a log line's fields: its class and message, never a stack. */
function describe(error: unknown): LogFields {
  return {
    error_class: error instanceof Error ? error.name : typeof error,
    message: error instanceof Error ? error.message : String(error),
  };
}

/** The bundled starter users as a baseline, validated as a users file is. */
function starterSnapshot(nowMs: number): Snapshot {
  const loaded = parseUsersFile(STARTER_USERS_FILE, nowMs);
  if (!loaded.ok) throw new FixtureError(loaded.issues, "the bundled starter users");
  return loaded.snapshot;
}

interface Served {
  getPath(request: Request): string;
  fetch: FetchHandler;
  /** The renewal, behind the same admin gate as the app's admin API. */
  renew: FetchHandler;
}

export interface HostedTenantOptions {
  /** The directory, which the tenant tells of a renewal or its expiry. */
  directory: () => DirectoryStub;
  log?: Logger;
  /**
   * A test-only fault (step C14): `tombstone` fails the self-deletion's tombstone write, and
   * `registry` fails the tenant's calls that remove its registry row, the self-deletion's and the
   * alarm's.
   */
  fault?: SelfDeleteFault | null;
}

export class HostedTenant {
  readonly #storage: HostedStorage;
  readonly #directory: () => DirectoryStub;
  readonly #log: Logger;
  readonly #fault: SelfDeleteFault | null;
  /** The stored record: undefined until read, null when the object holds no tenant. */
  #record: TenantRecord | null | undefined;
  /** The app, built on the first live request; a build that fails is not kept. */
  #served: Promise<Served> | undefined;
  /** Set while the storage is being deleted, at expiry or by the operator. */
  #ending = false;
  /**
   * Set for good once a self-deletion has written its tombstone, whatever the registry and the
   * storage deletion then do, so this instance never serves the tenant again (steps C12 and C14).
   */
  #deleted = false;
  /**
   * The digest of a tenant whose storage the alarm deleted but whose expiry the directory has not
   * heard of yet, so that a retried alarm in this same instance can still tell it; best effort,
   * since it is not stored, and the directory's sweep covers what it misses.
   */
  #unreported: string | null = null;
  /** The budget count; undefined until read with the record. */
  #usage: Usage | undefined;
  /**
   * Renewals and self-deletions run one after another, so that each starts from the expiry the last
   * one set, and none runs halfway through a deletion.
   */
  #renewals: Promise<unknown> = Promise.resolve();

  constructor(storage: HostedStorage, opts: HostedTenantOptions) {
    this.#storage = storage;
    this.#directory = opts.directory;
    this.#log = opts.log ?? createLogger("info");
    this.#fault = opts.fault ?? null;
  }

  /**
   * A forwarded request, its path already stripped of the base path and `/t/{id}`. A failure
   * answers a JSON 500 and logs one line with the tenant's digest.
   */
  async fetch(request: Request): Promise<Response> {
    let route = "app";
    try {
      const record = this.#stored();
      const now = Date.now();
      // The entry deletes every `x-orcid-mock-` header it did not set (lead-c3-1); one that
      // arrives here, other than the renewal's owner decision, says that guard failed, so it is
      // logged, by its name only.
      for (const name of request.headers.keys()) {
        const lower = name.toLowerCase();
        if (lower.startsWith(INTERNAL_HEADER_PREFIX) && lower !== OWNER_ALLOWED_HEADER) {
          this.#log.warn("internal_header_received", { tenant: record?.digest ?? null, name });
        }
      }
      if (record === null || this.#gone() || now >= record.expires_ms) {
        return tenantNotFound();
      }
      // The raw path, as the entry compares it, so no request has to build the app to learn it.
      const path = requestTarget(request.url).path;
      const renewal = isRenewal(request.method, path);
      const deletion = isSelfDeletion(request.method, path);
      // The admin gate's verdict on a renewal or a deletion, made here before the budget.
      const refusal = renewal || deletion ? await this.#adminCheck(request, record, path) : null;
      // Only an authorized renewal or deletion is exempt from the budget (lead-c3-1), so a tenant
      // that spent it can still be renewed or deleted; every other request, an unauthorized
      // renewal or deletion included, spends it, or is refused before the app is built.
      const authorized = (renewal || deletion) && refusal === null;
      if (!authorized) {
        const refused = this.#spend(record, now);
        if (refused !== null) return refused;
      }
      if (deletion) {
        // Another tenant's token, or the operator's, answers the admin gate's 401.
        if (refusal !== null) return refusalResponse(refusal);
        route = "delete";
        return await this.#deleteSelf();
      }
      // An authorized renewal whose owner is no longer listed, as the entry decided, is refused
      // (finding L2, ADR 0024); only after the admin token, so a renewal without it learns
      // nothing of the owner and meets the admin gate's 401 (the lead's ruling lead-c10-2). A
      // renewal that arrives without the decision is refused too.
      if (authorized && request.headers.get(OWNER_ALLOWED_HEADER) !== "true") {
        return ownerNotAllowed({ [OWNER_REFUSED_HEADER]: "1" });
      }
      this.#served ??= this.#build(record);
      const building = this.#served;
      let served: Served;
      try {
        served = await building;
      } catch (error) {
        // The next request tries again.
        if (this.#served === building) this.#served = undefined;
        route = "build";
        throw error;
      }
      if (renewal) {
        route = "renew";
        return await served.renew(request);
      }
      return await served.fetch(request);
    } catch (error) {
      this.#log.error("tenant_request_failed", {
        tenant: this.#digest(),
        route,
        // An error from the app can carry fixture data in its message, so only its class is
        // logged; a build's or a renewal's comes from this object and keeps its message.
        ...(route === "app" ? { error_class: describe(error).error_class } : describe(error)),
      });
      return Response.json({ error: "internal_error" }, { status: 500 });
    }
  }

  /** Called once, by the hosted entry only, through RPC: stores the tenant and its first state. */
  async provision(request: ProvisionRequest): Promise<void> {
    const record = checkRecord({
      digest: request.digest,
      base_url: request.baseUrl,
      admin_token_digest: request.adminTokenDigest,
      created_ms: request.createdMs,
      expires_ms: request.expiresMs,
      ttl_ms: request.ttlMs,
      max_expires_ms: request.maxExpiresMs,
      request_budget: request.requestBudget,
      budget_window_ms: request.budgetWindowMs,
    });
    if (record === null) throw new TypeError("A tenant's provisioning request is incomplete.");
    if (DurableObjectStore.exists(this.#storage) || this.#stored() !== null) {
      throw new Error("This object already holds a tenant.");
    }
    try {
      const store = new DurableObjectStore(this.#storage);
      await store.setBaseline(starterSnapshot(record.created_ms));
      this.#storage.transactionSync(() => {
        this.#sql(`CREATE TABLE ${TENANT_TABLE} (key TEXT PRIMARY KEY, value TEXT NOT NULL)`);
        this.#sql(
          `INSERT INTO ${TENANT_TABLE} (key, value) VALUES (?, ?)`,
          TENANT_KEY,
          JSON.stringify(record),
        );
      });
      await this.#storage.setAlarm(record.expires_ms);
    } catch (error) {
      // The id was never handed out, so the storage goes back to empty.
      this.#record = undefined;
      this.#served = undefined;
      this.#usage = undefined;
      try {
        await this.#storage.deleteAll();
        this.#forget();
      } catch (cleanup) {
        this.#log.error("tenant_provision_cleanup_failed", {
          tenant: record.digest,
          ...describe(cleanup),
        });
      }
      throw error;
    }
    this.#record = record;
  }

  /**
   * The alarm, at the tenant's expiry: deletes the storage, the alarm included, and then tells the
   * directory, so that a failure leaves the registry row for the operator to see. An alarm that
   * finds the expiry moved (a renewal raced it) sets itself again. A failure is logged and
   * thrown, so the runtime retries the alarm (ADR 0013). A failed deletion is retried with it,
   * reading the storage again. Telling the directory is retried only as far as it can be:
   * `deleteAll` has removed the alarm by then, and the digest it would report is kept in memory
   * only, so a retry may never come or may find an object that forgot it; the directory's hourly
   * sweep then removes the row once it is an hour past its expiry, within two hours of it.
   *
   * It also runs at once after a self-deletion's tombstone, which sets it to now, and finishes a
   * deletion that was interrupted after the tombstone (step C14): it tells the directory first and
   * deletes the storage after, so a directory that cannot be told throws while the storage and the
   * alarm still exist, and the retries survive an eviction. It first waits on the queue of
   * renewals and self-deletions, so it never races a self-deletion to the directory.
   */
  async alarm(): Promise<void> {
    // Guards two races with a self-deletion: an alarm that re-arms itself at the old expiry while
    // the self-deletion awaits setAlarm(now), and an alarm that reaches the directory before the
    // self-deletion does. Untested: no test reproduces either on demand (the lead's ruling
    // lead-c14-1).
    await this.#renewals;
    if (this.#unreported !== null) {
      await this.#reportExpiry(this.#unreported);
      return;
    }
    const record = this.#stored();
    if (record === null) return;
    const tombstoned = this.#deleted || record.deleted === true;
    if (!tombstoned && Date.now() < record.expires_ms) {
      // The tenant lives on (a renewal moved its expiry), so its count is written now too.
      this.#writeUsage();
      await this.#storage.setAlarm(record.expires_ms);
      return;
    }
    if (tombstoned) {
      await this.#reportExpiry(record.digest);
      await this.#deleteStorage(record.digest, "tenant_expiry_failed");
      return;
    }
    await this.#deleteStorage(record.digest, "tenant_expiry_failed");
    this.#unreported = record.digest;
    await this.#reportExpiry(record.digest);
  }

  /**
   * Called by the hosted entry only, through RPC: deletes the storage at once; whether it held a
   * tenant. The caller removes the registry row afterwards, so a failure here leaves it in sight.
   */
  async destroy(): Promise<boolean> {
    const held = this.#hasTables();
    await this.#deleteStorage(this.#record?.digest ?? null, "tenant_delete_failed");
    return held;
  }

  /** Deletes the storage; requests answer 404 meanwhile, and a failure keeps nothing cached. */
  async #deleteStorage(digest: string | null, failure: string): Promise<void> {
    this.#ending = true;
    try {
      await this.#storage.deleteAll();
    } catch (error) {
      this.#log.error(failure, { tenant: digest, step: "delete_storage", ...describe(error) });
      this.#record = undefined;
      this.#served = undefined;
      this.#usage = undefined;
      throw error;
    } finally {
      this.#ending = false;
    }
    this.#forget();
  }

  async #reportExpiry(digest: string): Promise<void> {
    try {
      this.#injectRegistryFault();
      await this.#directory().expired(digest);
    } catch (error) {
      this.#log.error("tenant_expiry_failed", {
        tenant: digest,
        step: "registry",
        ...describe(error),
      });
      throw error;
    }
    this.#unreported = null;
  }

  /**
   * The tenant's budget in its current window, through RPC: a surface for the tests to inspect,
   * which the Worker never calls; null when the object holds no tenant. It writes nothing, but it
   * moves the in-memory count to the current window when the last one has ended.
   */
  budget(): BudgetUsage | null {
    const record = this.#stored();
    if (record === null || this.#gone()) return null;
    const usage = this.#currentUsage(record, Date.now());
    return { window: usage.window, used: usage.used, refused: usage.refused };
  }

  /**
   * Why the admin gate refuses a renewal or a deletion, or null when it passes (ADR 0014): the same
   * Origin, Host, and token checks as the app's admin API, made here before the budget, so that
   * only the tenant's own admin can renew or delete past it. A request that fails them spends the
   * budget like any request, and is refused: a renewal by the app's gate, a deletion here.
   */
  #adminCheck(request: Request, record: TenantRecord, path: string) {
    return adminRefusal(
      { method: request.method, path, headers: request.headers },
      record.base_url,
      fromHex(record.admin_token_digest),
    );
  }

  /** A deletion of the tenant by its own admin, after the renewals and deletions before it. */
  #deleteSelf(): Promise<Response> {
    const deletion = this.#renewals.then(() => this.#deleteSelfOnce());
    this.#renewals = deletion.catch(() => {});
    return deletion;
  }

  /** Whether the tenant is being deleted, or a self-deletion has written its tombstone. */
  #gone(): boolean {
    return this.#ending || this.#deleted;
  }

  /**
   * Writes the tombstone first (the stored record expired, and the alarm set to now), so that from
   * then on any instance of the object answers 404 and the alarm finishes the deletion if this one
   * cannot; then removes the registry row, which frees the tenant's live place under its owner's or
   * the pool's caps and everyone's, and leaves every daily creation count as it was; then deletes
   * the storage, the alarm included, and answers 204 (steps C12 and C14, the lead's ruling
   * lead-cp5-1). If the tombstone cannot be written, nothing else changes, the tenant serves on, and
   * the deletion answers 500 and can be sent again whole. A failure after it answers 500 too, but
   * the tenant is dead from the tombstone on: this instance answers 404 for good (`#deleted`), and
   * the alarm removes the row and the storage that are left.
   */
  async #deleteSelfOnce(): Promise<Response> {
    const record = this.#stored();
    if (record === null || this.#gone() || Date.now() >= record.expires_ms) {
      return tenantNotFound();
    }
    // Every request answers 404 from here on, and no renewal is taken.
    this.#ending = true;
    try {
      await this.#tombstone(record);
    } catch (error) {
      this.#ending = false;
      throw error;
    }
    this.#deleted = true;
    this.#injectRegistryFault();
    const removed = await this.#directory().remove(record.digest);
    if (removed === null) {
      // The registry no longer held the tenant's row: the operator deleted the tenant meanwhile,
      // or the directory's sweep removed the row.
      this.#log.warn("tenant_delete_unregistered", {
        tenant: record.digest,
        step: "registry_row_missing",
      });
    }
    await this.#deleteStorage(record.digest, "tenant_delete_failed");
    this.#log.info("tenant_deleted", {
      tenant: record.digest,
      creator: removed?.creator ?? null,
      owner: removed?.owner ?? null,
      by: "tenant",
    });
    return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
  }

  /**
   * Marks the tenant as expired and deleted, in storage, and sets its alarm to now, so that any later instance
   * answers 404 and the alarm finishes the deletion if the self-deletion cannot. The alarm is set
   * first: if that fails, nothing has changed, and an alarm set without the expired record finds
   * the tenant alive and sets itself back to the expiry. A failure is logged and thrown.
   */
  async #tombstone(record: TenantRecord): Promise<void> {
    const now = Date.now();
    try {
      if (this.#fault === "tombstone") throw new Error("TEST_ONLY_FAIL_SELF_DELETE is tombstone.");
      await this.#storage.setAlarm(now);
      this.#sql(
        `UPDATE ${TENANT_TABLE} SET value = ? WHERE key = ?`,
        JSON.stringify({ ...record, expires_ms: now, deleted: true }),
        TENANT_KEY,
      );
    } catch (error) {
      this.#log.error("tenant_delete_failed", {
        tenant: record.digest,
        step: "tombstone",
        ...describe(error),
      });
      throw error;
    }
  }

  /** Throws when the test-only `registry` fault is set (step C14), before a registry call. */
  #injectRegistryFault(): void {
    if (this.#fault === "registry") throw new Error("TEST_ONLY_FAIL_SELF_DELETE is registry.");
  }

  /**
   * Counts a request against the tenant's budget, or refuses it once the budget of its window is
   * spent: 429 with `Retry-After` until the window ends (ADR 0015). The count is kept in memory and
   * written every 100 requests and at the alarm, so an eviction loses at most 99 (ADR 0015); a
   * refused request is not counted and writes nothing.
   */
  #spend(record: TenantRecord, now: number): Response | null {
    const usage = this.#currentUsage(record, now);
    if (usage.used >= record.request_budget) {
      usage.refused++;
      const { endsMs } = budgetWindow(record.created_ms, now, record.budget_window_ms);
      this.#log.info("tenant_request_refused", {
        tenant: record.digest,
        reason: "budget_exceeded",
        window: usage.window,
      });
      return Response.json(
        { error: "budget_exceeded" },
        {
          status: 429,
          headers: {
            "Retry-After": String(retryAfterSeconds(endsMs, now)),
            [BUDGET_UNTIL_HEADER]: String(endsMs),
          },
        },
      );
    }
    usage.used++;
    if (usage.used - usage.written >= BUDGET_WRITE_EVERY) this.#writeUsage();
    return null;
  }

  /** The count of the window `now` falls in, read from storage once and then kept in memory. */
  #currentUsage(record: TenantRecord, now: number): Usage {
    const { index } = budgetWindow(record.created_ms, now, record.budget_window_ms);
    if (this.#usage === undefined) {
      const [row] = this.#sql<{ value: string }>(
        `SELECT value FROM ${TENANT_TABLE} WHERE key = ?`,
        USAGE_KEY,
      );
      let stored: { window?: unknown; used?: unknown } = {};
      try {
        stored = row === undefined ? {} : JSON.parse(row.value);
      } catch {
        // An unreadable count starts again from zero, the same as an eviction before a write.
        this.#log.warn("budget_unreadable", { tenant: record.digest });
      }
      const window = Number.isSafeInteger(stored.window) ? (stored.window as number) : index;
      const used = Number.isSafeInteger(stored.used) ? (stored.used as number) : 0;
      this.#usage = { window, used, written: used, refused: 0 };
    }
    if (this.#usage.window !== index) {
      this.#usage = { window: index, used: 0, written: 0, refused: 0 };
    }
    return this.#usage;
  }

  /** Writes the count when it changed since it was last written. */
  #writeUsage(): void {
    const usage = this.#usage;
    if (usage === undefined || usage.used === usage.written || this.#gone()) return;
    if (this.#stored() === null) return;
    this.#sql(
      `INSERT INTO ${TENANT_TABLE} (key, value) VALUES (?, ?) ` +
        "ON CONFLICT (key) DO UPDATE SET value = excluded.value",
      USAGE_KEY,
      JSON.stringify({ window: usage.window, used: usage.used }),
    );
    usage.written = usage.used;
  }

  /** A renewal, after the ones before it. */
  #renew(): Promise<Response> {
    const renewal = this.#renewals.then(() => this.#renewOnce());
    this.#renewals = renewal.catch(() => {});
    return renewal;
  }

  async #renewOnce(): Promise<Response> {
    const record = this.#stored();
    const now = Date.now();
    if (record === null || this.#gone() || now >= record.expires_ms) return tenantNotFound();
    // 24 hours from now, never past 7 days from creation, and never earlier than it was.
    const expiresMs = Math.max(
      record.expires_ms,
      Math.min(now + record.ttl_ms, record.max_expires_ms),
    );
    // The directory first: if it cannot be told, nothing changes and the renewal can be retried.
    const registered = await this.#directory().renewed(record.digest, expiresMs);
    // A tenant that the registry does not hold, or that expired or was deleted meanwhile, is not
    // renewed: nothing is written, and the line says the two disagreed.
    if (!registered || this.#record !== record || this.#gone()) {
      this.#log.warn("registry_mismatch", {
        tenant: record.digest,
        step: "renew",
        registered,
      });
      return tenantNotFound();
    }
    const renewed = { ...record, expires_ms: expiresMs };
    this.#sql(
      `UPDATE ${TENANT_TABLE} SET value = ? WHERE key = ?`,
      JSON.stringify(renewed),
      TENANT_KEY,
    );
    this.#record = renewed;
    await this.#storage.setAlarm(expiresMs);
    return Response.json(
      {
        expires_at: isoTime(expiresMs),
        // The cap: no later renewal can move it.
        max_lifetime_reached: expiresMs >= record.max_expires_ms,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  }

  async #build(record: TenantRecord): Promise<Served> {
    const store = new DurableObjectStore(this.#storage);
    const log = tenantAppLogger(record.digest);
    const config: CoreConfig = { publicBaseUrl: record.base_url, logLevel: "warn" };
    const tokenDigest = fromHex(record.admin_token_digest);
    const mock = await createMockApp({
      store,
      config,
      log,
      adminTokenDigest: tokenDigest,
      maxRequestBodyBytes: HOSTED_MAX_REQUEST_BODY_BYTES,
      fixtureLimits: HOSTED_FIXTURE_LIMITS,
      // Any tenant registers any redirect URI, so a sign-in that leaves the caller's own machine
      // asks first, where ORCID would redirect (ADR 0025).
      redirectInterstitial: true,
    });
    const getPath = (request: Request) => mock.app.getPath(request);
    return {
      getPath,
      fetch: mock.fetch,
      renew: withAdminGate(() => this.#renew(), { getPath, config, tokenDigest, log }),
    };
  }

  /**
   * The stored record, read once and then kept: every change to it happens in this object, which
   * updates the copy. Reads only, so a never-provisioned or deleted object writes nothing.
   */
  #stored(): TenantRecord | null {
    if (this.#record !== undefined) return this.#record;
    const tables = this.#sql<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('meta', ?)",
      TENANT_TABLE,
    );
    if (tables.length < 2) {
      this.#record = null;
      return null;
    }
    const [row] = this.#sql<{ value: string }>(
      `SELECT value FROM ${TENANT_TABLE} WHERE key = ?`,
      TENANT_KEY,
    );
    let parsed: unknown = null;
    try {
      parsed = row === undefined ? null : JSON.parse(row.value);
    } catch {
      parsed = null;
    }
    const record = checkRecord(parsed);
    if (record === null) throw new Error("This tenant's stored record is unreadable.");
    this.#record = record;
    return record;
  }

  /** The tenant's digest when its record is known, for a log line; null otherwise. */
  #digest(): string | null {
    return this.#record?.digest ?? null;
  }

  /** Whether the storage holds a store or a record, read without parsing anything. */
  #hasTables(): boolean {
    return (
      this.#sql<{ name: string }>(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('meta', ?)",
        TENANT_TABLE,
      ).length > 0
    );
  }

  #forget(): void {
    this.#record = null;
    this.#served = undefined;
    this.#usage = undefined;
  }

  #sql<T extends Record<string, SqlStorageValue>>(
    query: string,
    ...bindings: SqlStorageValue[]
  ): T[] {
    return this.#storage.sql.exec<T>(query, ...bindings).toArray();
  }
}
