# wfgraph skill spec

Workflow Graph is a self-hosted workflow engine and visual editor that a host
application embeds. It is published as three npm packages that share one version:
`@wfgraph/core` (the engine, the authoring vocabulary and `createWfGraphApp`),
`@wfgraph/client` (the built editor) and `@wfgraph/plugins` (six built-in
integrations). The published skills ship inside the `@wfgraph/core` and
`@wfgraph/plugins` tarballs and target version 4.1.1.

## Maintainer decisions

1. **Audience.** The published skills are for adopters: developers who install
   `@wfgraph/core`, `@wfgraph/client` and `@wfgraph/plugins` in their own
   application. Guidance for contributors to this monorepo stays in `AGENTS.md`
   and `.claude/skills/`, which Intent does not manage.
2. **`@wfgraph/client` has no skill.** An adopter's only task with that package is
   passing its `clientBundle` export to `createWfGraphApp` as `client`, and the
   wfgraph-core skill covers that task. `domain_map.yaml` records the exclusion
   under `coverage.ignored_packages`, the form the `intent stale` documentation
   (tanstack.com/intent, "intent stale", Coverage) gives for an intentionally
   uncovered public workspace package.
3. **Domains.** `embedding` owns wfgraph-core and the three planned sub-skills
   (auth, observability, cloudflare-worker). `host-extensions` owns events and
   host-actions. `integrations` owns integrations and wfgraph-plugins. These
   replace the `uncategorized` and `wfgraph-core` domains that
   `intent maintainer setup` assigned.
4. **Three planned sub-skills of wfgraph-core** are approved for the next commit:
   - `auth` (`packages/core/skills/wfgraph-core/auth/SKILL.md`): the host access
     policy with `defineWfGraphAuth`, `WfGraphRoles`, `WfGraphAccess` and
     `trustWfGraphUpstream`. Source: `docs/embedding.md` "Authentication and
     authorization".
   - `observability` (`packages/core/skills/wfgraph-core/observability/SKILL.md`):
     logging with `configureWfGraphLogging`, the `logger` option and the LogTape
     category `wfgraph`, and tracing with an OpenTelemetry provider, Sentry and
     the stable span names. Source: `docs/embedding.md` "Logging" and "Tracing".
   - `cloudflare-worker`
     (`packages/core/skills/wfgraph-core/cloudflare-worker/SKILL.md`): deploying
     with `wfWorker`, the Cron Trigger, the wake Queue, Hyperdrive with query
     caching off, out-of-band migrations and the platform limits. Source:
     `docs/embedding.md` "Cloudflare Workers and Hyperdrive" and "PostgreSQL
     migrations". The Worker bullets and the two Worker failure modes in
     wfgraph-core move to this skill.
5. **Executable task checks** for skills will live in the private package
   `packages/evals`, in a new `src/skills/` directory, and run in the root
   Vitest `node` project. This record's first batch writes no checks because it
   changes no recommended behavior.
6. **Skills point to the host manuals for copy-paste forms.** `AGENTS.md` places
   copy-paste examples in `README.md`, `docs/embedding.md`, `docs/events.md` and
   `docs/integrations.md`, and forbids pasting them into a skill. A skill holds
   load routing, invariants and common mistakes, and names the manual section
   that holds the example. This rule overrides Intent's skill-format guidance
   that a Setup section carries a complete example with imports. The short
   wrong and correct forms in each skill's Common Mistakes section remain,
   because they show a mistake rather than a setup.
7. **Skill reviews ignore changesets.** `skill_tree.yaml` lists `.changeset/**`
   under `review.ignore`. A changeset is the release note for a change and holds
   no guidance a skill teaches, so `intent maintainer review` no longer reports
   one as an unmapped change that needs its own `out-of-scope` outcome. The
   change the changeset describes is still reviewed through the source paths
   the skills list.
8. **Two more sub-skills of wfgraph-core: `mcp` and `build-agent`.** The batch
   that followed the 126-commit integration branch added both
   (`packages/core/skills/wfgraph-core/mcp/SKILL.md` and
   `packages/core/skills/wfgraph-core/build-agent/SKILL.md`). Connecting an MCP
   client to a deployed host and turning on the editor's chat agent each
   became a task a developer looks for on its own: the MCP endpoint gained
   `mcp.authorization`, 2025-era protocol revisions, publish and restore tools
   and per-tool grants, and the agent gained four providers, a host runner,
   `streamAgentTurn` and a turn limit. wfgraph-core keeps one routing line for
   each option. Its MCP bullets, its Group-preservation bullet for MCP writes
   and its "Repeat a stale MCP write" failure mode moved to `mcp`, the way the
   Worker guidance moved to cloudflare-worker in batch 4. This resolves the
   open question about adopter guidance for the build agent.
9. **One entry per built-in integration, decided 2026-11-25.** `@wfgraph/plugins`
   has an entry per integration (`@wfgraph/plugins/clerk`, `/linear`,
   `/posthog`, `/resend`, `/slack`, `/twilio`) beside `@wfgraph/plugins/ui`, and
   no root entry. Every integration is a function: `clerk()`, `linear()`,
   `posthog()`, `resend()` and `twilio()` return one definition built at module
   load, and `slack(options?)` builds one per call. `builtInIntegrations` is
   removed. The reason is Worker startup time: a Cloudflare Worker that imported
   the root entry loaded all six integrations whichever it listed, and
   Cloudflare limits Worker startup to 1 second of CPU. wfgraph-plugins teaches
   the entries and the call form, and has a failure mode for importing the
   package root or passing an uncalled function.
10. **Model providers live in their own entries, decided 2026-11-25.**
    `@wfgraph/core` has an entry per model provider
    (`@wfgraph/core/openai`, `/anthropic`, `/openrouter` and
    `/openai-compatible`), each exporting one function (`wfOpenAi`,
    `wfAnthropic`, `wfOpenRouter`, `wfOpenAiCompatible`) and its options
    type. The `agent` option of `createWfGraphApp` and of a `wfWorker` request
    takes what one of those functions returns, or `{ runner,
    maxConcurrentTurns? }`. The plain-data form with a `provider` key is
    removed, with no compatibility path. The reason is Worker startup time:
    every entry that reached the app loaded all four Effect provider packages,
    and a host uses at most one. build-agent teaches the entries and has a
    failure mode for the plain-object form.
11. **The MCP server lives in its own entry, decided 2026-11-25.**
    `@wfgraph/core/mcp` exports `wfMcp` with its `WfGraphMcpOptions` and
    `WfGraphMcpAuthorization` types, and it is the one entry that loads
    `@modelcontextprotocol/server`. The `mcp` option of `createWfGraphApp`
    and `wfWorker` takes what `wfMcp` returns: `wfMcp()` admits localhost
    alone, and `wfMcp(options)` takes the hostnames and `authorization` the
    object form took. `mcp: true` and the plain-object form are removed, with
    no compatibility path, and from JavaScript either one throws at startup
    naming `wfMcp`. The reason is Worker startup time: every entry that
    reached the app loaded the MCP server package and its `zod` dependency,
    with or without an endpoint. mcp teaches the entry and has a failure mode
    for the removed forms.

## Domains

| Domain          | Description                                                                                                                                                                  | Skills                                                                 |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| embedding       | Mounting Workflow Graph in a host and operating it: the app call, editor bundle, access policy, persistence, worker loop, Worker, logs, the MCP endpoint and the build agent | wfgraph-core, auth, observability, cloudflare-worker, mcp, build-agent |
| host-extensions | What a host contributes from its own code: Events, Entities and their intake, and host actions                                                                               | events, host-actions                                                   |
| integrations    | Writing a vendor integration against `@wfgraph/core/plugin`, and turning on the six built-ins                                                                                | integrations, wfgraph-plugins                                          |

## Skill Inventory

