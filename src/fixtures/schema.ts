// The users-file schema: Zod is the source, the JSON Schema in fixtures/users.schema.json is
// generated from it, and a test fails when that file is stale.
// Snake_case field names transliterate ORCID's own (department_name, role_title, ...), so the
// record API's projection of them is mechanical. Strict objects, no transforms.
import { z } from "zod";
import { isValidOrcidId } from "../orcid-id";

// Workers forbid `new Function`, which Zod would otherwise use to compile parsers.
z.config({ jitless: true });

export type PathSegment = string | number;

/**
 * The most JSON values one user or client may hold: every object, array, string, number, boolean,
 * and null in it, the record itself included (the richest starter user holds 186).
 * orcid-mock's own rule, not ORCID's (ADR 0016): the loader counts a record before Zod parses it
 * and refuses one over the limit, so no record can make validation spend memory out of proportion.
 */
export const MAX_RECORD_VALUES = 5000;

/**
 * The most issues one validation (one users file, one admin request) collects; the reported list
 * holds the first this many and then one root issue saying validation stopped (ADR 0016).
 */
export const MAX_ISSUES = 100;

/**
 * The largest put-code a fixture or an admin request may give: 2^52, half of the safe integers.
 * The put-codes the mock assigns count up from the largest in the baseline, so this leaves more
 * than any mock can draw before two of them would be the same number. ORCID's own are far smaller.
 */
export const MAX_PUT_CODE = 2 ** 52;

/** A count as written in a message, such as `5,000`. */
export function formatCount(count: number): string {
  return count.toLocaleString("en-US");
}

/** A rule failure with its location as path segments, before it is formatted for a person. */
export interface RawIssue {
  path: PathSegment[];
  message: string;
}

export interface Issue {
  /** Dotted and bracketed, such as `users[1].emails[0].visibility`; empty for the root. */
  path: string;
  message: string;
}

/** Formats a Zod issue path as `users[1].emails[0].visibility`. */
export function formatPath(path: ReadonlyArray<PropertyKey>): string {
  let out = "";
  for (const segment of path) {
    if (typeof segment === "number") out += `[${segment}]`;
    else out += out === "" ? String(segment) : `.${String(segment)}`;
  }
  return out;
}

const ORCID_SHAPE = /^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/;

// Years 1900 to 2100 are the bounds of ORCID's v3.0 XSD: ORCID/orcid-model
// src/main/resources/common_3.0/common-3.0.xsd, the fuzzy-date types.
const FUZZY_DATE = /^(?:19\d{2}|20\d{2}|2100)(?:-(?:0[1-9]|1[0-2])(?:-(?:0[1-9]|[12]\d|3[01]))?)?$/;

function isRealDate(date: string): boolean {
  const [year, month, day] = date.split("-").map(Number);
  if (year === undefined || month === undefined || day === undefined) return true;
  // Day zero of the next month is the last day of this one.
  return day <= new Date(Date.UTC(year, month, 0)).getUTCDate();
}

// A shape used in more than one place carries an `id`, so the generated JSON Schema defines it
// once under `$defs` and points at it, instead of inlining a copy at every use.
export const FuzzyDate = z
  .string()
  .regex(FUZZY_DATE, "Expected YYYY, YYYY-MM, or YYYY-MM-DD with a year from 1900 to 2100")
  .refine(isRealDate, "Not a real calendar date")
  .meta({ id: "FuzzyDate" });

export const Visibility = z.enum(["public", "limited", "private"]).meta({ id: "Visibility" });
export type Visibility = z.output<typeof Visibility>;

const PutCode = z
  .int()
  .positive()
  .max(MAX_PUT_CODE)
  .meta({
    id: "PutCode",
    description: "Assigned at load from a counter when omitted; unique within its section",
  })
  .optional();
