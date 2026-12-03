<!-- intent-maintainer:start -->

## Library Skill Maintenance

Use the repository’s installed Intent. If it is unavailable, report the missing dependency instead of downloading a replacement.
Before substantial library source, documentation, examples, tests, or skill work, run `pnpm exec intent meta generate-skill` and follow the packaged maintainer procedure.
Use the current request and repository evidence. For initial skills, propose a useful batch and reuse any scope already agreed with the maintainer.
Before handing off a skill batch or library change, run `pnpm exec intent maintainer review --json`. Follow the maintainer procedure to update affected guidance, run task checks, and record completed review outcomes. Report an evidence-backed no-op or missing evidence explicitly.
Create and incrementally maintain domain_map.yaml, skill_spec.md, and skill_tree.yaml in the established artifact location for every skill batch. Preserve prior tasks, maintainer decisions, and remaining work.
Keep maintainer decisions and changes in the repository; do not require the user to repeat the procedure in later sessions.
Use intent maintainer setup to initialize missing records, maintainer add to register skills, maintainer status to identify work, and maintainer sync to update generated metadata. Finish with intent maintainer check.
<!-- intent-maintainer:end -->

# Agent Instructions

Workflow Graph: a pnpm workspace monorepo with six packages under `packages/`,
beside `@wfgraph/example-app` (`examples/`), the host app `pnpm run dev` runs.

- `@wfgraph/shared` (`packages/shared`) runtime-agnostic types, workflow contracts, utilities
- `@wfgraph/agent` (`packages/agent`) the build agent's two toolsets, each with its system
  prompt: the authoring tools a host's own runner and the MCP endpoint offer, and
  `run_script` over the script builder, which the built-in agent offers. Private and
  unbuilt like `@wfgraph/shared`, and inlined into core. It depends on `@wfgraph/shared`
  and `effect` alone, so a tool is testable with no model, no HTTP and no database; it
  holds the `ScriptExecutor` port, the shape of Cloudflare Code Mode's `Executor`, and core
  holds the QuickJS implementation
- `@wfgraph/evals` (`packages/evals`) the private eval harness, judges and scenarios for
  the build agent, on an eval layer of its own in `src/eval/` built on Vitest's fixtures and
  reporter API. `pnpm run evals` runs it manually against a live model; it is neither built
  nor published
- `@wfgraph/core` (`packages/core`) library entrypoints and the backend
- `@wfgraph/client` (`packages/client`) the React SPA, handed to `createWfGraphApp` as `client`
- `@wfgraph/plugins` (`packages/plugins`) the six built-in integrations, one package entry
  each (`@wfgraph/plugins/slack` and so on) and no root entry. Each server half builds
  against `@wfgraph/core/plugin` alone; the browser half is one exported record,
  `src/ui.ts`, which the editor provides through React context.

Read the code for structure. `README.md` is the short host entrypoint, `docs/embedding.md`,
`docs/events.md`, and `docs/integrations.md` hold the host manuals, `CONTEXT.md` the domain
vocabulary, `docs/adr/` the decisions. What follows is what none of those say.

## Clarifying specifications

Before turning a request or an external specification into a design, identify each actor,
which actor calls each interface, the system of record for each stateful value, and the
observable result. Trace one representative operation from its initiator to its final read
or write. If more than one ownership or interaction model fits, describe the alternatives
and ask which model is intended before designing around one.

Separate external requirements from product requirements. Protocol examples, recommended
patterns, and implementation mechanisms do not create product features or architecture by
themselves. Record which statements are normative, which are project decisions, and which
are assumptions that still need confirmation.

Use the repository's established domain terms and state owners. Before adding a store,
handle, registry, lifecycle, event channel, adapter, or intermediate representation, verify
that an existing concept does not already serve the same purpose. Do not create a second
object for a concept that already has a canonical representation.

Treat plans and conversation summaries as records of earlier understanding. A direct user
clarification replaces conflicting assumptions in those records. Re-evaluate every design
decision that depended on the invalid assumption, and remove obsolete machinery rather than
adapting it to preserve the earlier design.

When ambiguity can change architecture, present a small actor diagram or one concrete
end-to-end example and ask the user to confirm it before implementation.

## Package management

pnpm only, at the version the root `packageManager` field names (`corepack enable` gets
it). Never npm, yarn, or `bun install`. Node runs everything, and `engines` names Node 24
as the floor. Trying Workflow Graph inside another app is `pnpm link <path-to>/packages/core` after
a build, since the published entries point at `dist`.

**`#src/` means this package's own `src`, never another's.** It is a Node subpath import,
defined against the manifest of the file that wrote it, so it cannot leave the package.
Import a sibling by name: `@wfgraph/shared/types/json`, `@wfgraph/core/plugin`. ESM resolution
has no directory-index and no extension guessing, so write `#src/backend/lib/db/index`.
Inside `packages/core/src`, `#src/` is the only spelling a lint rule allows.

**Every pnpm setting lives in `pnpm-workspace.yaml`**, including the catalog that holds
any version two packages share. `allowBuilds` needs a verdict for each dependency
shipping an install script, or the install ends with `ERR_PNPM_IGNORED_BUILDS`.

## Required checks before finishing

```bash
pnpm run type-check   # effect-tsgo tsrs --noEmit --fast, with the Effect diagnostics
pnpm run lint         # oxlint --type-aware on tsrs-lint, prints nothing when clean
pnpm run test         # vitest, one project per environment; postgres skips with no database
pnpm run build        # pnpm -r build, each package building itself
pnpm run knip         # unused files, exports, dependencies
pnpm run skills:validate # intent validate --check, published Agent Skills
pnpm run fix          # oxfmt, must leave the tree clean
```

Do not leave the repo with a failing check. `pnpm run lint` printing nothing means it
passed; oxlint has no summary line on success.