| Skill             | Type      | Domain          | Status      | What it covers                                                                                                                                                                                          | Failure modes |
| ----------------- | --------- | --------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- |
| wfgraph-core      | core      | embedding       | implemented | `createWfGraphApp`, `createRequestListener`, `clientBundle`, `basePath`, `publicUrl`, the `auth` option, `health`, persistence, migrations, the worker loop, shared runner options                      | 9             |
| events            | sub-skill | host-extensions | implemented | `defineEvent`, `defineEntity`, `correlationPath`, umbrella sources, intake through a typed `events.send`, HTTP, `events.inboxInsert` and Inngest, delivery settlement                                   | 7             |
| host-actions      | sub-skill | host-extensions | implemented | `defineAction`, config forms, `options` callbacks, the once-per-node handler, `step.run`, idempotency keys, `runMode`, `readCredentials`, `sideEffect`, `runHostAction`                                 | 6             |
| integrations      | sub-skill | integrations    | implemented | `defineIntegration`, `callExternal`, step names and keys, `runMode`, `url` credentials, webhooks, `IntegrationOAuth` with `revoke`, `runAction`, `checkIntegration`, evolving and retiring actions      | 8             |
| wfgraph-plugins   | core      | integrations    | implemented | one entry per integration, `slack(options?)` and the five functions without options, OAuth host requirements, `oauthRevocation`, per-step test settings, Resend webhook Events                          | 5             |
| auth              | sub-skill | embedding       | implemented | the `auth` function and `{ authenticate }`, `defineWfGraphAuth`, `WfGraphRoles`, `WfGraphAccess`, `trustWfGraphUpstream`, the 401, 403, 413 and 500 answers, the editor's grant snapshot                | 5             |
| observability     | sub-skill | embedding       | implemented | `configureWfGraphLogging`, `logger`, LogTape, OpenTelemetry, Sentry, span names, record groups                                                                                                          | 4             |
| cloudflare-worker | sub-skill | embedding       | implemented | `wfWorker`, `wfHyperdrive`, Cron Trigger, wake Queue, Hyperdrive caching and `search_path`, platform limits, tick records                                                                               | 5             |
| mcp               | sub-skill | embedding       | implemented | `wfMcp` from `@wfgraph/core/mcp` as the `mcp` option, Host and Origin allowlists, bearer tokens in `auth`, the `authorization` option, protocol revisions, per-tool grants, the draft-revision protocol | 8             |
| build-agent       | sub-skill | embedding       | implemented | the four provider entries and their functions' options, the default model, `agent.runner`, `streamAgentTurn`, `maxConcurrentTurns`, the per-tool grants a turn checks                                   | 5             |

## Failure Mode Inventory

Each failure mode comes from the Common Mistakes section of the skill that owns it.

### wfgraph-core (9 failure modes)

| #   | Mistake                                     | Priority | Source                                              | Cross-skill? |
| --- | ------------------------------------------- | -------- | --------------------------------------------------- | ------------ |
| 1   | Missing authorization boundary              | CRITICAL | docs/embedding.md (createWfGraphApp options)        | auth         |
| 2   | Pass an inngest option to createWfGraphApp  | HIGH     | docs/events.md (Sending through Inngest)            | events       |
| 3   | Body parser in front of the listener        | HIGH     | docs/embedding.md (Mounting on Node)                | none         |
| 4   | Mount path disagrees with basePath          | HIGH     | docs/embedding.md (Mounting on Node)                | none         |
| 5   | Mix url and discrete postgres fields        | HIGH     | docs/embedding.md (Persistence)                     | none         |
| 6   | Apply the shipped migration SQL with psql   | HIGH     | docs/embedding.md (PostgreSQL migrations)           | none         |
| 7   | No process runs the worker loop             | CRITICAL | docs/embedding.md (Workflow runs)                   | none         |
| 8   | Upgrade with legacy Group config keys       | HIGH     | docs/embedding.md (Groups)                          | none         |
| 9   | Separate options for the app and the runner | HIGH     | docs/embedding.md (Run the loop in its own process) | none         |

"Repeat a stale MCP write" moved to mcp under decision 8.

### auth (5 failure modes)

| #   | Mistake                                           | Priority | Source                                               | Cross-skill?                       |
| --- | ------------------------------------------------- | -------- | ---------------------------------------------------- | ---------------------------------- |
| 1   | A policy that grants everything                   | CRITICAL | docs/embedding.md (Authentication and authorization) | wfgraph-core                       |
| 2   | Throwing for a missing session                    | HIGH     | docs/embedding.md (Authentication and authorization) | none                               |
| 3   | A grant-store query inside allows                 | HIGH     | docs/embedding.md (Authentication and authorization) | none                               |
| 4   | Header-only authentication                        | MEDIUM   | docs/embedding.md (Built-in integrations)            | wfgraph-plugins, wfgraph-core, mcp |
| 5   | The host's own page writes from another subdomain | MEDIUM   | docs/embedding.md (Authentication and authorization) | none                               |

### cloudflare-worker (5 failure modes)

| #   | Mistake                                | Priority | Source                                              | Cross-skill? |
| --- | -------------------------------------- | -------- | --------------------------------------------------- | ------------ |
| 1   | A Worker with no Cron Trigger          | CRITICAL | docs/embedding.md (Wake runs through a Queue)       | none         |
| 2   | Hyperdrive with query caching          | HIGH     | docs/embedding.md (Hyperdrive)                      | none         |
| 3   | An origin role without the search_path | HIGH     | docs/embedding.md (Hyperdrive)                      | none         |
| 4   | A runner beside the Worker             | HIGH     | docs/embedding.md (Run the loop in its own process) | wfgraph-core |
| 5   | The Queue's default batch timeout      | MEDIUM   | docs/embedding.md (Wake runs through a Queue)       | none         |

### observability (5 failure modes)

| #   | Mistake                                             | Priority | Source                      | Cross-skill? |
| --- | --------------------------------------------------- | -------- | --------------------------- | ------------ |
| 1   | A LogTape configuration with no wfgraph sink        | HIGH     | docs/embedding.md (Logging) | none         |
| 2   | A second LogTape configuration                      | HIGH     | docs/embedding.md (Logging) | none         |
| 3   | A tracer provider that is never registered          | HIGH     | docs/embedding.md (Tracing) | none         |
| 4   | A provider registered through OpenTelemetry API 1.9 | HIGH     | docs/embedding.md (Tracing) | none         |
| 5   | One trace per run                                   | MEDIUM   | docs/embedding.md (Tracing) | none         |

### events (7 failure modes)

| #   | Mistake                                                | Priority | Source                                | Cross-skill? |
| --- | ------------------------------------------------------ | -------- | ------------------------------------- | ------------ |
| 1   | Persist or expose full resolved Entity State           | CRITICAL | docs/events.md (Current Entity State) | none         |
| 2   | Register Entity definitions separately                 | HIGH     | docs/events.md (Current Entity State) | none         |
| 3   | One Event with a subtype field for two lifecycle roles | HIGH     | docs/events.md                        | none         |
| 4   | Transform the payload at intake                        | HIGH     | docs/events.md (The intake gate)      | none         |
| 5   | A when filter standing in for one workflow's rule      | HIGH     | docs/events.md (The umbrella source)  | none         |
| 6   | A hand-written inbox insert on the default search_path | MEDIUM   | docs/events.md (Sending an Event)     | none         |
| 7   | Schema library without JSON Schema                     | MEDIUM   | docs/events.md                        | none         |

### host-actions (9 failure modes)

| #   | Mistake                                                | Priority | Source                                                                   | Cross-skill? |
| --- | ------------------------------------------------------ | -------- | ------------------------------------------------------------------------ | ------------ |
| 1   | Effect handler on defineAction                         | HIGH     | docs/integrations.md (Effect for integrations, Promise for host actions) | integrations |
| 2   | Catch around readCredentials                           | HIGH     | docs/integrations.md                                                     | none         |
| 3   | Redundant or missing field title                       | MEDIUM   | docs/embedding.md                                                        | none         |
| 4   | A side effect with no runMode check                    | CRITICAL | docs/embedding.md (Test runs call your handler)                          | mcp          |
| 5   | Two external calls in one step                         | HIGH     | docs/embedding.md (A handler runs once per node of a run)                | none         |
| 6   | A key the vendor never sees                            | HIGH     | docs/embedding.md (A handler runs once per node of a run)                | none         |
| 7   | A preview route that trusts readDraftNode to authorize | HIGH     | docs/embedding.md (Action links and draft reads)                         | none         |
| 8   | A relative link url                                    | MEDIUM   | docs/embedding.md (Action links and draft reads)                         | none         |
| 9   | A test-run answer without the skipped status           | MEDIUM   | docs/embedding.md (Test runs call your handler)                          | none         |

### integrations (8 failure modes)

| #   | Mistake                                           | Priority | Source                                                                   | Cross-skill?    |
| --- | ------------------------------------------------- | -------- | ------------------------------------------------------------------------ | --------------- |
| 1   | Register on import                                | CRITICAL | docs/integrations.md                                                     | wfgraph-plugins |
| 2   | HTTP call outside step.run                        | CRITICAL | docs/integrations.md (What is remembered across a replay)                | none            |
| 3   | Retry refresh or set safeToRepeat on a token POST | CRITICAL | docs/integrations.md (Core owns the browser flow)                        | none            |
| 4   | Lift the handler out of the actions record        | HIGH     | docs/integrations.md (The definition)                                    | none            |
| 5   | Promise handler inside defineIntegration          | HIGH     | docs/integrations.md (Effect for integrations, Promise for host actions) | host-actions    |
| 6   | Remove a config key on a live action id           | HIGH     | docs/integrations.md (Evolving an action)                                | none            |
| 7   | Pass decoded handler input to runAction           | HIGH     | docs/integrations.md (Testing an integration)                            | none            |
| 8   | A revoke that throws for an already revoked token | HIGH     | docs/integrations.md (Core owns the browser flow)                        | none            |

