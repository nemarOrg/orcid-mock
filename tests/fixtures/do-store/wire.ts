// The wire format between tests/store-durable-object.test.ts, in Bun, and the test Worker's Durable
// Object, in workerd, where the real DurableObjectStore runs (tests/fixtures/do-store/worker.ts).
// It is a transport, not a stand-in: every Store call becomes one request and is executed by the
// store inside workerd, and its result or error comes back unchanged.
//
// JSON cannot carry NaN or the infinities, which the clock cases of the contract pass on purpose,
// so non-finite numbers travel as a tagged object. Errors travel by name, with their own fields
// (such as StoredRecordError's `kind` and `field`), so a ClockRangeError thrown in workerd is a
// ClockRangeError in the test.
import {
  RecordTooLargeError,
  StoredRecordError,
  StoreVersionError,
} from "../../../src/store/durable-object";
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
  /** The error's own fields with JSON scalar values, such as `kind`, `field`, or `storedVersion`. */
  details: Record<string, string | number | boolean | null>;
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
  if (!(error instanceof Error)) return { name: "Error", message: String(error), details: {} };
  const details: WireError["details"] = {};
  for (const [key, value] of Object.entries(error)) {
    if (key === "name" || key === "message" || key === "stack") continue;
    if (value === null || ["string", "number", "boolean"].includes(typeof value)) {
      details[key] = value as string | number | boolean | null;
    }
  }
  return { name: error.name, message: error.message, details };
}

type Details = WireError["details"];
const text = (details: Details, key: string): string => String(details[key]);
const textOrNull = (details: Details, key: string): string | null =>
  details[key] === null || details[key] === undefined ? null : String(details[key]);
const numberOrNull = (details: Details, key: string): number | null =>
  typeof details[key] === "number" ? details[key] : null;

/** Rebuilds each class the store can throw, with its own fields. */
const ERROR_CLASSES: Record<string, (message: string, details: Details) => Error> = {
  ClockRangeError: (message) => new ClockRangeError(message),
  StoreVersionError: (message, details) =>
    new StoreVersionError(message, numberOrNull(details, "storedVersion")),
  StoredRecordError: (message, details) =>
    new StoredRecordError(message, text(details, "kind"), textOrNull(details, "field")),
  RecordTooLargeError: (message, details) => {
    const error = new RecordTooLargeError(text(details, "what"), Number(details.bytes));
    error.message = message;
    return error;
  },
  RangeError: (message) => new RangeError(message),
  TypeError: (message) => new TypeError(message),
  SyntaxError: (message) => new SyntaxError(message),
};

/** The error the store threw in workerd, rebuilt as the same class in the test. */
export function errorFromWire({ name, message, details }: WireError): Error {
  const known = ERROR_CLASSES[name];
  if (known) return known(message, details);
  const error = new Error(message);
  error.name = name;
  return error;
}
