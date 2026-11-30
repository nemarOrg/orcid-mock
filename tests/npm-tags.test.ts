// The npm dist-tag rules of the release workflow's npm job: latest and next never move backwards,
// every publish names a tag npm accepts, and a re-run converges. Tested on packument-shaped input
// (the registry's field names: dist-tags, versions[V].deprecated, versions[V].dist.attestations),
// and once end to end through the command the workflow runs.
import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { npmTags, type Packument } from "../scripts/npm-tags";

const NAME = "@nemar-org/orcid-mock";

// A provenance attestation as the registry lists it in versions[V].dist.
const ATTESTATIONS = {
  url: `https://registry.npmjs.org/-/npm/v1/attestations/${NAME}@1.0.0`,
  provenance: { predicateType: "https://slsa.dev/provenance/v1" },
};

interface Published {
  /** Published through trusted publishing, so it carries a provenance attestation. */
  trusted?: boolean;
  deprecated?: string;
}

/** A packument with these versions and dist-tags, shaped as registry.npmjs.org serves it. */
function packument(
  versions: Record<string, Published>,
  distTags: Record<string, unknown>,
): Packument {
  const entries: NonNullable<Packument["versions"]> = {};
  for (const [version, published] of Object.entries(versions)) {
    entries[version] = {
      ...(published.deprecated === undefined ? {} : { deprecated: published.deprecated }),
      dist: {
        ...(published.trusted === false ? {} : { attestations: ATTESTATIONS }),
      },
    };
  }
  return { name: NAME, "dist-tags": distTags, versions: entries };
}

const trusted: Published = { trusted: true };
const byHand: Published = { trusted: false };

describe("npmTags: stable versions", () => {
  test("the first publish of a package takes latest and next", () => {
    expect(npmTags("1.0.0", null)).toEqual({
      publish: true,
      tag: "latest",
      next: true,
      notice: null,
      warning: null,
    });
  });

  test("the highest stable version takes latest and moves next up from a release candidate", () => {
    const registry = packument(
      { "1.0.0-rc.1": byHand, "1.0.0-rc.2": trusted },
      { latest: "1.0.0-rc.1", next: "1.0.0-rc.2" },
    );
    expect(npmTags("1.0.0", registry)).toMatchObject({ publish: true, tag: "latest", next: true });
  });

  test("with no next tag, the highest stable version still sets next", () => {
    const registry = packument({ "1.0.0": trusted }, { latest: "1.0.0" });
    expect(npmTags("1.1.0", registry)).toMatchObject({ publish: true, tag: "latest", next: true });
  });

  test("a backport below latest takes maint-MAJOR.MINOR and leaves next alone", () => {
    const registry = packument(
      { "1.1.0": trusted, "1.2.0": trusted },
      { latest: "1.2.0", next: "1.2.0" },
    );
    expect(npmTags("1.1.1", registry)).toEqual({
      publish: true,
      tag: "maint-1.1",
      next: false,
      notice: null,
      warning: null,
    });
  });

  test("the highest stable version leaves next on a newer line's prerelease", () => {
    const registry = packument(
      { "1.4.0": trusted, "2.0.0-rc.1": trusted },
      { latest: "1.4.0", next: "2.0.0-rc.1" },
    );
    expect(npmTags("1.5.0", registry)).toMatchObject({ tag: "latest", next: false });
  });

  test("a deprecated highest version does not hold back latest once latest is moved off it", () => {
    const registry = packument(
      { "1.0.0": trusted, "2.0.0": { trusted: true, deprecated: "published by mistake" } },
      { latest: "1.0.0", next: "1.0.0" },
    );
    expect(npmTags("1.1.0", registry)).toMatchObject({ tag: "latest", next: true });
  });

  test("latest never moves backwards, even when it sits on a deprecated version", () => {
    const registry = packument(
      { "1.0.0": trusted, "2.0.0": { trusted: true, deprecated: "published by mistake" } },
      { latest: "2.0.0", next: "2.0.0" },
    );
    expect(npmTags("1.1.0", registry)).toMatchObject({ tag: "maint-1.1", next: false });
  });

  test("versions compare numerically, not as text", () => {
    const registry = packument({ "1.9.0": trusted }, { latest: "1.9.0" });
    expect(npmTags("1.10.0", registry)).toMatchObject({ tag: "latest", next: true });
  });
});

