// Turns a parsed users file into a Snapshot, and a single user (admin API) into a StoredUser.
// Explicit iDs are reserved first, the rest are minted from a hash of the user's identity so that
// adding a user never changes anyone else's iD, and every missing put-code comes from one counter.
// Validation is bounded (ADR 0016): a record over MAX_RECORD_VALUES never reaches Zod, and a
// validation stops collecting at MAX_ISSUES.
import type { z } from "zod";
import { isValidOrcidId, mintOrcidId } from "../orcid-id";
import type { Snapshot, Store, StoredClient, StoredUser } from "../store/types";
import {
  crossRecordIssues,
  crossUserIssues,
  deprecationIssues,
  FixtureClient,
  type FixtureUser,
  FixtureUser as FixtureUserSchema,
  formatCount,
  formatPath,
  type Issue,
  MAX_ISSUES,
  MAX_RECORD_VALUES,
  type PathSegment,
  PUT_CODE_SECTIONS,
  type RawIssue,
  UsersFile,
  type UsersFileData,
  UsersFileEnvelope,
} from "./schema";

/** The first put-code assigned when no fixture put-code is higher. */
export const MIN_PUT_CODE = 1000;

/**
 * The number of JSON values in `value`: every object, array, string, number, boolean, and null,
 * `value` itself included. It walks without recursion and returns as soon as the count passes
 * `stopAbove`, so it visits at most about that many values on any input, however deep, and ends
 * on a cyclic object too; a result above `stopAbove` means only "more".
 * Opening an object copies its values first (`Object.values`, which JavaScriptCore runs faster
 * than a `for...in` that stops early), so the work is that bound plus the width of the widest
 * object opened, which for parsed JSON is bounded by the size of the input.
 */
export function countJsonValues(value: unknown, stopAbove = MAX_RECORD_VALUES): number {
  let count = 1;
  const pending = [value];
  while (pending.length > 0) {
    const next = pending.pop();
    if (next === null || typeof next !== "object") continue;
    // Each child is counted when its parent is opened, so an array or object that is too large
    // is refused from its length alone, before any of its children is visited.
    const children: ReadonlyArray<unknown> = Array.isArray(next) ? next : Object.values(next);
    count += children.length;
    if (count > stopAbove) return count;
    for (const child of children) pending.push(child);
  }
  return count;
}

/**
 * The one issue for a record over MAX_RECORD_VALUES, at the record's own path, or undefined when
 * the record may go to Zod: it is within the limit, or it is not an object at all, which Zod
 * reports by its type without looking inside it.
 */
function sizeIssue(record: unknown, kind: "user" | "client", at: PathSegment[]): Issue | undefined {
  if (!isRecord(record) || countJsonValues(record) <= MAX_RECORD_VALUES) return undefined;
  return {
    path: formatPath(at),
    message: `A ${kind} holds at most ${formatCount(MAX_RECORD_VALUES)} JSON values (objects, arrays, strings, numbers, booleans, and nulls); this one holds more`,
  };
}

/**
 * The list a validation reports: unchanged below MAX_ISSUES; otherwise the first MAX_ISSUES, then
 * one root issue saying validation stopped. Applying it twice changes nothing.
 */
export function boundIssues(issues: Issue[]): Issue[] {
  if (issues.length < MAX_ISSUES) return issues;
  return [
    ...issues.slice(0, MAX_ISSUES),
    {
      path: "",
      message: `Validation stopped after ${formatCount(MAX_ISSUES)} issues; there may be more, so fix these and validate again`,
    },
  ];
}

