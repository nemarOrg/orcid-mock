// Tenant ids that authenticate themselves, their digests, and creator pseudonyms, for the hosted
// mode of this mock of the Open Researcher and Contributor ID (ORCID) service (Architecture Decision
// Record (ADR) 0013, as ADR 0015 amends it). orcid-mock's own scheme; ORCID has no tenants.
//
// The secret `TENANT_ID_KEY` is 32 bytes written as 64 hexadecimal characters. Decoded, it is the
// key `K`, which is never used directly as a key: three keys are derived from it with a hash-based
// message authentication code (HMAC) over a fixed label each, so that its uses can never yield
// each other's values (the lead's ruling lead-c1-3, after the advisor's finding 4; ADR 0024):
// - the tag key, HMAC-SHA-256(K, "orcid-mock/v1/tenant-id-tag");
// - the creator key, HMAC-SHA-256(K, "orcid-mock/v1/creator");
// - the owner key, HMAC-SHA-256(K, "orcid-mock/v1/owner").
// A tenant id is 16 random bytes followed by the first 16 bytes of HMAC-SHA-256 under the tag key
// over them, written as 64 lowercase hexadecimal characters. A creator pseudonym is HMAC-SHA-256
// under the creator key over the decimal repository id, and an owner pseudonym HMAC-SHA-256 under
// the owner key over the decimal id of the repository's owner, each in lowercase hexadecimal.
// Web Crypto only, and nothing at module scope (ADR 0002).

/** The label of the tag key. */
const TAG_LABEL = "orcid-mock/v1/tenant-id-tag";
/** The label of the creator key. */
const CREATOR_LABEL = "orcid-mock/v1/creator";
/** The label of the owner key (ADR 0024). */
const OWNER_LABEL = "orcid-mock/v1/owner";

/** The random part of a tenant id, and its tag, in bytes each. */
export const TENANT_ID_RANDOM_BYTES = 16;
export const TENANT_ID_TAG_BYTES = 16;

/** A tenant id as the router accepts it: 64 lowercase hexadecimal characters, nothing else. */
const TENANT_ID = /^[0-9a-f]{64}$/;
/** A tenant id's digest, and a creator or owner pseudonym: 64 lowercase hexadecimal characters. */
const SHA256_HEX = /^[0-9a-f]{64}$/;
/** `TENANT_ID_KEY` as configured: 64 hexadecimal characters, in either case. */
const TENANT_ID_KEY = /^[0-9a-fA-F]{64}$/;

const HMAC_SHA256 = { name: "HMAC", hash: "SHA-256" } as const;

/** The keys derived from `TENANT_ID_KEY`; `K` itself is not kept. */
export interface TenantKeys {
  tag: CryptoKey;
  creator: CryptoKey;
  owner: CryptoKey;
}

/** Whether `value` is a valid `TENANT_ID_KEY`: 64 hexadecimal characters. */
export function isTenantIdKey(value: string): boolean {
  return TENANT_ID_KEY.test(value);
}

/**
 * Whether `value` has the form of a tenant id's digest, or of a pseudonym: 64 lowercase
 * hexadecimal characters.
 */
export function isTenantDigest(value: string): boolean {
  return SHA256_HEX.test(value);
}

/** Lowercase hexadecimal of `bytes`. */
export function toHex(bytes: Uint8Array): string {
  let text = "";
  for (const byte of bytes) text += byte.toString(16).padStart(2, "0");
  return text;
}

/** The bytes of hexadecimal text of even length; the caller has checked its characters. */
export function fromHex(text: string): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(text.length / 2);
  for (let i = 0; i < bytes.length; i++)
    bytes[i] = Number.parseInt(text.slice(2 * i, 2 * i + 2), 16);
  return bytes;
}

const utf8 = (text: string) => new TextEncoder().encode(text);

function importHmacKey(raw: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  return crypto.subtle.importKey("raw", raw, HMAC_SHA256, false, ["sign"]);
}

async function hmac(
  key: CryptoKey,
  data: Uint8Array<ArrayBuffer>,
): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, data));
}