describe("npmTags: prereleases", () => {
  test("the first publish of a package as a prerelease takes next", () => {
    expect(npmTags("1.0.0-rc.1", null)).toEqual({
      publish: true,
      tag: "next",
      next: true,
      notice: null,
      warning: null,
    });
  });

  test("a prerelease above next takes next", () => {
    const registry = packument(
      { "1.0.0-rc.1": trusted },
      { latest: "1.0.0-rc.1", next: "1.0.0-rc.1" },
    );
    expect(npmTags("1.0.0-rc.2", registry)).toMatchObject({
      publish: true,
      tag: "next",
      next: true,
    });
  });

  test("prerelease numbers compare numerically: rc.10 is above rc.9", () => {
    const registry = packument(
      { "1.0.0-rc.9": trusted },
      { latest: "1.0.0-rc.9", next: "1.0.0-rc.9" },
    );
    expect(npmTags("1.0.0-rc.10", registry)).toMatchObject({ tag: "next", next: true });
  });

  test("a prerelease below next takes pre-MAJOR.MINOR and leaves next alone", () => {
    const registry = packument(
      { "1.4.0": trusted, "2.0.0-rc.1": trusted },
      { latest: "1.4.0", next: "2.0.0-rc.1" },
    );
    expect(npmTags("1.5.0-rc.1", registry)).toEqual({
      publish: true,
      tag: "pre-1.5",
      next: false,
      notice: null,
      warning: null,
    });
  });

  test("a prerelease below latest takes pre-MAJOR.MINOR and leaves next alone", () => {
    const registry = packument(
      { "1.1.0": trusted, "1.2.0": trusted },
      { latest: "1.2.0", next: "1.2.0" },
    );
    expect(npmTags("1.1.1-rc.1", registry)).toMatchObject({ tag: "pre-1.1", next: false });
  });

  test("a prerelease of a released version is below it", () => {
    const registry = packument({ "1.0.0": trusted }, { latest: "1.0.0", next: "1.0.0" });
    expect(npmTags("1.0.0-rc.3", registry)).toMatchObject({ tag: "pre-1.0", next: false });
  });

  // A hand `bun publish` without --tag leaves latest on a prerelease and no next at all: next
  // then follows latest, so a prerelease below it must not take next, and one above it must.
  test("with latest on a prerelease and no next, a prerelease below latest takes pre-", () => {
    const registry = packument({ "1.0.0-rc.2": byHand }, { latest: "1.0.0-rc.2" });
    expect(npmTags("1.0.0-rc.1", registry)).toEqual({
      publish: true,
      tag: "pre-1.0",
      next: false,
      notice: null,
      warning: null,
    });
  });

  test("with latest on a prerelease and no next, a prerelease above latest takes next", () => {
    const registry = packument({ "1.0.0-rc.2": byHand }, { latest: "1.0.0-rc.2" });
    expect(npmTags("1.0.0-rc.3", registry)).toMatchObject({
      publish: true,
      tag: "next",
      next: true,
    });
  });
});

describe("npmTags: re-runs and versions that already exist", () => {
  test("a re-run after a failed next move for a stable version moves it again", () => {
    // The publish went through, latest followed, and `npm dist-tag add` failed.
    const registry = packument(
      { "1.0.0-rc.2": trusted, "1.0.0": trusted },
      { latest: "1.0.0", next: "1.0.0-rc.2" },
    );
    expect(npmTags("1.0.0", registry)).toEqual({
      publish: false,
      tag: "latest",
      next: true,
      notice: null,
      warning: null,
    });
  });

  test("a re-run for a prerelease re-sets next, which its publish already set", () => {
    const registry = packument(
      { "1.0.0-rc.1": byHand, "1.0.0-rc.2": trusted },
      { latest: "1.0.0-rc.1", next: "1.0.0-rc.2" },
    );
    expect(npmTags("1.0.0-rc.2", registry)).toMatchObject({ publish: false, next: true });
  });

  test("a re-run after the first publish of a package, a prerelease the registry also made latest", () => {
    const registry = packument(
      { "1.0.0-rc.1": trusted },
      { latest: "1.0.0-rc.1", next: "1.0.0-rc.1" },
    );
    expect(npmTags("1.0.0-rc.1", registry)).toMatchObject({
      publish: false,
      tag: "next",
      next: true,
    });
  });

  test("a re-run once a newer version took next does nothing", () => {
    const registry = packument(
      { "1.0.0-rc.1": trusted, "1.0.0-rc.2": trusted },
      { latest: "1.0.0-rc.1", next: "1.0.0-rc.2" },
    );
    expect(npmTags("1.0.0-rc.1", registry)).toMatchObject({
      publish: false,
      tag: "pre-1.0",
      next: false,
    });
  });

  test("a version created by hand, with next already on it, needs nothing and says nothing", () => {
    // A3.2's path H: the owner published rc.1 with `bun publish --tag next`.
    const registry = packument(
      { "1.0.0-rc.1": byHand },
      { latest: "1.0.0-rc.1", next: "1.0.0-rc.1" },
    );
    expect(npmTags("1.0.0-rc.1", registry)).toEqual({
      publish: false,
      tag: "next",
      next: false,
      notice: null,
      warning: null,
    });
  });

  test("a version created by hand that next belongs on gets a notice instead of a move", () => {
    const registry = packument(
      { "1.0.0-rc.2": trusted, "1.0.0": byHand },
      { latest: "1.0.0", next: "1.0.0-rc.2" },
    );
    const tags = npmTags("1.0.0", registry);
    expect(tags).toMatchObject({ publish: false, tag: "latest", next: false });
    expect(tags.notice).toContain(`npm dist-tag add ${NAME}@1.0.0 next`);
  });
});