### mcp (8 failure modes)

| #   | Mistake                                              | Priority | Source                                          | Cross-skill? |
| --- | ---------------------------------------------------- | -------- | ----------------------------------------------- | ------------ |
| 1   | A bearer token nobody verifies                       | CRITICAL | docs/embedding.md (MCP authoring)               | auth         |
| 2   | An auth function that reads only the editor's cookie | HIGH     | docs/embedding.md (MCP authoring)               | auth         |
| 3   | wfMcp() on a deployed host                           | HIGH     | docs/embedding.md (MCP authoring)               | none         |
| 4   | mcp true or a plain object of hostnames              | HIGH     | docs/embedding.md (MCP authoring)               | none         |
| 5   | Repeat a stale MCP write                             | HIGH     | docs/embedding.md (MCP authoring)               | none         |
| 6   | Retry create_workflow after an unknown result        | HIGH     | docs/embedding.md (MCP authoring)               | none         |
| 7   | Publish on canSave                                   | MEDIUM   | docs/embedding.md (MCP authoring)               | none         |
| 8   | start_test_run treated as a dry run                  | MEDIUM   | docs/embedding.md (Test runs call your handler) | host-actions |

### build-agent (5 failure modes)

| #   | Mistake                                   | Priority | Source                                                     | Cross-skill? |
| --- | ----------------------------------------- | -------- | ---------------------------------------------------------- | ------------ |
| 1   | Anthropic or OpenRouter with no model     | HIGH     | docs/embedding.md (The build agent)                        | none         |
| 2   | A Chat Completions gateway under wfOpenAi | HIGH     | docs/embedding.md (The build agent)                        | none         |
| 3   | The agent option as a plain object        | HIGH     | docs/embedding.md (The build agent)                        | none         |
| 4   | An unset variable read as a startup check | MEDIUM   | docs/embedding.md (The build agent)                        | none         |
| 5   | A runner that draws the canvas itself     | MEDIUM   | docs/embedding.md (Run turns on your own gateway or model) | none         |

### wfgraph-plugins (5 failure modes)

| #   | Mistake                                                   | Priority | Source                                    | Cross-skill?       |
| --- | --------------------------------------------------------- | -------- | ----------------------------------------- | ------------------ |
| 1   | Expect import to enable integrations                      | CRITICAL | packages/plugins/README.md                | integrations       |
| 2   | Import from the package root or pass an uncalled function | HIGH     | packages/plugins/README.md                | none               |
| 3   | Slack OAuth without publicUrl                             | HIGH     | docs/embedding.md (Built-in integrations) | none               |
| 4   | Two copies of @wfgraph/core                               | HIGH     | docs/embedding.md                         | none               |
| 5   | Header-based auth on the OAuth callback                   | MEDIUM   | docs/embedding.md                         | wfgraph-core, auth |

## Tensions

| Tension                                               | Skills                                | Agent implication                                                                                                                        |
| ----------------------------------------------------- | ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Promise host step versus Effect integration           | host-actions ↔ integrations           | An agent that loads one skill writes the other path's handler, credential read or failure form.                                          |
| In-process loop versus a separate runner or a Worker  | wfgraph-core ↔ cloudflare-worker      | An agent applies runner options to a Worker, or turns the loop off in every process.                                                     |
| OAuth callback behind host auth                       | wfgraph-plugins ↔ wfgraph-core ↔ auth | An agent writes header-only authentication, and every OAuth connection fails at the callback.                                            |
| Cookie for the editor, bearer token for an MCP client | auth ↔ mcp                            | An agent writes `auth` for one caller, so the other's every request answers `401`, or accepts any bearer header to make the client work. |

## Cross-References

| From            | To                | Reason                                                                                                                |
| --------------- | ----------------- | --------------------------------------------------------------------------------------------------------------------- |
| events          | wfgraph-core      | The worker loop delivers every Event, and `events.retentionMs` is also the deduplication window.                      |
| host-actions    | integrations      | The Promise and Effect comparison decides which path a step belongs on.                                               |
| integrations    | wfgraph-plugins   | The six built-ins are the worked examples, and a host turns them on the way it turns on its own.                      |
| wfgraph-plugins | wfgraph-core      | OAuth and webhook URLs depend on `publicUrl`, `basePath` and the `auth` callback.                                     |
| wfgraph-core    | auth              | `auth` is a required option; the auth skill owns the policy guidance.                                                 |
| wfgraph-core    | observability     | Start-up warns when no logging is configured; wfgraph-core keeps the console setup and observability owns the rest.   |
| wfgraph-core    | cloudflare-worker | wfgraph-core keeps one routing line for `wfWorker`; the deployment and its failure modes live in cloudflare-worker.   |
| wfgraph-core    | mcp               | wfgraph-core keeps one routing line for `mcp`; the endpoint's security, grants and protocol live in mcp.              |
| wfgraph-core    | build-agent       | wfgraph-core keeps one routing line for `agent`; providers, the runner and grants live in build-agent.                |
| mcp             | host-actions      | `start_test_run` calls every handler with `runMode: "test"`, and host-actions owns the rule that a handler checks it. |
| build-agent     | mcp               | A build agent turn checks the same per-tool grants as the MCP endpoint.                                               |

## Subsystems & Reference Candidates

| Skill        | Subsystems                                                                  | Reference candidates                                                   |
| ------------ | --------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| wfgraph-core | PostgreSQL (`wfPostgres`), SQLite (`wfSqlite`), Hyperdrive (`wfHyperdrive`) | None. Decision 6 makes the host manuals the reference for dense forms. |
| others       | none                                                                        | none                                                                   |

## Remaining Gaps

| Skill             | Question                                                                                                                                                                                                                                                                                                              | Status   |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| wfgraph-core      | Does configuring the build agent (its key, model, reasoning effort and base URL) need adopter guidance? Resolved by decision 8: the build-agent skill covers it, and decision 10 moved those options onto the provider functions.                                                                                     | resolved |
| all               | Discovery checks have not run for any skill, and no fresh consumer session has attempted a task. Executable task checks exist for auth, observability, cloudflare-worker, host-actions, mcp and build-agent (`packages/evals/src/skills/`).                                                                           | open     |
| build-agent       | Without a live model these claims are unverified: a gateway passing streaming, tools and the cache fields through, adaptive thinking on older Claude models, the `usage` part, and a turn's per-tool grants in a live turn.                                                                                           | open     |
| auth              | `docs/embedding.md` ("createWfGraphApp options") says Workflow Graph refuses to start without `auth`. The code starts, and every operator request answers `500`; only the type requires the option. Resolved: the manual now states that behavior.                                                                    | resolved |
| cloudflare-worker | Without workerd and Hyperdrive, these claims are unverified: query caching, the Wrangler configuration, Node.js compatibility, the wall-time, CPU and statement limits, the tick constants as Cloudflare enforces them, and Queue delivery itself.                                                                    | open     |
| auth              | The operation table in `docs/embedding.md` ("Authentication and authorization") omits `action.configOptions`, which `WfGraphOperations` grants under `workflow.write`. Resolved: the manual's table now lists it.                                                                                                     | resolved |
| integrations      | Is the "In test runs" select (`testBehavior`, option `log_only`) a contract a vendor integration may declare? Resolved: `docs/integrations.md` ("The In test runs field") states that the editor reads the key from any action and that nothing checks the handler acts on it, and the integrations skill teaches it. | resolved |

## Recommended Skill File Structure

- **Core skills:** wfgraph-core (`@wfgraph/core`) and wfgraph-plugins (`@wfgraph/plugins`).
- **Sub-skills:** events, host-actions, integrations, auth, observability,
  cloudflare-worker, mcp and build-agent under
  `packages/core/skills/wfgraph-core/`.
- **Framework skills:** none. The packages are framework-agnostic; `hono` is an
  internal peer dependency, and Node, Express, Fastify and Bun mounting is one
  wfgraph-core task.
- **Lifecycle and composition skills:** none planned. The Inngest forwarders sit
  in events and wfgraph-core, and Sentry and OpenTelemetry sit in
  observability.
- **Reference files:** none (decision 6).

## Composition Opportunities