function toIssue(issue: RawIssue): Issue {
  return { path: formatPath(issue.path), message: issue.message };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** A users file that failed validation; the message lists its issues, one per line. */
export class FixtureError extends Error {
  override name = "FixtureError";
  constructor(
    readonly issues: ReadonlyArray<Issue>,
    source = "users file",
  ) {
    super(
      `Invalid ${source}:\n${issues.map((issue) => `  ${issue.path === "" ? "(root)" : issue.path}: ${issue.message}`).join("\n")}`,
    );
  }
}

export type LoadResult = { ok: true; snapshot: Snapshot } | { ok: false; issues: Issue[] };

export function zodIssues(error: {
  issues: ReadonlyArray<{ path: PropertyKey[]; message: string }>;
}): Issue[] {
  return error.issues.map((issue) => ({ path: formatPath(issue.path), message: issue.message }));
}

/** The seed for a user's minted iD: stable under reordering and under adding other users. */
function mintSeed(user: FixtureUser): string {
  const primary = user.emails?.find((email) => email.primary)?.email.toLowerCase() ?? "";
  return `${primary}|${user.name.given_names}|${user.name.family_name ?? ""}`;
}

function* putCodes(user: FixtureUser | StoredUser): Generator<number> {
  for (const section of PUT_CODE_SECTIONS) {
    for (const entry of user[section] ?? []) {
      if (entry.put_code !== undefined) yield entry.put_code;
    }
  }
}

function missingPutCodes(user: FixtureUser): number {
  let missing = 0;
  for (const section of PUT_CODE_SECTIONS) {
    for (const entry of user[section] ?? []) {
      if (entry.put_code === undefined) missing++;
    }
  }
  return missing;
}

/**
 * The issue for a file whose largest put-code leaves too few safe integers above it for the ones
 * the loader assigns and the counter that follows them, at the item that holds it: past
 * Number.MAX_SAFE_INTEGER two put-codes would be the same number.
 */
function putCodeRangeIssue(users: ReadonlyArray<FixtureUser>, largest: number): Issue {
  const message = `Too large: the put-codes assigned above it must stay within ${Number.MAX_SAFE_INTEGER}`;
  for (const [i, user] of users.entries()) {
    for (const section of PUT_CODE_SECTIONS) {
      const k = (user[section] ?? []).findIndex((entry) => entry.put_code === largest);
      if (k !== -1) return { path: formatPath(["users", i, section, k, "put_code"]), message };
    }
  }
  // Not reached: `largest` is a put-code of the file, since no file could need 2^53 new ones.
  return { path: "users", message };
}

/** Stamps dates and fills put-codes; the iD is already decided. */
function normalizeUser(
  user: FixtureUser,
  orcid: string,
  nowMs: number,
  allocPutCode: () => number,
): StoredUser {
  const stamps = { created_ms: nowMs, modified_ms: nowMs };
  const fill = <T extends { put_code?: number | undefined }>(entry: T) => ({
    ...entry,
    put_code: entry.put_code ?? allocPutCode(),
    ...stamps,
  });
  const {
    orcid: _fileOrcid,
    name,
    biography,
    emails,
    other_names,
    addresses,
    keywords,
    external_identifiers,
    researcher_urls,
    employments,
    educations,
    qualifications,
    works,
    fundings,
    peer_reviews,
    ...state
  } = user;
  return {
    orcid,
    ...state,
    name: { ...name, ...stamps },
    ...(biography !== undefined
      ? { biography: biography === null ? null : { ...biography, ...stamps } }
      : {}),
    ...(emails ? { emails: emails.map((email) => ({ ...email, ...stamps })) } : {}),
    ...(other_names ? { other_names: other_names.map(fill) } : {}),
    ...(addresses ? { addresses: addresses.map(fill) } : {}),
    ...(keywords ? { keywords: keywords.map(fill) } : {}),
    ...(external_identifiers ? { external_identifiers: external_identifiers.map(fill) } : {}),
    ...(researcher_urls ? { researcher_urls: researcher_urls.map(fill) } : {}),
    ...(employments ? { employments: employments.map(fill) } : {}),
    ...(educations ? { educations: educations.map(fill) } : {}),
    ...(qualifications ? { qualifications: qualifications.map(fill) } : {}),
    ...(works ? { works: works.map(fill) } : {}),
    ...(fundings ? { fundings: fundings.map(fill) } : {}),
    ...(peer_reviews ? { peer_reviews: peer_reviews.map(fill) } : {}),
  };
}

/** A fixture client with its defaults filled: the name is the client_id, member is false. */
export function normalizeClient(client: FixtureClient): StoredClient {
  return {
    client_id: client.client_id,
    client_secret: client.client_secret,
    name: client.name ?? client.client_id,
    redirect_uris: [...client.redirect_uris],
    member: client.member ?? false,
  };
}

export type ClientResult = { ok: true; client: StoredClient } | { ok: false; issues: Issue[] };

/**
 * Validates the body of `PUT /__admin/clients/{client_id}` by the users file's client rules, with
 * the path's client_id filled in, and fills the client's defaults.
 */
export function prepareClient(input: unknown, clientId: string): ClientResult {
  // Counted as sent, before the copy that adds the path's client_id.
  const tooLarge = sizeIssue(input, "client", []);
  if (tooLarge) return { ok: false, issues: [tooLarge] };
  const parsed = FixtureClient.safeParse(
    isRecord(input) ? { ...input, client_id: clientId } : input,
  );
  if (!parsed.success) return { ok: false, issues: boundIssues(zodIssues(parsed.error)) };
  return { ok: true, client: normalizeClient(parsed.data) };
}

type FileResult = { ok: true; file: UsersFileData } | { ok: false; issues: Issue[] };

/**
 * Validates a users file within both limits: the envelope first, then each record in file order
 * (clients, then users), stopping after the record that brings the issues to MAX_ISSUES; a record
 * over MAX_RECORD_VALUES gets one issue and never reaches Zod.
 * Below both limits the answer is exactly what `UsersFile` gives, issues and order included.
 */
function validateUsersFile(input: unknown): FileResult {
  const top = isRecord(input) ? input : {};
  // The envelope is shown each array of records as an empty one: its issues are the same, and
  // checking it never walks the records, which could be a million numbers.
  const shallow = isRecord(input) ? { ...input } : input;
  if (isRecord(shallow)) {
    for (const key of ["clients", "users"]) if (Array.isArray(shallow[key])) shallow[key] = [];
  }
  const envelope = UsersFileEnvelope.safeParse(shallow);
  const issues: Issue[] = envelope.success ? [] : zodIssues(envelope.error);
  let oversized = false;

  const checkRecords = <T>(
    key: "clients" | "users",
    kind: "user" | "client",
    schema: z.ZodType<T>,
  ): T[] => {
    const valid: T[] = [];
    const records = top[key];
    if (!Array.isArray(records)) return valid;
    for (let i = 0; i < records.length && issues.length < MAX_ISSUES; i++) {
      const tooLarge = sizeIssue(records[i], kind, [key, i]);
      if (tooLarge) {
        oversized = true;
        issues.push(tooLarge);
        continue;
      }
      const parsed = schema.safeParse(records[i]);
      if (parsed.success) {
        valid.push(parsed.data);
        continue;
      }
      // One record can hold a few issues per value; keep only what the list still has room for.
      for (const issue of parsed.error.issues) {
        if (issues.length >= MAX_ISSUES) break;
        issues.push({ path: formatPath([key, i, ...issue.path]), message: issue.message });
      }
    }
    return valid;
  };
  const clients = checkRecords("clients", "client", FixtureClient);
  const users = checkRecords("users", "user", FixtureUserSchema);

  if (oversized || issues.length >= MAX_ISSUES) return { ok: false, issues: boundIssues(issues) };
  if (!envelope.success || issues.length > 0) {
    // Every record is within the value limit and fewer than MAX_ISSUES issues were found, so the
    // whole file can go through Zod, which reports what it reported before the limits, in the
    // same order, with the cross-record rules wherever Zod runs them (it skips them after a type
    // error).
    const parsed = UsersFile.safeParse(input);
    return parsed.success
      ? { ok: true, file: parsed.data }
      : { ok: false, issues: boundIssues(zodIssues(parsed.error)) };
  }
  // Every record is valid: the cross-record rules, exactly as `UsersFile` runs them.
  const file = { ...envelope.data, clients, users };
  const cross = crossRecordIssues(file);
  if (cross.length > 0) return { ok: false, issues: boundIssues(cross.map(toIssue)) };
  return { ok: true, file };
}

/**
 * Validates a users file and builds the Snapshot: explicit iDs reserved, the rest minted in file
 * order, put-codes assigned from a counter that starts above the largest fixture put-code.
 */
export function parseUsersFile(input: unknown, nowMs: number): LoadResult {
  const validated = validateUsersFile(input);
  if (!validated.ok) return validated;
  const file = validated.file;

  const taken = new Set<string>();
  for (const user of file.users) {
    if (user.orcid) taken.add(user.orcid);
  }
  const orcids = file.users.map((user) => {
    if (user.orcid) return user.orcid;
    let attempt = 0;
    let candidate = mintOrcidId(mintSeed(user), attempt);
    while (taken.has(candidate)) candidate = mintOrcidId(mintSeed(user), ++attempt);
    taken.add(candidate);
    return candidate;
  });

  // Minted iDs are only known now, so the deprecation rules run on the resolved iDs.
  const deprecation = deprecationIssues(
    file.users.map((user, i) => ({
      orcid: orcids[i] as string,
      deprecated_to: user.deprecated_to,
    })),
  );
  if (deprecation.length > 0) return { ok: false, issues: boundIssues(deprecation.map(toIssue)) };

  let highest = MIN_PUT_CODE - 1;
  let missing = 0;
  for (const user of file.users) {
    for (const code of putCodes(user)) highest = Math.max(highest, code);
    missing += missingPutCodes(user);
  }
  // The counter ends at `highest + 1 + missing`, compared without leaving the safe range.
  if (highest > Number.MAX_SAFE_INTEGER - 1 - missing) {
    return { ok: false, issues: [putCodeRangeIssue(file.users, highest)] };
  }
  let counter = highest + 1;
  const allocPutCode = () => counter++;

  const users = file.users.map((user, i) =>
    normalizeUser(user, orcids[i] as string, nowMs, allocPutCode),
  );
  return {
    ok: true,
    snapshot: {
      users,
      clients: file.clients.map(normalizeClient),
      next_put_code: counter,
      next_mint_seq: 1,
    },
  };
}

export type PrepareResult =
  | { ok: true; user: StoredUser }
  | { ok: false; kind: "invalid"; issues: Issue[] }
  | { ok: false; kind: "conflict" };

/**
 * Validates one user against the same rules as the file, relative to what the store already
 * holds (duplicate email, duplicate put-code), then mints the iD and fills put-codes from the
 * store's counters.
 * `create` (POST) answers `conflict` when an explicit iD exists; `upsert` (PUT) takes the iD from
 * `pathOrcid` and compares against every other user, so replacing a user never conflicts with it.
 */
export async function prepareUser(
  store: Store,
  input: unknown,
  opts: { mode: "create" } | { mode: "upsert"; pathOrcid: string },
  nowMs: number,
): Promise<PrepareResult> {
  const pathOrcid = opts.mode === "upsert" ? opts.pathOrcid : undefined;
  if (pathOrcid !== undefined && !isValidOrcidId(pathOrcid)) {
    return {
      ok: false,
      kind: "invalid",
      issues: [{ path: "orcid", message: `The path ${pathOrcid} is not a valid ORCID iD` }],
    };
  }
  const tooLarge = sizeIssue(input, "user", []);
  if (tooLarge) return { ok: false, kind: "invalid", issues: [tooLarge] };
  const parsed = FixtureUserSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, kind: "invalid", issues: boundIssues(zodIssues(parsed.error)) };
  }
  const user = parsed.data;
  if (pathOrcid !== undefined && user.orcid && user.orcid !== pathOrcid) {
    return {
      ok: false,
      kind: "invalid",
      issues: [
        { path: "orcid", message: `Body orcid ${user.orcid} differs from the path ${pathOrcid}` },
      ],
    };
  }

  const existing = await store.listUsers();
  if (
    opts.mode === "create" &&
    user.orcid &&
    existing.some((other) => other.orcid === user.orcid)
  ) {
    return { ok: false, kind: "conflict" };
  }

  // The same rules as the file, with the new user placed after every other user in the store,
  // reporting only the new user's issues. The duplicate-iD rule never fires here: a create with a
  // stored iD was answered `conflict` above, and an upsert compares against the other users only.
  const others = existing.filter((other) => other.orcid !== pathOrcid);
  const candidate = { ...user, orcid: pathOrcid ?? user.orcid };
  const issues = crossUserIssues([...others, candidate], { from: others.length }).map((issue) => ({
    path: formatPath(issue.path.slice(2)),
    message: issue.message,
  }));
  if (issues.length > 0) return { ok: false, kind: "invalid", issues: boundIssues(issues) };

  let orcid = pathOrcid ?? user.orcid ?? "";
  if (orcid === "") {
    const seq = await store.nextMintSeq();
    let attempt = 0;
    orcid = mintOrcidId(`seq:${seq}`, attempt);
    while ((await store.getUser(orcid)) !== null) orcid = mintOrcidId(`seq:${seq}`, ++attempt);
  }

  // The deprecation rules on the resolved iD (the path's, the body's, or a minted one), against
  // every other user the store holds; at most one issue, the new user's.
  const deprecation = deprecationIssues([...others, { orcid, deprecated_to: user.deprecated_to }], {
    from: others.length,
  }).map((issue) => ({ path: formatPath(issue.path.slice(2)), message: issue.message }));
  if (deprecation.length > 0) return { ok: false, kind: "invalid", issues: deprecation };

  // Draw one put-code per missing one, skipping any already used by an explicit put-code.
  const used = new Set<number>(putCodes(user));
  for (const other of others) for (const code of putCodes(other)) used.add(code);
  const drawn: number[] = [];
  for (let need = missingPutCodes(user); need > 0; ) {
    const code = await store.nextPutCode();
    if (!used.has(code)) {
      drawn.push(code);
      need--;
    }
  }
  const stored = normalizeUser(user, orcid, nowMs, () => drawn.shift() as number);
  return { ok: true, user: stored };
}

/** A stored user in fixture form: the stamps are the store's, not part of the file format. */
export function toFixtureUser(user: StoredUser): FixtureUser {
  return stripStamps(user) as FixtureUser;
}

function stripStamps(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stripStamps);
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, inner] of Object.entries(value)) {
      if (key === "created_ms" || key === "modified_ms") continue;
      out[key] = stripStamps(inner);
    }
    return out;
  }
  return value;
}
