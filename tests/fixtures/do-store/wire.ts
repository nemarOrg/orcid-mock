// The wire format between tests/store-durable-object.test.ts, in Bun, and the test Worker's Durable
// Object, in workerd, where the real DurableObjectStore runs (tests/fixtures/do-store/worker.ts).
// It is a transport, not a stand-in: every Store call becomes one request and is executed by the
// store inside workerd, and its result or error comes back unchanged.
//
// JSON cannot carry NaN or the infinities, which the clock cases of the contract pass on purpose,
// so non-finite numbers travel as a tagged object. Errors travel by name, so a ClockRangeError
// thrown in workerd is a ClockRangeError in the test.
import { StoredRecordError, StoreVersionError } from "../../../src/store/durable-object";
import { ClockRangeError, type Store } from "../../../src/store/types";

/** Every method of the Store interface; the type below fails to compile when one is missing. */
export const STORE_METHODS = [
  "getUser",
  "listUsers",
  "insertUser",
  "upsertUser",
  "deleteUser",
  "getClient",
  "listClients",
  "upsertClient",
  "putCode",
  "consumeCode",
  "putTokens",
  "getAccessToken",
  "getRefreshToken",
  "rotateRefresh",
  "revoke",
  "putSession",
  "getSession",
  "deleteSession",
  "nextPutCode",
  "nextMintSeq",
  "clockOffsetMs",
  "advanceClock",
  "getSigningKey",
  "putSigningKeyIfAbsent",
  "setBaseline",
  "reset",
] as const satisfies ReadonlyArray<keyof Store>;

export type StoreMethod = (typeof STORE_METHODS)[number];
export const ALL_STORE_METHODS_LISTED: [Exclude<keyof Store, StoreMethod>] extends [never]
  ? true
  : never = true;

export function isStoreMethod(name: unknown): name is StoreMethod {
  return typeof name === "string" && (STORE_METHODS as readonly string[]).includes(name);
}

/** A thrown error as it crosses the wire. */
export interface WireError {
  name: string;
  message: string;
}

/** What the Durable Object answers to every operation. */
export type WireResult = { ok: true; value?: unknown } | { ok: false; error: WireError };

const NON_FINITE = "$nonFiniteNumber";

/** JSON, except that NaN, Infinity, and -Infinity survive the trip. */
export function encode(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) =>
    typeof item === "number" && !Number.isFinite(item) ? { [NON_FINITE]: String(item) } : item,
  );
}

export function decode(text: string): unknown {
  return JSON.parse(text, (_key, item: unknown) => {
    if (typeof item === "object" && item !== null && NON_FINITE in item) {
      return Number((item as Record<typeof NON_FINITE, string>)[NON_FINITE]);
    }
    return item;
  });
}

export function errorToWire(error: unknown): WireError {
  return error instanceof Error
    ? { name: error.name, message: error.message }
    : { name: "Error", message: String(error) };
}

const ERROR_CLASSES: Record<string, new (message: string) => Error> = {
  ClockRangeError,
  StoreVersionError,
  StoredRecordError,
  RangeError,
  TypeError,
  SyntaxError,
};

/** The error the store threw in workerd, rebuilt as the same class in the test. */
export function errorFromWire({ name, message }: WireError): Error {
  const known = ERROR_CLASSES[name];
  if (known) return new known(message);
  const error = new Error(message);
  error.name = name;
  return error;
}
