# Architecture Decision Record (ADR) 0023: The hosted entry imports `cloudflare:workers`

**Status:** accepted; amends [ADR 0002](0002-portable-layer.md)
**Date:** 2026-12-01
**Owner:** Seyed Yahya Shirazi

## Context

[ADR 0002](0002-portable-layer.md) keeps everything under `src/` except the two Bun entry points to Web APIs only, and a tripwire test imports every such module in Bun with random values, `fetch`, and code generation made to throw.
The hosted mode of this mock of the Open Researcher and Contributor ID (ORCID) service provisions each tenant's Durable Object through a remote procedure call (RPC) that a forwarded request can never reach ([ADR 0015](0015-hosted-policy.md), the lead's ruling lead-c1-3), and its directory object is called the same way.
workerd allows RPC only to a Durable Object class that extends `DurableObject` from the runtime's own module `cloudflare:workers`; any other class gets "The receiving Durable Object does not support RPC, because its class was not declared with `extends DurableObject`" (checked locally with the pinned Miniflare 4.20260730.0).
Bun cannot load that module, so a file that imports it cannot be imported by the tripwire.

## Decision

**`src/hosted.ts` alone imports `cloudflare:workers`.**
It holds the hosted Worker's default export and the classes `OrcidMockHostedTenant` and `OrcidMockDirectory`, and only delegates: each class method calls the portable code under `src/hosted/`, and the default export calls the router there.
Everything under `src/hosted/` stays Web APIs only, under the portable type check, Biome's restrictions, and the tripwire, which imports every module of `src/` except `src/main.ts`, `src/server.ts`, and `src/hosted.ts`.
`src/hosted/cloudflare-workers.d.ts` declares the one class the import uses, instead of depending on `@cloudflare/workers-types`, whose globals clash with the portable type check ([ADR 0012](0012-durable-object-store.md)).

## Consequences

- The tripwire does not cover `src/hosted.ts`; workerd does instead, because it refuses random values, outbound requests, and code generation at module scope when `tests/hosted-*.test.ts` start the bundle, as a deploy would.
- Logic added to `src/hosted.ts` would escape the tripwire, so the file keeps only the import, the default export, the two classes, and their delegation; the isolate's state and wiring live in `src/hosted/entry.ts`.
- Path 3's `src/worker.ts` needs no RPC and keeps its plain class, so it stays under the tripwire unchanged.

## Alternatives considered

- **Provisioning through a forwarded `fetch` with an internal marker:** it needs no runtime import, but the lead ruled for RPC (lead-c1-3), so that no request from outside can ever be taken for a provisioning call.
- **A dynamic `import("cloudflare:workers")` with a fallback class in Bun:** the tripwire would pass, but a class whose base changes with the runtime is harder to reason about, and top-level await in a Worker's module is one more thing to keep working.
- **A Bun plugin or a tsconfig `paths` entry that maps the module to a stand-in:** the tripwire would import a stand-in rather than the code that runs, and esbuild, which Wrangler bundles with, reads tsconfig `paths` too.

## Receipts

- Cloudflare's Durable Objects documentation, "Invoke methods" (modified 2026-11-18, read 2026-12-01): "By writing a Durable Object class which inherits from the built-in type `DurableObject`, public methods on the Durable Objects class are exposed as RPC methods", with `import { DurableObject } from "cloudflare:workers"` in its example: https://developers.cloudflare.com/durable-objects/best-practices/create-durable-object-stubs-and-send-requests/
- The workerd error above, reproduced with the pinned Miniflare on 2026-12-01 (`.memory/rpc-needs-extends-durable-object.md`).
- `tests/portable-tripwire.test.ts`, `src/hosted.ts`, `src/hosted/entry.ts`, and `src/hosted/cloudflare-workers.d.ts` implement this decision.
