// Tenant ids, digests, and creator and owner pseudonyms of the hosted mode (Architecture Decision
// Records (ADRs) 0013, 0015, and 0024): pure functions on Web Crypto, tested with real inputs. The
// known answers below were computed independently with OpenSSL, not with this code:
//
//   K=000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f
//   printf %s 'orcid-mock/v1/tenant-id-tag' | openssl dgst -sha256 -mac HMAC -macopt hexkey:$K
//   printf %s 'orcid-mock/v1/creator'       | openssl dgst -sha256 -mac HMAC -macopt hexkey:$K
//   printf %s 'orcid-mock/v1/owner'         | openssl dgst -sha256 -mac HMAC -macopt hexkey:$K
//   printf %s f0f1f2f3f4f5f6f7f8f9fafbfcfdfeff | xxd -r -p \
//     | openssl dgst -sha256 -mac HMAC -macopt hexkey:<tag key>
//   printf %s 12345678 | openssl dgst -sha256 -mac HMAC -macopt hexkey:<creator key>
//   printf %s 12345678 | openssl dgst -sha256 -mac HMAC -macopt hexkey:<owner key>
//   printf %s <id> | xxd -r -p | openssl dgst -sha256
import { describe, expect, test } from "bun:test";
import {
  creatorPseudonym,
  deriveTenantKeys,
  fromHex,
  isTenantDigest,
  isTenantIdKey,
  mintTenantId,
  ownerPseudonym,
  type TenantKeys,
  tenantDigest,
  tenantIdTag,
  toHex,
  verifyTenantId,
} from "../src/hosted/ids";

/** A fixed test key, never a real secret. */
const KEY = "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f";
const RANDOM = "f0f1f2f3f4f5f6f7f8f9fafbfcfdfeff";
/** HMAC-SHA-256(tag key, RANDOM), whose first 16 bytes are the tag. */
const TAG_HMAC = "e017d9de05aa532b5af57f515df27fbdc951f46c38876d12d7f35465a39671db";
const ID = `${RANDOM}${TAG_HMAC.slice(0, 32)}`;
const DIGEST = "ee215f0bc65f730befe236888568a832941ab8872783b723300b5d7a50003eec";
/** HMAC-SHA-256(creator key, "12345678"). */
const PSEUDONYM = "d8eca0bdf78b1a3108f9d80b6e02f48f87f720ba3555bbcc3d9a9e4c2f0aa7a5";
/** HMAC-SHA-256(owner key, "12345678"): the same decimal id as an owner, under its own key. */
const OWNER_PSEUDONYM = "45046f6b76b9cbb1e4b317eb8d6f48a1c700702a4951e9554d1e4e31e467c819";
/**
 * The scheme before the lead's ruling lead-c1-3: HMAC-SHA-256(K, "creator:12345678"). Its first 16
 * bytes were a valid tag for the 16 bytes "creator:12345678" when tags were computed under K
 * itself (the advisor's finding 4).
 */
const OLD_PSEUDONYM = "9d2f08ae4b7d58e5d33278ed3edec02fffb1a0caf062fd9517f80c52ca3fd453";
const CREATOR_BYTES_HEX = toHex(new TextEncoder().encode("creator:12345678"));

const keys = (): Promise<TenantKeys> => deriveTenantKeys(KEY);

