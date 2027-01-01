---
"@wfgraph/core": patch
---

Deleting a workflow on PostgreSQL no longer scans the Wait rows of every workflow. A PostgreSQL migration replaces the partial index on `workflow_wait_states.workflow_id` with one that covers rows in every status. The table is locked while the new index builds, so run the migration at a quiet time if the table is large. SQLite already had this index.