**Type-check, lint and the editor run on tsrs**, a Rust port of the TypeScript 7 compiler
that tracks the TypeScript 7.1 beta. `effect-tsgo tsrs` runs the Effect-patched build
`@effect/tsgo` ships for the installed `tsrs` version, so the two pins move together: a `tsrs`
that release does not ship falls back to an older tsrs. `prepare` patches the installed tsrs
with that same build, which is the language server `.vscode/settings.json` starts through
`node_modules/tsrs/tsdk` and `.zed/settings.json` starts as `tsrs --lsp --stdio`. oxlint
finds `tsrs-lint` in `node_modules/.bin`. The `typescript` package stays for tsdown's
declaration output alone.

`pnpm run test:postgres` is the live PostgreSQL suite, and it skips every case unless
`WFGRAPH_TEST_DATABASE_URL` names a server, so a green `pnpm run test` on a machine with no
database has not touched the production backend. Run it after `docker compose up -d` whenever
anything under `backend/persistence/`, a repository, or `packages/core/drizzle/` changed.

## Releasing

A change that alters what an adopter installs needs a changeset. Run
`pnpm exec changeset`, pick a bump, and commit the `.changeset/*.md` file with the code.
A change nothing outside the repo can observe takes `pnpm exec changeset --empty` or no
changeset at all.

**The five packages share one version.** `.changeset/config.json` names `agent`, `core`,
`client`, `plugins` and `shared` as a `fixed` group, so a changeset naming any one of them
releases all five at the same number. That is what keeps the editor bundle in
`@wfgraph/client` from being installed against a `@wfgraph/core` whose oRPC contract it no
longer matches, and it
is why a `@wfgraph/shared` change reaches the registry at all: shared is inlined into the
other three at build time and is declared only as their devDependency, which on its own
would bump nothing.

`@wfgraph/shared` and `@wfgraph/agent` are private, so they are versioned for the lockstep
and never published.
`@wfgraph/evals` and `@wfgraph/example-app` are in `ignore`, so they stay at 0.0.0.

**Each published manifest keeps its `devDependencies`, including `@wfgraph/shared` at a
version no registry serves. Leave it there.** The three packages import that source, so
deleting the line to tidy the tarball reports 135 unlisted dependencies from knip and makes
the repo lie about what it reads. It is inert once published, because a resolver reads only
the `dependencies`, `peerDependencies` and `optionalDependencies` of a package it installs.

`onlyUpdatePeerDependentsWhenOutOfRange` is on because `@wfgraph/plugins` names
`@wfgraph/core` as a peer dependency. Left off, changesets reads every minor bump of core as
a breaking change for its peer dependents, and the fixed group would carry the whole repo to
a major. The peer range stays `*` for the same reason; the fixed group is what actually
holds the two versions together.

**`.github/workflows/release.yml`'s filename is part of the npm credential.** Each of the
three packages has a trusted publisher on npmjs.com naming this repository and that exact
filename, and publishing is OIDC only, with no token anywhere. Renaming the file makes every
publish fail with a 404 until the three npm settings pages are changed to match.

**The release runs as four jobs, and the split is the security boundary.** `select-mode`
reads the repo and answers version, publish or none. `version` opens the release PR and holds
`contents: write` with no npm credential. `pack` runs `pnpm run build` and packs the
tarballs, which makes it the job executing tsdown, Vite and every install script in the tree,
so it is given no write permission and no token. `publish` uploads the tarballs `pack`
produced, runs no build, and is the only job holding `id-token: write`. Collapsing these back
into the single `changesets/action@v2` would hand the OIDC token to the same job that runs
the build; changesets recommends the split for exactly that reason. `actions/setup-node` must
stay without a `registry-url` in the publish job, since that option writes an `_authToken`
placeholder pnpm would send in place of the OIDC-issued token.

**The action and the CLI move together.** `changesets/action@v2` refuses to run against
Changesets CLI v2 and says so, and `changesets/action@v1` is the pairing for the older CLI.
v2 also stopped reading `GITHUB_TOKEN` for its own auth, taking a `github-token` input that
defaults to the workflow token, which leaves the `GITHUB_TOKEN` in the version job's `env`
there for `@changesets/changelog-github` alone.

Publishing a package npm has never seen cannot use OIDC, because a trusted publisher is
configured on a package that already exists. The first version of a new `@wfgraph/*` package
goes out by hand with `npm login` and `pnpm run release:publish`, and its trusted publisher
is added afterwards. That script is the local path only: CI never calls it, because the
`pack` and `publish` jobs split the build from the upload that script runs together.

**Work in progress ships through pkg.pr.new, never through npm.** `.github/workflows/preview.yml`
publishes the three published packages on every push to an open pull request, and the
pkg-pr-new GitHub App comments the install URLs. Those tarballs live on pkg.pr.new's own
infrastructure, so that file holds no credential and npm's one-trusted-publisher-per-package
rule leaves it alone. Reaching a real dist-tag instead would mean changesets pre mode, since
`changeset publish --from-pack-dir` refuses a `--tag` and takes the dist-tag from the publish
plan, which only `pre.json` fills in. Three of the flags in that step are load-bearing and are
commented where they are written.

## Conventions that differ from the defaults

**No backwards compatibility.** There is no stored data and no external consumer. Make the
stricter contract strict and let the old shape fail. A test encoding the old permissiveness
was asserting a bug. **Actions are the exception:** evolve an action forward-compatibly under
the same id (additive keys and output paths only; see `docs/integrations.md`), or ship a new
id and set `hidden: true` on the old one so the picker drops it while runs keep working.

**JSON has a type; use it.** `packages/shared/src/types/json.ts` holds `JsonValue` and
`JsonObject`. Anything walking a value that arrived as JSON takes one of them, and narrowing
is then plain language checks, or `isJsonObject` from that same module where the check would
otherwise be written a second time. Never a fresh `value is Record<string, unknown>`
predicate, and never es-toolkit's `isPlainObject`; that module's header says why.