| Library                        | Integration points                                           | Composition skill needed?                           |
| ------------------------------ | ------------------------------------------------------------ | --------------------------------------------------- |
| inngest                        | `createWfGraphInngestFunctions` on the host's Inngest client | No. events and wfgraph-core cover it.               |
| hono                           | Peer dependency of `@wfgraph/core`                           | No. Adopters never call it directly.                |
| LogTape, OpenTelemetry, Sentry | Log sinks and the tracer provider                            | No. The observability skill covers them.            |
| Cloudflare Workers             | `wfWorker`, Cron Trigger, Queue, Hyperdrive                  | No. The cloudflare-worker skill covers it.          |
| Zod, arktype, Effect Schema    | Standard Schema for Events and actions                       | No. events and host-actions cover the schema rules. |

## Coverage and batch history

### Assessed scope

The assessment read every section of `README.md` ("Embed in your app"),
`docs/embedding.md`, `docs/events.md`, `docs/integrations.md` and
`packages/plugins/README.md` at commit 3ba18087, with the packages at 3.1.1.

Coverage of `docs/embedding.md` by section:

- Covered by wfgraph-core: the introduction and install line, "Mounting on
  Node", "The editor" (the `client` option), "Groups" (the removed config keys
  and the rules MCP writes keep), "MCP authoring", "Persistence", "Workflow
  runs" with all five subsections, "PostgreSQL migrations" and "createWfGraphApp
  options". wfgraph-core also keeps the required `auth` option, the one-line
  console logging setup, and one routing line for `wfWorker`.
- Covered by host-actions: "Dynamic host action fields".
- Covered by wfgraph-plugins: "Built-in integrations".
- Covered by auth: "Authentication and authorization", and the OAuth callback
  requirement in "Built-in integrations".
- Covered by observability: "Logging", "Tracing", "Sentry" and "Any other
  backend".
- Covered by cloudflare-worker: "Cloudflare Workers and Hyperdrive" with its
  four subsections, and the Worker use of "PostgreSQL migrations".
- Assessed and left without a skill: "Workspaces and the canvas" (named
  "Workspaces and Canvas Reveal" before batch 9 and "Workspaces and columns"
  from batch 9 until the floating Inspector) and "On a phone" describe the
  editor for the people who use it and hold no adopter code task. "Package exports" is a reference table that each skill's entry points
  already name.
- Open: the build agent options in "createWfGraphApp options" and "API
  endpoints" (the served OpenAPI document). Neither has a maintainer decision.

Not assessed: `CONTEXT.md`, `docs/adr/`, `examples/app.ts`, and the package
sources, apart from the source checks each later batch records.

### Batch 1: record the existing skills (packages at 3.1.1, base 3ba18087)

- Registered the five existing skills under the domains in decision 3 and
  recorded each skill's developer tasks, covered APIs, failure modes, sources,
  tensions and cross-references in `domain_map.yaml`.
- Migrated each skill's frontmatter to Intent's purpose and activation fields.
  The pre-edit `description` text is preserved unchanged as `metadata.purpose`,
  and the new `description` states when to load the skill, includes requests
  that name no API, and names the adjacent skill for the neighboring task. No
  skill body, example or `library_version` changed.
- Recorded the three planned sub-skills in all three documents with
  `status: planned` in `skill_tree.yaml`. The wfgraph-core sub-skill routing
  table does not list them yet. `intent validate` accepts a routing row or link
  to a missing skill, but the published table would then route adopters to a
  skill absent from the tarball, so the rows belong to the commit that adds the
  files.
- Recorded the `@wfgraph/client` exclusion (decision 2).
- Checks: `intent validate` passed for the five skills. Each skill's claims were
  compared with its cited manual sections at this revision; the one claim
  traced to source instead of a manual is listed under Remaining Gaps. No
  executable task check or discovery check ran, because none exists yet
  (decision 5) and this batch changes no recommended behavior. Activation of the
  new descriptions is unverified.
- `intent stale` (0.5.6) reports the three planned tree entries as "artifact
  skill path does not resolve", because it reads `path` without honoring
  `status: planned`. `intent maintainer check` passes. The warnings clear when
  the next commit adds the three files.

### The manual states the Hyperdrive runner refusal

- `docs/embedding.md` ("Run the loop in its own process" and "Cloudflare
  Workers and Hyperdrive") now says that `createWfGraphRunner` refuses
  `wfHyperdrive` at startup. The refusal comes from `resolveRunnerSettings` in
  `packages/core/src/backend/executor/in-process-runner.ts`, which
  `openWfGraphSetup` calls after it opens the backend: Hyperdrive declares no
  loop poll interval, so the call throws "This persistence backend runs no
  long-lived worker loop; its runs advance through the ticks that wfWorker's
  scheduled and queue handlers run". wfgraph-core's claim now traces to its
  cited manual, which closes the gap batch 1 recorded. No skill text changed.

### Batch 2: the auth skill (packages at 3.1.1, base c774d9c7)

- Wrote `packages/core/skills/wfgraph-core/auth/SKILL.md` from
  `docs/embedding.md` ("Authentication and authorization", and the OAuth
  callback rule in "Built-in integrations"), with each claim checked against
  `packages/core/src/backend/lib/http/authorize.ts`,
  `packages/shared/src/authorization/operations.ts`, `packages/core/src/app.ts`
  and `packages/core/src/backend/api-app.ts`. The skill holds the procedure, the
  role table, the meaning of each status code, the routes that skip the
  callback, the grant snapshot and four mistakes. The full operation table
  stays in the manual (decision 6).
- wfgraph-core keeps the required `auth` option as one bullet and its CRITICAL
  mistake, and routes the policy, the grant-loading rule and the OAuth cookie
  rule to auth. Its routing table gained the auth row. Its "Missing
  authorization boundary" mistake no longer says Workflow Graph refuses to start
  without `auth`: a probe showed the app starts and answers `500` to every
  operator request, and only the type requires the option.
- Decision: the auth check grades over HTTP against `createWfGraphApp` on
  in-memory SQLite, with a session cookie as the host's session. It covers the
  role policies, a `fromPermissions` policy built from a host grant store, and
  two incorrect solutions: a policy that grants everything (the grader fails at
  its first assertion, `expected 200 to be 401`) and a store read inside
  `allows` (the boundary holds and the one-read-per-request assertion fails).
- Checks: `intent validate` passed for six skills; `pnpm run test` ran the four
  auth cases in the node project. Discovery and a fresh consumer session are
  unverified (no isolated agent session was available). Not covered by an
  executable check: the OAuth callback cookie rule, the `500` answers for a
  malformed policy or a non-boolean `allows`, and `trustWfGraphUpstream()`.

### Batch 3: the observability skill (packages at 3.1.1, base 807145b5)

- Wrote `packages/core/skills/wfgraph-core/observability/SKILL.md` from
  `docs/embedding.md` ("Logging", "Tracing", "Sentry", "Any other backend"),
  checked against `packages/core/src/logging.ts`,
  `packages/core/src/backend/lib/log-config.ts` (both setups replace any other
  LogTape configuration; the start-up warning),
  `packages/core/src/backend/lib/telemetry.ts` (the `wfgraph-workflows`
  scope), `packages/core/src/backend/api-app.ts` (the `http` record) and
  `packages/core/src/backend/lib/db/migrations.ts` (migrations log under
  `wfgraph`). The skill holds a decision table for the three logging setups,
  keyed on what logging the host already has.
- wfgraph-core keeps the one-line `configureWfGraphLogging()` setup as the
  minimum a host needs, and routes the other setups and tracing to
  observability. Its routing table gained the observability row.
- Decision: `@opentelemetry/api` and `@opentelemetry/sdk-trace-base` moved into
  the pnpm catalog, since core and the evals package now both declare them.
  `@opentelemetry/api` stays on `^1.9.1`: npm's latest is 1.10.0, but
  `@opentelemetry/sdk-trace-base` 2.12.0 (its latest) peers on
  `>=1.3.0 <1.10.0`, and the workspace override already holds the API to the
  1.9 line. The evals package also declares `@logtape/logtape` from the catalog.
- Checks: `packages/evals/src/skills/observability/tracing.test.ts` registers
  an in-memory provider on the global API, runs a published workflow, and
  asserts the `wfgraph.workflow.execution` span with its four attributes and
  the node span under `wfgraph-workflows`, for a provider registered before
  and after `createWfGraphApp`. The incorrect solution, a provider never
  registered, fails the grader at "no wfgraph.workflow.execution span for the
  run". `logging.test.ts` configures LogTape the way a host with its own
  logging does and asserts that the start-up record, the `wfgraph.http` record
  with its `http` group, and the host's own record all arrive. Two incorrect
  solutions fail it: no `wfgraph` logger entry (no start-up record), and the
  `logger` option on top of the host's configuration (the host's record never
  arrives).
- Unverified: `configureWfGraphLogging` output and its environment variables,
  the Sentry and `@logtape/sentry` setup (neither package is installed here),
  the twelve service span names, and the one-trace-per-pass claim. Discovery
  and a fresh consumer session are unverified.