describe("npmTags: maint- and pre- tags", () => {
  test("a maint- tag that would move backwards still moves, with a warning", () => {
    const registry = packument(
      { "1.1.0": trusted, "1.1.2": trusted, "1.2.0": trusted },
      { latest: "1.2.0", next: "1.2.0", "maint-1.1": "1.1.2" },
    );
    const tags = npmTags("1.1.1", registry);
    expect(tags).toMatchObject({ publish: true, tag: "maint-1.1", next: false });
    expect(tags.warning).toBe(
      "maint-1.1 moves back from 1.1.2 to 1.1.1, because 1.1.1 is released after 1.1.2.",
    );
  });

  test("a maint- tag moving forward needs no warning", () => {
    const registry = packument(
      { "1.1.0": trusted, "1.1.1": trusted, "1.2.0": trusted },
      { latest: "1.2.0", "maint-1.1": "1.1.1" },
    );
    expect(npmTags("1.1.2", registry)).toMatchObject({ tag: "maint-1.1", warning: null });
  });

  test("a pre- tag that would move backwards warns too", () => {
    const registry = packument(
      { "1.4.0": trusted, "1.5.0-rc.2": trusted, "2.0.0-rc.1": trusted },
      { latest: "1.4.0", next: "2.0.0-rc.1", "pre-1.5": "1.5.0-rc.2" },
    );
    expect(npmTags("1.5.0-rc.1", registry).warning).toContain("pre-1.5 moves back from 1.5.0-rc.2");
  });

  test("a version that exists touches no tag, so it warns about none", () => {
    const registry = packument(
      { "1.1.1": trusted, "1.1.2": trusted, "1.2.0": trusted },
      { latest: "1.2.0", "maint-1.1": "1.1.2" },
    );
    expect(npmTags("1.1.1", registry)).toMatchObject({ publish: false, warning: null });
  });
});

describe("npmTags: input it refuses", () => {
  test("a dist-tag that is not a version names the tag and its value", () => {
    const registry = packument({ "1.0.0": trusted }, { latest: "1.0.0", next: "banana" });
    expect(() => npmTags("1.1.0", registry)).toThrow(
      'The dist-tag "next" is "banana", which is not a version.',
    );
  });

  test("a loose version such as 1.0 or v1.0.0 is not a version", () => {
    const registry = packument({ "1.0.0": trusted }, { latest: "v1.0.0" });
    expect(() => npmTags("1.1.0", registry)).toThrow('The dist-tag "latest" is "v1.0.0"');
    expect(() => npmTags("1.0", null)).toThrow('"1.0" is not a semantic version.');
  });

  test("tags other than latest, next, and the version's own line are not read", () => {
    const registry = packument({ "1.0.0": trusted }, { latest: "1.0.0", beta: "not a version" });
    expect(npmTags("1.1.0", registry)).toMatchObject({ tag: "latest", next: true });
  });
});

describe("the command", () => {
  const script = join(import.meta.dir, "..", "scripts", "npm-tags.ts");

  async function run(
    args: string[],
    stdin: string,
  ): Promise<{ stdout: string; stderr: string; exitCode: number }> {
    const child = Bun.spawn([process.execPath, script, ...args], {
      stdin: new Blob([stdin]),
      stdout: "pipe",
      stderr: "pipe",
    });
    const [stdout, stderr, exitCode] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);
    return { stdout, stderr, exitCode };
  }

  test("reads a packument on standard input and prints the lines the npm job reads", async () => {
    const registry = packument(
      { "1.1.0": trusted, "1.2.0": trusted },
      { latest: "1.2.0", next: "1.2.0" },
    );
    expect(await run(["--version", "1.1.1"], JSON.stringify(registry))).toEqual({
      stdout: "publish=true\ntag=maint-1.1\nnext=false\nnotice=\nwarning=\n",
      stderr: "",
      exitCode: 0,
    });
  });

  test("empty input is a package that does not exist yet", async () => {
    expect((await run(["--version", "1.0.0-rc.1"], "")).stdout).toBe(
      "publish=true\ntag=next\nnext=true\nnotice=\nwarning=\n",
    );
  });

  test("a bad dist-tag fails with its message and no stack trace", async () => {
    const registry = packument({ "1.0.0": trusted }, { latest: "1.0.0", next: "banana" });
    const result = await run(["--version", "1.1.0"], JSON.stringify(registry));
    expect(result.exitCode).toBe(1);
    expect(result.stdout).toBe("");
    expect(result.stderr).toBe('The dist-tag "next" is "banana", which is not a version.\n');
  });

  test("input that is not a JSON object fails with a message", async () => {
    for (const input of ["<html>", "[]", '"1.0.0"']) {
      const result = await run(["--version", "1.0.0"], input);
      expect(result.exitCode).toBe(1);
      expect(result.stderr).toMatch(
        /^The packument on standard input is not (JSON|a JSON object)\.\n$/,
      );
    }
  });

  test("without --version it fails with a usage line", async () => {
    const result = await run([], "");
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("usage: npm-tags");
  });
});
