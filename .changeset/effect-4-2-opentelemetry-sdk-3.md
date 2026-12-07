---
"@wfgraph/core": minor
---

`@wfgraph/core` and `@wfgraph/plugins` now depend on `effect` 4.2.1, and `@wfgraph/core` on the `@effect/*` packages at 4.2.1. OpenTelemetry moves to `@opentelemetry/api` 1.10 and the 3.x SDK, so a host that sends Workflow Graph's spans to its own tracer provider must register that provider through `@opentelemetry/api` 1.10 or later, which the SDK 3.x packages such as `@opentelemetry/sdk-trace` use.
