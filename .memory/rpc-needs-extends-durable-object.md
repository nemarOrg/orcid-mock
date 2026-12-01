---
name: rpc-needs-extends-durable-object
description: workerd refuses RPC to a Durable Object class that does not extend DurableObject from cloudflare:workers, which Bun cannot import
type: observation
recorded: 2026-12-01
revalidate_after: 2027-03-01
---

A stub method call on a Durable Object whose class is a plain class (with `fetch` and `alarm` only) fails in workerd with "The receiving Durable Object does not support RPC, because its class was not declared with `extends DurableObject`".
Checked on 2026-12-01 with the pinned Miniflare 4.20260730.0 and compatibility date 2026-07-01: the same method on a class that extends `DurableObject` from `cloudflare:workers` answered.
Bun cannot resolve `cloudflare:workers` ("Cannot find package"), so a module that imports it cannot be imported by `tests/portable-tripwire.test.ts`; ADR 0023 records how the hosted entry handles that.
Path 3's `OrcidMockTenant` is a plain class and is reached only through `fetch`, so it needs neither.
This goes stale if workerd allows RPC to plain classes or Bun learns to load the module.
