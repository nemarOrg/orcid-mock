// A test Worker whose Durable Object hosts the real DurableObjectStore on SQLite-backed storage and
// serves it over fetch, for tests/store-durable-object.test.ts. It is bundled with
// `wrangler deploy --dry-run` and run in workerd through Miniflare, so every Store call executes
// inside the runtime Cloudflare uses.
//
// The Worker routes `/objects/{name}/{operation}` to the object `idFromName(name)`, so each test
// can take a fresh object. The operations:
// - `call`: one Store method, `{ method, args }` in the wire format of ./wire.ts.
// - `reopen`: opens a new DurableObjectStore on the same storage, as a new instance would.
// - `exists`: DurableObjectStore.exists, which must not write.
// - `sql`: one raw statement on the object's storage, so a test can read `schema_version`, or
//   plant a record that an older or newer release could have written, without the store's help.
import {
  type DurableObjectSqlStorage,
  DurableObjectStore,
  type SqlStorageValue,
} from "../../../src/store/durable-object";
import { decode, encode, errorToWire, isStoreMethod, type WireResult } from "./wire";

interface DurableObjectStateLike {
  storage: DurableObjectSqlStorage;
}

interface DurableObjectNamespaceLike {
  idFromName(name: string): unknown;
  get(id: unknown): { fetch(request: Request): Promise<Response> };
}

interface Env {
  STORE: DurableObjectNamespaceLike;
}

function answer(result: WireResult): Response {
  return new Response(encode(result), { headers: { "content-type": "application/json" } });
}

/** Runs one operation and answers its value, or the error it threw, by name. */
async function settle(operation: () => unknown): Promise<Response> {
  try {
    return answer({ ok: true, value: await operation() });
  } catch (error) {
    return answer({ ok: false, error: errorToWire(error) });
  }
}

export class StoreHost {
  readonly #storage: DurableObjectSqlStorage;
  #store: DurableObjectStore | null = null;

  constructor(state: DurableObjectStateLike, _env: Env) {
    this.#storage = state.storage;
  }

  /** Opened on first use, so `exists` and `sql` can look at storage no store has touched. */
  #open(): DurableObjectStore {
    this.#store ??= new DurableObjectStore(this.#storage);
    return this.#store;
  }

  async fetch(request: Request): Promise<Response> {
    const operation = new URL(request.url).pathname.split("/").at(-1);
    switch (operation) {
      case "call": {
        const { method, args } = decode(await request.text()) as {
          method: unknown;
          args: unknown[];
        };
        if (!isStoreMethod(method)) return new Response("unknown Store method", { status: 404 });
        return settle(() => {
          const store = this.#open();
          const bound = store[method] as (...args: unknown[]) => Promise<unknown>;
          return bound.apply(store, args);
        });
      }
      case "reopen":
        return settle(() => {
          this.#store = new DurableObjectStore(this.#storage);
        });
      case "exists":
        return settle(() => DurableObjectStore.exists(this.#storage));
      case "sql": {
        const { query, bindings } = decode(await request.text()) as {
          query: string;
          bindings: SqlStorageValue[];
        };
        return settle(() => this.#storage.sql.exec(query, ...bindings).toArray());
      }
      default:
        return new Response("unknown operation", { status: 404 });
    }
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const match = /^\/objects\/([^/]+)\/[a-z]+$/.exec(new URL(request.url).pathname);
    if (!match?.[1]) return new Response("not found", { status: 404 });
    return env.STORE.get(env.STORE.idFromName(match[1])).fetch(request);
  },
};
