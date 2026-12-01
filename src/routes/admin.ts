// The admin API: reset, health, the baseline, and the users and clients an app under test needs to
// register. Without a token unless one is configured (ADR 0014; the server binds 127.0.0.1 by
// default), and without CORS.
import { type Context, Hono } from "hono";
import { adminRefusal, refusalResponse } from "../admin-gate";
import type { AppEnv } from "../app";
import { adminError } from "../errors";
import {
  type PrepareResult,
  parseUsersFile,
  prepareClient,
  prepareUser,
  toFixtureUser,
} from "../fixtures/load";
import { ClockRangeError } from "../store/types";

type JsonBody = { ok: true; value: unknown } | { ok: false; response: Response };

/** Reads a JSON body; a wrong Content-Type or malformed JSON is a 400, never a 500. */
async function readJson(c: Context<AppEnv>): Promise<JsonBody> {
  const contentType = c.req.header("content-type") ?? "";
  if (!/^application\/(?:[\w.+-]+\+)?json\s*(?:;|$)/i.test(contentType)) {
    return {
      ok: false,
      response: adminError(c, 400, "invalid_request", [
        { path: "", message: "Content-Type must be application/json" },
      ]),
    };
  }
  try {
    return { ok: true, value: await c.req.json() };
  } catch {
    return {
      ok: false,
      response: adminError(c, 400, "invalid_request", [
        { path: "", message: "The request body is not valid JSON" },
      ]),
    };
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** The response for a user the store would not take: 400 with every issue, or 409. */
function rejection(c: Context<AppEnv>, prepared: Exclude<PrepareResult, { ok: true }>): Response {
  return prepared.kind === "conflict"
    ? adminError(c, 409, "conflict")
    : adminError(c, 400, "invalid_fixture", prepared.issues);
}

export function adminRoutes(): Hono<AppEnv> {
  const admin = new Hono<AppEnv>();

  // orcid-mock's own rules, not ORCID's: a web page must not be able to reset, rewrite, or read a
  // mock, and with a token configured nobody without it may either. The rules (the `Origin` and
  // `Host` rules of ADR 0009 and the token of ADR 0014) are in `adminRefusal`; `createMockApp`
  // applies them in front of Hono too, on the path as the router decodes it, so this middleware is
  // the second layer, for a request that reaches the router some other way.
  admin.use("*", async (c, next) => {
    const { config, adminTokenDigest } = c.get("deps");
    const refusal = await adminRefusal(
      { method: c.req.method, path: c.req.path, headers: c.req.raw.headers },
      config.publicBaseUrl,
      adminTokenDigest ?? null,
    );
    if (refusal !== null) return refusalResponse(refusal);
    await next();
  });

  async function counts(c: Context<AppEnv>) {
    const { store } = c.get("deps");
    return {
      status: "ok",
      users: (await store.listUsers()).length,
      clients: (await store.listClients()).length,
    };
  }

  admin.get("/health", async (c) => c.json(await counts(c)));

  admin.post("/reset", async (c) => {
    await c.get("deps").store.reset();
    return c.json(await counts(c));
  });

  // Replaces the baseline with a users file, as USERS_FILE sets it at start, and resets to it, so a
  // later reset returns here (ADR 0014): a Worker has no file system. The same loader, with the
  // same bounds (ADR 0016), validates it; a file that fails changes nothing.
  // orcid-mock's own endpoint, with no ORCID counterpart.
  admin.put("/baseline", async (c) => {
    const { store } = c.get("deps");
    const body = await readJson(c);
    if (!body.ok) return body.response;
    const loaded = parseUsersFile(body.value, Date.now());
    if (!loaded.ok) return adminError(c, 400, "invalid_fixture", loaded.issues);
    // `setBaseline` records the baseline and applies it as `reset` would, in one step (the Store
    // contract), so codes, tokens, sessions, and the clock offset go too.
    await store.setBaseline(loaded.snapshot);
    return c.json(await counts(c));
  });

  admin.get("/users", async (c) => {
    const users = await c.get("deps").store.listUsers();
    return c.json(users.map(toFixtureUser));
  });

  admin.get("/users/:orcid", async (c) => {
    const user = await c.get("deps").store.getUser(c.req.param("orcid"));
    return user ? c.json(toFixtureUser(user)) : adminError(c, 404, "not_found");
  });

  // Create only: an omitted or empty `orcid` mints one; an existing iD is a 409.
  admin.post("/users", async (c) => {
    const { store } = c.get("deps");
    const body = await readJson(c);
    if (!body.ok) return body.response;
    const prepared = await prepareUser(store, body.value, { mode: "create" }, Date.now());
    if (!prepared.ok) return rejection(c, prepared);
    if ((await store.insertUser(prepared.user)) === "conflict") {
      return adminError(c, 409, "conflict");
    }
    return c.json(toFixtureUser(prepared.user), 201);
  });

  // Upsert: the path iD wins, and a body `orcid` that differs from it is a 400.
  admin.put("/users/:orcid", async (c) => {
    const { store } = c.get("deps");
    const body = await readJson(c);
    if (!body.ok) return body.response;
    const prepared = await prepareUser(
      store,
      body.value,
      { mode: "upsert", pathOrcid: c.req.param("orcid") },
      Date.now(),
    );
    if (!prepared.ok) return rejection(c, prepared);
    const outcome = await store.upsertUser(prepared.user);
    return c.json(toFixtureUser(prepared.user), outcome === "created" ? 201 : 200);
  });

  admin.delete("/users/:orcid", async (c) => {
    const removed = await c.get("deps").store.deleteUser(c.req.param("orcid"));
    return removed ? c.body(null, 204) : adminError(c, 404, "not_found");
  });

  // Moves the server's clock forward so a test can expire a code or a token without sleeping.
  // The offset only governs validity checks; emitted timestamps stay wall time (src/clock.ts).
  // `reset` zeroes it. orcid-mock's own endpoint, with no ORCID counterpart.
  admin.post("/clock", async (c) => {
    const { store } = c.get("deps");
    const body = await readJson(c);
    if (!body.ok) return body.response;
    const seconds = isRecord(body.value) ? body.value.advance_seconds : undefined;
    if (typeof seconds !== "number" || !Number.isFinite(seconds) || seconds < 0) {
      return adminError(c, 400, "invalid_request", [
        { path: "advance_seconds", message: "Expected a finite, non-negative number of seconds" },
      ]);
    }
    try {
      return c.json({ offset_ms: await store.advanceClock(seconds) });
    } catch (error) {
      // An advance that would carry the clock past the end of the Date range.
      if (error instanceof ClockRangeError) {
        return adminError(c, 400, "invalid_request", [
          { path: "advance_seconds", message: error.message },
        ]);
      }
      throw error;
    }
  });

  admin.get("/clients", async (c) => c.json(await c.get("deps").store.listClients()));

  admin.get("/clients/:client_id", async (c) => {
    const client = await c.get("deps").store.getClient(c.req.param("client_id"));
    return client ? c.json(client) : adminError(c, 404, "not_found");
  });

  // Upsert a client, so an app under test on a random port can register its redirect_uri.
  admin.put("/clients/:client_id", async (c) => {
    const { store } = c.get("deps");
    const clientId = c.req.param("client_id");
    const body = await readJson(c);
    if (!body.ok) return body.response;

    const raw = body.value;
    if (isRecord(raw) && raw.client_id !== undefined && raw.client_id !== clientId) {
      return adminError(c, 400, "invalid_fixture", [
        { path: "client_id", message: `Body client_id differs from the path ${clientId}` },
      ]);
    }
    const prepared = prepareClient(raw, clientId);
    if (!prepared.ok) return adminError(c, 400, "invalid_fixture", prepared.issues);

    const outcome = await store.upsertClient(prepared.client);
    return c.json(prepared.client, outcome === "created" ? 201 : 200);
  });

  return admin;
}
