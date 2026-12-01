// The hosted service's policy text is one text in two places: the page that `GET /policy` serves
// (src/hosted/policy.ts) and SECURITY.md's "Hosted service" section, which copies it so that the
// repository states the same terms. This file keeps them word for word the same, and checks the
// page's text for what risk R13 forbids; tests/hosted-worker.test.ts serves the page in workerd.
import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { POLICY_BANNER, POLICY_ITEMS, renderPolicyPage } from "../src/hosted/policy";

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

describe("SECURITY.md", () => {
  test("has one Hosted service section, no longer a draft", async () => {
    const markdown = await Bun.file(SECURITY_MD).text();
    expect(markdown.split("\n").filter((line) => line.startsWith("## Hosted service"))).toEqual([
      "## Hosted service",
    ]);
  });

  test("lists every item of the policy page, word for word, under Hosted service, Policy", async () => {
    const markdown = await Bun.file(SECURITY_MD).text();
    const policy = section(section(markdown, "## Hosted service"), "### Policy");
    const missing = POLICY_ITEMS.filter(
      (item) => !collapse(policy).includes(`- ${collapse(item)}`),
    );
    expect(missing).toEqual([]);
    // And no item that the page does not hold: one bullet per item.
    expect(policy.split("\n").filter((line) => line.startsWith("- "))).toHaveLength(
      POLICY_ITEMS.length,
    );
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
