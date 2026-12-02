// A test issuer of OpenID Connect tokens shaped like GitHub Actions' (the claims of GitHub's OIDC
// reference: https://docs.github.com/en/actions/reference/security/oidc), for the hosted tests.
// It is configuration, not a stand-in for the code under test: the hosted Worker verifies its
// tokens with the same `jose` calls it makes for GitHub's, fetching the keys over HTTP from
// `{issuer}/.well-known/jwks` as it would GitHub's, because the test points the Worker's
// test-only `TEST_ONLY_OIDC_ISSUER` setting here. Production never sets that setting, and the
// Worker refuses it unless its `PUBLIC_BASE_URL` is a loopback or `.test` address.
import { exportJWK, generateKeyPair, SignJWT } from "jose";

/** The key id the issuer publishes and signs with. */
const KID = "orcid-mock-test-issuer";

export interface TokenOptions {
  audience?: string;
  /** GitHub sends the repository id as a string of digits. */
  repositoryId?: string;
  /** The id of the repository's owner, an organization or a user; a string of digits too. */
  ownerId?: string;
  /** The workflow's ref path, `{owner}/{repository}/.github/workflows/{file}@{ref}`. */
  workflowRef?: string;
  /** Seconds relative to now. */
  issuedAt?: number;
  expiresIn?: number;
  /** Claims to leave out of the token, such as `exp`. */
  omit?: string[];
  /** Claims to set or replace, such as another `iss`. */
  claims?: Record<string, unknown>;
}

export interface TestIssuer {
  /** The issuer, `http://127.0.0.1:{port}`, without a trailing slash. */
  url: string;
  /** A token signed with the issuer's RS256 key. */
  token(opts?: TokenOptions): Promise<string>;
  /** A token signed with HS256 under `secret`, which no key the issuer publishes can verify. */
  hs256Token(secret: string, opts?: TokenOptions): Promise<string>;
  stop(): void;
}

/** The repository id the tests create with unless they say otherwise. */
export const TEST_REPOSITORY_ID = "12345678";
/**
 * The owner id the tests create with unless they say otherwise, which their Workers allow
 * (`ALLOWED_OWNER_IDS`, ADR 0024).
 */
export const TEST_OWNER_ID = "9087654321";

export async function startTestIssuer(defaultAudience: string): Promise<TestIssuer> {
  const { privateKey, publicKey } = await generateKeyPair("RS256", { extractable: true });
  const jwk = { ...(await exportJWK(publicKey)), kid: KID, alg: "RS256", use: "sig" };
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      return new URL(request.url).pathname === "/.well-known/jwks"
        ? Response.json({ keys: [jwk] })
        : new Response("not found", { status: 404 });
    },
  });
  const url = `http://127.0.0.1:${server.port}`;

  const payload = (opts: TokenOptions): Record<string, unknown> => {
    const now = Math.floor(Date.now() / 1000);
    const repositoryId = opts.repositoryId ?? TEST_REPOSITORY_ID;
    const claims: Record<string, unknown> = {
      iss: url,
      aud: opts.audience ?? defaultAudience,
      sub: `repo:example-org/repo-${repositoryId}:ref:refs/heads/main`,
      repository: `example-org/repo-${repositoryId}`,
      repository_id: repositoryId,
      repository_owner: "example-org",
      repository_owner_id: opts.ownerId ?? TEST_OWNER_ID,
      ref: "refs/heads/main",
      workflow_ref:
        opts.workflowRef ??
        `example-org/repo-${repositoryId}/.github/workflows/ci.yml@refs/heads/main`,
      // Before now whatever the issue time, so that a test of `iat` meets the `iat` check.
      nbf: now - 5,
      iat: now + (opts.issuedAt ?? 0),
      exp: now + (opts.expiresIn ?? 300),
      ...opts.claims,
    };
    for (const name of opts.omit ?? []) delete claims[name];
    return claims;
  };

  return {
    url,
    token: (opts = {}) =>
      new SignJWT(payload(opts))
        .setProtectedHeader({ alg: "RS256", typ: "JWT", kid: KID })
        .sign(privateKey),
    hs256Token: (secret, opts = {}) =>
      new SignJWT(payload(opts))
        .setProtectedHeader({ alg: "HS256", typ: "JWT", kid: KID })
        .sign(new TextEncoder().encode(secret)),
    stop: () => server.stop(true),
  };
}
