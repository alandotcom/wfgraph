---
"@wfgraph/core": patch
---

On PostgreSQL, a Cancel Event now compares its `received_at` with a start Event's to the microsecond. Two Events received within one millisecond, such as two rows a host inserts into `workflow_event_inbox` in one transaction, could previously leave a run uncanceled or cancel a run whose start was received after the Cancel Event.
