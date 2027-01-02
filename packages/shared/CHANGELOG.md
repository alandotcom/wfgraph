# @wfgraph/shared

## 4.6.0

No changes in this release.

## 4.5.0

No changes in this release.

## 4.4.0

No changes in this release.

## 4.3.0

No changes in this release.

## 4.2.0

No changes in this release.

## 4.1.2

No changes in this release.

## 4.1.1

No changes in this release.

## 4.1.0

No changes in this release.

## 4.0.0

### Major Changes

- [#294](https://github.com/alandotcom/wfgraph/pull/294) [`f1440cc`](https://github.com/alandotcom/wfgraph/commit/f1440cc292b478b6f5353adc17880fa4eb2c8df5) Thanks [@alandotcom](https://github.com/alandotcom)! - Redesign the editor workspace around Canvas Reveal and generalized Groups

  The editor's resizable sidebar is replaced by Canvas Reveal, a panel that floats
  over the right side of the canvas in Draft, Runs, and Changes. Browse summarizes
  the selected step, Condition, Lifecycle Node, Event Split, Group, run, or change,
  and Focus holds its complete editor, a run node's evidence, or its field-level
  differences. On a canvas 1024px or wider, a handle on the panel's left edge
  resizes Browse and Focus by pointer or keyboard, and the browser remembers each
  width. The query string names the open workspace, run, comparison, and Group,
  so browser Back and Forward move between them and a copied link reopens the
  same view.

  A Group can now hold any two or more steps that meet the version 1 Group rules,
  including side-effecting actions, Waits, and Conditions. The workflow canvas
  shows a Group as one collapsed card with one outlet. The card and summary display
  the Group's description, and the context menu's Edit command opens its editing
  form directly. Entering a Group opens a
  canvas of its members at their stored positions. Members can be dragged, added,
  pasted, duplicated, connected, and deleted. Tidy layout arranges the focused
  members in one undoable edit without moving outside steps. Add step after
  inserts between an outlet and its existing targets; dragging an outlet into
  empty canvas creates a branch without an automatic rejoin. Connections that
  would create a cycle are refused before saving.
  Connecting the card's outlet keeps existing continuation ports or connects from
  terminal non-Condition steps. Unused Condition outlets stay unwired, so an unused
  branch ends the path without running the step after the Group. Grouping never changes what a run executes. Runs shows a Group's run status and step counts, and Changes
  counts Group edits as Organization changes. Publish refuses a Group that breaks
  the rules listed in `docs/embedding.md` ("Groups"). A draft save refuses Group
  membership errors and edges that touch a Group frame, and a draft that breaks only the Publish rules still saves
  and runs. The build agent and MCP authoring keep existing Groups
  valid and cannot create a Group or ungroup one.

  On a phone, Draft, Runs, and Changes use a sequence of sheets. A Workflow
  Builder there can inspect objects and edit the configuration of existing steps,
  and cannot add, move, delete, connect, group, or ungroup steps.

  A Group's config is now empty. Graph decoding refuses every config key, so a
  draft or published version that still stores `direction`, `entryNodeIds`,
  `exitNodeIds`, or `outletHandle` in a Group's config fails to load. This
  release ships no migration for those keys.

### Minor Changes

- [#215](https://github.com/alandotcom/wfgraph/pull/215) [`a39fdbe`](https://github.com/alandotcom/wfgraph/commit/a39fdbee8ce9b2ec67a61cc4a82f0536142537f1) Thanks [@alandotcom](https://github.com/alandotcom)! - Render the agent's working-out with assistant-ui's own thread elements

  The panel folded reasoning and tool calls into one hand-written "Thinking"
  disclosure, which in practice held tool calls alone: the model request asked for
  a reasoning effort but never for a reasoning summary, so no reasoning text was
  ever streamed. Each row was named after the function that ran, so a turn that
  searched the catalog five times drew five copies of "Read list_actions."

  Reasoning now streams and is drawn by assistant-ui's step-panel design, vendored
  under `components/agent/elements` from their Base UI registry: a "Thinking"
  disclosure holding one titled step per passage, open while the turn runs and
  settled to how long it took. Tool calls fold under a count beneath it, and each
  row is named by what the call asked for ("Searched actions for "slack""),
  derived from the tool and the arguments the model wrote. A write tool's own
  sentence still wins once it settles.

  The panel also gains an expand control that covers the editor with a centred,
  reading-width card, and returns to the canvas on Escape, on a click outside, or
  when the panel is closed.

  A read tool's `tool-result` stream part now carries no `summary`, where it
  previously carried a sentence built from the tool's own name. A turn that fails
  mid-stream now reaches the panel as the message's own incomplete status rather
  than as a synthetic tool call.

- [#181](https://github.com/alandotcom/wfgraph/pull/181) [`cbd75a8`](https://github.com/alandotcom/wfgraph/commit/cbd75a8e57b27d242ffededcd1d866d92fa377f1) Thanks [@alandotcom](https://github.com/alandotcom)! - Show a connection's stored value as the placeholder for the config field that falls back to it. Resend's From, and Twilio's From Number and Messaging Service SID, are optional on the node and the handler reads the connection when they are blank; the editor now says which value that is instead of drawing a generic example.

  An action config field declares the fallback with `connectionDefaultKey`, naming one of the integration's own credentials, held to that set by the type. `checkIntegration` refuses a key the integration does not declare and refuses a `password` one, since the browser holds a mask in place of a secret. That declaration is also the allowlist for the new `connectionDefaults` on a connection summary: a stored value no field names never reaches the editor.

  Also fixes a template field redrawing only when its text changed, which left a stale placeholder on screen after the value behind it moved.

- [#176](https://github.com/alandotcom/wfgraph/pull/176) [`ba1046a`](https://github.com/alandotcom/wfgraph/commit/ba1046a97333d6e0ab7989d828489673315a5944) Thanks [@alandotcom](https://github.com/alandotcom)! - A workflow version records which of two kinds it is. `workflow_versions` gains a `kind` column holding `published` or `draft_snapshot`, and its `version` number is nullable because a snapshot has none. A published version is what Publish creates and what `published_version_id` points at. A draft snapshot is the frozen canvas graph a draft run pins itself to; it stays out of the version history, out of the next-version number, and out of the Event subscription index. PostgreSQL needs a migration. A SQLite database migrates itself on open, rebuilding the table with its foreign keys intact.

  `workflow.execute` takes an optional `graph` of `"published"` or `"draft"`. An absent field means published, which is what every existing caller sends and what every Event start runs.

  Every run a client reads carries `versionKind` and `versionNumber`, on the two run-list procedures and on the run summary that `getExecutionLogs` returns. Run history can then name the graph a run executed: the draft, or the published version by its number.

- [#303](https://github.com/alandotcom/wfgraph/pull/303) [`1dd921e`](https://github.com/alandotcom/wfgraph/commit/1dd921e80f0938b9a8c0605932aac9a800da480c) Thanks [@alandotcom](https://github.com/alandotcom)! - Expose current tracked Entity State as a virtual template source when Entity Eligibility is configured. Each consuming node resolves its referenced fields immediately before execution, shares that snapshot with before-node Eligibility, and retains only projected values for durable replay.

- [#305](https://github.com/alandotcom/wfgraph/pull/305) [`6a353f1`](https://github.com/alandotcom/wfgraph/commit/6a353f102bad16b193bbac256617d0f7dc484b37) Thanks [@alandotcom](https://github.com/alandotcom)! - Show Event descriptions throughout the editor, derive readable field labels from property keys, and use JSON Schema `title` as an optional label override and `description` as help text across Event payloads, Action forms, references, agent tools, and built-in integrations.

- [#346](https://github.com/alandotcom/wfgraph/pull/346) [`e977201`](https://github.com/alandotcom/wfgraph/commit/e9772018c92e846df4869a02c2061fa9aec6e2df) Thanks [@alandotcom](https://github.com/alandotcom)! - Several run, connection and editor states that were spread across flags and separate writes now hold together.

  Every path that ends a run commits its timeline entry in the same transaction as the write that ends it: a traversal's terminal record, a run the executor fails outside any node or for a missing version, an operator cancel, and a supersede. A crash between the two writes used to leave an ended run with no `run_completed`, `run_failed`, `run_cancelled` or `run_superseded` entry. Because a supersede can no longer be half recorded, `failedToSupersede` is gone from the manual start response and from start, delivery and cron outcomes. A run ended by a cancel, a supersede or a direct terminal insert now records a duration, and the Runs view reads every unfinished node of an ended run as cut off, whatever the run ended in.

  A refresh claim on an OAuth connection is taken only from the state its caller read and is released back to that state, so a credential read that started before a connection was marked `reauthorization_required` can no longer return it to connected, and a reconnect that fails before its code exchange leaves it needing reauthorization. A Cancel Event now reaches its Entity's in-flight runs whatever the workflow's Published mode is now, so a run started in live mode is still cancelled after the workflow switches to test. This also lets a published workflow's Cancel Event reach Draft runs of that Entity, which it did not before. A delay Wait reads only the keys its declared timing owns, so a duration Wait no longer waits for a stale `waitUntil`.

  The run status `pending`, which no write stored, is removed from `WORKFLOW_EXECUTION_STATUSES`, and the run status in the logs summary and status poll contracts is typed by that list. Migrations on both backends add checks that tie each row's columns to its state: run, wait, node log and subscription vocabularies, run mode and start source on PostgreSQL as SQLite already had them, a schedule row's lease columns, a step memo's value and failure count, a wait row's wake, at most one wait row per Wait node in a run, a connection's refresh claim, and an OAuth attempt's mode and result. The version a workflow publishes can no longer be deleted while the workflow points at it. Every current writer satisfies these checks.

  In the editor, a save failure is reported once and stays on the workflow it happened on, an interrupted node drag ends and moves back, reopening a workflow shows an edit its save still carries, Run stays busy until a started run is read, an agent turn's graph lands on the Draft from any view, and the draft and workflow-list subscriptions reconnect after the server ends them normally.

- [#231](https://github.com/alandotcom/wfgraph/pull/231) [`321b8af`](https://github.com/alandotcom/wfgraph/commit/321b8afac9494774786308e91cb43efdb0c8add1) Thanks [@alandotcom](https://github.com/alandotcom)! - Move parked runs to another published version

  An adopter can now move a run that is parked on a Wait from the version it
  pinned to another published version of the same workflow, through
  `workflow.previewMigration` and `workflow.migrateExecutions`. A delay Wait now
  parks on a signal-interruptible timeout, and a Wait's output reports `hops`, how
  many times the run parked at that node.

  An adopter with parked runs drains them before upgrading to this release. Wait
  step ids and the delay park changed, so a run parked under an earlier release
  resumes into a handler that has none of the steps it parked under.

- [#157](https://github.com/alandotcom/wfgraph/pull/157) [`dea6043`](https://github.com/alandotcom/wfgraph/commit/dea6043a2455cda99058ac23d6e4421751c1e606) Thanks [@alandotcom](https://github.com/alandotcom)! - Add config fields whose shape the node's connection answers. Two field types join the vocabulary: `provider-select` draws a dropdown over what the connection lists, and `provider-fields` draws one input per value the current selection declares, stored as one JSON object under the one config key. An integration declares what each asks under `configOptions`, keyed by the name a field's `optionsSource` uses, and `checkIntegration` refuses a field wired to a provider that cannot answer it.

  The editor asks over `integration.configOptions`, which resolves the connection's credentials server-side the way the connection test does. Credentials never reach the browser, and neither does a failed request's own exception text. A provider refusing is an answer rather than an error, so the sentence it wrote is what the panel shows. Every provider-backed field falls back to the plain control it replaces, so a missing connection, a grant too narrow to read, or a provider that is down never leaves a builder unable to type the value themselves.

- [#157](https://github.com/alandotcom/wfgraph/pull/157) [`dea6043`](https://github.com/alandotcom/wfgraph/commit/dea6043a2455cda99058ac23d6e4421751c1e606) Thanks [@alandotcom](https://github.com/alandotcom)! - Pick a Resend template from the connection instead of typing its id. The Send Email action's Template field lists the account's own templates, drafts labelled as such, and the Template Variables field draws one input per variable that template declares. A variable Resend has a fallback for is prefilled with it and left out of what is sent, so Resend applies it; a variable with no fallback is marked required, because Resend refuses the send without one.

  Reading templates needs Resend's full-access grant, which its own scope vocabulary offers nothing narrower than. A send-only connection says so in the field and keeps the plain id input, so nothing that worked before stops working.

  A provider may report a field as `required` on `ConfigOptionField`, which the editor draws as a required input.

  Fixes an OAuth adapter's granted-access label being able to fail a token refresh: `grantedAccessLabel` is what a dialog draws, so a scope the adapter cannot word now answers nothing rather than turning a working grant into one an operator has to reauthorize.

- [#176](https://github.com/alandotcom/wfgraph/pull/176) [`ba1046a`](https://github.com/alandotcom/wfgraph/commit/ba1046a97333d6e0ab7989d828489673315a5944) Thanks [@alandotcom](https://github.com/alandotcom)! - `workflow.execute` takes an optional `expected` of `{ versionId, mode }`. A
  published run carries what the run dialog displayed, and the server refuses the
  run with a `CONFLICT` when the published version or the workflow's Published
  mode has moved since. Without it, a dialog left open across a publish or a mode
  change starts a run against a graph or a set of recipients nobody saw. A draft
  run sends no `expected`, because it reads the canvas. The editor sends the key
  for every published run it offers.

  A draft snapshot is reused for a repeated run of an unchanged canvas only once
  an Execution references it. An unreferenced snapshot belongs to the request that
  inserted it, which can still release it when a later gate refuses the start, so
  handing that row to a concurrent request would let one run pin a version id the
  other is about to delete.

- [#175](https://github.com/alandotcom/wfgraph/pull/175) [`351ff6b`](https://github.com/alandotcom/wfgraph/commit/351ff6bd22b8d007905beda8c1e564cbf173d962) Thanks [@alandotcom](https://github.com/alandotcom)! - A publish refused because publication moved now says so in a form the editor can act on. The two refusals carry a machine-readable code beside their sentence: `workflow_publish_stale` when the version the draft was reviewed against is no longer current, and `workflow_already_published` when the graph offered is the one already published. Each stays a 409 over oRPC and over HTTP, keeping the wording an operator reads. `@wfgraph/shared/rpc/error-codes` is the one home of those codes, which both ends import.

  The editor branches on the code. A stale refusal closes the obsolete review, re-reads the workflow's publication state and version history, and asks the operator to review again, with the canvas still holding the draft. An already-published refusal closes the review and reports that there were no changes to publish. Every other publish failure behaves as before, including the toast it has always raised.

  `ApiError` in `@wfgraph/client` carries the `code` an oRPC failure arrived with, alongside the status and message it has always had. `code` is set when the payload carries one as a non-empty string, and stays unset otherwise.

- [#308](https://github.com/alandotcom/wfgraph/pull/308) [`39db189`](https://github.com/alandotcom/wfgraph/commit/39db189784b927b438add117a7dc30a40af9c4ea) Thanks [@alandotcom](https://github.com/alandotcom)! - Expose tracked Entity State to text autocomplete and Condition nodes without requiring Entity Eligibility. Each consuming node resolves only the referenced fields, and a before-node Eligibility check shares that snapshot when configured.

### Patch Changes

- [#326](https://github.com/alandotcom/wfgraph/pull/326) [`533a5f3`](https://github.com/alandotcom/wfgraph/commit/533a5f3a1f0d3b1454e6cc969d6a7199d5532084) Thanks [@alandotcom](https://github.com/alandotcom)! - Compare Event Split outlets by their normalized Event names when validating joins, matching execution routing and avoiding false rejections of equivalent outlets.

- [#195](https://github.com/alandotcom/wfgraph/pull/195) [`a4ea00d`](https://github.com/alandotcom/wfgraph/commit/a4ea00dc09c27261e3c9db321fc4efc7fb3548fa) Thanks [@alandotcom](https://github.com/alandotcom)! - Bump es-toolkit to 1.52 and import it by subpath. The published option types now declare `| undefined` on their optional properties, which matters to an adopter compiling with `exactOptionalPropertyTypes`: a maybe-undefined value can now be passed straight into an optional field instead of being filtered out first.

- [#218](https://github.com/alandotcom/wfgraph/pull/218) [`9b06194`](https://github.com/alandotcom/wfgraph/commit/9b06194403dadd6c12c47ec7d7d7cb1471625832) Thanks [@alandotcom](https://github.com/alandotcom)! - Improve large workflow canvas fitting, navigation, layout spacing, and description access.

- [#216](https://github.com/alandotcom/wfgraph/pull/216) [`66e79c9`](https://github.com/alandotcom/wfgraph/commit/66e79c9a4997f3df78ac92bd94d5850fe845c45b) Thanks [@alandotcom](https://github.com/alandotcom)! - Show external MCP edits live on a clean open workflow canvas, preserve local
  edits when revisions conflict, and refresh workflow lists after MCP creation.

- [#202](https://github.com/alandotcom/wfgraph/pull/202) [`0de5068`](https://github.com/alandotcom/wfgraph/commit/0de50684125dee7df6f2cc406fc856a1d00b7ab5) Thanks [@alandotcom](https://github.com/alandotcom)! - Render closed-set action inputs as select fields when their JSON Schema uses union branches.

- [#157](https://github.com/alandotcom/wfgraph/pull/157) [`dea6043`](https://github.com/alandotcom/wfgraph/commit/dea6043a2455cda99058ac23d6e4421751c1e606) Thanks [@alandotcom](https://github.com/alandotcom)! - A node missing a value its template needs is now a blocking issue, so it carries a badge on the canvas, counts in the status strip, and stops a publish. Previously the config panel marked the empty input red while the canvas said the node was fine and publish let it through.

  The shared collector cannot raise these: which variables a provider has no default for is the operator's own connection to answer. The editor asks that question for every node rather than only the open one. Passive badges and issue counts stay quiet while an answer is pending, because absence is not evidence that a value is missing. Run and Publish recheck the exact current nodes and wait for every answer; a failed check blocks the action instead of letting an unverified workflow through.

- [`d4527c3`](https://github.com/alandotcom/wfgraph/commit/d4527c3c3fcefe7ed710ed5d713495067b2ee6f5) Thanks [@alandotcom](https://github.com/alandotcom)! - Update the remaining runtime, integration, UI, and development dependencies. Raise the supported Hono and Inngest peer ranges to match the tested releases.

- [`d5d271f`](https://github.com/alandotcom/wfgraph/commit/d5d271fd3e70886a5db62e9f3577d5765c5ea13c) Thanks [@alandotcom](https://github.com/alandotcom)! - Update Effect to 4.0.2, oRPC to 2.0.0-beta.43, and TanStack dependencies to their current releases.

  Generated OpenAPI documents now use OpenAPI 3.2. Effect's AI spans use the updated OpenTelemetry GenAI attribute names, including `gen_ai.provider.name`.

## 3.1.1

## 3.1.0

## 3.0.0

### Patch Changes

- [#148](https://github.com/alandotcom/wfgraph/pull/148) [`01da8e0`](https://github.com/alandotcom/wfgraph/commit/01da8e01080e2c7847f4d43663f9552515a76d06) Thanks [@alandotcom](https://github.com/alandotcom)! - Stop sending start and result payloads on the run-list procedures.

  `getExecutions` polls every two seconds while the Runs tab is open, and
  `getExecutionsGlobal` pages the dashboard. Neither list paints `input` or
  `output`, yet both selected those JSONB columns and redacted them on every
  answer. Payloads stay on `getExecutionLogs`, which is fetched for the one open
  run.

## 2.5.0

## 2.4.0

## 2.3.0

## 2.2.3

## 2.2.2

## 2.2.1

## 2.2.0

## 2.1.0

### Minor Changes

- [#115](https://github.com/alandotcom/wfgraph/pull/115) [`4f34676`](https://github.com/alandotcom/wfgraph/commit/4f34676d7049a9a2577e873c1a79da9a89d43e09) Thanks [@alandotcom](https://github.com/alandotcom)! - Let an action declare `sideEffect: true` when running it changes something
  outside the workflow, and hold a Group to lookups on that answer. `defineAction`
  and an integration's action literal both take the field, it defaults to `false`,
  and it reaches the browser on the extension catalog. The seven writes the
  built-in plugins ship now declare it, so grouping a Send Email or a Delete User
  is refused rather than accepted against the Group contract.

  Fix two Group defects on the canvas. Deleting a frame with the Delete key left
  its interior edges and any collapsed inlet edge in the graph naming steps that
  were gone, which the next save refused. An edge running from one frame's exit
  into another frame's entry painted on the two members instead of the two frames,
  so auto-layout read the frames as unconnected.

  Cut some of the canvas render cost. A graph whose nodes were left out of the
  order React Flow wants paid a re-sort and an allocation on every render, drag
  frames included, and grouping a second selection, ungrouping one of two frames,
  and pasting a frame each left it that way; all three now keep the order. The
  painted edges also come back as the array they went in as for a graph with no
  frame, though one holding a frame still rebuilds them per node change.

- [#114](https://github.com/alandotcom/wfgraph/pull/114) [`2565518`](https://github.com/alandotcom/wfgraph/commit/2565518e5e16dea7f6ada86ccbb642a696d190b0) Thanks [@alandotcom](https://github.com/alandotcom)! - Allow AND-joins: two parallel action nodes can both feed one next step. Fan-out was already concurrent; saving and the canvas now accept multi-incoming edges when every predecessor completes successfully, with Wait-on-arm, Started↔Canceled, and exclusive-branch joins still refused.

### Patch Changes

- [#115](https://github.com/alandotcom/wfgraph/pull/115) [`4f34676`](https://github.com/alandotcom/wfgraph/commit/4f34676d7049a9a2577e873c1a79da9a89d43e09) Thanks [@alandotcom](https://github.com/alandotcom)! - Paint every edge with the canvas edge after a reload. A saved graph came back
  with no edge type on it, since the persisted edge attributes drop the editor's
  own keys, and React Flow answers a type it cannot resolve with its built-in
  bezier edge. A refresh therefore replaced the rounded orthogonal path with a
  plain curve until the next time the edge was drawn by hand.

  The canvas now names its edge once, through React Flow's `defaultEdgeOptions`,
  and no edge carries a type of its own. How an edge draws is one decision in one
  place, so a new edge cannot be built without an answer and no stored graph can
  carry a stale one.

  The persisted graph carries structure and geometry alone. A node's `selected`
  and `dragging` and an edge's `selected` were written to the wire and belong to
  whoever is looking at the graph, so they are gone from both directions.

## 2.0.2

## 2.0.1

## 2.0.0

## 1.0.0

## 0.3.0

## 0.2.0

## 0.1.0

## 0.0.2

## 0.0.1