**Effect Schema is the only schema library** inside `packages/`, and
`packages/shared/src/types/schema.ts` holds the five names most of the repo needs:
`NonEmptyTrimmedString`, `positiveInteger`, `nonNegativeInteger`, `rejectUnknownKeys`, and
`toStandardSchema`. Four rules that cost something to learn:

- Strictness is a decode option. Effect has no `.strict()`, so a wire decode passes
  `rejectUnknownKeys`; a shape meant to stay open says so with `Schema.StructWithRest`.
- `toStandardSchema` bakes those options into the copy it returns and leaves the schema it
  was given untouched, so hand a consumer the returned value. `asStandardSchema` passes an
  already-bridged schema through, since bridging it again would drop its options.
- `Schema.optionalKey` for a shape read from JSON, `Schema.optional` for one built in
  process, and under a canonical JSON codec the two swap places. All three cases are worked
  in `packages/core/src/backend/extensions/steps/define-step.test.ts`.
- Annotate the base type before any check, or the annotation lands on the check and a
  wrong-typed value never reaches it. `packages/shared/src/conditions/condition-schema.ts` is the
  worked example.

**A message never quotes the value it rejected.** Render a decode failure a person will read
with `formatSchemaFailure` (`packages/shared/src/types/schema-message.ts`), since these
strings are persisted as run errors and answered over HTTP. Effect keeps the rejected input
out of its own messages unless a decode passes `reportInput`, and no decode here passes it,
so what this adds is length: a union that matched nothing is named by its kind, and the
issues past the third are counted.

**Timestamps cross through a codec.** `packages/shared/src/types/timestamp.ts` owns the one
ISO-string-to-`Date` conversion, and `isoTimestampString` is the spelling that also carries
`format: "date-time"`, which `schema-codec` reads to set `type: "timestamp"` on the flat
`ReferenceField` the editor menus off.

**Zod is the example app's schema library, and a test fixture inside `packages/`.**
`@wfgraph/example-app` is written in it, which makes "an adopter needs no Effect" enforceable
rather than promised. In `packages/` it is a devDependency of `core` and `shared` only.

**The authoring vocabulary is four functions**, all in
`packages/core/src/backend/extensions/` and walked through in `docs/events.md` and
`docs/integrations.md`: `defineEntity`, `defineEvent`, and `defineAction` for a host,
`defineIntegration` for an integration. Nothing registers on import. An integration's actions are object
literals inside that one call, and `defineStep` is the internal builder each is mapped
through, reachable from no entry. `docs/integrations.md` owns the canonical JSON codec
contract a step boundary runs both directions through; `steps/define-step.ts`'s header
states the invariant in brief.

