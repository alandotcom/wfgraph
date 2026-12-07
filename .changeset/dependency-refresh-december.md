---
"@wfgraph/core": patch
"@wfgraph/plugins": patch
---

Raise the floors of runtime dependencies to their current releases: `postgres` 4.2, `croner` 11.1, `quickjs-wasi` 3.7.1, `svix` 2.11.2 and `tailwind-merge` 3.7.3. `postgres` 4.2 no longer captures a stack for a query that succeeds, and `croner` 11.1 fixes day-of-month lists with `LW` and day lists that begin with `*`.