const DisplayIndex = z.int().nonnegative().meta({ id: "DisplayIndex" }).optional();
const OptionalString = z.string().nullish();
const OptionalUrl = z.url().nullish();
const CountryCode = z
  .string()
  .regex(/^[A-Z]{2}$/, "Expected an ISO 3166-1 alpha-2 country code")
  .meta({ id: "CountryCode" });

/** An item that carries a put-code, a visibility, and a display index in ORCID. */
function item<T extends z.ZodRawShape>(shape: T) {
  return z.strictObject({
    put_code: PutCode,
    ...shape,
    visibility: Visibility,
    display_index: DisplayIndex,
  });
}

// The fields of an external identifier, shared by the identifiers on a record (which are items)
// and by the ids on a work, funding, affiliation, or review (which are not).
const externalIdFields = {
  external_id_type: z.string().min(1),
  external_id_value: z.string().min(1),
  external_id_url: OptionalUrl,
  external_id_relationship: z.enum(["self", "part-of", "version-of", "funded-by"]).nullish(),
};

export const ExternalId = z.strictObject(externalIdFields).meta({ id: "ExternalId" });

export const Organization = z
  .strictObject({
    name: z.string().min(1),
    address: z.strictObject({
      city: z.string().min(1),
      region: OptionalString,
      country: CountryCode,
    }),
    disambiguated_organization: z
      .strictObject({
        disambiguated_organization_identifier: z.string().min(1),
        disambiguation_source: z.string().min(1),
      })
      .nullish(),
  })
  .meta({ id: "Organization" });

const TranslatedTitle = z
  .strictObject({ value: z.string().min(1), language_code: z.string().min(1) })
  .meta({ id: "TranslatedTitle" })
  .nullish();

export const Name = z.strictObject({
  given_names: z.string().min(1),
  family_name: OptionalString,
  credit_name: OptionalString,
  visibility: Visibility,
});

export const Biography = z.strictObject({ content: z.string().min(1), visibility: Visibility });

// ORCID's email items have no put-code (the wire value is null).
export const Email = z.strictObject({
  email: z.email(),
  primary: z.boolean(),
  verified: z.boolean(),
  visibility: Visibility,
});

export const OtherName = item({ content: z.string().min(1) });
export const Address = item({ country: CountryCode });
export const Keyword = item({ content: z.string().min(1) });
export const ExternalIdentifier = item(externalIdFields);
export const ResearcherUrl = item({ url_name: OptionalString, url: z.url() });

const affiliationShape = {
  department_name: OptionalString,
  role_title: OptionalString,
  start_date: FuzzyDate.nullish(),
  end_date: FuzzyDate.nullish(),
  organization: Organization,
  url: OptionalUrl,
  external_ids: z.array(ExternalId).optional(),
};
// Employments, educations, and qualifications share one shape in ORCID's model.
export const Affiliation = item(affiliationShape).meta({ id: "Affiliation" });
export const Employment = Affiliation;
export const Education = Affiliation;
export const Qualification = Affiliation;

export const Contributor = z.strictObject({
  contributor_orcid: z
    .string()
    .regex(ORCID_SHAPE, "Expected an ORCID iD such as 0000-0002-1825-0097")
    .nullish(),
  credit_name: z.string().min(1),
  contributor_sequence: z.enum(["first", "additional"]).nullish(),
  contributor_role: OptionalString,
});

export const Work = item({
  title: z.string().min(1),
  subtitle: OptionalString,
  translated_title: TranslatedTitle,
  journal_title: OptionalString,
  short_description: OptionalString,
  citation: z
    .strictObject({ citation_type: z.string().min(1), citation_value: z.string().min(1) })
    .nullish(),
  type: z.string().regex(/^[a-z]+(-[a-z]+)*$/, "Expected a lowercase-hyphen ORCID work type"),
  publication_date: FuzzyDate.nullish(),
  external_ids: z.array(ExternalId).optional(),
  url: OptionalUrl,
  contributors: z.array(Contributor).optional(),
  language_code: OptionalString,
  country: CountryCode.nullish(),
});

