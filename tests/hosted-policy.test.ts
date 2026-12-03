// The hosted service's policy text is one text in two places: the page that `GET /policy` serves
// (src/hosted/policy.ts) and SECURITY.md's "Hosted service" section, which copies it so that the
// repository states the same terms. This file keeps them word for word the same, and checks the
// page's text for what risk R13 forbids; tests/hosted-worker.test.ts serves the page in workerd.
import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { POLICY_BANNER } from "../src/banner";
import { POLICY_ITEMS, renderPolicyPage } from "../src/hosted/policy";

const SECURITY_MD = join(import.meta.dir, "..", "SECURITY.md");

/** Text with every run of whitespace made one space, as Markdown renders a paragraph. */
const collapse = (text: string) => text.replace(/\s+/g, " ").trim();

/** The lines from the heading `heading` to the next heading of its level or above. */
function section(markdown: string, heading: string): string {
  const lines = markdown.split("\n");
  const start = lines.indexOf(heading);
  if (start === -1) throw new Error(`SECURITY.md has no heading "${heading}"`);
  const level = heading.indexOf(" ");
  const end = lines.findIndex(
    (line, index) => index > start && /^#+ /.test(line) && line.indexOf(" ") <= level,
  );
  return lines.slice(start + 1, end === -1 ? undefined : end).join("\n");
}

/**
 * The items of a Markdown list, in order: each line that starts with `- `, without it, and the
 * indented lines that follow it, blank lines between them included, each item's whitespace
 * collapsed. A line that is neither indented nor blank ends the item.
 */
function bullets(markdown: string): string[] {
  const items: string[] = [];
  let open = false;
  for (const line of markdown.split("\n")) {
    if (line.startsWith("- ")) {
      items.push(line.slice(2));
      open = true;
    } else if (open && line.startsWith(" ")) {
      items[items.length - 1] += ` ${line}`;
    } else if (line.trim() !== "") {
      open = false;
    }
  }
  return items.map(collapse);
}

/** The text of a section's block quote: its `>` lines without the marker, whitespace collapsed. */
function blockQuote(markdown: string): string {
  return collapse(
    markdown
      .split("\n")
      .filter((line) => line.startsWith(">"))
      .map((line) => line.replace(/^>\s?/, ""))
      .join(" "),
  );
}

describe("SECURITY.md", () => {
  test("has one Hosted service section, no longer a draft", async () => {
    const markdown = await Bun.file(SECURITY_MD).text();
    expect(markdown.split("\n").filter((line) => line.startsWith("## Hosted service"))).toEqual([
      "## Hosted service",
    ]);
  });

  test("quotes the policy page's banner and lists its items, word for word and in order", async () => {
    const markdown = await Bun.file(SECURITY_MD).text();
    const policy = section(section(markdown, "## Hosted service"), "### Policy");
    expect(blockQuote(policy)).toBe(collapse(POLICY_BANNER));
    expect(bullets(policy)).toEqual(POLICY_ITEMS.map(collapse));
  });
});

describe("the policy text", () => {
  test("says on the page's first line that it is not ORCID, and names ORCID in full first", () => {
    expect(POLICY_BANNER).toContain("It is not ORCID");
    // The first ORCID is the one inside its spelled-out name.
    expect(POLICY_BANNER.indexOf("ORCID")).toBe(
      POLICY_BANNER.indexOf("Open Researcher and Contributor ID (ORCID)") +
        "Open Researcher and Contributor ID (".length,
    );
  });

  test("covers each point of the hosted policy (card C4, Decided design)", () => {
    const text = POLICY_ITEMS.join(" ");
    for (const point of [
      "best effort",
      "no service-level objective",
      "for automated tests only",
      "fictional data only",
      "Never put personal data",
      "deleted when its lifetime ends",
      "used for abuse is deleted at once",
      "delete any tenant",
      "without notice",
      "https://github.com/nemarOrg/orcid-mock/issues",
      "private vulnerability reporting",
      "200 users and 5 clients",
      "Only GitHub owners",
      "nemarOrg at launch",
      "open an issue in the repository",
      "may change the caps and who may create tenants",
    ]) {
      expect({ point, found: text.includes(point) }).toEqual({ point, found: true });
    }
  });

  test("holds no em-dash and no markup, and the page escapes and links it", () => {
    for (const item of [POLICY_BANNER, ...POLICY_ITEMS]) {
      expect(item).not.toMatch(/[—<>]/);
    }
    const html = renderPolicyPage();
    expect(html).toContain(
      '<a href="https://github.com/nemarOrg/orcid-mock/security/advisories/new">https://github.com/nemarOrg/orcid-mock/security/advisories/new</a>.',
    );
    expect(html).toContain("a real person&#39;s name");
  });
});

describe("the banner's module", () => {
  test("only the hosted entry and its own modules import from src/hosted/", async () => {
    // The sign-in page takes the banner from src/banner.ts, so paths 1 to 3 never load a hosted
    // module (the lead's ruling lead-c13-2).
    const src = join(import.meta.dir, "..", "src");
    const importers: string[] = [];
    for await (const file of new Bun.Glob("**/*.ts").scan(src)) {
      if (file === "hosted.ts" || file.startsWith("hosted/")) continue;
      const text = await Bun.file(join(src, file)).text();
      if (/from "(\.\.?\/)+hosted\//.test(text)) importers.push(file);
    }
    expect(importers).toEqual([]);
  });
});
