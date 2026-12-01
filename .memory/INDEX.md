# Project Memory Index

List each durable observation here so an agent can discover the relevant entry
without loading every file. Keep the hook to one line and update it when the
entry changes.

| Entry | Type | Revalidate after | Hook |
| --- | --- | --- | --- |
| [bun-byte-bodies-get-octet-stream](bun-byte-bodies-get-octet-stream.md) | observation | 2027-01-02 | Bun.serve adds a default Content-Type to string and byte bodies on the wire; a ReadableStream body gets none |
| [coverage-ignores-child-processes](coverage-ignores-child-processes.md) | observation | 2027-01-02 | bun test --coverage only measures the test process, so code run in a spawned server reads as uncovered |
| [miniflare4-sqlite-row-limit](miniflare4-sqlite-row-limit.md) | observation | 2027-02-28 | The pinned Miniflare 4's workerd refuses a SQLite value or row over 2,200,000 bytes; Cloudflare allows 8 MB, so local tests see a lower ceiling |
| [miniflare5-dispatchfetch-under-bun](miniflare5-dispatchfetch-under-bun.md) | observation | 2027-01-30 | Miniflare 5 beta's dispatchFetch fails under Bun 1.4.5; the Worker tests pin Wrangler 4.116.0 and stable Miniflare 4 |
| [pkill-by-pattern-kills-other-worktrees](pkill-by-pattern-kills-other-worktrees.md) | observation | 2027-04-02 | Parallel worktrees run their own orcid-mock servers, so a cleanup by name or pattern also kills other worktrees' test servers |
| [playwright-runner-and-ts-packages](playwright-runner-and-ts-packages.md) | observation | 2027-01-02 | Playwright's runner works under Bun, but Node cannot load TypeScript from node_modules, so the Node helper ships compiled JavaScript |
| [update-rules-expected-drift](update-rules-expected-drift.md) | observation | 2026-11-01 | What project-diff-rules reports here that is intended, so an update-rules run can skip it |