**One contract, two backends, one suite.** `backend/persistence/conformance/` holds every case
that is about the repository contract rather than about an engine, one file per aggregate over
`support.ts` (the executions aggregate has more files: `execution-waits.ts` for its wait rows, `execution-schedule.ts`, `execution-fencing.ts` and `execution-producers.ts` for its schedule and memo rows, `execution-executor-state.ts` for the Runs view's reads of them, `execution-inbox.ts` for the event inbox, `execution-retention.ts` for the run-history sweep, `execution-run-endings.ts` for how each cause ends a run, and `execution-cron.ts` for cron schedule timers, over `schedule-support.ts`; the workflows aggregate keeps its draft snapshots in `draft-snapshots.ts`), which owns the cipher, the seed, and the registry that closes what a case opened.
`persistence-conformance-test-support.ts` composes them, and both backends run the result:
`sqlite.conformance.test.ts` and `postgres.conformance.pg.test.ts`. A case belongs there unless
it reaches past the repositories into one engine's own storage, which is what is left in
`sqlite.test.ts` and `sqlite.integrations.test.ts`. A `*.pg.test.ts` file runs in the `postgres`
vitest project, which builds a schema per file and empties it between cases; the
`wfgraph_test_` schema prefix is reserved for that and swept before each run. `WFGRAPH_REQUIRE_POSTGRES` turns
that project's skip into an error, which is what keeps CI from reporting a suite that ran
nothing.

**The extension surface is one JSON catalog, served on one route** (ADR-0008). A test that
needs one provides `stubExtensions` or `stubExtensionCatalog` from
`backend/lib/effect/test-layers.ts`.

**The Lifecycle Rules are per workflow** (CONTEXT.md for the vocabulary, ADR-0007 for why),
in `packages/shared/src/lifecycle/lifecycle-rules.ts` with the fan-out beside it in
`services/workflows/lifecycle/`. A Wait node subscribes independently of them, and
`lifecycle/wait-subscription.ts` holds both its modes with every key `Schema.optional`, since the
engine resolves templates into every declared config key and a blank field arrives holding
`undefined`. Build every CEL literal with `celStringLiteral`
(`packages/shared/src/conditions/cel-string-literal.ts`): hand-rolling the escape is how a
value carrying a newline gets past a test and then fails to parse when cel-js evaluates the
condition, where the failure is a filter that refuses every arrival or a Wait that never
matches.

**A service returns an Effect whose error channel names a domain failure, never an HTTP
status.** `backend/lib/effect/failures.ts` holds a tagged class per kind
(`invalid | unauthorized | not_found | conflict | internal`), beside a class for each
failure whose payload says more than the sentence: `IntegrationValidationFailed` carries
the ids it refused, and `PublicationConflict` carries one of two codes, which is how the
editor chooses its recovery from a refused publish. `@wfgraph/shared/rpc/error-codes` is
the one home of those wire codes, and both ends read them from there. Two adapters translate a kind: `backend/rpc/errors.ts` into an oRPC code,
`backend/lib/http/failure-response.ts` into an HTTP status. A code reaches the client on
`ApiError`; nothing there matches against message text.

**A service takes its database questions from its aggregate's repository**, never from
`Database` directly, and the type system holds it to that: `WfGraphServices` in
`backend/runtime.ts` leaves `Database` out, so a body writing `yield* Database` fails to
type-check where it is run. The repository is the seam a test stands on, through the
factories in `backend/lib/effect/test-layers.ts`; each fills every unnamed method with an
`Effect.die`, so an unaccounted query kills the test rather than reading a fake empty
result. ADR-0002 has the Effect plan, ADR-0005 the data layer.

**The run engine is three ports and speaks Effect.** `executeWorkflow` (`backend/engine/`)
takes a durability runtime, an Effect-native store for the run's trace, and a
`WorkflowActions` for what an action id dispatches to. `runBody` (`backend/executor/run-body.ts`)
fills all three for one pass of the database executor, and `runWorkerLoop`
(`backend/executor/worker-loop.ts`) runs the passes; `createWfGraphApp` starts that loop in
its own process, and `createWfGraphRunner` starts it in a process that serves no HTTP. Both
stand on `openWfGraphSetup` (`backend/setup.ts`). The Worker (`backend/worker.ts`) runs no
loop: its `scheduled` and `queue` handlers each open persistence and a runtime of their own
and run one `tick` (`backend/executor/worker-loop.ts`), and its producers wake it through a Queue
(`backend/executor/queue-wake.ts`). The engine imports neither the database, the assembled
surface, nor Drizzle.

**The host configures logtape, and a record is one unit of work** (ADR-0013).
`backend/lib/logger.ts` is `getAppLogger` and the `wfgraph` root, and it calls no
`configure`. Configuration lives in two places a host reaches on purpose: the published
`@wfgraph/core/logging` entry (`configureWfGraphLogging`), and `backend/lib/log-config.ts`
(`configureLoggingWithBridge` for the `logger` option, plus the one-time notice
`warnWhenLoggingUnconfigured` prints when neither was used). `backend/lib/pretty-formatter.ts`
holds the console layout and is the one module `src/logging.ts` may import for it: it reaches
`node:util`, and the Worker bundle reaches `log-config.ts` and would carry that with it.

Two rules for a call site. Write one record per unit of work, and put the fields on it
rather than narrating the steps that produced it; `engine/scheduler.ts`'s `logNode` is the
worked example, and the run's two records in `engine/core.ts` are the other. Group a record's own
fields by subject (`http`, `rpc`, `run`, `node`, `outcome`, `error`) rather than flat,
because the pretty layout prints a line per top-level field and holds a group to that one
line while its `key=value` pairs fit `LOG_PRETTY_WIDTH`; a JSON line carries the group as a
nested object a store addresses as `run.execution`. A single correlation key carried by
`logger.with({ workflowId })` stays flat, since it is one line and grouping it would be
replaced by any record annotating the same key. A category is one level deep under
`wfgraph`, since it sits ahead of the message on every header line.

**Never log a payload.** A request body, a response body, a step output and an Event
payload are each stored where they can be read whole, and one of them printed at
`inspect` depth buries the fifty lines around it. Name its size or its keys.

**Third-party libraries.** Check official usage with Context7 or Exa before writing against
a library, and never take a version from memory. Prefer latest stable. Use Base UI for UI
primitives and do not introduce Radix. Bundle size is not a concern for the client and
its UI libraries.

The one Radix in the tree arrives under `@assistant-ui/react`, which the build agent's
chat panel is built on. Its own widget-level Radix sits in primitives this repo does not
import (`assistantModal`, `actionBarMore`, `threadListItemMore`, `dropdownMenuRenderPrimitives`).
What we write stays Base UI: the panel composes assistant-ui's headless primitives with
`components/ui/button` and the rest of `components/ui`, which is also what the registry's
own Base UI flavour at `r.assistant-ui.com/base/*` does.

## Pitfalls that have bitten

**`vi.mock` is hoisted, and shares the worker's module graph.** vitest lifts every
`vi.mock` call above the imports, so a factory reading a variable declared later in
the file hits the temporal dead zone. Put that variable in `vi.hoisted`, which vitest
lifts higher still. The suite runs with `isolate: false`, so a file shares its
worker's evaluated graph with the files after it. Vitest 5 hands the next file the
real copy of a mocked module, but any module first evaluated while the mock was
active keeps the mocked import for every later file in that worker. Prefer:

- catalog-as-argument on pure helpers, and `ExtensionCatalogProvider` /
  `useExtensionCatalog()` for React (fixtures wrap the provider; only
  `extensions.test.ts` stubs `fetch` to exercise hydrate)
- required DI ports at construction (`fanOutDelivery`'s `ports`,
  `runBody`'s `actions`, `createInngestEventForwarder`'s `events`)
- fetch stubs that read `globalThis` per call (see `RPCLink`'s `fetch`)

Do not add production put/dial seams written only for tests. For a stub only one
case wants, `vi.doMock` stays where it is written and takes effect on the next
dynamic import. Import `vi` from `vitest`: `@effect/vitest` re-exports the name, but
the copy reaching a test that way cannot find the module registry, and every `vi.mock`
in the file then throws at collection.

**A `Context.Reference` caches its default value forever.** The first read of a reference
with no explicit provider computes its `defaultValue` and stores it on the reference object
itself, for the life of the process, so a reference defaulting to a global keeps the first
value it saw. `FetchHttpClient.Fetch` is one, but Effect's fetch client skips its default and
reads `globalThis.fetch` per request, which is what lets a suite stub fetch per case through
`ExternalTransport` (`packages/core/src/backend/extensions/steps/external-transport.ts`).
`external-transport.test.ts` fails if that stops being true. Code of ours that reads such a
reference with `yield*` gets the cached value.

**A pass replays the run against its step memo.** The database executor memoizes each durable
step's value as JSON and runs the body again from the top on every pass, answering a step
that already ran from the memo. Workflow Graph wraps no integration handler body (ADR-0009):
work with a side effect goes in the handler's own `step.run`, and a `StepFailure` travels back
as a value so a refused call fails the node once rather than four times. A `defineAction`
handler runs inside its node's `node:<id>:handler` step instead, with its `step.run` calls
nested under `node:<id>:step:<name>` (the ADR's 2026-11-11 amendment). Each step counts its own
failures against `STEP_RETRY_LIMIT` (`services/executions/repo/release-policy.ts`).
`JsonSafe` (`packages/shared/src/types/json.ts`) is the compiler holding `step.run` to JSON:
a `Date`, `Map` or `Set` in the answer is refused at the field that holds it.

**A park is a value, and a pass ends where it parks.** A Wait's `waitForEvent` answers
`parked` while its wait row holds no wake, the branch halts, and the pass ends with its parks
open; one run per Execution holds every branch. A Layer on the app's `ManagedRuntime`
outlives every pass, so it must never hold the per-pass action surface or credentials. Every
write a pass makes is fenced on its lease (`writeFenced` in `services/executions/repo/schedule.ts`),
and a pass that lost its lease stops at its next write. A forked fiber could outlive its
pass, so the engine uses no `Effect.fork`.

**A producer resolves a park and re-queues the run in one transaction.** The Event or manual
resume claim (`claimWaitingStateById`, `claimWaitingStateByToken`), the Cancel claim
(`requestCancelForEntity`) and the Migration repin (`repinVersion`) each write their wake
onto the wait rows and move a sleeping schedule row to `queued`, locking the schedule row
before anything else. The Exit claim (the fenced `requestExit`) is written by a pass that
holds the run's lease, so it resolves the run's parks and leaves the schedule row to that
pass's release, which re-queues the run. A start writes the new
run's schedule row and its "run started" entry in the transaction that inserts the
Execution (`startForEntity`), so no open run is ever unscheduled. `ExecutionDriver`
(`services/executions/driver.ts`) is what a service calls, and after the write it announces
to each `RunWakeSink` the app handed it: the in-process wake, and the backend's broadcast to
other processes when it has one. A pass's release (`releasePass`) takes the same lock and re-queues a run whose park
holds a wake no pass consumed. The TLA+ models in `.claude/skills/verify-durable-executor`
check every order of these writes; run its `check.sh` after changing one. `driveWithReplay`
(`engine/testing/replay-runtime.ts`) is how a test sees a run pass by pass: it wakes the run
on a virtual clock when any one of its parks resolves.

**happy-dom belongs to the client project alone.** The root `vitest.config.ts` declares
three projects: `client` covers `packages/client`, runs in happy-dom, and is the only one
loading `test-setup.ts`; `node` takes every other `packages/*/src` test, the eval
package's support tests included, and runs it with `scripts/**/*.test.ts` in bare Node.
That boundary is load-bearing. happy-dom ships its own `TransformStream` whose `writable` is a boolean, and Inngest's
execution engine, which the forwarder tests in `backend/lib/inngest/` run through
`@inngest/test`, builds a `TransformStream` on every run, so a backend test inheriting
happy-dom's globals would throw `getWriter is not a function` the moment it touched a
function. The node project's include is the whole of `packages/*/src` with the client
carved out, rather than a list of package names, because a test file outside every
project's globs is skipped without a word. A test file outside `packages/` and `scripts/`
still runs nowhere.

**The Vite and Vitest configs do not extend each other.**
`packages/client/vite.config.ts` is the SPA's dev server and build; the root
`vitest.config.ts` is the main suite; `packages/evals/vitest.evals.config.ts` runs the
model-backed `*.eval.ts` files alone, on the same Vitest from the catalog.
Vitest resolves `vitest.config` first and stops at the first file it finds, so each runner
declares what its tests need. The `@wfgraph/plugins` source aliases are shared among them as
`workspaceSourceAliases` (`scripts/plugins/workspace-source-aliases.ts`); without them a test
importing a `@wfgraph/plugins` entry would resolve through the package's `exports` to a stale
`dist`.

**The repo has no server of its own.** The one server is `examples/app.ts` (ADR-0006), and
the bar for a line in it is whether an adopter would write it. `pnpm run dev` is two
processes: the app on 4017, which runs workflows and delivers Events in its own worker loop,
and Vite's dev server in `packages/client`.
Vite serves the editor on its own port and proxies `/api`, and its history fallback answers
a page view, so nothing outside Workflow Graph applies the SPA-path rule. `client` goes unset in
development, because the option takes a built bundle. `pnpm run start` is one process, with
the built bundle handed to `createWfGraphApp`. It passes tsx `examples/tsconfig.start.json`,
which clears the root `paths`, so every `@wfgraph/*` import loads the package's `dist` the
way an adopter's install does.

**The published package is not the dev tree.** `packages/core` publishes `dist`,
`drizzle`, and `skills`, with `@wfgraph/shared` inlined into the build so it never appears as a dependency,
and `backend/lib/effect/test-layers.ts` and `backend/lib/effect/span-test-support.ts`
reachable from no entry. `inngest` is an optional peer dependency, so in production code
only `backend/lib/inngest/`, which the `@wfgraph/core/inngest` entry alone reaches, may
import it. A host without the SDK must load every other
entry, which `pnpm run package:smoke` checks by importing each of them from the packed
tarball installed without `inngest`. The model provider packages and the MCP server SDK
are dependencies that only their own entries reach, as the pitfall on a dynamic `import()`
of bundled code describes. Verify a packaging change with `pnpm pack` and read
the extracted manifest. `docs/embedding.md` ("Package exports") is the one home of the
core entry points.

**A dynamic `import()` of bundled code slows a Worker's startup.** Wrangler bundles a Worker
into one file with esbuild, and esbuild wraps the target of an `import()` it bundles, along
with every module that target imports statically, in a lazy initializer. The wrapping
reaches the `effect` modules that target shares with the rest of the bundle, so the Worker
grows and starts slower, and esbuild cannot tree-shake what the target pulled in.
Nothing reachable from `@wfgraph/core/worker` or from an integration entry of
`@wfgraph/plugins` uses `import()`: import a module statically, and give an optional
dependency an entry of its own, the way `@wfgraph/core/inngest` holds the Inngest SDK.
`scripts/plugins/worker-bundle.test.ts` bundles each of those entries with wrangler's
settings, fails on an `import()` of bundled code, and holds each integration to its row of
`ADDED_KIB_CEILING`. An optional piece of core with a large dependency gets an entry the
same way: each model provider module under `backend/agent/providers/` is reached only by
its provider entry (`@wfgraph/core/openai`, `/anthropic`, `/openrouter` or
`/openai-compatible`), and `backend/agent/mcp-http.ts` and `backend/agent/mcp-server.ts`,
which import `@modelcontextprotocol/server`, only by `@wfgraph/core/mcp`. `quickjs-wasi`,
the interpreter the built-in agent runs its scripts on, is reached only by those four
provider entries. Each of those subpaths has a `workerd` target in core's "exports" map,
the build wrangler resolves for a Worker. That build comes from
`packages/core/src/openai.workerd.ts` and its three siblings and imports
`quickjs-wasi/quickjs.wasm` statically through `backend/agent/quickjs-executor-workerd.ts`,
and the same test holds each one to its row of `PROVIDER_ADDED_KIB_CEILING`. The `agent`
and `mcp` options carry what those entries' functions return, so the option contracts in
`backend/agent/config.ts` and `backend/agent/mcp-option.ts` import neither. The same test's
`ENTRY_ONLY_PACKAGES` names each such package with the entries that may bundle it, and fails
when a module of one reaches the bundle of any other entry in core's "exports" map. It names
`@cloudflare/codemode`, which core's tests alone import, with no entry at all.

## Code cleanliness

- Remove unused imports, variables, and functions. knip reports them.
- es-toolkit is the standard library for shaping plain data. Import it by subpath, never
  bare and never from `es-toolkit/compat` (the plugin's `es-toolkit-subpath` rule enforces
  this): `es-toolkit/array`, `/object`, `/predicate`, `/string`, `/function`, `/promise`,
  `/math`, `/fp`. Exemplar: `packages/client/src/lib/workflow-run-labels.ts`.
- `pipe` from `es-toolkit/fp` at three or more array steps, or whenever a call reads
  inside-out; two steps stay direct calls, and `flow` is for a step reused in more than one
  pipe. A non-curried helper inside a pipe is written as an arrow.
- `pipe` and `flow` are never imported from `effect`; the plugin's `no-effect-pipe-import`
  rule enforces this. An Effect is composed with `Effect.gen` and the `.pipe(...)` method,
  so the two bare names always mean es-toolkit.
- An es-toolkit pipeline takes plain data only: arrays and records. An `Effect`, `Stream`,
  `Option` or `Schema` value never passes through es-toolkit's `pipe`, and Effect's own
  operators stay namespaced (`Effect.map`, `Option.map`), so a file using both reads
  unambiguously.
- `exactOptionalPropertyTypes` is on in `tsconfig.json`, so a target declared `k?: T`
  refuses a `k` holding `undefined` (ADR-0017). An internal type writes
  `k?: T | undefined`, and so does every type an adopter passes a value into.
  Dropping keys: `omitUndefined`
  (`packages/shared/src/utils/omit-undefined.ts`) when the key
  must be absent and the required keys must stay required; `omitBy(..., isNil)` when `null`
  must go too, which is what an outbound HTTP payload needs. A conditional spread
  `...(x === undefined ? {} : { k: x })` is not written here.
- `groupBy`, `keyBy`, `countBy` and `partition` over pushing into a `Map` or into parallel
  arrays. Two exceptions stay a `Map`. The first is state a traversal mutates while it
  runs, such as in-degree counts and adjacency in a topological pass. The second is a
  grouping keyed by text a person or the build agent chose: a node id, parent id, label,
  or field key. es-toolkit's `groupBy`, `countBy` and `keyBy` write `result[key]`, which
  loses a key named `__proto__` and answers a prototype member for `constructor`. That
  grouping uses `Map.groupBy` or a `Map`. A developer-declared key, such as an enum member
  or an integration type from the catalog, uses the es-toolkit helpers.
  `packages/shared/src/graph/node-group.ts`,
  `packages/client/src/lib/workflow-issues-store.ts` and
  `packages/core/src/backend/services/workflows/validation/workflow-template-validation.ts`
  hold this shape.
- `sortBy` and `orderBy` for numeric and identifier keys; `compareText`
  (`packages/shared/src/types/string.ts`) for text a person reads.
- `compact` and `isNotNil` over `filter(Boolean)` and `filter((x) => x !== undefined)`.
  Write `compact(rules.map(...))` where a rule returns `undefined` for the cases it does
  not report.
- `isBlank` (`packages/shared/src/types/string.ts`) over `.trim().length === 0`.
- No `let changed` flag beside a `map`: reach for `mapOrSame` or `mapValuesOrSame`
  (`packages/shared/src/utils/map-or-same.ts`), so a caller can compare references.
- The first object parameter is `input`, a trailing optional object is `options`, and a
  context is `context`. `ctx`, `args`, `params` and `opts` are not parameter names here.
  A rest parameter stays `...args`.
- A hook or factory returning more than five fields declares its return type. Exemplar:
  `packages/core/src/backend/services/executions/repo/audit.ts`.
- A loop that pushes into two or more arrays is `partition` or `groupBy`; a loop that pushes
  into one is `map`, `flatMap` or `compact(map)`. A `for` loop stays for early exit and for
  traversal state.
- If a call needs an unsafe cast, write a small typed helper instead.
- `scripts/lint/conventions-plugin.ts` holds ten rules that check the rest of this section.
  Each rule names the helper to write instead of the shape it reports, and
  `.oxlintrc.json` turns a rule on in the commit that clears its last violation.
- Jotai by intent: `useAtom` read/write, `useAtomValue` read, `useSetAtom` write. Jotai
  holds UI state only; anything the server owns lives in the query cache.
- Server-side barrel files are allowed.
- Route handlers stay light; domain logic belongs in
  `packages/core/src/backend/services/<domain>`.
- Directory traversal represents the stack: group by domain aggregate, and let one
  directory level answer one question.

## Persistence and database

`createWfGraphApp` takes an opaque `persistence` backend. The application
runtime sees only the four aggregate repository services; backend-specific
connection, schema, migration, query, and concurrency code stays under
`backend/persistence/`. `@wfgraph/core/postgres` is the long-lived Node
PostgreSQL backend and `@wfgraph/core/sqlite` is native Node SQLite.
`@wfgraph/core/worker` holds the Hyperdrive backend and `wfWorker`. A Worker has
no long-lived process for the worker loop, so a Cron Trigger and an optional
Queue invoke its ticks, and the tick's budget, claim window, lease and heartbeat
are constants in `backend/worker.ts` sized to Cloudflare's 15-minute invocation
wall time; the `Timing` model of `.claude/skills/verify-durable-executor` holds
their ratios. A new backend implements the
repository contracts rather than adding a database handle to `WfGraphServices`,
and states what it offers the worker loops as `WfGraphRunCapabilities`.

Schema is `packages/core/src/backend/lib/db/schema.ts`, on PostgreSQL 15 or newer.
Generate migrations with `pnpm run db:generate` and apply them with `pnpm run db:migrate`.
Do not hand-write migration SQL in `packages/core/drizzle/`.
Those two scripts want a PostgreSQL on port `55437`, which `docker compose up -d` gives
from `docker-compose.yml`; the example app runs on SQLite and needs neither.
The schema file itself must not import through `#src/`: drizzle-kit's loader resolves
the package `imports` map to `.js` paths and cannot find the TypeScript sources, so
anything the schema needs from Workflow Graph lands in `@wfgraph/shared` (as the audit
event type literals do).

The tables are declared unqualified and the connection's `search_path` decides which
Postgres schema they live in, which is a runtime option. That arrangement, what it refuses,
and the four tests guarding it are ADR-0005's amendment. The journal is append-only:
`assertJournalHashesAreOurs` holds every hash to one this build ships, because a
rebaselined migration set either fails drizzle's journal-name upgrade or re-runs
`CREATE TABLE` on every database that ran the old one.

SQLite owns its separate normalized schema and migrates it on open. Its write
transaction is `BEGIN IMMEDIATE`; do not split a repository decision into
separate read and write transactions. The Hyperdrive backend requires
query caching disabled and verifies that the origin role's default
`search_path` resolves to the configured schema. PostgreSQL migrations for a
Worker deployment run out of band through `@wfgraph/core/migrate`.

**The event inbox is a SQL contract.** A host that shares the database inserts into
`workflow_event_inbox` inside its own transaction, with the statement documented at
`workflowEventInbox` in `packages/core/src/backend/lib/db/schema.ts`. Its columns, their
defaults and its idempotency index are therefore public on both backends, and a change to
any of them is a breaking change for adopters.

## API client

Reads and writes both go through `orpcQuery` from `#src/lib/rpc-query`: a read is
`queryOptions`, a write is `useMutation(orpcQuery.<ns>.<proc>.mutationOptions())`.
`#src/lib/rpc-client` exports the raw `rpc` client, `ApiError`, the response codec
`toSavedWorkflow`, and `workflowApi`, which exists only for the autosave queue in
`workflow-save-store.ts`, because that runs outside React.

**Three procedures stream.** `agent.chat` streams agent parts,
`workflow.subscribeDraft` streams persisted draft revisions, and
`workflow.subscribeList` streams complete workflow-summary snapshots. The draft stream
uses each revision as its SSE event ID, and `RetryLinkPlugin` reconnects from the last
received ID. Both polled streams come from `WorkflowStreams`
(`services/workflows/workflow-streams.ts`), a Layer on the app's runtime that runs one
poller per process for the list and one per workflow id, started by the first subscriber and
stopped after the last leaves. The list stream suppresses unchanged snapshots and hands a new
subscriber the current list immediately. Its application-level browser subscriber
updates the `workflow.getAll` query cache and disconnects while the page is hidden. All three
handlers return an oRPC `AsyncIteratorClass`. The application owns the request's
`ManagedRuntime`, and its fiber supervision owns the producer. The request `AbortSignal`
and iterator cancellation interrupt the producer. The browser receives an async iterable
through `RPCLink`. Construction failures map to oRPC errors. Agent failures after streaming
starts travel as `error` parts. `rpcStreamHandler` in `backend/rpc/router.ts` is the seam
beside `rpcEffectHandler`.

A query key is derived from the contract path, so it cannot drift from
`packages/shared/src/rpc/contracts.ts`. Pass a `select` as a module-level function: TanStack
memoises it by identity, and an inline arrow re-runs the transform on every render. Read a
cache entry with `queryClient.query`, which honours the entry's own staleness. The same call
at `staleTime: "static"` returns whatever is cached without consulting staleness, so a read
that must reflect a write you just made is correct only while something happens to be
observing that entry. `fetchQuery`, `prefetchQuery` and `ensureQueryData` are deprecated in
TanStack Query 5.102 and are not written here.

**All six `@orpc/*` packages move together, at one exact 2.x beta**, which is why the
catalog holds all six. They cross-reference each other as exact-version dependencies with no
peer ranges, so a mismatched pair installs fine and each brings its own nested copy. The
failure is silent and lands at runtime, because two copies mean two `ORPCError` constructors
and the client's `instanceof` check quietly stops matching.

**A write says what it invalidates; the call site does not.** The `refresh*` helpers in
`packages/client/src/lib/rpc-query.ts` are the only place a cache key is named for
invalidation, and a mutation calls one from its `onSuccess`. **Never invalidate an area
key** like `orpcQuery.workflow.key()`: the area
covers the Runs view's three procedures, which poll every two seconds, so one write becomes
a burst of refetches.

**A write can also patch instead of invalidate, in the one place that names the entry.**
`cacheWorkflowPublication` (`packages/client/src/lib/rpc-query.ts`) writes the publish
badge's fields straight into the open workflow's `getById` entry with `setQueryData`, for a
mutation whose own response already carries the fresher value: invalidating would only
refetch what the mutation just returned. This is the one place that patches a cache entry
directly; every other write invalidates through the helpers above.

**A mutation that shows its own failure says so.** `mutationMeta.errorShownByCaller`
suppresses the `MutationCache` toast for a call site rendering the error itself: `true`
suppresses every failure, and a predicate `(error) => boolean` suppresses the ones it
claims, which is what the publish mutation uses to answer its two coded conflicts and leave
the rest to the cache. Claim only what the call site really answers, because a per-mutate
`onError` is skipped once its component has unmounted while the cache handler still runs.
`errorMessage` replaces the server's wording; neither falls back to `error.message`.
`mutationErrorToast` in `query-client.ts` is that decision as a pure function.

## Effects

`packages/client/src/hooks/effects.ts` is the only file in the client that may import
`useEffect` or `useLayoutEffect`; `no-restricted-imports` enforces it. Reach for one of its
named hooks, and if none fits, the work is very likely not an effect: fetching belongs in a
query, a derived value belongs in render, and telling a parent something belongs in the
handler that caused it. The nine `no-effect/*` rules name the cases React can do without one.

## Documentation

No emojis. Do not create new markdown docs unless asked.

**One fact, one home.** Before writing a sentence, find whose it is:

- **CONTEXT.md** owns domain vocabulary, one paragraph per term.
- **An ADR** owns why a design was chosen: once, in past tense, never updated. A decision
  that changes gets a dated amendment, not a rewrite.
- **README.md** owns the short entrypoint: what Workflow Graph is, how to run it locally, a
  minimal embed, and the Intent CLI (`intent install` / `list` / `load`). Detail lives
  under `docs/`: `docs/embedding.md` (mount, database, options, package exports),
  `docs/events.md` (`defineEvent`), `docs/integrations.md` (`defineIntegration`,
  including OAuth adapters). `docs/internal/` is working notes for this repository
  and is not adopter documentation.
- **AGENTS.md** owns what an agent must know that no other file says.
- **A module header** owns the contract a caller cannot read off the signature (units,
  nullability, call order, failure modes). At most five lines, and it never repeats a
  sentence from AGENTS.md.
- **`packages/client/PRODUCT.md` and `DESIGN.md`** own the editor's product and design
  vocabulary.

When you change how something works, update the one line that describes it. Every path and
every backticked identifier in this file must exist in the tree; a sentence naming
machinery that greps to nothing costs a future session an hour.

## Agent skills

Published Agent Skills for adopters live under `packages/core/skills` and
`packages/plugins/skills` and ship in those npm tarballs. They are load routing,
invariants, and common mistakes. Copy-paste forms live in the host manuals
(`README.md`, `docs/embedding.md`, `docs/events.md`, `docs/integrations.md`).
Do not paste those examples into a skill.

Edit `SKILL.md` when the published contract a skill teaches changes.
`pnpm run skills:validate` is a required check.

`metadata.library_version` is the published package version the skill targets
(the five packages share one number). Move it with
`pnpm exec intent validate --set-version <version>` when that version bumps;
do not hand-edit one file.

`_artifacts/` holds Intent's planning record for every published skill:
`domain_map.yaml` (domains, developer tasks, failure modes), `skill_spec.md`
(coverage and maintainer decisions) and `skill_tree.yaml` (skill paths and
sources). It is committed, and `intent maintainer check` fails when a record is
missing or ignored. `.github/workflows/check-skills.yml` runs that check on
every pull request. `pnpm run skills:stale` reports skills whose
`library_version` trails their package's version and workspace packages that no
skill covers, and it is not a required check.

Configuration the engineering skills in this repository read before they act.
Editing these changes their behaviour; nothing in them is enforced by lint or tests.

- `docs/agents/issue-tracker.md` — issues are GitHub issues on `alandotcom/wfgraph`, via `gh`.
- `docs/agents/triage-labels.md` — the five triage roles, each label equal to its name.
- `docs/agents/domain.md` — single-context: one `CONTEXT.md` and `docs/adr/` at the root.

## Cursor Cloud specific instructions

### Runtime services

`pnpm run dev` starts the two processes (example app `:4017`, which runs workflows and delivers Events in its own worker loop, and Vite client `:5173`). The example stores its data in SQLite at gitignored `examples/wfgraph.sqlite`, which it creates and migrates on open, so there is no service to start and no migration to apply. The update script only refreshes deps (`pnpm install`); it never runs `pnpm run dev`, so each session must start the services.

The app refuses to start without `INTEGRATION_ENCRYPTION_KEY` (64-char hex). Put it in gitignored `.env.local` at the repo root.

### Cloud VM gotchas

- The live PostgreSQL suite wants `docker compose up -d` and `WFGRAPH_TEST_DATABASE_URL`; without them `pnpm run test:postgres` skips every case.
- **Node 24 or newer is required** (`engines` is `>=24`). `.node-version` selects Node 24 as the repository default, but newer supported versions do not require a version switch.
- For driving a real workflow run on the local stack (not vitest), use `.claude/skills/live-run/SKILL.md`.
