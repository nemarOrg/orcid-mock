// The hosted service's landing page (src/hosted/landing.ts, Architecture Decision Record (ADR)
// 0028): its tenant snippet is the README's, word for word, and its text names ORCID in full first.
// tests/hosted-worker.test.ts serves the page in workerd.
import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { renderLandingPage, tenantSnippet } from "../src/hosted/landing";

const README_MD = join(import.meta.dir, "..", "README.md");
/** Production's address, which the README's examples hold in `$HOSTED`. */
const PRODUCTION_URL = "https://hosted.orcid-mock.dev";

/** The first fenced `bash` block after the heading `heading`, without its fences. */
function firstBashBlock(markdown: string, heading: string): string {
  const lines = markdown.split("\n");
  const start = lines.indexOf(heading);
  if (start === -1) throw new Error(`README.md has no heading "${heading}"`);
  const open = lines.indexOf("```bash", start);
  if (open === -1) throw new Error(`README.md has no bash block after "${heading}"`);
  const close = lines.indexOf("```", open + 1);
  if (close === -1) throw new Error(`README.md's bash block after "${heading}" is not closed`);
  return lines.slice(open + 1, close).join("\n");
}

describe("the landing page's snippet", () => {
  test("is the README's first bash block under Hosted service, word for word", async () => {
    const markdown = await Bun.file(README_MD).text();
    expect(firstBashBlock(markdown, "### Hosted service")).toBe(tenantSnippet(PRODUCTION_URL));
  });

  test("takes its first line from the base URL alone", () => {
    const snippet = tenantSnippet("https://hosted.example.test/prefix");
    expect(snippet.split("\n")[0]).toBe("HOSTED=https://hosted.example.test/prefix");
    expect(snippet).not.toContain("hosted.orcid-mock.dev");
  });
});

describe("the landing page's text", () => {
  test("names ORCID in full the first time, in the banner, before the heading", () => {
    const html = renderLandingPage(PRODUCTION_URL);
    const first = html.indexOf("ORCID");
    expect(first).toBeGreaterThan(-1);
    expect(first).toBe(
      html.indexOf("Open Researcher and Contributor ID (ORCID)") +
        "Open Researcher and Contributor ID (".length,
    );
    expect(first).toBeLessThan(html.indexOf("<h1>"));
    expect(html.indexOf('class="banner"')).toBeLessThan(first);
  });

  test("escapes the base URL", () => {
    const html = renderLandingPage('https://hosted.example.test/a"b<c');
    expect(html).toContain('href="https://hosted.example.test/a&quot;b&lt;c/policy"');
    expect(html).not.toContain('a"b<c');
  });
});