### Batch 4: the cloudflare-worker skill (packages at 3.1.1, base 48c5c11c)

- Wrote `packages/core/skills/wfgraph-core/cloudflare-worker/SKILL.md` from
  `docs/embedding.md` ("Cloudflare Workers and Hyperdrive" with its four
  subsections, "PostgreSQL migrations", and the runner refusal in "Run the loop
  in its own process"), checked against `packages/core/src/backend/worker.ts`
  (the tick budget, claim window, lease, heartbeat and pass limit constants,
  the Cron-only sweeps, the tick records and span, the rethrow) and
  `packages/core/src/backend/persistence/hyperdrive-postgres.ts` (the
  `current_schema()` refusal). It adds three mistakes the manual implies: an
  origin role without the `search_path`, a runner beside the Worker, and the
  Queue's default batch timeout.
- Moved out of wfgraph-core: the three Cloudflare Workers bullets under
  Persistence and the "A Worker with no Cron Trigger" and "Hyperdrive with
  query caching" mistakes. wfgraph-core keeps one routing line and a routing
  table row, and its description routes auth, observability and Worker
  deployments to their skills.
- Decision: the Node checks stand a SQLite file in for Hyperdrive, as
  `packages/core/src/backend/worker.test.ts` does, because a tick's claims and
  parks are the same repository contract on both backends. A small platform
  stand-in delivers pending Queue messages and fires the Cron Trigger only
  when the deployment configures each.
- Checks: `worker-entry.ts` is the documented entry against
  `@wfgraph/core/worker` and type-checks under `pnpm run type-check`.
  `worker.test.ts` loads it, checks that `wfWorker` has no `runner` option (a
  `@ts-expect-error` that type-check enforces), that a `publicUrl` with a path
  throws when the Worker starts, and that a bad encryption key or a blank
  events key fail an invocation before persistence opens. Its grader posts an
  Event that starts a run with a one-second Wait and asserts the run completes
  after two platform minutes: a Cron Trigger with or without a Queue passes,
  a Queue alone fails with the run still `waiting`, and neither fails with no
  run. `hyperdrive.pg.test.ts` runs in the `postgres` project against a live
  server: the Worker opens Hyperdrive when the factory's `schema` is the origin
  role's first schema, the documented entry is refused against a role whose
  `search_path` was never set, and `createWfGraphRunner` refuses
  `wfHyperdrive`. It passed against the `docker compose` server and skips
  without `WFGRAPH_TEST_DATABASE_URL`.
- Unverified: see Remaining Gaps. Discovery and a fresh consumer session are
  unverified.

### Batch 5: the integration branch's contract changes (packages at 3.1.1, base 270446ee, head 777cdf25)

- Source: the 107 changesets under `.changeset/`, `git log 270446ee..777cdf25`
  (126 commits), and the code and host manuals at 777cdf25. The packages are
  still versioned 3.1.1 because the release has not been cut, so no
  `library_version` moved.
- Manual drift fixed in `docs/embedding.md`: "MCP authoring" now describes
  how the `auth` function handles an MCP client's bearer token, the 401
  challenge, `mcp.authorization` with its RFC 9728 metadata route, and the
  `canSave` and `canPublish` fields of `validate_workflow`. "Workflow runs"
  now says how a delivery that fails for some workflows settles its inbox row
  and what a paused workflow still receives. `README.md`, `docs/events.md` and
  `docs/integrations.md` already matched the code for every change this batch
  checked.
- wfgraph-core: the return shape names `health`. `auth` takes a function or
  `{ authenticate }` and is refused at startup when missing or malformed, so
  the CRITICAL mistake no longer claims a missing `auth` answers `500`.
  `encryption` is optional with no integration. Added `health: true` and
  `app.health()`, the PostgreSQL concurrency default, `maxStepValueBytes`, the
  shared options object for `createWfGraphRunner` with a new HIGH mistake, and
  the drain of a plain Promise step. The MCP bullets and mistake moved to mcp.
- auth: the function form, `undefined` as a `401`, the cross-site write `403`
  and the `413` body cap, the health and MCP metadata routes outside the
  callback, and a new MEDIUM mistake for writes from a sibling subdomain.
- host-actions: the handler runs once per node of a run, `step.run` marks
  resumable parts, idempotency keys, and test runs calling the handler with
  `runMode: "test"`. The `sideEffect` text no longer says the run dialog counts
  host actions, which the manual says it does not. `runHostAction` with `memo`
  and `handlerRan`. Three new mistakes.
- integrations: step names and their node scope, `step.idempotencyKey`, the
  step value limit, `runMode`, `url` credential fields, `revoke` on delete, and
  the `runMode` and run id of `runAction`. One new mistake.
- events: the typed `events.send`, `events.inboxInsert`, per-workflow delivery
  retries and the `failed` settlement, resends keeping refusals, and paused
  workflows. One new mistake.
- observability: `app.health().queue` as a metric, credential masking in
  refused RPC records, and the `trace` record of a readiness probe.
- cloudflare-worker: a cut pass on a plain Promise step is released one lease
  later, and `encryption.key` stays required on a Worker.
- wfgraph-plugins: `oauthRevocation` on delete, Slack's already-uninstalled
  answers, per-step test settings, the PostHog `https:` host rule, and the
  per-node idempotency key of Resend's Send Email.
- New skills under decision 8: mcp and build-agent.
- Left out on purpose: the publish warning, a Wait that wakes on an Event
  delivered before it parked, and out-of-order Cancel handling, which another
  workstream on this branch is still changing.
- Checks: `intent validate` passed for ten skills. New task checks in
  `packages/evals/src/skills/`. `host-actions/refund-action.test.ts` grades a
  refund action with `runHostAction` and rejects a handler that ignores
  `runMode` (`expected [ { id: 'ch_1', …(1) } ] to have a length of +0 but got
  1`) and one that puts both calls in one step, which hands both calls one key.
  `mcp/mcp-endpoint.test.ts` grades the endpoint over HTTP at revision
  `2026-07-28` and rejects a cookie-only `auth` (`expected 401 to be 200`), an
  `auth` that accepts any bearer token (`expected 200 to be 401`) and
  `mcp: true` on a deployed hostname (`expected 403 to be 200`).
  `build-agent/agent-config.test.ts` grades `agent.enabled` and the startup
  refusals for each provider form and a runner. `packages/evals/src/skills/host.ts`
  now lets a check pass `mcp` and `agent`. Discovery and a fresh consumer
  session are unverified, as for every earlier batch.

### Batch 6: Action Links and readDraftNode (packages at 4.1.2, branch feat/action-links)

- Source: the branch's commits on top of c0f1fe00, which add `links` to
  `defineAction`, show them in the editor's Canvas Reveal, and add
  `workflows.readDraftNode` to the objects `createWfGraphApp` and
  `createWfGraphRunner` answer. `docs/embedding.md` gained "Action links and
  draft reads", and its three lists of the app's members and the runner's
  member list now name `workflows`.
- Decision: links and the draft read are taught in host-actions, since a
  developer declares a link on the same `defineAction` call and the read
  exists for the page that link opens. No new skill.
- host-actions: a section on links and `readDraftNode`, the description names
  the preview task, and two new mistakes (an unguarded preview route, a
  relative link url). `metadata.purpose` gained "Action Links with
  readDraftNode" and kept its prior text. Its links paragraph states the url
  rules as `actionLinkUrlProblem` checks them: a path or a URL starting
  `http://` or `https://`, no control character, a placeholder only after the
  host, and no link for a node whose id is `.` or `..`.
- wfgraph-core: the return shape names `workflows` and points at host-actions.
- Other skills whose source lists `docs/embedding.md` (auth, build-agent,
  cloudflare-worker, mcp, observability, wfgraph-plugins) teach nothing the
  new section or the member lists changed. cloudflare-worker stays accurate
  because `wfWorker` exposes no `workflows`, which the manual says.
- `library_version` stays at 4.1.1: the release carrying this change has not
  been cut, so no published version carries the new guidance yet.
- Checks: `intent validate` passed for ten skills. The behavior the guidance
  states is covered by the package tests (`action-links.test.ts` and
  `define-action.test.ts` for the url rules, `action-links.test.tsx` for the editor, `draft-node.test.ts` and
  `app.workflows.test.ts` for the read). No eval task check was added, and
  discovery and a fresh consumer session are unverified, as for every earlier
  batch.

### readDraftNode answers a host action's declared inputs (packages at 4.1.2, branch refactor/action-links-design-review)

- Source: the branch's commits on top of 9c446a76. `readDraftNode` in
  `packages/core/src/backend/services/workflows/draft-node.ts` answers fields
  only for a node running a host action: one entry per input the action
  declares and the node stores, read through `readConfigValue` in
  `packages/shared/src/plugins/template-config.ts` as `template`, `rows` (a
  `key-value` field) or `value` (stored, such as a `literal` field). An input
  named `actionType` or `integrationId` has no entry, and every other node
  answers `fields: {}`. Before, it answered every top-level config key, with
  each string as a template. `docs/embedding.md` ("Action links and draft
  reads") states the new shape.
- host-actions: the readDraftNode paragraph names the three field kinds, the
  two input names with no entry, and the empty `fields` of every other node.
- `defineAction` now checks links through `checkActionLinks` in
  `packages/shared/src/extensions/action-links.ts`, which calls
  `actionLinkUrlProblem` for each url. Every message `defineAction` throws is
  unchanged, so the host-actions links paragraph and its relative-url mistake
  stay accurate.
- No domain, task boundary or decision changed. The other skills whose source
  lists `docs/embedding.md` state nothing about `fields`.
- Checks: `intent validate` passed for ten skills. `draft-node.test.ts`,
  `app.workflows.test.ts`, `action-links.test.ts`, `define-action.test.ts`,
  `template-config.test.ts` and the host-actions task check
  `refund-action.test.ts` passed. Discovery and a fresh consumer session are
  unverified, as for every earlier batch.

### Batch 7: one entry per built-in integration (packages at 4.1.2, branch perf/plugin-entries)

- Source: the branch's commits that make every built-in integration a function,
  give each its own package entry and remove `builtInIntegrations` and the root
  entry (decision 9). `docs/embedding.md` ("Built-in integrations", the embed,
  runner and Worker samples, and "Package exports") and
  `packages/plugins/README.md` were rewritten for the new form.
- wfgraph-plugins: the description, `metadata.purpose`, the overview and the
  "One entry per integration" section teach the entries and the call form. The
  CRITICAL import mistake now imports an entry, the Slack `publicUrl` mistake
  calls `slack({ oauthClient })`, and a new HIGH mistake covers importing the
  package root or passing an uncalled function. That mistake's correct pattern
  imports both `resend` and `twilio` from their entries before listing
  `[resend(), twilio()]`, in the skill and in `domain_map.yaml`, so it
  resolves as written.
- integrations: the `runAction` mistake calls `twilio()`. Commit `61231f7f`
  changed the rule for `test`: it takes the connection test function itself,
  imported statically, where the skill had said `test` was a loader that kept
  the vendor call behind a dynamic import. Each `configOptions` entry's `load`
  takes the function itself too. The skill's `configOptions` line names no
  form for `load`, so that line did not change.
- integrations: the SDK rule no longer names Clerk and Linear, whose SDKs this
  branch removed. It now says an SDK earns its place only for protocol logic
  such as Svix webhook signature verification, and that a vendor's HTTP or
  GraphQL API is called through `callExternal`, which matches
  `packages/plugins/src/AGENTS.md`.
- `library_version` stays at 4.1.1, as in batch 6.
- Checks: `intent validate` passed. The behavior is covered by
  `packages/plugins/src/integrations.test.ts`, which checks all six
  definitions and that each of the five functions without options returns the
  same value on every call. No eval task check was added, and discovery and a
  fresh consumer session are unverified, as for every earlier batch.

### Batch 8: model providers and the MCP server behind their own entries (packages at 4.1.2, branch perf/core-optional-entries)

- Source: the branch's change that gives each model provider its own
  `@wfgraph/core` entry and makes the `agent` option take what a provider
  function returns (decision 10). `docs/embedding.md` ("The build agent", the
  `createWfGraphApp` options table and "Package exports"), `README.md`'s embed
  and `examples/app.ts` were rewritten for the new form.
- build-agent: the description, `metadata.purpose`, the provider table,
  procedure steps 1, 2, 3, 4 and 6, and the reasoning-effort section name the
  four functions and their entries. The no-model mistake calls `wfAnthropic`,
  the gateway mistake is now "A Chat Completions gateway under wfOpenAi", and a
  new HIGH mistake covers passing the `agent` option as a plain object. The
  skill's sources name the four provider modules.
- wfgraph-core: the `agent` routing line names a provider entry's function.
- Refusal messages name what the host wrote. A blank `model` for a provider
  with no default throws `<function> needs a non-blank model, because its
  provider has no default model.` where the host calls the function, and a bad
  turn limit passed to a provider function throws `<function>'s
  maxConcurrentTurns must be a positive integer`. The runner form keeps
  `agent.maxConcurrentTurns must be a positive integer`. A value that is
  neither a provider function's result nor `{ runner }` throws
  `agent takes what a provider function returns`, followed by how to turn the
  agent off: `createWfGraphApp` throws it when called, and `wfWorker`, which
  reads `agent` from its `request` callback, throws it on each request and
  tick. An earlier note in this batch recorded the two `agent.`-prefixed
  provider messages as kept; they named options a host no longer writes, and
  build-agent's procedure steps 2 and 6, its no-model mistake and its
  plain-object mistake now give the messages listed here.
- `library_version` stays at 4.1.1, as in batch 7.
- Checks: `intent validate` passed. The task check
  `packages/evals/src/skills/build-agent/agent-config.test.ts` grades the
  provider functions and the runner form. Each provider's settings and wire
  request are covered by the tests beside its module in
  `packages/core/src/backend/agent/providers/`. Discovery and a fresh consumer
  session are unverified, as for every earlier batch.
- Source, second change: the branch's change that moves the MCP server behind
  `@wfgraph/core/mcp` and makes the `mcp` option take what `wfMcp` returns
  (decision 11). `docs/embedding.md` ("MCP authoring", the `createWfGraphApp`
  options table and "Package exports") and `examples/app.ts` were rewritten
  for the new form.
- mcp: the description, `metadata.purpose`, the opening paragraph, procedure
  steps 1 and 3, the 403 answer, the bearer-token mistake and the completion
  list name `wfMcp` and its options. "mcp true on a deployed host" is now
  "wfMcp() on a deployed host", and a new HIGH mistake covers `mcp: true` and
  the plain-object form. The skill's sources name `packages/core/src/mcp.ts`.
- wfgraph-core: the `mcp` routing line names `wfMcp` and its entry. auth: the
  metadata route sentence names the `authorization` option of `wfMcp`.
- Startup and refusal messages: `createWfGraphApp` and `wfWorker` refuse any
  `mcp` value `wfMcp` did not build with
  `<caller>'s mcp option takes what wfMcp from @wfgraph/core/mcp returns`,
  followed by how to turn the endpoint off. The 403 under `wfMcp()` names
  `wfMcp({ allowedHostnames, allowedOriginHostnames })`, and the 403 under
  explicit options names the `allowedHostnames` or `allowedOriginHostnames`
  option of `wfMcp`. The skill's sources name
  `packages/core/src/backend/agent/mcp-http.ts`, which holds `wfMcp` and the
  endpoint's HTTP edge.
- Checks: `intent validate` passed. The task check
  `packages/evals/src/skills/mcp/mcp-endpoint.test.ts` builds its endpoint with
  `wfMcp`, and its localhost mistake case passes `wfMcp()` on the deployed
  hostname. Discovery and a fresh consumer session are unverified, as for
  every earlier batch.

### Batch 9: the editor rebuild and its server changes (packages at 4.1.2, branch hc/r1-entity, base 3b99bc72, head c85a572c)

- Source: 194 commits on `origin/main` that rebuild the editor as an outline,
  a canvas and a details column (`.changeset/editor-ui-hill-climb.md`). Most of
  the diff is under `packages/client/src` and teaches an adopter nothing. The
  adopter-visible server changes are `workflow.continueWait` under
  `run.manage`, `entity` on runs from `getExecutions`, `getExecutionsGlobal`
  and `getExecutionLogs`, `waitType` on waits from `getExecutionLogs`,
  `runCounts` on workflows from `getAll` and `subscribeList`, a `versionId`
  on `compareVersion`, an Entity read failure written on the node's log row,
  and the build agent's `stepNumber` and `testRun` fields and
  `WfGraphAgentSelectedNode.stepNumber`. `docs/embedding.md` changed its
  permission table, the test-run paragraph, "Workspaces and columns",
  "Groups", "On a phone" and "The build agent".
- host-actions: the test-run section states that a handler which does nothing
  in a test run answers a top-level `status: "skipped"`, which the editor
  reads to show "Skipped (test run)" (`packages/client/src/lib/test-run-skip.ts`,
  now a source), and that the Run draft dialog and the build agent say the
  app decides for a host action. A new MEDIUM mistake covers a test-run answer
  with any other status. The links paragraph names the details column, which
  replaced Canvas Reveal.
- build-agent: the editor's agent is a prompt line on the canvas with its
  conversation above it, so every "panel" became the prompt line or the
  conversation, the description included. A runner's `selectedNodes` are the
  steps attached to the newest message, each with an optional `stepNumber`.
  The test-run section names `read_workflow`'s `testRun` sentence and routes
  the `runMode` check to host-actions. `packages/agent/src/tools/test-run-behavior.ts`
  is now a source.
- wfgraph-plugins: the per-step test setting is named by its new label, "In
  test runs", and its key `testBehavior`.
- No change: wfgraph-core (its Group bullet still matches the version 1
  rules), auth (the role table grants by permission, so `continueWait` reaches
  every policy holding `run.manage`, and the skill routes to
  `WfGraphOperationIds` for the operation list; the editor's grant snapshot
  calls `allows` 43 times, which "about forty" still describes), mcp (no tool
  grant changed and the skill does not describe `read_workflow`'s fields),
  cloudflare-worker and observability (no section they teach changed). No
  skill teaches the RPC response shapes, so `entity`, `waitType`, `runCounts`
  and `versionId` change no guidance; the served OpenAPI document carries
  them.
- New open gap: the "In test runs" select as a contract for vendor
  integrations, recorded in Remaining Gaps.
- `library_version` stays at 4.1.1, as in batch 8.
- Checks: `intent validate` passed for ten skills. The host-actions task check
  `refund-action.test.ts` now asserts the skipped status of a Draft run's
  answer and rejects a handler that answers another status. `selectedNodesOf`
  and `stepNumber` are covered by `packages/core/src/backend/services/agent/chat.test.ts`,
  and the `testRun` sentences by `packages/agent/src/tools/graph-read-tools.test.ts`.
  Discovery and a fresh consumer session are unverified, as for every earlier
  batch.

### The "In test runs" field and the skip marker (packages at 4.1.2, branch hc/r1-entity)

- `docs/integrations.md` gains "The In test runs field": the `testBehavior`
  select the built-in Twilio, Resend, Slack and PostHog actions declare, its
  `log_only` default and each integration's working option, that the handler
  acts on it, and that the editor reads the key from any action with nothing
  checking the handler. `docs/embedding.md` ("Test runs call your handler")
  names the skip marker: a test run's successful step whose answer has a
  top-level `status` of `"skipped"` or a `reasonCode` starting `test_mode_`.
- integrations: a bullet teaches the field and the marker. This resolves the
  batch 9 gap on the field as a vendor-integration contract.
- No change: host-actions already teaches the `status: "skipped"` answer, and
  the `reasonCode` marker belongs to integrations. No other skill's cited
  section changed.
- Checks: `intent validate` and `intent maintainer check`, recorded in the
  review state. Discovery and a fresh consumer session are unverified, as for
  every earlier batch.

### The validate_workflow step list (packages at 4.1.2, branch hc/r1-agentknow)

- `validate_workflow` also answers `steps`, each numbered step's `id`,
  `stepNumber` and `label` in run order, from the numbering `read_workflow`
  uses. The built-in agent's prompt points at that list for step numbers
  after a write. `docs/embedding.md` names the field beside the other
  `validate_workflow` fields, which is the MCP section.
- The built-in turn loop, which `streamAgentTurn` runs too, retries a model
  step once when the provider could not parse a tool call's arguments as
  JSON, opening the retry with a note naming the tool. The changeset states
  it; no skill teaches the loop's failure handling, and the build-agent
  skill's sentence that a failed stream reaches the conversation as one
  `error` part still holds.
- mcp: the tool-result bullet names `steps` beside the other fields.
- No change: build-agent (it teaches the runner contract and `selectedNodes`,
  neither of which changed), wfgraph-core and the other skills, whose cited
  sections of `docs/embedding.md` did not change.
- Checks: `packages/agent/src/tools/graph-read-tools.test.ts` covers the list
  against `read_workflow` and after an insert in the same turn;
  `packages/core/src/backend/agent/chat.test.ts` and `step-loop.test.ts`
  cover the retry and its bound.

### The floating outline and Inspector (packages at 4.1.2, branch feat/floating-inspector)

- The editor drops its docked side columns. The canvas fills the editor, the
  outline floats at its top left, and the Inspector is a card at the right
  edge of the canvas that opens while something is selected. The rest of the
  diff is under `packages/client/src`, plus two `@wfgraph/shared` helpers the
  editor reads, and teaches an adopter nothing. `docs/embedding.md` renames
  "Workspaces and columns" to "Workspaces and the canvas" and says the editor
  shows an Action Link in its Inspector.
- host-actions: the links paragraph names the Inspector, whose step view
  (`packages/client/src/components/workflow/canvas-reveal/step-browse.tsx`)
  renders a host action's links, as
  `packages/client/src/components/workflow/inspector/inspector-contents.test.tsx`
  checks. The domain map's link task says the same.
- No change: wfgraph-core and the other skills, whose cited sections of
  `docs/embedding.md` did not change. "Workspaces and the canvas" stays
  without a skill, as recorded under "Assessed scope".
- Checks: `intent validate` and `intent maintainer check`, recorded in the
  review state.

### The run_script toolset experiment (packages at 4.1.2, branch feat/agent-script-tool)

- `@wfgraph/agent` gains an experimental `run_script` toolset under
  `packages/agent/src/script/`: a `ScriptSandbox` port, a workflow builder
  whose references are values rather than typed tokens, the tool, and its own
  system prompt. Only the private eval harness reaches it, through
  `WFGRAPH_EVAL_TOOLSET=script`, with a QuickJS sandbox in `@wfgraph/evals`.
- `packages/core/src/backend/agent/chat.ts` runs a turn on a toolset through
  `makeToolsetAgentRunner`; `makeBuiltInAgentRunner` is that runner on today's
  prompt and tools. `streamAgentTurn`, `hostAgentRunner` and the graph part
  after each write tool result are unchanged.
- No change: every skill. build-agent's runner contract still holds, and no
  published skill mentions the experiment.
- Follow-up after the five-model run: start rules read back in setStart's
  shape, a read-only script stores no revision, the sandbox stops on an
  interrupt-check budget beside its deadline, RecoveryJudge runs in script
  mode without its fresh-read check, and the script prompt regains the
  judgement sentences it had dropped. Still no skill changes.
- Checks: `packages/agent/src/script/builder.test.ts`,
  `packages/evals/src/agent/run-script.test.ts`,
  `packages/evals/src/agent/quickjs-sandbox.test.ts` and
  `packages/evals/src/agent/script-toolset.test.ts`.

### The built-in agent on run_script (packages at 4.1.2, branch feat/agent-script-tool-docs)

- Supersedes the experiment entry: a host that passes a provider function's
  value as `agent` now gets `run_script` and the four run tools under the
  script prompt (`scriptToolset` in `packages/core/src/backend/agent/chat.ts`).
  A host runner (`agent: { runner }`, `streamAgentTurn`, `turn.toolkit`) and
  the MCP endpoint keep the authoring tools and their prompt.
- Grants: `builderFunctionOperations` in
  `packages/core/src/backend/agent/tool-permissions.ts` gives each builder
  function its counterpart tool's operations, and a denied function throws
  inside the program.
- Packaging: `quickjs-wasi` ships with the four provider entries alone, and
  each has a `workerd` build. A Worker host configures nothing more; its
  upload gains the 623 KiB `.wasm` module and about 110 KiB of JavaScript.
- build-agent: names what a built-in turn calls, the builder-function grants,
  the Worker upload, the runner turn's authoring toolkit and prompt, and where
  each turn reads a step's `testRun` sentence. The reasoning-effort sentence
  that Anthropic below `high` skipped validation and reference reads was
  dropped, because it was measured on the authoring tools and the built-in
  agent no longer calls them. `tool-permissions.ts` joins its sources.
- mcp: names the endpoint's tools as the authoring tools a host runner
  receives.
- Decision: the Worker upload is stated in build-agent and in
  `docs/embedding.md` ("The build agent"), and cloudflare-worker is unchanged,
  because the size follows from importing a provider entry and no Worker
  setting changes.
- No change: wfgraph-core, cloudflare-worker, auth and the other skills.
- Checks: `intent validate`. `packages/evals/src/skills/build-agent/agent-config.test.ts`
  still covers the refusals and `agent.enabled`; the builder-function grants
  are covered by `packages/core/src/backend/agent/tool-permissions.test.ts`
  and `packages/core/src/backend/services/agent/chat.test.ts`, and the Worker build by
  `scripts/plugins/worker-bundle.test.ts` and
  `packages/core/src/backend/agent/quickjs-sandbox-workerd.test.ts`. Discovery
  and a fresh consumer session are unverified, as for every earlier batch.

### The executor option (packages at 4.2.0, branch feat/agent-script-executor, base 2ec22c23, head 194917b0)

- The port a `run_script` program runs through is `ScriptExecutor` in
  `packages/agent/src/script/executor.ts`, declared with the shape of
  Cloudflare Code Mode's `Executor` interface: `execute(code, providers)`
  answering `{ result, error?, logs? }`. It replaces the `ScriptSandbox` port,
  and the QuickJS implementation is now
  `packages/core/src/backend/agent/quickjs-executor.ts`, with
  `quickjs-executor-node.ts` and `quickjs-executor-workerd.ts` for the two
  runtimes. The test files the earlier entry names as
  `quickjs-sandbox-workerd.test.ts` are now `quickjs-executor-workerd.test.ts`
  and `quickjs-executor.test.ts`.
- `wfOpenAi`, `wfAnthropic`, `wfOpenRouter` and `wfOpenAiCompatible` each take
  an optional `executor` (`AgentScriptOptions` in
  `packages/core/src/backend/agent/config.ts`). A host can pass
  `new DynamicWorkerExecutor({ loader: env.LOADER })` from
  `@cloudflare/codemode`, and the programs then run there under that
  executor's time and memory limits. Without the option the provider entry's
  QuickJS executor runs them as before. `run_script` itself still limits the
  builder calls a program makes and the size and depth of their arguments.
- The script language became asynchronous to fit the interface: every builder
  function answers a promise the program awaits, and `ref` stays synchronous
  because the prelude makes references itself. The later fixes fail a program
  that uses a call without awaiting it, returns while a call is still running,
  or calls the builder after it returned, and bound the value a program
  returns. The script language is written for the model and taught by the
  script system prompt, so no skill describes it.
- build-agent: "What a built-in turn calls" now says programs run in a QuickJS
  interpreter by default, and that a provider function's `executor` option
  takes any object with Code Mode's `Executor` shape, such as
  `DynamicWorkerExecutor`, whose time and memory limits then apply. The
  frontmatter, the provider table and the procedure are unchanged.
- Decision: the import path of `DynamicWorkerExecutor`, its Worker Loader
  binding and the full example stay in `docs/embedding.md` ("The build
  agent"), which the skill already tells a reader to copy from.
  `@cloudflare/codemode` is a devDependency of `@wfgraph/core` that only
  core's tests import, and `scripts/plugins/worker-bundle.test.ts` refuses it
  in every entry's bundle.
- No change: mcp, because the MCP endpoint and a host runner run no scripts;
  cloudflare-worker, because `executor` is a provider-function option and no
  `wfWorker` option changes; wfgraph-core, auth, host-actions, observability
  and wfgraph-plugins, which were reopened only by the `docs/embedding.md`
  change.
- Checks: `packages/core/src/backend/agent/providers/provider-functions.test.ts`
  asserts that each provider function runs scripts on the host's executor and
  on QuickJS when it passes none.
  `packages/core/src/backend/agent/dynamic-worker-executor-workerd.test.ts`
  runs the real `run_script` handler on `DynamicWorkerExecutor` in the local
  Workers runtime (16 tests), and
  `packages/core/src/backend/agent/quickjs-executor-workerd.test.ts` runs the
  QuickJS executor there. `packages/evals/src/skills/build-agent/agent-config.test.ts`
  still passes. Discovery and a fresh consumer session are unverified, and no
  program has run on a deployed Worker.

### The docked agent column (packages at 4.2.0, branch agent-dock, base c059201f)

- On desktop the build agent moves from the bottom centre of the canvas into
  a resizable column along the canvas's left edge, below the outline, and its
  Hide agent control and Cmd+J (Ctrl+J) are removed. The rest of the diff is
  under `packages/client/src` and teaches an adopter nothing new.
  `docs/embedding.md` rewrites the "Workspaces and the canvas" paragraph to
  match.
- build-agent: the opening paragraph places the prompt line at the foot of
  the column and drops the Cmd+J sentence and the Show agent control, and says
  a host with no agent sees the outline floating over the canvas. The domain
  map's "missing prompt line" task and failure mode stay accurate.
- No change: wfgraph-core, auth, cloudflare-worker, host-actions, mcp,
  observability and wfgraph-plugins, which were reopened only by the
  `docs/embedding.md` paragraph, which none of them cites.
- Checks: `intent validate` and `intent maintainer check`, recorded in the
  review state.

### The floating agent panel (packages at 4.2.0, branch impl/floating-agent-panel, base c3859108)

- On desktop the build agent moves out of the column along the canvas's left
  edge into a panel floating over a bottom corner of the canvas, which the
  status strip's Agent button and Cmd+J (Ctrl+J) open and tuck away. The
  outline floats at the top left again. The rest of the diff is under
  `packages/client/src` and teaches an adopter nothing new.
  `docs/embedding.md` rewrites the "Workspaces and the canvas" paragraph and
  the opening sentence of "The build agent" to match.
- build-agent: the opening paragraph places the conversation and the prompt
  line in the floating panel, names the Agent button and Cmd+J, and says a
  host with no agent sees neither. The configuration result and the
  completion check name the Agent button, the first thing a person sees of an
  enabled agent now that the panel starts tucked. The domain map's task and
  failure mode say the same.
- No change: wfgraph-core, auth, cloudflare-worker, host-actions, mcp,
  observability and wfgraph-plugins, which were reopened only by the
  `docs/embedding.md` paragraphs, which none of them cites.
- Checks: `intent validate` and `intent maintainer check`, recorded in the
  review state.

### Effect 4.2 and the OpenTelemetry JS SDK 3.x (packages at 4.3.0, branch chore/effect-4.2, base a2f42c50)

- Effect and the `@effect/*` packages move from 4.1.7 to 4.2.1.
  `@effect/opentelemetry` 4.2 peers on `@opentelemetry/api` `>=1.10.0 <2` and
  on the 3.x SDK, where `@opentelemetry/sdk-trace` replaces
  `@opentelemetry/sdk-trace-base`, `-node` and `-web`, and `TracerProvider`
  replaces `BasicTracerProvider` and `NodeTracerProvider`, with no
  `register()` method.
- Decision: the catalog moves `@opentelemetry/api` to `^1.10.0` and replaces
  `@opentelemetry/sdk-trace-base` with `@opentelemetry/sdk-trace` `^3.1.2`,
  and the workspace override that held the API to the 1.9 line is removed.
  This supersedes the Batch 3 decision that kept the API on `^1.9.1` because
  `@opentelemetry/sdk-trace-base` 2.x peered below 1.10.
- observability: procedure step 3 and the "never registered" mistake build a
  `TracerProvider` and call `trace.setGlobalTracerProvider`. A new HIGH mistake,
  a provider registered through API 1.9, records the reason a host must be on
  API 1.10: the global registry in `@opentelemetry/api` 1.10
  (`dist/internal/global-utils.mjs` and `semver.mjs`) answers a reader whose
  minor version is newer than the registering copy with a no-op. The manual's
  "Tracing", "Sentry" and "Any other backend" sections say the same.
  `metadata.library_version` stays at its value, since no package version
  changes on this branch.
- Checks: `packages/evals/src/skills/observability/tracing.test.ts` runs the
  three tracing cases on `TracerProvider` from `@opentelemetry/sdk-trace`
  3.1.2 and API 1.10.0. The API 1.9 mistake has no executable check, because
  the workspace installs one copy of the API; it rests on the API source named
  in the observability entry. Discovery and a fresh consumer session are
  unverified.

### Node 26 minimum (packages at 4.5.0, base ddad082e)

- The published packages' `engines.node` moved from `>=24` to `>=26`.
  `docs/embedding.md` states the Node host prerequisite before installation,
  and the wfgraph-core skill points to it. The skill tree tracks
  `packages/core/package.json` as evidence for the prerequisite. The host
  installation command and mounting procedure remain valid.
- Checks: the packed core passed its install and SQLite smoke test on
  Node 26.15.1, and Intent validated all ten skills. No fresh agent session
  was run for this prerequisite pointer.

### quickjs-wasi 3.11 (packages at 4.5.0, base 8c2a9c1b)

- quickjs-wasi moved from 3.10.0 to 3.11.0. Its `.wasm` module is 660 KiB and
  its JavaScript half bundles to 128 KiB, so build-agent and
  `docs/embedding.md` now say a provider entry adds a 660 KiB module and about
  130 KiB of JavaScript to a Worker's upload.
- Checks: both sizes were measured from the installed package, the script half
  with esbuild. `scripts/plugins/worker-bundle.test.ts` passes under its
  existing ceilings. No fresh agent session was run.

### Remaining work

1. Add discovery prompts for every skill, and executable task checks for
   wfgraph-core, events, integrations and wfgraph-plugins.
2. Resolve the open gaps.