describe("tenant ids under a fixed key (known answers)", () => {
  test("the tag is the first 16 bytes of HMAC-SHA-256 under the derived tag key", async () => {
    expect(toHex(await tenantIdTag(await keys(), fromHex(RANDOM)))).toBe(TAG_HMAC.slice(0, 32));
    expect(await verifyTenantId(await keys(), ID)).toBe(true);
  });

  test("the digest is SHA-256 over the id's 32 bytes", async () => {
    expect(await tenantDigest(ID)).toBe(DIGEST);
    expect(isTenantDigest(DIGEST)).toBe(true);
  });

  test("the pseudonym is HMAC-SHA-256 under the derived creator key over the decimal id", async () => {
    expect(await creatorPseudonym(await keys(), "12345678")).toBe(PSEUDONYM);
  });

  test("the owner pseudonym is HMAC-SHA-256 under the derived owner key, not the creator key", async () => {
    expect(await ownerPseudonym(await keys(), "12345678")).toBe(OWNER_PSEUDONYM);
    expect(OWNER_PSEUDONYM).not.toBe(PSEUDONYM);
  });

  test("finding 4: the old pseudonym's first half is no tag for `creator:12345678`", async () => {
    // Under the raw key K this id verified; under the derived tag key it must not.
    const forged = `${CREATOR_BYTES_HEX}${OLD_PSEUDONYM.slice(0, 32)}`;
    expect(await verifyTenantId(await keys(), forged)).toBe(false);
    const forgedFromNew = `${CREATOR_BYTES_HEX}${PSEUDONYM.slice(0, 32)}`;
    expect(await verifyTenantId(await keys(), forgedFromNew)).toBe(false);
  });
});

describe("what verifies and what does not", () => {
  test("a minted id verifies, has the id's shape, and differs every time", async () => {
    const k = await keys();
    const [a, b] = await Promise.all([mintTenantId(k), mintTenantId(k)]);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(a).not.toBe(b);
    expect(await verifyTenantId(k, a)).toBe(true);
    expect(await verifyTenantId(k, b)).toBe(true);
  });

  test("every single changed character, in the random part or the tag, fails", async () => {
    const k = await keys();
    for (let i = 0; i < ID.length; i++) {
      const flipped = ID.slice(0, i) + (ID[i] === "0" ? "1" : "0") + ID.slice(i + 1);
      expect(await verifyTenantId(k, flipped)).toBe(false);
    }
  });

  test("an uppercase, percent-encoded, short, long, or padded form fails", async () => {
    const k = await keys();
    const encoded = [...ID].map((char) => `%${char.charCodeAt(0).toString(16)}`).join("");
    for (const form of [
      ID.toUpperCase(),
      // One letter uppercased: the id ends in a letter.
      `${ID.slice(0, 63)}${ID.slice(63).toUpperCase()}`,
      encoded,
      `${ID.slice(0, 10)}%${ID.charCodeAt(10).toString(16)}${ID.slice(11)}`,
      ID.slice(0, 62),
      `${ID}00`,
      ` ${ID}`,
      `${ID}\n`,
      "",
    ]) {
      expect(await verifyTenantId(k, form)).toBe(false);
    }
  });

  test("an id made under another key fails", async () => {
    const other = await deriveTenantKeys("ff".repeat(32));
    expect(await verifyTenantId(other, ID)).toBe(false);
  });
});

describe("the key and the inputs are checked", () => {
  test("TENANT_ID_KEY is 64 hexadecimal characters, in either case", async () => {
    expect(isTenantIdKey(KEY)).toBe(true);
    expect(isTenantIdKey(KEY.toUpperCase())).toBe(true);
    expect(isTenantIdKey(KEY.slice(0, 63))).toBe(false);
    expect(isTenantIdKey(`${KEY}0`)).toBe(false);
    expect(isTenantIdKey(`${KEY.slice(0, 63)}g`)).toBe(false);
    // The same key in uppercase derives the same keys.
    const upper = await deriveTenantKeys(KEY.toUpperCase());
    expect(await verifyTenantId(upper, ID)).toBe(true);
    await expect(deriveTenantKeys(KEY.slice(0, 63))).rejects.toThrow(RangeError);
  });

  test("a repository id is decimal digits, and a digest needs a valid id", async () => {
    await expect(creatorPseudonym(await keys(), "12a")).rejects.toThrow(RangeError);
    await expect(creatorPseudonym(await keys(), "")).rejects.toThrow(RangeError);
    await expect(ownerPseudonym(await keys(), "12a")).rejects.toThrow(RangeError);
    await expect(ownerPseudonym(await keys(), "")).rejects.toThrow(RangeError);
    await expect(tenantDigest(ID.toUpperCase())).rejects.toThrow(RangeError);
    expect(isTenantDigest(DIGEST.toUpperCase())).toBe(false);
  });
});
