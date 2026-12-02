// What the hosted Worker entry keeps per isolate, and the wiring that src/hosted.ts, the one file
// that imports `cloudflare:workers` (ADR 0023), hands to its default export and its two classes.
// Nothing here runs at module scope: src/hosted.ts calls `createIsolate` once when the isolate
// loads the module, which makes only maps and closures, as Workers allow (ADR 0002).
import { createRemoteJWKSet, type JWTVerifyGetKey } from "jose";
import { createLogger, type Logger } from "../log";
import { DIRECTORY_NAME } from "./directory";
import { deriveTenantKeys, type TenantKeys } from "./ids";
import { BudgetRefusals } from "./quotas";
import { RefusalTally } from "./refusals";
import { AllowedOwners, type RouterDeps, TenantOwners } from "./router";
import type { HostedEnv } from "./settings";
import type { DirectoryStub } from "./types";

/** The directory object, for a class that has the Worker's bindings. */
export function directoryOf(env: HostedEnv): DirectoryStub {
  const namespace = env.DIRECTORY;
  if (namespace === undefined) throw new Error("The DIRECTORY Durable Object binding is not set.");
  return namespace.get(namespace.idFromName(DIRECTORY_NAME));
}

/** Deletes a tenant object's storage by its object id, for the directory's sweep. */
export function tenantDestroyerOf(env: HostedEnv): (objectId: string) => Promise<boolean> {
  return (objectId) => {
    const namespace = env.HOSTED_TENANT;
    if (namespace === undefined) {
      return Promise.reject(new Error("The HOSTED_TENANT Durable Object binding is not set."));
    }
    return namespace.get(namespace.idFromString(objectId)).destroy();
  };
}

/** The isolate's state and the router's dependencies. */
export interface Isolate {
  log: Logger;
  deps: RouterDeps;
}

/**
 * The isolate's state: the issuer's key sets, which `jose` caches after its first fetch; the keys
 * derived from `TENANT_ID_KEY`, derived once and again only when the secret changes; the refusals
 * not yet written to the directory; the tenants seen refused for their budget; the owners of the
 * tenants whose renewals were checked, and the listed owners' pseudonyms; and the messages already
 * logged, so that each is logged once. None holds a tenant's state.
 */
export function createIsolate(): Isolate {
  const log = createLogger("info");
  const keySets = new Map<string, JWTVerifyGetKey>();
  let derived: { secret: string; keys: Promise<TenantKeys> } | null = null;
  const logged = new Set<string>();
  const logOnce = (key: string, write: () => void): void => {
    if (logged.has(key)) return;
    logged.add(key);
    write();
  };
  const deps: RouterDeps = {
    keySet(url) {
      let keys = keySets.get(url);
      if (keys === undefined) {
        keys = createRemoteJWKSet(new URL(url));
        keySets.set(url, keys);
      }
      return keys;
    },
    keys(tenantIdKey) {
      if (derived === null || derived.secret !== tenantIdKey) {
        const keys = deriveTenantKeys(tenantIdKey);
        derived = { secret: tenantIdKey, keys };
        // A derivation that fails is not kept, so the next request derives again.
        keys.catch(() => {
          if (derived?.keys === keys) derived = null;
        });
      }
      return derived.keys;
    },
    log,
    refusals: new RefusalTally(),
    budgetRefusals: new BudgetRefusals(),
    tenantOwners: new TenantOwners(),
    allowedOwners: new AllowedOwners(),
    misconfigured(message) {
      logOnce(`misconfigured:${message}`, () => log.error("misconfigured", { message }));
      return Response.json({ error: "misconfigured", message }, { status: 500 });
    },
    testOnly() {
      logOnce("test_only", () =>
        log.warn("test_only_settings", { message: "A TEST_ONLY_ setting is in use." }),
      );
    },
  };
  return { log, deps };
}
