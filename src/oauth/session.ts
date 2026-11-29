// The browser session that lets `prompt=none` sign a user in silently.
import type { Context } from "hono";
import { getCookie, setCookie } from "hono/cookie";
import type { AppEnv } from "../app";
import { serverNowMs } from "../clock";
import type { Session } from "../store/types";

export const SESSION_COOKIE = "orcid_mock_session";

/** orcid-mock choice: ORCID's session lifetime is not documented. */
export const SESSION_TTL_MS = 24 * 60 * 60 * 1000;

/**
 * The cookie's `Path`: the pathname of PUBLIC_BASE_URL without its trailing slash, or `/` when that
 * pathname is `/` (ADR 0013). A browser sends the full path, the prefix a proxy strips included,
 * so a mock under `/orcid` keeps its cookie to itself on a shared origin; that is hygiene, not an
 * isolation boundary.
 * A pathname that holds `;` also gives `/`: RFC 6265, section 4.1.1, excludes `;` from a path
 * value, and the URL parser leaves it unencoded, so `https://host/a;Domain=evil.test` would
 * otherwise add a `Domain` attribute to the cookie. Every other character a pathname can hold is
 * already percent-encoded by the parser, so this is the one that can end the attribute.
 * https://www.rfc-editor.org/rfc/rfc6265#section-4.1.1
 */
export function sessionCookiePath(publicBaseUrl: string): string {
  const path = new URL(publicBaseUrl).pathname.replace(/\/+$/, "");
  return path === "" || path.includes(";") ? "/" : path;
}

/** The session the request's cookie names, if it exists and has not expired at server time. */
export async function currentSession(c: Context<AppEnv>): Promise<Session | null> {
  const id = getCookie(c, SESSION_COOKIE);
  if (id === undefined || id === "") return null;
  const { store } = c.get("deps");
  const session = await store.getSession(id);
  if (!session) return null;
  if ((await serverNowMs(store)) >= session.expires_at_ms) {
    await store.deleteSession(id);
    return null;
  }
  return session;
}

/** Signs `orcid` in: stores a session, replaces the one the request carried, sets the cookie. */
export async function startSession(
  c: Context<AppEnv>,
  orcid: string,
  authTimeMs: number,
): Promise<Session> {
  const { store } = c.get("deps");
  const previous = getCookie(c, SESSION_COOKIE);
  if (previous !== undefined && previous !== "") await store.deleteSession(previous);
  const session: Session = {
    id: crypto.randomUUID(),
    orcid,
    auth_time_ms: authTimeMs,
    expires_at_ms: (await serverNowMs(store)) + SESSION_TTL_MS,
  };
  await store.putSession(session);
  const { publicBaseUrl } = c.get("deps").config;
  setCookie(c, SESSION_COOKIE, session.id, {
    httpOnly: true,
    sameSite: "Lax",
    path: sessionCookiePath(publicBaseUrl),
    // orcid-mock choice: behind an https public URL the cookie never travels over plain http.
    secure: publicBaseUrl.startsWith("https:"),
  });
  return session;
}
