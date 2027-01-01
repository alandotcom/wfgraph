---
"@wfgraph/core": patch
---

An event-mode Wait could miss a matching Event delivered while its run was still on the way to it, when 100 or more Events of the same name for other Entities had arrived first. The Wait now checks every Event delivered since its run started, in arrival order, until one matches.

This release adds a database migration. On PostgreSQL it rebuilds one index on `workflow_event_inbox`, and reads and writes of that table wait while the index builds, including your application's own inserts. If the table is large, run the migration at a quiet time. SQLite migrates when the database is opened.