export const Funding = item({
  title: z.string().min(1),
  translated_title: TranslatedTitle,
  type: z.enum(["grant", "contract", "award", "salary-award"]),
  start_date: FuzzyDate.nullish(),
  end_date: FuzzyDate.nullish(),
  organization: Organization,
  external_ids: z.array(ExternalId).optional(),
  url: OptionalUrl,
});

export const PeerReview = item({
  reviewer_role: z.enum(["reviewer", "editor", "member", "chair", "organizer"]),
  review_type: z.enum(["review", "evaluation"]),
  review_url: OptionalUrl,
  review_group_id: z.string().min(1),
  completion_date: FuzzyDate.nullish(),
  convening_organization: Organization,
  external_ids: z.array(ExternalId).optional(),
});

/** The sections whose items carry a put-code; put-codes are unique within a section. */
export const PUT_CODE_SECTIONS = [
  "other_names",
  "addresses",
  "keywords",
  "external_identifiers",
  "researcher_urls",
  "employments",
  "educations",
  "qualifications",
  "works",
  "fundings",
  "peer_reviews",
] as const;
export type PutCodeSection = (typeof PUT_CODE_SECTIONS)[number];

/**
 * A checksum failure on an iD that already has the right shape; a wrong shape is reported by the
 * field's own pattern check.
 */
function checksumIssue(value: string | null | undefined, path: PathSegment[]): RawIssue[] {
  if (value == null || !ORCID_SHAPE.test(value) || isValidOrcidId(value)) return [];
  return [
    { path, message: "Invalid ORCID iD: the check character does not match ISO 7064 MOD 11-2" },
  ];
}

const OrcidField = z
  .string()
  .regex(/^(?:\d{4}-\d{4}-\d{4}-\d{3}[\dX])?$/, "Expected an ORCID iD such as 0000-0002-1825-0097");

const UserShape = z.strictObject({
  orcid: OrcidField.optional().describe(
    "Any block is accepted if the checksum is right; empty or absent mints an iD from the mint block",
  ),
  claimed: z.boolean().optional().describe("Absent means claimed"),
  locked: z.boolean().optional(),
  deactivated: z.boolean().optional(),
  deprecated_to: OrcidField.optional().describe("The primary record this one was merged into"),
  name: Name,
  other_names: z.array(OtherName).optional(),
  biography: Biography.nullish(),
  emails: z.array(Email).optional(),
  addresses: z.array(Address).optional(),
  keywords: z.array(Keyword).optional(),
  external_identifiers: z.array(ExternalIdentifier).optional(),
  researcher_urls: z.array(ResearcherUrl).optional(),
  employments: z.array(Employment).optional(),
  educations: z.array(Education).optional(),
  qualifications: z.array(Qualification).optional(),
  works: z.array(Work).optional(),
  fundings: z.array(Funding).optional(),
  peer_reviews: z.array(PeerReview).optional(),
});

/** Rules that need one user only. */
function userIssues(user: z.output<typeof UserShape>): RawIssue[] {
  const issues: RawIssue[] = [];
  issues.push(...checksumIssue(user.orcid, ["orcid"]));
  issues.push(...checksumIssue(user.deprecated_to, ["deprecated_to"]));
  if (user.deprecated_to !== undefined && user.deprecated_to === user.orcid) {
    issues.push({ path: ["deprecated_to"], message: "A record cannot be deprecated to itself" });
  }

  const emails = user.emails ?? [];
  const seen = new Set<string>();
  emails.forEach((email, k) => {
    // ORCID's rule: "Only verified email addresses can be displayed publicly or shared with
    // trusted parties", that is, public or limited (`manage.email.only_verified` in
    // ORCID/ORCID-Source orcid-core/src/main/resources/i18n/messages_en.properties).
    if (email.visibility !== "private" && !email.verified) {
      issues.push({
        path: ["emails", k, "visibility"],
        message: "Only a verified email can be public or limited",
      });
    }
    const key = email.email.toLowerCase();
    if (seen.has(key)) {
      issues.push({
        path: ["emails", k, "email"],
        message: `Duplicate email ${email.email} within this user`,
      });
    }
    seen.add(key);
  });
  if (emails.length > 0) {
    const primaries = emails.filter((email) => email.primary).length;
    if (primaries !== 1) {
      issues.push({
        path: ["emails"],
        message: `Exactly one email must be primary, found ${primaries}`,
      });
    }
  }

  (user.works ?? []).forEach((work, w) => {
    (work.contributors ?? []).forEach((contributor, c) => {
      issues.push(
        ...checksumIssue(contributor.contributor_orcid, [
          "works",
          w,
          "contributors",
          c,
          "contributor_orcid",
        ]),
      );
    });
  });
  return issues;
}

