---
name: miniflare5-dispatchfetch-under-bun
description: Miniflare 5's dispatchFetch fails under Bun 1.5.0; the Worker tests pin Wrangler 4.116.0 and stable Miniflare 4
type: observation
recorded: 2026-12-25
revalidate_after: 2027-02-25
---

`tests/worker.test.ts`, `tests/worker-persistence.test.ts`, and `tests/store-durable-object.test.ts` run Worker bundles in workerd through Miniflare.
Wrangler 4.117 and later depend on Miniflare 5: Wrangler 4.169.1, `latest` on npm on 2026-11-30, depends on Miniflare 5.20261127.1-beta.
Its options take a new shape (`workers: [{ config, ... }]`), and its exported `convertV4MiniflareOptions` turns the Miniflare 4 shape into it.
Rechecked on 2026-11-30 under Bun 1.4.5, the version `package.json` pinned then: a one-line Worker built through `convertV4MiniflareOptions` became ready, but `dispatchFetch("http://probe.test/hello")` failed with `TypeError: getaddrinfo ENOTFOUND probe.test`, and a loopback URL with `ECONNREFUSED`, so the request goes to the URL's own host instead of to workerd.
The same script under Node 26.13.1 answered `200`, so the failure is Bun's.
Rechecked 2026-12-25: stable 5.20261216.0 fails the same way under Bun 1.4.5 and Bun 1.5.0, the pinned version since then, and answers 200 under Node 26.15.1.
The repository therefore pins Wrangler 4.116.0 and Miniflare 4.20260730.0, whose `dispatchFetch` works under Bun (header of `tests/helpers/workerd.ts`).
Bumping Wrangler past 4.116.0 moves the Worker tests onto Miniflare 5; recheck with the Bun and Miniflare of that day before doing so.
First recorded on 2026-10-02 under Bun 1.4.2 by the phase 5 implementer of epic #1.
