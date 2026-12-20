# Core

Paths beginning with `src/` are relative to `packages/core/`.

## Service and boundary changes

- Keep routes thin. Put domain decisions in `src/backend/services/`, grouped by aggregate.
  Services depend on aggregate repositories, never `Database` or a concrete backend. Use
  `src/backend/lib/effect/test-layers.ts` for test repositories; unprovided methods fail the test.
- A service fails with a domain error from `src/backend/lib/effect/failures.ts`. Adapters in
  `src/backend/rpc/errors.ts` and `src/backend/lib/http/failure-response.ts` choose wire status.
  Share wire codes through `@wfgraph/shared/rpc/error-codes`; clients use codes, not message text.
- Keep `defineEvent`, `defineEntity`, `defineAction`, and `defineIntegration` inert on import.
  `defineStep` is internal; follow its tests and the canonical codec contract in
  `docs/integrations.md` for changes to a step boundary. The editor gets one assembled catalog;
  use `stubExtensions` or `stubExtensionCatalog` in tests.
- Lifecycle Rules belong to the workflow. Wait subscriptions resolve separately. Preserve
  `Schema.optional` on Wait subscription fields: template resolution inserts blank fields
  as `undefined`.
- `Context.Reference` caches defaults. `ExternalTransport` resolves `globalThis.fetch` per
  request, so its tests can stub fetch per case. Preserve that behavior when changing transport.

## Persistence

- Add backend-specific storage under `src/backend/persistence/`. Keep the implementation
  behind the existing repository contracts and declare `WfGraphRunCapabilities` for the driver.
- Generate PostgreSQL migrations with `pnpm run db:generate` and apply them with
  `pnpm run db:migrate`. Keep the journal append-only and use unqualified schema tables:
  the connection's `search_path` chooses the schema. `src/backend/lib/db/schema.ts` cannot
  import `#src/` because the migration loader resolves it to built JavaScript. Use shared imports there.
- SQLite owns its schema and migrates on open. Keep read-and-write decisions in the same
  `BEGIN IMMEDIATE` transaction. Hyperdrive needs query caching off and the origin role's
  `search_path` set to the configured schema. Migrate a Worker database out of band.
- `workflow_event_inbox` is public SQL on both backends, including columns, defaults, and the
  idempotency index. Hosts can insert into it inside their own transaction.
- Put repository contract tests in `src/backend/persistence/conformance/` so both backends run
  them. Use engine-specific tests only when asserting storage the contract cannot expose.
- After any persistence, repository, or migration change, run `docker compose up -d` and
  `pnpm run test:postgres` with `WFGRAPH_TEST_DATABASE_URL` set for the local database (Compose
  maps port `55437`). Set `WFGRAPH_REQUIRE_POSTGRES=1` to fail rather than silently skip.
  Reserve the `wfgraph_test_` schema prefix for tests; the test runner sweeps it.

## Durable execution

- Before changing admission, claims, leases, waits, cancellation, retries, cron, retention, or
  intake, read [verify-durable-executor](../../.claude/skills/verify-durable-executor/SKILL.md)
  and run its `check.sh` for affected invariants. For real run behavior, use
  [live-run](../../.claude/skills/live-run/SKILL.md).
- The engine takes a durability runtime, a trace store, and `WorkflowActions`. It imports
  neither Drizzle nor app persistence or the assembled extension surface. A Worker invokes
  `tick`; only the Node host and runner use `runWorkerLoop`.
- A pass replays the body from its JSON step memo. A park ends its branch; any one resolved
  park can wake the single run for an Execution. Use `driveWithReplay` in
  `src/backend/engine/testing/replay-runtime.ts` to test pass order on a virtual clock.
- Put integration side effects in the handler's own `step.run`; return a `StepFailure` value
  for a refused call. A host `defineAction` handler already runs in a durable step, with its
  steps nested below it. Preserve those identities and the JSON-only memo.
- Fence pass writes on the current lease. Keep credentials and the action surface scoped
  to the pass; app layers outlive it. Keep fibers inside the pass lifetime.
- A start inserts the Execution and schedule row together. External wake producers lock the
  schedule first, resolve the wait, and requeue in one transaction. A fenced Exit claim leaves
  requeueing to release. Release uses the same lock and checks for unread wakes. `ExecutionDriver`
  announces wakeups after the write. Preserve those boundaries when adding producers.

## Streaming and logging

- Use `rpcStreamHandler` in `src/backend/rpc/router.ts` for streaming RPC. Request abortion
  and iterator cancellation interrupt the producer. Failures before streaming map to RPC
  errors; agent failures after streaming starts are parts. `WorkflowStreams` shares one
  poller for the list and one per open draft, stopping each when its last subscriber leaves.
- The host configures logging. Record one unit of work with grouped fields and keep a single
  context correlation key flat. `src/backend/engine/scheduler.ts` shows the shape. Keep
  `node:util`-based formatting behind `src/logging.ts` so the Worker does not pull it in.

## Package and Worker changes

- Verify package changes with `pnpm run build`, `pnpm run package:smoke`, and `pnpm pack`.
  Inspect the tarball manifest. The supported entries are in `docs/embedding.md` under
  "Package exports." Keep test layers and internal-only modules out of those entries.
- Keep `inngest` optional and reachable only from `@wfgraph/core/inngest`. Keep model SDKs,
  QuickJS, and MCP server dependencies behind their respective provider or MCP entries.
  Worker builds of model provider entries import the QuickJS Wasm statically.
- Use static imports in modules reachable by the core Worker or a built-in plugin. A bundled
  dynamic import wraps shared code in a lazy initializer and slows Worker startup.
  `scripts/plugins/worker-bundle.test.ts` guards the entry boundaries and size budgets.
- `examples/app.ts` is the adopter-shaped server. Dev uses Vite's proxy with `client` unset.
  `pnpm run start` deliberately resolves each workspace package's `dist` like an installed
  host. When the mount or client bundle changes, verify with `pnpm run start:smoke`.