export const FixtureUser = UserShape.superRefine((user, ctx) => {
  for (const issue of userIssues(user)) {
    ctx.addIssue({ code: "custom", message: issue.message, path: issue.path });
  }
});

export const FixtureClient = z.strictObject({
  client_id: z.string().min(1),
  client_secret: z.string().min(1),
  name: z.string().optional().describe("Shown on the sign-in page; defaults to the client_id"),
  redirect_uris: z.array(z.url()).min(1),
  member: z.boolean().optional().describe("A member client may read limited items; default false"),
});

/** The part of a user the cross-user checks read; a stored user satisfies it structurally. */
export type CrossCheckUser = {
  orcid?: string | undefined;
  emails?: ReadonlyArray<{ email: string }> | undefined;
} & {
  [S in PutCodeSection]?: ReadonlyArray<{ put_code?: number | undefined }> | undefined;
};

/**
 * Which issues a rule that compares users reports: only those of the users from index `from` on
 * (the users before it still count as earlier users), and at most `limit` of them, after which it
 * stops.
 */
export interface CheckScope {
  /** Default 0, every user. */
  from?: number;
  /** Default MAX_ISSUES. */
  limit?: number;
}

/**
 * Rules that compare users: duplicate iD, duplicate email (case-insensitive), and a put-code
 * repeated within one section.
 * Each issue's path starts `users`, then the index; the single-user admin check reuses this on the
 * store's users plus the new one, with `from` set to the new one's index.
 */
export function crossUserIssues(
  users: ReadonlyArray<CrossCheckUser>,
  { from = 0, limit = MAX_ISSUES }: CheckScope = {},
): RawIssue[] {
  const issues: RawIssue[] = [];
  const orcids = new Map<string, number>();
  const emails = new Map<string, number>();
  const putCodes = new Map<string, number>();
  // Keeps the issue if user `i` is reported on; true once the list is full.
  const add = (i: number, issue: RawIssue): boolean => {
    if (i >= from) issues.push(issue);
    return issues.length >= limit;
  };
  for (const [i, user] of users.entries()) {
    if (user.orcid !== undefined && user.orcid !== "") {
      const first = orcids.get(user.orcid);
      if (first !== undefined && first !== i) {
        const full = add(i, {
          path: ["users", i, "orcid"],
          message: `Duplicate ORCID iD ${user.orcid} (first used by users[${first}])`,
        });
        if (full) return issues;
      } else {
        orcids.set(user.orcid, i);
      }
    }
    for (const [k, email] of (user.emails ?? []).entries()) {
      const key = email.email.toLowerCase();
      const first = emails.get(key);
      if (first !== undefined && first !== i) {
        const full = add(i, {
          path: ["users", i, "emails", k, "email"],
          message: `Duplicate email ${email.email} (first used by users[${first}], case-insensitive)`,
        });
        if (full) return issues;
      } else if (first === undefined) {
        emails.set(key, i);
      }
    }
    for (const section of PUT_CODE_SECTIONS) {
      for (const [k, entry] of (user[section] ?? []).entries()) {
        if (entry.put_code === undefined) continue;
        const key = `${section}:${entry.put_code}`;
        const first = putCodes.get(key);
        if (first !== undefined) {
          const full = add(i, {
            path: ["users", i, section, k, "put_code"],
            message: `Duplicate put_code ${entry.put_code} in ${section} (first used by users[${first}])`,
          });
          if (full) return issues;
        } else {
          putCodes.set(key, i);
        }
      }
    }
  }
  return issues;
}

