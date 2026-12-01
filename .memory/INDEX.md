# Project Memory Index

List each durable observation here so an agent can discover the relevant entry
without loading every file. Keep the hook to one line and update it when the
entry changes.

| Entry | Type | Revalidate after | Hook |
| --- | --- | --- | --- |
| [bun-byte-bodies-get-octet-stream](bun-byte-bodies-get-octet-stream.md) | observation | 2027-01-02 | Bun.serve adds a default Content-Type to string and byte bodies on the wire; a ReadableStream body gets none |
| [bun-sqlite-wal-readonly](bun-sqlite-wal-readonly.md) | observation | 2027-03-01 | bun:sqlite cannot open a workerd object's database read-only while workerd holds it; open it read-write and only SELECT |
| [coverage-ignores-child-processes](coverage-ignores-child-processes.md) | observation | 2027-01-02 | bun test --coverage only measures the test process, so code run in a spawned server reads as uncovered |
| [miniflare-alarm-storage](miniflare-alarm-storage.md) | observation | 2027-03-01 | Miniflare 4 keeps a Durable Object's alarm in _cf_ALARM of the class's metadata.sqlite and in the object's own _cf_METADATA |
| [miniflare4-sqlite-row-limit](miniflare4-sqlite-row-limit.md) | observation | 2027-02-28 | The pinned Miniflare 4's workerd refuses a SQLite value or row over 2,200,000 bytes; Cloudflare allows 8 MB, so local tests see a lower ceiling |
| [miniflare5-dispatchfetch-under-bun](miniflare5-dispatchfetch-under-bun.md) | observation | 2027-01-30 | Miniflare 5 beta's dispatchFetch fails under Bun 1.4.5; the Worker tests pin Wrangler 4.116.0 and stable Miniflare 4 |
| [pkill-by-pattern-kills-other-worktrees](pkill-by-pattern-kills-other-worktrees.md) | observation | 2027-04-02 | Parallel worktrees run their own orcid-mock servers, so a cleanup by name or pattern also kills other worktrees' test servers |
| [playwright-runner-and-ts-packages](playwright-runner-and-ts-packages.md) | observation | 2027-01-02 | Playwright's runner works under Bun, but Node cannot load TypeScript from node_modules, so the Node helper ships compiled JavaScript |
| [rpc-needs-extends-durable-object](rpc-needs-extends-durable-object.md) | observation | 2027-03-01 | workerd refuses RPC to a Durable Object class that does not extend DurableObject from cloudflare:workers, which Bun cannot import |
| [unread-body-resets-connection](unread-body-resets-connection.md) | observation | 2027-03-01 | A Worker in Miniflare that answers without reading the request body can reset the connection, which the client sees as ECONNRESET |
| [update-rules-expected-drift](update-rules-expected-drift.md) | observation | 2026-11-01 | What project-diff-rules reports here that is intended, so an update-rules run can skip it |
