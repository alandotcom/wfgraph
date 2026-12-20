# Workflow Graph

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

## Where to look

Read the relevant package instructions before editing, including when the session started at the root:

- Backend, persistence, or published entry points: [`packages/core/AGENTS.md`](packages/core/AGENTS.md).
- Editor, client data flow, or UI: [`packages/client/AGENTS.md`](packages/client/AGENTS.md).
- Built-in integrations: [`packages/plugins/src/AGENTS.md`](packages/plugins/src/AGENTS.md).
- Model-backed evals or their fixtures: [`packages/evals/AGENTS.md`](packages/evals/AGENTS.md).

Use [`CONTEXT.md`](CONTEXT.md) for domain terms and [`docs/adr/`](docs/adr/) for decisions.
[`README.md`](README.md) is the quick start. Host contracts live in
[`docs/embedding.md`](docs/embedding.md), [`docs/events.md`](docs/events.md), and
[`docs/integrations.md`](docs/integrations.md). [`docs/internal/`](docs/internal/) contains
working notes. For issue and domain workflows, read
[`docs/agents/issue-tracker.md`](docs/agents/issue-tracker.md),
[`docs/agents/triage-labels.md`](docs/agents/triage-labels.md), and
[`docs/agents/domain.md`](docs/agents/domain.md).

## Clarifying specifications

- Before designing an interface, identify its callers, the system of record for each value, and
  the observable result. Trace one operation end to end. If ownership or architecture is
  ambiguous, show a concrete example and confirm the intended model before implementing.
- Distinguish external requirements from product decisions and assumptions. A protocol example
  does not create a feature. Reuse the canonical domain object before adding a store, handle,
  adapter, or intermediate representation.
- Direct user clarification replaces conflicting assumptions in old plans. Revisit the decisions
  that relied on the old assumption and remove obsolete machinery.

## Commands and checks

- Use the Node version in `.node-version` and only the pnpm version in root `package.json`.
  Install with `pnpm install --frozen-lockfile`. All workspace settings, shared dependency
  versions, and `allowBuilds` decisions live in `pnpm-workspace.yaml`.
- `pnpm run dev` starts the example host on `4017` and the client on `5173`. The example uses
  SQLite and needs a 64-character hex `INTEGRATION_ENCRYPTION_KEY` in root `.env.local`.
  Use [the live-run skill](.claude/skills/live-run/SKILL.md) to verify wall-clock workflow behavior.
- Run a focused test with `pnpm exec vitest run <path>`. Use the root suite for deterministic
  tests and `pnpm run evals` for model-backed tests. The client project alone gets happy-dom;
  backend tests need Node's real streams. Use the shared `workspaceSourceAliases` when a runner
  needs built-in integrations from source rather than `dist`.
- Before finishing, run `pnpm run type-check`, `pnpm run lint`, `pnpm run test`, `pnpm run build`,
  `pnpm run knip`, `pnpm run skills:validate`, and `pnpm run fix`. Run the live PostgreSQL suite
  for persistence, repository, or migration changes; see the [core instructions](packages/core/AGENTS.md).
- Keep `tsrs` and `@effect/tsgo` pins compatible. `prepare` patches the compiler used by
  type-check, lint, and the editor; `typescript` is for declaration output.

## Conventions

- `#src/` resolves within the importing package. Import siblings by their package name and use
  explicit `/index` paths. Check official usage with Context7 or Exa before writing against
  a third-party library; prefer current stable releases. Upgrade all `@orpc/*` packages to
  the same exact version: mixed copies silently break `ORPCError` identity. Keep `@effect/*`
  pins aligned with `effect`.
- Use Effect Schema within `packages/`. The example host uses Zod to exercise the adopter path;
  Zod inside `packages/` is for fixtures. Reuse `packages/shared/src/types/schema.ts`: pass
  `rejectUnknownKeys` at decode, use `Schema.StructWithRest` for open shapes, and keep the value
  returned by `toStandardSchema`. Let `asStandardSchema` pass bridged schemas through.
- Use `Schema.optionalKey` for JSON and `Schema.optional` for in-process values. The canonical
  JSON codec reverses that choice; see `packages/core/src/backend/extensions/steps/define-step.test.ts`.
  Annotate the base schema before applying checks. Use `formatSchemaFailure` for readable errors,
  without `reportInput`, and `packages/shared/src/types/timestamp.ts` for timestamp conversion.
- Use `JsonValue`, `JsonObject`, and `isJsonObject` from `packages/shared/src/types/json.ts` at
  JSON boundaries. Use `celStringLiteral` for values embedded in CEL. Never log payloads or
  include rejected values in errors.
- Use es-toolkit subpath imports for plain data; use `es-toolkit/fp` for pipelines and namespaced
  operators for Effect values. Keep two plain data calls direct; use a pipeline for three or
  more steps or when nesting reads inside-out. Use `Map` for mutable traversal state or
  user-authored keys. Object-based `groupBy`, `keyBy`, and `countBy` are for developer-controlled keys.
- Use `omitUndefined` to omit undefined fields and `omitBy(..., isNil)` when null also goes.
  Widen optional public and internal inputs with `| undefined` when callers may pass it.
  Reuse `compact`, `isNotNil`, `compareText`, `isBlank`, `mapOrSame`, and `mapValuesOrSame`.
- Name the first object parameter `input`, trailing optional object `options`, and context
  `context`. Declare return types on hooks or factories with more than five fields.
  Prefer typed helpers over unsafe casts. `scripts/lint/conventions-plugin.ts` holds enforced
  conventions and their preferred replacements.
- Prefer explicit inputs and existing injection seams to module mocks. Test workers share a
  module graph. Import `vi` from `vitest`; use `vi.hoisted` for values a hoisted factory reads,
  or `vi.doMock` before a case-local dynamic import. Keep test-only seams out of production.
- Tighten contracts directly without legacy shims. Actions must keep working by ID: use
  additive keys and output paths, or add a new ID and hide the old action.

## Releasing

- Add a changeset for adopter-visible changes. The fixed group in `.changeset/config.json` keeps
  core, client, plugins, agent, and shared in lockstep; only the first three publish. Retain
  their workspace dev dependencies, the plugins' `@wfgraph/core` peer range `*`, and
  `onlyUpdatePeerDependentsWhenOutOfRange`.
- Preserve `.github/workflows/release.yml`'s filename; npm binds trusted publishers to it.
  Keep versioning, packing, and publishing separate. Only the publish job gets `id-token: write`;
  it uploads prebuilt tarballs and must not use `setup-node` with `registry-url`.
  Keep the Changesets action and CLI major versions compatible.
- The first publish of a new package requires an authorized manual release before configuring
  trusted publishing. PR previews run through `.github/workflows/preview.yml`; use commit SHA URLs.

## Documentation

- Give each fact one home: domain vocabulary in `CONTEXT.md`, decision rationale in an ADR,
  current host usage in the manuals, and a caller invariant in the smallest relevant module
  header. Record a changed decision with a dated amendment; use Git history for retired ADRs.
- Update existing docs when behavior changes. Keep paths and identifier names current. Add
  Markdown docs only when requested; write without emojis.
- Published skills in `packages/core/skills` and `packages/plugins/skills` cover routing,
  invariants, and common mistakes. Keep copy-paste examples in the host manuals.
  `_artifacts/` is the shared planning record. Update `metadata.library_version` through
  `pnpm exec intent validate --set-version <version>` when refreshing the target version.
