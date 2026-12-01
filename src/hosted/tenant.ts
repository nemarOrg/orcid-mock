// One hosted tenant: the app of this mock of the Open Researcher and Contributor ID (ORCID) service
// on the Durable Object store of its own object, with the base URL, the admin-token digest, and the
// expiry that its creation stored (Architecture Decision Records (ADRs) 0013 to 0015).
//
// A tenant exists only once the hosted entry has provisioned it through the `provision` remote
// procedure call (RPC), which a forwarded request can never reach (the lead's ruling lead-c1-3).
// Until then, and once its expiry has passed, every forwarded request answers 404 and writes
// nothing: the object asks whether its tables exist before it opens its store, because opening a
// store creates its schema (ADR 0012). Its alarm, set at its expiry, tells the directory and
// deletes its storage with `deleteAll`; `POST {base URL}/__admin/renew`, with the tenant's admin
// token, moves the expiry and the alarm.
import { withAdminGate } from "../admin-gate";
import type { FetchHandler } from "../app";
import { createMockApp } from "../bootstrap";
import type { CoreConfig } from "../config";
import { FixtureError, parseUsersFile } from "../fixtures/load";
import { STARTER_USERS_FILE } from "../fixtures/starter";
import { createLogger, type LogFields, type Logger } from "../log";
import { DurableObjectStore, type SqlStorageValue } from "../store/durable-object";
import type { Snapshot } from "../store/types";
import { isoTime } from "./directory";
import { fromHex, isTenantDigest } from "./ids";
import type { DirectoryStub, HostedStorage, ProvisionRequest } from "./types";

/** A hosted tenant's request-body cap, 256 KiB, under path 3's 2 MiB (ADR 0015). */
export const HOSTED_MAX_REQUEST_BODY_BYTES = 256 * 1024;

/** A hosted tenant's fixture limits, under ADR 0016's, as it allows (ADR 0015). */
export const HOSTED_FIXTURE_LIMITS = { users: 200, clients: 5 } as const;

/** The renewal route, under the tenant's base URL; orcid-mock's own, with no ORCID counterpart. */
export const RENEW_PATH = "/__admin/renew";

/** The table that holds what the creation stored; the store's own tables are ADR 0012's. */
const TENANT_TABLE = "hosted_tenant";
const TENANT_KEY = "tenant";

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
}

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
    isTime(r.max_expires_ms)
  ) {
    return {
      digest: r.digest,
      base_url: r.base_url,
      admin_token_digest: r.admin_token_digest,
      created_ms: r.created_ms,
      expires_ms: r.expires_ms,
      ttl_ms: r.ttl_ms,
      max_expires_ms: r.max_expires_ms,
    };
  }
  return null;
}

/** The answer for a tenant that does not exist, has expired, or was deleted: the router's own. */
export function tenantNotFound(): Response {
  return Response.json({ error: "not_found" }, { status: 404 });
}

/** `log` with `fields` added to every line. */
function withFields(log: Logger, fields: LogFields): Logger {
  const at =
    (level: keyof Logger) =>
    (event: string, extra?: LogFields): void =>
      log[level](event, { ...fields, ...extra });
  return { debug: at("debug"), info: at("info"), warn: at("warn"), error: at("error") };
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
}

export class HostedTenant {
  readonly #storage: HostedStorage;
  readonly #directory: () => DirectoryStub;
  readonly #log: Logger;
  /** The stored record: undefined until read, null when the object holds no tenant. */
  #record: TenantRecord | null | undefined;
  /** The app, built on the first live request; a build that fails is not kept. */
  #served: Promise<Served> | undefined;

  constructor(storage: HostedStorage, opts: HostedTenantOptions) {
    this.#storage = storage;
    this.#directory = opts.directory;
    this.#log = opts.log ?? createLogger("info");
  }

