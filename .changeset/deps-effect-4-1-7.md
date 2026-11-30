---
"@wfgraph/core": patch
---

Update dependencies: `effect` and the `@effect/*` packages to 4.1.7, the `@orpc/*` packages to 2.0.0-beta.53, and `croner` to 11.0.1. A cron schedule's late-claim slot no longer lands one day late around a daylight-saving change, which croner 11.0.1's millisecond-exact `previousRuns` exposed.
