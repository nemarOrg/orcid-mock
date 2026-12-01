// Storage that orcid-mock 1.1.0 wrote with a signing key in it (tests/fixtures/do-storage-v1-key/,
// made by the `v1.1.0` tag's own code, with the key material replaced by the example key of RFC
// 7515, Appendix A.2): this release's self-hosted Worker (path 3) loads that key, publishes its
// public half at /oauth/jwks, and signs ID tokens with it (Architecture Decision Record (ADR) 0012;
// the lead's ruling lead-b4-2). tests/worker-persistence.test.ts opens 1.1.0 storage without a key.
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { decodeProtectedHeader, importJWK, jwtVerify } from "jose";
import { RFC7515_A2_KEY } from "./fixtures/do-storage-v1-key/rfc7515-key";
import {
  bundleWorker,
  type RunningWorker,
  readWranglerConfig,
  startWorker,
} from "./helpers/workerd";

setDefaultTimeout(60_000);

const FIXTURE = join(import.meta.dir, "fixtures", "do-storage-v1-key");
/** A test value, 40 visible ASCII characters; never a real secret. */
const ADMIN_TOKEN = "worker-test-admin-token-0123456789abcdef";
const CLIENT = {
  client_id: "APP-ORCIDMOCK000001",
  client_secret: "orcid-mock-secret",
  redirect_uri: "http://localhost:3000/callback",
};

interface FixtureFacts {
  public_base_url: string;
  signed_in: { orcid: string; client_id: string };
  signing_key: { kid: string };
}

let workDir: string;
let facts: FixtureFacts;
let worker: RunningWorker;

beforeAll(async () => {
  workDir = await mkdtemp(join(tmpdir(), "orcid-mock-do-storage-v1-key-"));
  facts = (await Bun.file(join(FIXTURE, "expected.json")).json()) as FixtureFacts;
  // A copy, because opening the storage writes to it; the committed files never change.
  const persistDir = join(workDir, "storage");
  await cp(join(FIXTURE, "storage"), persistDir, { recursive: true });
  worker = await startWorker({
    bundle: await bundleWorker(join(workDir, "out")),
    compatibilityDate: (await readWranglerConfig()).compatibility_date as string,
    bindings: { PUBLIC_BASE_URL: facts.public_base_url, ADMIN_TOKEN },
    persistDir,
  });
});

afterAll(async () => {
  await worker?.stop();
  await rm(workDir, { recursive: true, force: true });
});

async function publishedKeys(): Promise<Array<Record<string, unknown>>> {
  const response = await worker.fetch("/oauth/jwks");
  expect(response.status).toBe(200);
  return ((await response.json()) as { keys: Array<Record<string, unknown>> }).keys;
}

describe("storage persisted by orcid-mock 1.1.0 with a signing key", () => {
  test("publishes the stored key's public half, under its kid, and nothing private", async () => {
    const [key, ...others] = await publishedKeys();
    expect(others).toEqual([]);
    expect(key).toMatchObject({
      kty: "RSA",
      kid: facts.signing_key.kid,
      n: RFC7515_A2_KEY.n,
      e: RFC7515_A2_KEY.e,
    });
    for (const member of ["d", "p", "q", "dp", "dq", "qi"]) expect(key).not.toHaveProperty(member);
  });

  test("signs an ID token with the stored private key, and keeps it", async () => {
    const query = new URLSearchParams({
      client_id: CLIENT.client_id,
      response_type: "code",
      scope: "openid",
      redirect_uri: CLIENT.redirect_uri,
      login_as: facts.signed_in.orcid,
    });
    const signIn = await worker.fetch(`/oauth/authorize?${query}`, { redirect: "manual" });
    expect(signIn.status).toBe(302);
    const code = new URL(signIn.headers.get("location") ?? "").searchParams.get("code") ?? "";
    const exchanged = await worker.fetch("/oauth/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        redirect_uri: CLIENT.redirect_uri,
        client_id: CLIENT.client_id,
        client_secret: CLIENT.client_secret,
      }).toString(),
    });
    expect(exchanged.status).toBe(200);
    const { id_token } = (await exchanged.json()) as { id_token: string };
    expect(decodeProtectedHeader(id_token).kid).toBe(facts.signing_key.kid);
    // Only the RFC key's private half can have made a signature that its public half verifies.
    const publicKey = await importJWK(
      { kty: "RSA", n: RFC7515_A2_KEY.n, e: RFC7515_A2_KEY.e },
      "RS256",
    );
    const { payload } = await jwtVerify(id_token, publicKey, {
      issuer: facts.public_base_url,
      audience: CLIENT.client_id,
    });
    expect(payload.sub).toBe(facts.signed_in.orcid);
    // No new key was made for the sign-in.
    expect((await publishedKeys()).map((key) => key.kid)).toEqual([facts.signing_key.kid]);
  });
});