/**
 * The longest deprecation cycle whose message lists every record on it; the message for a longer
 * one lists the first this many and its length, so no message grows with the file (ADR 0016).
 */
const CYCLE_IDS_LISTED = 10;

/**
 * Deprecation rules, which need the resolved iDs (minted ones included): a record cannot be
 * deprecated to itself, and following `deprecated_to` from a record must not lead back to it.
 * Each issue's path is `users`, the index, `deprecated_to`; only the users from `from` on are
 * reported, and at most `limit` issues (see CheckScope).
 * Linear in the number of users: each iD is classified by one walk, which stops at an iD an
 * earlier walk classified, so a long chain costs one pass, not one pass per record on it.
 * iDs are unique by the time this runs (the duplicate-iD rule runs first).
 */
export function deprecationIssues(
  users: ReadonlyArray<{ orcid: string; deprecated_to?: string | undefined }>,
  { from = 0, limit = MAX_ISSUES }: CheckScope = {},
): RawIssue[] {
  const target = new Map<string, string>();
  for (const user of users) {
    if (user.deprecated_to !== undefined) target.set(user.orcid, user.deprecated_to);
  }
  // Every record points at most one way, so a walk from an iD either ends, reaches an iD already
  // classified (then no iD of this walk is on a cycle), or comes back to an iD of this walk (then
  // the iDs from there on form a cycle, and the ones before it only lead into it).
  const cycleLength = new Map<string, number>();
  const classified = new Set<string>();
  const classify = (start: string): void => {
    const position = new Map<string, number>();
    let next: string | undefined = start;
    while (next !== undefined && !classified.has(next) && !position.has(next)) {
      position.set(next, position.size);
      next = target.get(next);
    }
    const back = next === undefined ? undefined : position.get(next);
    for (const [id, at] of position) {
      if (back !== undefined && at >= back) cycleLength.set(id, position.size - back);
      classified.add(id);
    }
  };

  const issues: RawIssue[] = [];
  for (let i = from; i < users.length && issues.length < limit; i++) {
    const user = users[i];
    if (user?.deprecated_to === undefined) continue;
    const path = ["users", i, "deprecated_to"];
    if (user.deprecated_to === user.orcid) {
      issues.push({ path, message: "A record cannot be deprecated to itself" });
      continue;
    }
    // A record that only leads into a cycle is not on it; the cycle is reported on its members.
    if (!classified.has(user.orcid)) classify(user.orcid);
    const length = cycleLength.get(user.orcid);
    if (length !== undefined) {
      issues.push({ path, message: cycleMessage(user.orcid, length, target) });
    }
  }
  return issues;
}

/** `Deprecation cycle: A -> B -> A`, starting at `start`, which is on a cycle of `length` iDs. */
function cycleMessage(start: string, length: number, target: ReadonlyMap<string, string>): string {
  const listed = length <= CYCLE_IDS_LISTED;
  const ids = [start];
  let id = start;
  for (let step = 0; step < (listed ? length : CYCLE_IDS_LISTED - 1); step++) {
    id = target.get(id) as string;
    ids.push(id);
  }
  return listed
    ? `Deprecation cycle: ${ids.join(" -> ")}`
    : `Deprecation cycle of ${formatCount(length)} records: ${ids.join(" -> ")} -> ...`;
}

/**
 * Rules that compare the records of a users file: a duplicate client_id, then crossUserIssues.
 * At most `limit` issues; `UsersFile` runs these, and so does the loader when every record is valid.
 */
