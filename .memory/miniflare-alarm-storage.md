---
name: miniflare-alarm-storage
description: Miniflare 4 keeps a Durable Object's alarm in _cf_ALARM of the class's metadata.sqlite and in the object's own _cf_METADATA
type: observation
recorded: 2026-12-01
revalidate_after: 2027-03-01
---

With a persist directory, the pinned Miniflare 4.20260730.0 stores a pending alarm twice: as a row of the table `_cf_ALARM` (`actor_id`, `scheduled_time` in nanoseconds, `actor_name`) in `metadata.sqlite` of the class's directory, and as key 1 of the table `_cf_METADATA` in the object's own SQLite file.
Deleting both rows while the instance is stopped removes the alarm, so a restarted runtime never runs it; `tests/hosted-lifecycle.test.ts` does that to show that a tenant past its stored expiry answers 404 without its alarm.
An overdue alarm that is still stored runs soon after a restart, once the object is addressed.
`deleteAll()` at compatibility date 2026-07-01 also clears the alarm, as ADR 0012's local check found.
These are workerd's internal tables, not a supported surface, so this goes stale with any Miniflare or workerd upgrade.