  /** A forwarded request, its path already stripped of the base path and `/t/{id}`. */
  async fetch(request: Request): Promise<Response> {
    const record = this.#stored();
    if (record === null || Date.now() >= record.expires_ms) return tenantNotFound();
    this.#served ??= this.#build(record);
    const building = this.#served;
    let served: Served;
    try {
      served = await building;
    } catch (error) {
      // The next request tries again.
      if (this.#served === building) this.#served = undefined;
      this.#log.error("tenant_build_failed", {
        tenant: record.digest,
        error_class: error instanceof Error ? error.name : typeof error,
        message: error instanceof Error ? error.message : String(error),
      });
      return Response.json({ error: "internal_error" }, { status: 500 });
    }
    if (request.method === "POST" && served.getPath(request) === RENEW_PATH) {
      return served.renew(request);
    }
    return served.fetch(request);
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
      this.#forget();
      try {
        await this.#storage.deleteAll();
      } catch (cleanup) {
        this.#log.error("tenant_provision_cleanup_failed", {
          tenant: record.digest,
          message: cleanup instanceof Error ? cleanup.message : String(cleanup),
        });
      }
      throw error;
    }
    this.#record = record;
  }

  /**
   * The alarm, at the tenant's expiry: tells the directory and deletes the storage, the alarm
   * included. An alarm that finds the expiry moved (a renewal raced it) sets itself again. A
   * failure throws, so the runtime retries the alarm (at least once, ADR 0013).
   */
  async alarm(): Promise<void> {
    const record = this.#stored();
    if (record === null) return;
    if (Date.now() < record.expires_ms) {
      await this.#storage.setAlarm(record.expires_ms);
      return;
    }
    await this.#directory().expired(record.digest);
    this.#forget();
    await this.#storage.deleteAll();
  }

  /** Called by the hosted entry only, through RPC: deletes the storage at once. */
  async destroy(): Promise<boolean> {
    const held = this.#stored() !== null;
    this.#forget();
    await this.#storage.deleteAll();
    return held;
  }

  async #renew(): Promise<Response> {
    const record = this.#stored();
    const now = Date.now();
    if (record === null || now >= record.expires_ms) return tenantNotFound();
    // 24 hours from now, never past 7 days from creation, and never earlier than it was.
    const expiresMs = Math.max(
      record.expires_ms,
      Math.min(now + record.ttl_ms, record.max_expires_ms),
    );
    // The directory first: if it cannot be told, nothing changes and the renewal can be retried.
    await this.#directory().renewed(record.digest, expiresMs);
    const renewed = { ...record, expires_ms: expiresMs };
    this.#sql(
      `UPDATE ${TENANT_TABLE} SET value = ? WHERE key = ?`,
      JSON.stringify(renewed),
      TENANT_KEY,
    );
    this.#record = renewed;
    await this.#storage.setAlarm(expiresMs);
    return Response.json({ expires_at: isoTime(expiresMs) });
  }

  async #build(record: TenantRecord): Promise<Served> {
    const store = new DurableObjectStore(this.#storage);
    // The tenant's lines carry its digest. Below `warn`, the app would log one line per request
    // with its path, which can hold fixture iDs, and ADR 0015 logs no fixture data.
    const log = withFields(createLogger("warn"), { tenant: record.digest });
    const config: CoreConfig = { publicBaseUrl: record.base_url, logLevel: "warn" };
    const tokenDigest = fromHex(record.admin_token_digest);
    const mock = await createMockApp({
      store,
      config,
      log,
      adminTokenDigest: tokenDigest,
      maxRequestBodyBytes: HOSTED_MAX_REQUEST_BODY_BYTES,
      fixtureLimits: HOSTED_FIXTURE_LIMITS,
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

  #forget(): void {
    this.#record = null;
    this.#served = undefined;
  }

  #sql<T extends Record<string, SqlStorageValue>>(
    query: string,
    ...bindings: SqlStorageValue[]
  ): T[] {
    return this.#storage.sql.exec<T>(query, ...bindings).toArray();
  }
}
