// Decides, for one npm package and the version being released, whether to publish it, which
// dist-tag the publish names, and whether to point `next` at it, so that `latest` and `next` never
// move backwards and a re-run after any failure converges (ADR 0010; RELEASING.md, "npm dist-tags").
//
//   curl -s https://registry.npmjs.org/@nemar-org%2forcid-mock | bun scripts/npm-tags.ts --version 1.2.3
//
// reads the package's packument (the registry's JSON document for the package) from standard
// input, or nothing at all when the package does not exist yet, and prints `publish=`, `tag=`,
// `next=`, `notice=`, and `warning=` lines for the release workflow's npm job; the last two are
// empty unless there is something to say. It imports only Bun and `node:` built-ins, so the job
// that holds the OpenID Connect identity runs no `bun install` and no third-party code.
//
// The rules:
// - A stable version above every other stable version that is not deprecated, and at or above the
//   current `latest`, takes `latest`; any other stable version takes `maint-MAJOR.MINOR`, because
//   npm refuses to apply `latest` implicitly to a version below its highest.
// - A prerelease at or above the current `next` and `latest`, and above the highest stable
//   version, takes `next`; any other prerelease takes `pre-MAJOR.MINOR`. (`latest` can be a
//   prerelease: the registry points it at the first version a package gets, whatever its tag.)
// - `next` is pointed at the version (again, if a publish has just put it there) when it belongs
//   there, that is when the version takes `next`, or takes `latest` and is at or above `next`, and
//   the version was published by trusted publishing: by this run, or earlier with a provenance
//   attestation. A version created by hand has no trusted publisher behind it yet, so `next` is
//   left alone, with a notice, unless it is already on that version.
// - A `maint-` or `pre-` tag follows the version just published in its line, even downwards
//   (a lower patch released after a higher one), with a warning naming what it left.
// None of these tags parses as a semver range, which npm refuses as a tag name.
import { parseArgs } from "node:util";

/** The parts of a packument this script reads; the registry sends much more. */
export interface Packument {
  name?: string;
  "dist-tags"?: Record<string, unknown>;
  versions?: Record<string, { deprecated?: unknown; dist?: { attestations?: unknown } }>;
}

export interface NpmTags {
  /** False when the version is already on the registry: npm never takes a version twice. */
  publish: boolean;
  /** The dist-tag `npm publish --tag` names. */
  tag: string;
  /** Whether to run `npm dist-tag add NAME@VERSION next`. */
  next: boolean;
  /** For a version created by hand that `next` belongs on but is not on, or null. */
  notice: string | null;
  /** For a `maint-` or `pre-` tag that this publish moves backwards, or null. */
  warning: string | null;
}

// Semantic Versioning 2.0.0, strictly: Bun.semver.order alone also accepts `1.0` and `v1.0.0`.
const SEMVER =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(-(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*)?(?:\+[0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*)?$/;

const order = (a: string, b: string): number => Bun.semver.order(a, b);
const above = (a: string, b: string | undefined): boolean => b === undefined || order(a, b) > 0;
const atOrAbove = (a: string, b: string | undefined): boolean =>
  b === undefined || order(a, b) >= 0;

/** The value of a dist-tag, which must be a version if it exists at all. */
function distTag(packument: Packument | null, tag: string): string | undefined {
  const value = packument?.["dist-tags"]?.[tag];
  if (value === undefined) return undefined;
  if (typeof value !== "string" || !SEMVER.test(value)) {
    throw new Error(`The dist-tag "${tag}" is ${JSON.stringify(value)}, which is not a version.`);
  }
  return value;
}

/** What to do with `version` of the package that `packument` describes (null: no package yet). */
export function npmTags(version: string, packument: Packument | null): NpmTags {
  const parsed = SEMVER.exec(version);
  if (parsed === null) throw new Error(`"${version}" is not a semantic version.`);
  const line = `${parsed[1]}.${parsed[2]}`;
  const prerelease = parsed[4] !== undefined;
  const versions = packument?.versions ?? {};
  const existing = versions[version];
  const latest = distTag(packument, "latest");
  const next = distTag(packument, "next");

  // The highest other stable version that is not deprecated (npm's own rule for `latest`).
  let highestStable: string | undefined;
  for (const [other, entry] of Object.entries(versions)) {
    const match = SEMVER.exec(other);
    if (other === version || match === null || match[4] !== undefined) continue;
    // npm treats any truthy `deprecated` as deprecated.
    if (entry?.deprecated) continue;
    if (highestStable === undefined || order(other, highestStable) > 0) highestStable = other;
  }

  let tag: string;
  let nextBelongs: boolean;
  if (prerelease) {
    nextBelongs =
      atOrAbove(version, next) && atOrAbove(version, latest) && above(version, highestStable);
    tag = nextBelongs ? "next" : `pre-${line}`;
  } else {
    const takesLatest = above(version, highestStable) && atOrAbove(version, latest);
    tag = takesLatest ? "latest" : `maint-${line}`;
    nextBelongs = takesLatest && atOrAbove(version, next);
  }

  const publish = existing === undefined;
  // Provenance comes only from a trusted publish in CI, never from a laptop.
  const trusted = publish || Boolean(existing?.dist?.attestations);
  const name = packument?.name ?? "the package";

  let notice: string | null = null;
  if (nextBelongs && !trusted && next !== version) {
    notice =
      `${name}@${version} was published without trusted publishing (it has no provenance ` +
      `attestation), so this run does not move next to it; move it by hand: ` +
      `npm dist-tag add ${name}@${version} next`;
  }

  let warning: string | null = null;
  const current =
    tag.startsWith("maint-") || tag.startsWith("pre-") ? distTag(packument, tag) : undefined;
  if (publish && current !== undefined && order(version, current) < 0) {
    warning = `${tag} moves back from ${current} to ${version}, because ${version} is released after ${current}.`;
  }

  return { publish, tag, next: nextBelongs && trusted, notice, warning };
}

async function main(): Promise<void> {
  const { values } = parseArgs({ options: { version: { type: "string" } } });
  if (values.version === undefined) {
    throw new Error(
      "usage: npm-tags --version X.Y.Z < packument.json (empty when there is no package)",
    );
  }
  const input = (await Bun.stdin.text()).trim();
  let packument: Packument | null = null;
  if (input !== "") {
    let parsed: unknown;
    try {
      parsed = JSON.parse(input);
    } catch {
      throw new Error("The packument on standard input is not JSON.");
    }
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      throw new Error("The packument on standard input is not a JSON object.");
    }
    packument = parsed as Packument;
  }
  const tags = npmTags(values.version, packument);
  console.log(
    [
      `publish=${tags.publish}`,
      `tag=${tags.tag}`,
      `next=${tags.next}`,
      `notice=${tags.notice ?? ""}`,
      `warning=${tags.warning ?? ""}`,
    ].join("\n"),
  );
}

if (import.meta.main) {
  main().catch((error: unknown) => {
    // process.stderr.write, not console.error, which colors its output even when piped.
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exit(1);
  });
}