/** Derives the tag key, the creator key, and the owner key from a valid `TENANT_ID_KEY`. */
export async function deriveTenantKeys(tenantIdKey: string): Promise<TenantKeys> {
  if (!isTenantIdKey(tenantIdKey)) {
    throw new RangeError("TENANT_ID_KEY must be 64 hexadecimal characters");
  }
  const k = await importHmacKey(fromHex(tenantIdKey));
  const derive = async (label: string) => importHmacKey(await hmac(k, utf8(label)));
  const [tag, creator, owner] = await Promise.all([
    derive(TAG_LABEL),
    derive(CREATOR_LABEL),
    derive(OWNER_LABEL),
  ]);
  return { tag, creator, owner };
}

/** The tag of a tenant id's random part: the first 16 bytes of its HMAC under the tag key. */
export async function tenantIdTag(
  keys: TenantKeys,
  random: Uint8Array<ArrayBuffer>,
): Promise<Uint8Array<ArrayBuffer>> {
  if (random.length !== TENANT_ID_RANDOM_BYTES) {
    throw new RangeError(`a tenant id's random part is ${TENANT_ID_RANDOM_BYTES} bytes`);
  }
  return (await hmac(keys.tag, random)).slice(0, TENANT_ID_TAG_BYTES);
}

/** A new tenant id: 16 random bytes and their tag, in lowercase hexadecimal. */
export async function mintTenantId(keys: TenantKeys): Promise<string> {
  const random = crypto.getRandomValues(new Uint8Array(TENANT_ID_RANDOM_BYTES));
  return toHex(random) + toHex(await tenantIdTag(keys, random));
}

/**
 * Whether `id` is a tenant id this key made: exactly 64 lowercase hexadecimal characters whose last
 * 16 bytes are the tag of the first 16. The tag is compared in time that does not depend on where
 * it differs, an exclusive-or accumulated over every byte, because standard Web Crypto has no
 * timing-safe comparison and Cloudflare's `timingSafeEqual` is an extension that Bun lacks
 * (ADR 0013). Anything else, an uppercase or percent-encoded form included, is not a tenant id.
 */
export async function verifyTenantId(keys: TenantKeys, id: string): Promise<boolean> {
  if (!TENANT_ID.test(id)) return false;
  const bytes = fromHex(id);
  const expected = await tenantIdTag(keys, bytes.slice(0, TENANT_ID_RANDOM_BYTES));
  const presented = bytes.subarray(TENANT_ID_RANDOM_BYTES);
  let difference = 0;
  for (let i = 0; i < TENANT_ID_TAG_BYTES; i++) {
    difference |= (expected[i] ?? 0) ^ (presented[i] ?? 0);
  }
  return difference === 0;
}

/**
 * A tenant id's digest: SHA-256 over the id's 32 decoded bytes, in lowercase hexadecimal. It is the
 * registry's key, the parameter of `DELETE /tenants/{digest}`, and what the logs show, so nobody
 * needs the tenant id itself to find or delete a tenant (ADR 0015).
 */
export async function tenantDigest(id: string): Promise<string> {
  if (!TENANT_ID.test(id))
    throw new RangeError("a tenant id is 64 lowercase hexadecimal characters");
  return toHex(new Uint8Array(await crypto.subtle.digest("SHA-256", fromHex(id))));
}

/**
 * The creator pseudonym of a repository: HMAC-SHA-256 under the creator key over the decimal
 * repository id, in lowercase hexadecimal. Repository ids are sequential integers, so an unkeyed
 * digest could be reversed by enumeration; without `TENANT_ID_KEY` this cannot (ADR 0015).
 */
export async function creatorPseudonym(keys: TenantKeys, repositoryId: string): Promise<string> {
  if (!/^[0-9]+$/.test(repositoryId)) throw new RangeError("a repository id is a decimal integer");
  return toHex(await hmac(keys.creator, utf8(repositoryId)));
}

/**
 * The owner pseudonym of a GitHub owner, an organization or a user: HMAC-SHA-256 under the owner
 * key over its decimal id, in lowercase hexadecimal. Owner ids are public, but the logs and the
 * registry hold only this, so that rotating `TENANT_ID_KEY` unlinks them too (ADR 0024).
 */
export async function ownerPseudonym(keys: TenantKeys, ownerId: string): Promise<string> {
  if (!/^[0-9]+$/.test(ownerId)) throw new RangeError("an owner id is a decimal integer");
  return toHex(await hmac(keys.owner, utf8(ownerId)));
}
