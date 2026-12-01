# Architecture Decision Record (ADR) 0011: Host the Worker modes on Cloudflare with SQLite-backed Durable Objects

**Status:** accepted; amends [ADR 0005](0005-distribution-and-release.md)
**Date:** 2026-11-28
**Owner:** Seyed Yahya Shirazi

## Context

This mock of the Open Researcher and Contributor ID (ORCID) service has two distribution paths left to build: a self-hosted Worker on a user's own Cloudflare account (path 3) and one hosted multi-tenant instance (path 4).
Open question 4 of [`plan.md`](../plan.md) weighed a Cloudflare Worker with Durable Objects against a container on the infrastructure of the Neuroelectromagnetic Data Archive and Tools Resource (NEMAR).
ADRs 0001 and 0002 already assume one Durable Object per tenant, with the Hono app inside the object and the Worker only routing;
ADR 0005 made `src/worker.ts` a portability smoke test whose memory store lives in one isolate, so its state is neither durable nor shared.
The owner chose Cloudflare on 2026-11-28 (production plan, question Q4) and named the condition for leaving it in terms of central processing unit (CPU) time:
"we can also use NEMAR infra if that would cost a lot of CPU time; if it is small response times we can use CF [Cloudflare]."

## Decision

**Both Worker modes are a Cloudflare Worker whose state lives in SQLite-backed Durable Objects, one object per tenant.**
The object holds the Hono app and its `Store` ([ADR 0012](0012-durable-object-store.md)); the Worker in front of it only checks and routes.

**The self-hosted mode (path 3) is the same code with tenancy off.**
Its Worker forwards every request under the path of `PUBLIC_BASE_URL`, with that path stripped ([ADR 0013](0013-tenancy-and-issuer-urls.md)), to the single object named `default`, whose base URL is `PUBLIC_BASE_URL` as given.
`src/worker.ts` becomes this mode, replacing the smoke test of ADR 0005, and the workerd test keeps proving the portable layer.
The hosted mode (path 4) puts the same object class behind the tenant router of ADR 0013; its policy belongs to a later ADR 0015, settled at checkpoint CP4.

**A deployer uses the current Wrangler 4; the repository's pin serves its tests.**
`bun x wrangler@4 deploy` is the documented deploy.
The exact pin in `package.json` (Wrangler 4.116.0 with Miniflare 4.20260730.0) runs the test harness only,
because later Wrangler 4 releases depend on a Miniflare 5 prerelease whose `dispatchFetch` fails under Bun (`.memory/miniflare5-dispatchfetch-under-bun.md`).
So the Wrangler configuration may use only keys that the pinned version also accepts.

**Revisit trigger.**
At checkpoint CP2 the lead compares the CPU time per request measured on the scratch deploy (step B5) and the monthly cost projected from the hosted audience (question Q7) with Cloudflare's pricing that day.
If the median CPU time per request exceeds 10 ms, the Free plan's per-request limit, or the projected monthly cost exceeds the Workers Paid budget (question Q9),
the hosted mode is re-planned on a container on NEMAR infrastructure, which the portable layer keeps open.
The self-hosted mode stays on Cloudflare either way.

## Consequences

- Nothing runs while nobody calls: an idle object that can hibernate is not billed for duration, and an alarm in each object ends a tenant at its time-to-live (TTL) with no scheduler of our own.
- Each object handles one event at a time, with a soft limit of 1,000 requests a second per object, far above what a test mock sees.
- The Free plan is enough to try the self-hosted mode, and it is small: 100,000 Worker requests a day per account, 100,000 Durable Object requests, 100,000 rows written, and 5 GB of storage in total.
  Past a daily allowance, operations of that kind fail with an error until 00:00 Coordinated Universal Time (UTC).
  Every request to the mock is both a Worker request and a Durable Object request, and every sign-in writes several rows,
  so a busy continuous integration (CI) setup belongs on the Workers Paid plan (a minimum of 5 US dollars a month), which the README of step B4 says.
- A deploy on `workers.dev` sits behind Cloudflare's Browser Integrity Check, which cannot be turned off there and answers error 1010, before the Worker runs, to some default library `User-Agent` values;
  a client of such a deploy should send a descriptive `User-Agent`, and step B5 checks that the helpers get through.
- The Worker entry and its Wrangler configuration are a supported surface from `1.1.0` on, with the storage obligations of ADR 0012.
- If CP2 moves the hosted mode to a container, that container needs a `Store` on another database and a tenant router of its own; the routes do not change (ADR 0002).

## Alternatives considered

- **A container on NEMAR infrastructure:** always on, with its own persistence, eviction, and an in-process tenant map, which ADR 0002 rejected; it stays the fallback that the revisit trigger names.
- **Key-value-backed Durable Objects:** the Free plan offers only SQLite-backed ones, and Cloudflare no longer creates key-value-backed namespaces for accounts that have none.
- **Workers KV, or one D1 database for every tenant:** KV is eventually consistent, so `consumeCode` could not be atomic, and a shared database would put a tenant id on every `Store` method, which ADR 0002 rejected.
- **Keeping the memory store per isolate for path 3:** Cloudflare may run several isolates at once, so a code issued by one could be unknown to the isolate that serves the exchange, and every eviction forgets the users.

## Receipts

Cloudflare's documentation, read 2026-11-28:
- Durable Objects pricing: on the Free plan only SQLite-backed objects, 100,000 requests and 100,000 rows written a day, 5 GB stored in total, "If you exceed any one of the free tier limits, further operations of that type will fail with an error", and "Daily free limits reset at 00:00 UTC"; objects eligible for hibernation are not billed for duration: https://developers.cloudflare.com/durable-objects/platform/pricing/
- Durable Objects limits: 5 GB of storage per account on the Free plan, 10 GB per object, and a soft limit of 1,000 requests a second per object: https://developers.cloudflare.com/durable-objects/platform/limits/
- Workers limits: 10 ms of CPU time per request and 100,000 requests a day per account on the Free plan: https://developers.cloudflare.com/workers/platform/limits/
- Workers pricing: the Paid plan costs at least 5 US dollars a month per account and includes 10 million requests and 30 million CPU milliseconds a month: https://developers.cloudflare.com/workers/platform/pricing/
- `workers.dev`: Browser Integrity Check on every request, and error 1010 for some default library user agents: https://developers.cloudflare.com/workers/configuration/routing/workers-dev/
- Durable Object class exports: "Creating new namespaces with the key-value storage backend is no longer supported for accounts without an existing key-value-backed namespace": https://developers.cloudflare.com/durable-objects/reference/durable-objects-migrations/
- Workers KV is "eventually-consistent" and "not ideal for applications where you need support for atomic operations": https://developers.cloudflare.com/kv/concepts/how-kv-works/

Also read 2026-11-28: the npm registry lists Wrangler 4.169.0 as `latest`, depending on Miniflare 5.20261127.0-beta (https://registry.npmjs.org/wrangler).
The owner's answer to Q4 and decision D7 are in `.context/plans/production/plan.md`, sections 3 and 6.
