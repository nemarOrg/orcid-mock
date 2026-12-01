---
name: unread-body-resets-connection
description: A Worker in Miniflare that answers without reading the request body can reset the connection, which the client sees as ECONNRESET
type: observation
recorded: 2026-12-01
revalidate_after: 2027-03-01
---

When a Worker run by the pinned Miniflare 4.20260730.0 answers a request without reading its body (a 404 for a tenant that does not exist, a 413 refused by `Content-Length`), workerd may close the connection with the body still unread, and the client under Bun 1.4.3 sometimes gets `ECONNRESET` instead of the answer.
Step C2 saw it with a JSON body of a few dozen bytes sent to a tenant that does not exist, and `tests/worker.test.ts` sees it with bodies over the cap, about once in 20 runs; only requests that carry a body are affected.
`tests/worker.test.ts` sends such a request again once, and `tests/hosted-worker.test.ts` up to twice (`sendRetryingReset`); the answer that does arrive is the one checked.
Cloudflare's edge sits between a real client and the Worker, so this is a local effect, not a behavior to fix in the Worker.
This goes stale with a Miniflare, workerd, or Bun release that drains or reads the body before closing.