export function crossRecordIssues(
  file: { clients: ReadonlyArray<{ client_id: string }>; users: ReadonlyArray<CrossCheckUser> },
  limit = MAX_ISSUES,
): RawIssue[] {
  const issues: RawIssue[] = [];
  const clients = new Map<string, number>();
  for (const [i, client] of file.clients.entries()) {
    if (issues.length >= limit) return issues;
    const first = clients.get(client.client_id);
    if (first !== undefined) {
      issues.push({
        path: ["clients", i, "client_id"],
        message: `Duplicate client_id ${client.client_id} (first used by clients[${first}])`,
      });
    } else {
      clients.set(client.client_id, i);
    }
  }
  if (issues.length >= limit) return issues;
  return issues.concat(crossUserIssues(file.users, { limit: limit - issues.length }));
}

/**
 * The top level of a users file with its records unchecked, so the loader can check the envelope
 * first and then each record on its own (ADR 0016); its issues are the ones `UsersFile` reports
 * for the same top level. The loader shows it empty arrays in place of the records.
 */
export const UsersFileEnvelope = z.strictObject({
  $schema: z.string().optional(),
  clients: z.array(z.unknown()),
  users: z.array(z.unknown()),
});

export const UsersFile = z
  .strictObject({
    $schema: z.string().optional(),
    clients: z.array(FixtureClient),
    users: z.array(FixtureUser),
  })
  .superRefine((file, ctx) => {
    for (const issue of crossRecordIssues(file)) {
      ctx.addIssue({ code: "custom", message: issue.message, path: issue.path });
    }
  });

export type FixtureExternalId = z.output<typeof ExternalId>;
export type FixtureOrganization = z.output<typeof Organization>;
export type FixtureName = z.output<typeof Name>;
export type FixtureBiography = z.output<typeof Biography>;
export type FixtureEmail = z.output<typeof Email>;
export type FixtureOtherName = z.output<typeof OtherName>;
export type FixtureAddress = z.output<typeof Address>;
export type FixtureKeyword = z.output<typeof Keyword>;
export type FixtureExternalIdentifier = z.output<typeof ExternalIdentifier>;
export type FixtureResearcherUrl = z.output<typeof ResearcherUrl>;
export type FixtureEmployment = z.output<typeof Employment>;
export type FixtureEducation = z.output<typeof Education>;
export type FixtureQualification = z.output<typeof Qualification>;
export type FixtureWork = z.output<typeof Work>;
export type FixtureFunding = z.output<typeof Funding>;
export type FixturePeerReview = z.output<typeof PeerReview>;
export type FixtureUser = z.output<typeof FixtureUser>;
export type FixtureClient = z.output<typeof FixtureClient>;
/** The shape of a users file as a person writes it. */
export type UsersFileInput = z.input<typeof UsersFile>;
export type UsersFileData = z.output<typeof UsersFile>;

/** Where the generated schema is published; also its `$id` and what `orcid-mock fixture` names. */
export const USERS_SCHEMA_ID =
  "https://raw.githubusercontent.com/nemarOrg/orcid-mock/main/fixtures/users.schema.json";

/** The JSON Schema for the users file, generated from the Zod source with `io: "input"`. */
export function usersFileJsonSchema(): Record<string, unknown> {
  const { $schema, ...rest } = z.toJSONSchema(UsersFile, { io: "input" });
  return {
    $schema,
    $id: USERS_SCHEMA_ID,
    title: "orcid-mock users file",
    description:
      "Clients and users for orcid-mock, an ephemeral mock of the Open Researcher and Contributor ID (ORCID) service. " +
      "Field names transliterate ORCID's own. " +
      "Rules a JSON Schema cannot express (checksums, duplicates, one primary email) are enforced when the file loads. " +
      `A user or client holds at most ${formatCount(MAX_RECORD_VALUES)} JSON values, and validation reports at most ${formatCount(MAX_ISSUES)} issues.`,
    ...rest,
  };
}

/** The generated schema as the text committed to fixtures/users.schema.json. */
export function usersFileJsonSchemaText(): string {
  return `${JSON.stringify(usersFileJsonSchema(), null, 2)}\n`;
}
