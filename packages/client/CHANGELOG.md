# @wfgraph/client

## 4.6.0

No changes in this release.

## 4.5.0

No changes in this release.

## 4.4.0

### Patch Changes

- [#369](https://github.com/alandotcom/wfgraph/pull/369) [`855d95a`](https://github.com/alandotcom/wfgraph/commit/855d95a5cad1646c3476981a0483fd87e961ccdd) Thanks [@alandotcom](https://github.com/alandotcom)! - The editor is built on React Flow 13. The canvas keeps the light palette, card-over-edge stacking and Fit view margin it had on React Flow 12.

## 4.3.0

### Minor Changes

- [#367](https://github.com/alandotcom/wfgraph/pull/367) [`941e1df`](https://github.com/alandotcom/wfgraph/commit/941e1df435e921cdba749cd3c2cb08dc1e2b9ba9) Thanks [@alandotcom](https://github.com/alandotcom)! - The build agent now lives in a panel floating over a bottom corner of the editor's canvas, with its conversation above the prompt line. The status strip gains an Agent button at its right end: it, Cmd+J (Ctrl+J) and the palette's Show agent and Minimize agent open the panel and tuck it back into the button, and Minimize and Escape tuck it too, keeping the conversation and a turn in progress. While the panel is tucked the button reads "Agent is working" during a turn and shows a dot once a reply lands. The panel sits beside the Inspector card and the review sheet, so neither covers it, and it stays open while the agent's edits land. The panel draws no wider than leaves the graph 240px beside it, past the outline or the zoom controls, and returns to the width the person chose as the Inspector or the sheet closes. Where the review sheet leaves no such room even at 320px, the panel hides until the sheet closes and the Agent button does nothing meanwhile. Opening a workflow, Fit view and every camera placement keep the steps clear of the open panel, and opening it brings out any step it covers. Expand grows the panel into a dialog centred over the dimmed editor for a long conversation, and Escape or Collapse returns it to the floating panel with the conversation and any unsent text intact. A person resizes the panel by dragging its inner edge, its top edge or the corner between them, or with the arrow keys on either edge, from 320px up to half the canvas's width and the canvas's height. Dragging the panel's header moves it, and on release it snaps to the nearer of the canvas's two bottom corners, clear of the zoom controls in the bottom-left. The browser keeps whether the panel is open, its size and its corner across workflows and reloads. While the review sheet is open the panel's prompt line is disabled, since the draft refuses edits then. The prompt line no longer shrinks to a one-line pill at rest. Phones are unchanged.

### Patch Changes

- [#367](https://github.com/alandotcom/wfgraph/pull/367) [`e4c1488`](https://github.com/alandotcom/wfgraph/commit/e4c14883808b14f2936bb3364b7597e8601c02be) Thanks [@alandotcom](https://github.com/alandotcom)! - Fit view now keeps the graph clear of the agent's open panel, the Inspector card, the review sheet, the floating outline and the minimap.

## 4.2.0

### Minor Changes

- [#356](https://github.com/alandotcom/wfgraph/pull/356) [`9c446a7`](https://github.com/alandotcom/wfgraph/commit/9c446a76031d84765845cdd5cbf05bc9708df172) Thanks [@alandotcom](https://github.com/alandotcom)! - A host action can link the editor to a page of the host's own, and that page can read the node it was opened for.

  `defineAction` takes `links: [{ label, url }]`. The editor lists them in Canvas Reveal for the selected node, at Browse and at Focus, and opens each in a new tab, writing the open workflow's id and the node's id into the url's `{workflowId}` and `{nodeId}` placeholders. A url is an absolute path starting with `/` or a URL starting `http://` or `https://`, with no control character and with a placeholder only in the path, query or fragment, and `defineAction` throws at startup for any other url, a blank label, or a label another link of the same action already has. Following a link starts a save of any edit still waiting on autosave.

  `app.workflows.readDraftNode({ workflowId, nodeId })`, also on `createWfGraphRunner`, answers one node of the saved draft, or `null` when the workflow or node does not exist. The answer holds the node's label, action id and draft revision, and for a node running a host action, one field per input the action declares and the node stores, read the way the engine reads it: a template split into text and step or Entity references, the rows of a `key-value` field with each row's value split the same way, or a value handed to the step as stored, such as a number or a `literal` field. An input named `actionType` or `integrationId` answers no field, because the step never receives it, and any other node answers no fields. It applies no `auth`, so a host page authorizes the reader first. `workflows` is a new required member of the `WfGraphApp` type, so a host that builds its own object of that type around `createWfGraphApp`, for example to wrap `fetch` or `dispose`, must forward `workflows` as well or fail to type-check. Together they let a host build a page such as an email preview. See "Action links and draft reads" in `docs/embedding.md`.

- [#362](https://github.com/alandotcom/wfgraph/pull/362) [`1e9cb68`](https://github.com/alandotcom/wfgraph/commit/1e9cb68313a07d2a7fe88d27df650d4a477c1c18) Thanks [@alandotcom](https://github.com/alandotcom)! - The editor is easier to read and to operate.

  - The canvas fills the editor. The outline floats over its top left as plain rows listing every step, scrolling inside itself, and `[` hides and shows it. An outline row and its canvas card answer the same clicks, keys and context menu, and with several steps selected the context menu names the count, such as "Delete 2 steps". Selecting something opens the Inspector, one card floating at the canvas's right edge, whose header names the step and holds its commands and Close; it closes when the selection clears, on Close, or on Escape. Nothing in the editor scrolls by itself when a step is added or selected. The build agent rests as a one-line pill at the bottom of the canvas that grows into the full prompt when clicked, with its conversation opening above it, and once grown it offers the selected step as a chip to attach. Cmd+J (Ctrl+J), the Hide agent control on the pill and the command palette hide the agent and leave a small Show agent control that marks a running turn or an unread reply; the choice is kept in the browser across workflows. Below 900px the outline is the main view and Map shows the canvas.
  - The Workflows page lists one-line rows with one State column (Live, Test, Paused or Never published), a page title, and an error state when a list cannot load. A row with failed or waiting runs shows their counts, and each count filters All Runs to them.
  - A run is titled by its Entity, such as "Patient pat_20418", with the Event that started it and its start time beneath. A step that a test run skipped reads "Skipped (test run)", and a failed step names its cause and the Connection to repair. A refused Run draft stays in its dialog and says which fields are wrong.
  - Editor shortcuts no longer run behind an open dialog or in a text field, dialogs take and return focus, two-finger scroll pans the canvas, and the command palette ranks a command's own name first and finds step types.
  - Add step joins the Started path when it has one open end, a Wait offers common durations, Event pickers list the host app's Events first, and Run draft opens on a sample Event.
  - Publish opens one review sheet that lists each edit in the order the workflow runs, with where it sits and the changed words marked, and ends in the decision to publish. It replaces the Changes view and the Publish dialog. Version history shows what each past version changed in the same sheet.
  - Selecting a step in Draft shows one always-editable form of its settings, what it does first and its Notes last, with one label per field, longer help behind an info icon, and each issue beneath the field it names. The Start shows its rules as one form the same way. The Inspector's title is the step's, Group's or Start's name: click it and type to rename, Enter to keep the name and Escape to put it back. No form has a Label field. Disable, Duplicate and Delete are in the Inspector header's menu and the context menu, and the issue list's Edit opens the step at its field. A template field says that typing @ inserts a value.
  - A run of the draft that is waiting on a timed Wait offers Continue now, which ends that Wait as if its time had come so the run goes on. A run of a published version never offers it.
  - Status text clears 4.5:1 contrast, focus rings are full strength, and overlays share one scrim that darkens in both themes.

  A refused Publish or Run draft calls a Start or Cancel filter what the Start's form calls it, “Only start when” or “Only stop when”, and gives an Event's label where it used to print the Event's type key, so an unfinished rule in a filter shared by several Events reads "“Only start when” has a rule that is not finished. Finish the rule, or remove it." An unfinished rule says what it is missing, such as "A value is required."

  Fixes: duplicating a workflow that contains a Group no longer fails, a Wait Duration that cannot be read is a blocking issue, and deleting a Connection no longer rebinds its steps to another Connection.

  The build agent uses the step numbers the editor prints and reads what a test run does at each step from the workflow's own settings. `read_workflow` and `read_nodes` give each step its `stepNumber` and give an action step its `testRun`, the note under a message names each attached step by number and label, and a host runner's `turn.selectedNodes` carries `stepNumber`. `validate_workflow`, in the chat and over MCP, also answers `steps`: each numbered step's `id`, `stepNumber` and `label` in run order. When the model writes a tool call whose arguments are not valid JSON, the agent tells it so and runs that model step once more, in the built-in runner and in `streamAgentTurn`; a second such call in the same turn ends the turn with an error.

  Each run that `getExecutions`, `getExecutionsGlobal` and `getExecutionLogs` return carries `entity`: the tracked Entity's `type` and `id`, or null when the workflow tracks no Entity. Each wait that `getExecutionLogs` returns carries `waitType`, `delay` or `event`. The new `workflow.continueWait` procedure, which takes `run.manage`, ends one waiting park of a draft run as if its time had come and refuses a run of a published version.

  Each workflow that `getAll` and `subscribeList` return carries `runCounts`: `failedRecently`, the failed runs among the newest 50 its run list shows, and `waiting`, its runs waiting now. `subscribeList` reads the counts every ten seconds, so a run that fails or parks reaches a new snapshot within that time.

  A run that fails because the host found no Entity, or because its resolver failed, records that failure on the node whose data needed the Entity, so `getExecutionLogs` answers an error log for that node.

  The built-in integrations' setting "Test Mode Behavior" is labeled "In test runs". Its key and values are unchanged. Their field placeholders no longer show a `{{NodeName.field}}` syntax the editor does not read.

### Patch Changes

- [#356](https://github.com/alandotcom/wfgraph/pull/356) [`9c446a7`](https://github.com/alandotcom/wfgraph/commit/9c446a76031d84765845cdd5cbf05bc9708df172) Thanks [@alandotcom](https://github.com/alandotcom)! - Settings summaries in Canvas Reveal's Browse level, condition summaries, and the value chips of a set comparison name a template reference by its source step's current name, or by the catalog label of the workflow's tracked Entity. A reference to an Entity the workflow does not track keeps its stored label, as its badge in the editor does. They used to show the label stored inside the reference, which still held a step's old name after the step was renamed. The workflow issue raised when a step reads one that is not upstream of it now names the referenced step the same way, and a referenced step with no label and no action reads "Action", "Lifecycle" or "Node" where it read the node id. A broken reference to the tracked Entity, and the server's validation message about an Entity reference, name the Entity by its catalog label. A broken reference to the tracked Entity inside a Condition names the Entity by its catalog label too.

## 4.1.2

No changes in this release.

## 4.1.1

No changes in this release.

## 4.1.0

### Minor Changes

- [`98e86ed`](https://github.com/alandotcom/wfgraph/commit/98e86ed9c4418cc9307cce6a923ebf5521e98462) Thanks [@alandotcom](https://github.com/alandotcom)! - The Agent panel now sends the nodes selected on the canvas with each message, so "change this step" names a step. `agent.chat` takes a required `selectedNodeIds`; the built-in agent names the selected nodes' labels and ids under the newest message, and a host's `agent.runner` receives them as `turn.selectedNodes`.

- [`d21f226`](https://github.com/alandotcom/wfgraph/commit/d21f22644e7b16d865625e0588d708cea7c861c4) Thanks [@alandotcom](https://github.com/alandotcom)! - Each finished build agent reply now has a Copy button, and the newest reply has a Retry button that asks the agent again from the message before it.

- [`4f9995a`](https://github.com/alandotcom/wfgraph/commit/4f9995acb8f527ac4d9a5339c779d6fb8fd33870) Thanks [@alandotcom](https://github.com/alandotcom)! - The Agent panel keeps each workflow's conversation in the browser's `localStorage` and restores it when the editor opens that workflow again, so a reload or a trip to another workflow no longer loses it. A "New conversation" button in the panel header clears the thread and its stored copy. When storage is blocked or full, the panel keeps the thread in memory for the life of the page.

- [`77ca8f6`](https://github.com/alandotcom/wfgraph/commit/77ca8f61388be25869381c88bcf540af6d297bab) Thanks [@alandotcom](https://github.com/alandotcom)! - The build agent now remembers what its earlier turns did. Each assistant message in `agent.chat`'s `messages` may carry a `record`: its tool calls with their outcomes, the ids and labels of the nodes it added, changed and removed, and whether it was stopped or ended on an error. The Agent panel builds the record as a turn streams, and the built-in agent writes it under that message's text for the model. A turn the person stopped is now sent as an assistant message saying so, where it used to leave two user messages in a row.

- [`9a4cf73`](https://github.com/alandotcom/wfgraph/commit/9a4cf73f60569fd6253431272c7830cb50cb1247) Thanks [@alandotcom](https://github.com/alandotcom)! - A finished build agent turn that edited the workflow now says under it what it changed, such as "Added 2 steps, removed 1 step", beside an "Undo changes" button that reverts the whole turn through the editor's Undo. The button is disabled once other edits have been made after the turn, and is not offered for a turn restored from an earlier page load, whose undo history the editor no longer holds.

- [`cfb9ca9`](https://github.com/alandotcom/wfgraph/commit/cfb9ca9db90ca7af5df898aee474b6216c5aa276) Thanks [@alandotcom](https://github.com/alandotcom)! - A build agent turn now ends with a `usage` part carrying its model calls, tool calls and token counts (input, cached input, output and reasoning), and the Agent panel shows them in one line under each finished turn. A host's `agent.runner` may emit a `usage` part of its own, which is added to the turn's counts.

- [`ba2beb4`](https://github.com/alandotcom/wfgraph/commit/ba2beb4e5b1a177da36c529bc01df14fa20e0297) Thanks [@alandotcom](https://github.com/alandotcom)! - A build-agent or MCP write no longer re-runs full auto-layout. Steps already on the canvas keep their positions, including ones a person moved by hand, and each step the write added is placed below the step it runs after (or above the step it leads to) and moved right until it overlaps nothing. A graph with no positioned step is still laid out whole.

- [`b779a49`](https://github.com/alandotcom/wfgraph/commit/b779a49e0d7229f35caafe82069a0fa61d9301dc) Thanks [@alandotcom](https://github.com/alandotcom)! - A Condition rule can name the step its field comes from, stored as `$node:<node id>.<path>`, and the engine reads that step's value even where a later step offers the same path. The editor's field picker lists a path two steps offer once under each step and writes the rule naming the one picked. The build agent's `set_condition` takes a `sourceNodeId` per rule, writes the rule naming that step, and refuses a rule without one when more than one step above the Condition offers its path. Publish and a draft run refuse a rule naming a step that is not above the Condition or no longer in the graph. A rule stored with its path alone runs as it did, reading the later step, and the editor warns when more than one step above the Condition offers its path; picking the field again names the step.

- [`4f628a9`](https://github.com/alandotcom/wfgraph/commit/4f628a98b421278669f2e20d94144573a4ffe48c) Thanks [@alandotcom](https://github.com/alandotcom)! - Publish answers with a `warnings` list, and the editor shows each warning after the success toast. A Publish whose version tracks an Entity while runs an untracked version started are still in flight, or the reverse, now warns with the number of those runs: they identify their Entity in the other form, so they finish on their old version and Migration refuses them. The warning never stops the Publish.

### Patch Changes

- [`61f479a`](https://github.com/alandotcom/wfgraph/commit/61f479aaa3b12cda65d0f10c10e94a58e74b2c8d) Thanks [@alandotcom](https://github.com/alandotcom)! - The Agent panel no longer loads images the build agent writes in its reply. A markdown image renders as its alt text, so an address the model was led to write by text injected into the workflow cannot send draft content to another origin when the reply is drawn.

- [`9dcc8ad`](https://github.com/alandotcom/wfgraph/commit/9dcc8adc92a57c70e4f5239d8b1a7378d9abc750) Thanks [@alandotcom](https://github.com/alandotcom)! - A long build agent conversation no longer stops working at its hundredth message. The Agent panel now leaves the oldest messages out of a request once the thread passes the server's message, message-length or request-size limits, keeps the newest message, and says above the composer how many of the oldest messages the agent no longer sees.

- [`1a37203`](https://github.com/alandotcom/wfgraph/commit/1a37203e9a7c4dcfde8ad1575907252567af383f) Thanks [@alandotcom](https://github.com/alandotcom)! - The workflow list's State column reads "Never published" for a workflow with no published version, which runs nothing, where it used to read "Active". This matches the editor's publication badge.

- [`5949a5f`](https://github.com/alandotcom/wfgraph/commit/5949a5f69de820ce10ec4d06c7f4da15c287de23) Thanks [@alandotcom](https://github.com/alandotcom)! - The editor closes its draft-revision stream while the browser tab is hidden and opens it again when the tab shows, so a background tab no longer costs the server a database poll. The stream also stays open across the editor's own saves where it used to reconnect after each one.

- [`8751e88`](https://github.com/alandotcom/wfgraph/commit/8751e88359c4ed62d1a39ca47fa3cb131d614798) Thanks [@alandotcom](https://github.com/alandotcom)! - A graph edit whose save failed is no longer lost when the editor opens another workflow. The editor holds the edit, sends it again after a backoff and when the browser comes back online, and restores it on the canvas with its failure when the workflow is opened again. The resend expects the draft revision the edit was written against, so a draft saved elsewhere in the meantime is reported as a conflict and is never overwritten.

- [`2ca9db3`](https://github.com/alandotcom/wfgraph/commit/2ca9db383727f03572782995d009fe749cec9c8a) Thanks [@alandotcom](https://github.com/alandotcom)! - Deleting an OAuth connection whose grant the provider did not revoke now shows a notice that stays until dismissed, telling the admin to revoke the app's access in the provider's own settings. The editor used to report only "Connection deleted".

- [`84be83b`](https://github.com/alandotcom/wfgraph/commit/84be83bfa446a3bc68ca17743e8d86d1d6464523) Thanks [@alandotcom](https://github.com/alandotcom)! - A dropped connection or a 5xx answer while the editor checks an OAuth authorization no longer closes the provider popup during consent. The editor keeps checking until the authorization finishes or times out. It also reads the connection list again however the check ends, because the grant may have completed after the last answer.

- [`e59dfd0`](https://github.com/alandotcom/wfgraph/commit/e59dfd0549decb6ea1cb88f0ad39d4774d80cb0f) Thanks [@alandotcom](https://github.com/alandotcom)! - A save that the server stored but whose answer never reached the browser no longer becomes a permanent draft conflict. After a draft conflict, or a save with no usable answer, the editor reads the stored draft back. When it holds a graph this editor sent, the editor takes up the stored revision and keeps saving newer edits on top of it. A draft that holds a graph written elsewhere is still reported as "Draft changed elsewhere".

- [`c27b40b`](https://github.com/alandotcom/wfgraph/commit/c27b40b4d65c39bfed5084477fda6d2fca8ced35) Thanks [@alandotcom](https://github.com/alandotcom)! - When a publish is refused because the draft was saved elsewhere during the review, the editor now ends the review and asks for the publish to be reviewed again. The review used to stay open on the old draft revision, so every retry failed the same way. Ending the review lets the newer draft load on a clean canvas, or be reported as "Draft changed elsewhere" beside unsaved edits.

- [`43a255f`](https://github.com/alandotcom/wfgraph/commit/43a255fbb846222f44edd1fd46361b5214c44eb7) Thanks [@alandotcom](https://github.com/alandotcom)! - The Runs view's count of superseded runs now stops at 1,001, and the panel reads a count above 1,000 as "More than 1,000 runs were superseded by newer starts". The count runs on every two-second poll, and it used to read every superseded run a newest-wins workflow had ever produced. On SQLite the count and the default run list now read partial indexes of their own, as they already did on PostgreSQL.

## 4.0.0

### Major Changes

- [#189](https://github.com/alandotcom/wfgraph/pull/189) [`880eccd`](https://github.com/alandotcom/wfgraph/commit/880eccdf67105f40063989f71133a6c2f943af77) Thanks [@alandotcom](https://github.com/alandotcom)! - Replace the host `auth` predicate with a principal-free access-policy contract. `defineWfGraphAuth` gives extracted callbacks contextual types; authentication returns `WfGraphRoles.viewer`, `.editor`, `.admin`, another `WfGraphAccess` policy, or `null`. Unrestricted access is explicit through `WfGraphAccess.all` or `trustWfGraphUpstream()`, and Node and Worker APIs no longer carry principal type parameters.

  The authenticated extension bootstrap now carries every granted operation ID before the editor renders. The editor uses this page-lifetime snapshot synchronously to adapt controls and data requests. Account and policy changes require a page reload, and server-side authorization remains authoritative for every RPC, REST, and OAuth request. Authentication and policy callback failures now produce a sanitized 500 instead of being misreported as a 401 or 403.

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

- [#191](https://github.com/alandotcom/wfgraph/pull/191) [`85d931f`](https://github.com/alandotcom/wfgraph/commit/85d931fd65b004dec9d5d956e13b870af8fd22c3) Thanks [@alandotcom](https://github.com/alandotcom)! - Add read-only workflow version usage diagnostics for active runs, action availability, and catalog drift.

- [#181](https://github.com/alandotcom/wfgraph/pull/181) [`cbd75a8`](https://github.com/alandotcom/wfgraph/commit/cbd75a8e57b27d242ffededcd1d866d92fa377f1) Thanks [@alandotcom](https://github.com/alandotcom)! - Show a connection's stored value as the placeholder for the config field that falls back to it. Resend's From, and Twilio's From Number and Messaging Service SID, are optional on the node and the handler reads the connection when they are blank; the editor now says which value that is instead of drawing a generic example.

  An action config field declares the fallback with `connectionDefaultKey`, naming one of the integration's own credentials, held to that set by the type. `checkIntegration` refuses a key the integration does not declare and refuses a `password` one, since the browser holds a mask in place of a secret. That declaration is also the allowlist for the new `connectionDefaults` on a connection summary: a stored value no field names never reaches the editor.

  Also fixes a template field redrawing only when its text changed, which left a stale placeholder on screen after the value behind it moved.

- [`169ecdb`](https://github.com/alandotcom/wfgraph/commit/169ecdbd88f98b2c9c571a667c41b080f448d36a) Thanks [@alandotcom](https://github.com/alandotcom)! - A workflow's Lifecycle Rules can hold cron schedules that start runs. Each schedule is a 5-field cron expression read in an IANA time zone, and a workflow can hold several. A workflow that tracks an Entity cannot have a schedule: the Lifecycle editor shows that refusal, and Publish refuses the workflow. Publish also refuses a schedule on a graph with an Event Split.

  Publishing a version that declares schedules writes one timer per schedule, due at the schedule's first time after the Publish. The database executor fires a timer when it falls due: it starts a run of the published version with no payload, as a manual run naming no Event would start, and moves the timer to the schedule's next time. A timer claimed late, such as after the workers were down, fires once, for the most recent time it missed. Concurrency treats every scheduled run as being about the workflow itself, so first-wins records a Refused Start for a fire while a run is going and newest-wins supersedes that run. Pausing a workflow deletes its timers and resuming writes them again, due at each schedule's first time after the resume, so a paused workflow skips the times it was paused through. Republishing keeps the timer of an unchanged schedule, and a draft never fires.

  The worker loop and a Worker's Cron Trigger tick claim timers in a lane of their own with one slot, so a host needs no new setting. On PostgreSQL that lane's pass shares the pool with the others, so a loop at its defaults can hold one more connection than before.

  A slot that does not run shows in the Runs view's Refused Starts. When the published version no longer passes the checks a run starts with, or a fire fails on every retry, the slot is skipped with a Refused Start written in the same transaction that moves the timer on, under the reasons `published_version_not_runnable` and `scheduled_start_failed`. A scheduled run's Refused Start names the slot's time in the schedule's zone, as in "Refused the 9:00 AM scheduled run: a run is still going and Concurrency is first-wins".

  Both run lists and a run's logs carry `scheduledFor`, the ISO timestamp of the time a scheduled run fired for, and `scheduleDescription`, the schedule that started it in words, such as "Every weekday at 9:00 AM (America/New_York)". Both are null for a run no schedule started.

  Migrations on both backends add `workflow_id`, `cron` and `time_zone` to `workflow_execution_schedule`, with a unique index on the three. They add the nullable `scheduled_for`, `schedule_cron` and `schedule_time_zone` to `workflow_executions`, which a fire writes with its slot and schedule, and a check holds `schedule_cron` and `schedule_time_zone` to both or neither, on a scheduled run alone.

  The Lifecycle editor gains a Schedule section. A Workflow Builder adds a schedule from a preset (Every hour, Every day at, Every weekday at, Every week on) or as a custom cron expression, and picks its time zone, which starts from the browser's own. Each schedule reads back as a sentence with its next three runs. Each schedule saves as it is edited. A schedule that cannot be saved, such as an invalid expression or a duplicate, stays in the section unsaved and keeps the version it last saved, and the Lifecycle warning names it. The Lifecycle summary lists each schedule with its next run, and the Lifecycle node on the canvas counts its schedules.

  The Runs view titles a scheduled run "Scheduled run" in the run list, the run's overview and the All Runs page, and shows the schedule's description as the line beneath the title, in a Schedule row of the overview, and under the workflow's name on the All Runs page. When a scheduled run started more than a minute after the time it was scheduled for, the overview shows a Scheduled row with that time above the Started row.

  The build agent's `set_lifecycle_rules` tool takes `schedules` for the complete set, or `addSchedules` and `removeSchedules` to change the stored ones. It refuses an invalid expression, an unknown time zone, a duplicate, or a schedule on a workflow that tracks an Entity, with the reason the Lifecycle editor shows.

- [#176](https://github.com/alandotcom/wfgraph/pull/176) [`ba1046a`](https://github.com/alandotcom/wfgraph/commit/ba1046a97333d6e0ab7989d828489673315a5944) Thanks [@alandotcom](https://github.com/alandotcom)! - A workflow version records which of two kinds it is. `workflow_versions` gains a `kind` column holding `published` or `draft_snapshot`, and its `version` number is nullable because a snapshot has none. A published version is what Publish creates and what `published_version_id` points at. A draft snapshot is the frozen canvas graph a draft run pins itself to; it stays out of the version history, out of the next-version number, and out of the Event subscription index. PostgreSQL needs a migration. A SQLite database migrates itself on open, rebuilding the table with its foreign keys intact.

  `workflow.execute` takes an optional `graph` of `"published"` or `"draft"`. An absent field means published, which is what every existing caller sends and what every Event start runs.

  Every run a client reads carries `versionKind` and `versionNumber`, on the two run-list procedures and on the run summary that `getExecutionLogs` returns. Run history can then name the graph a run executed: the draft, or the published version by its number.

- [#204](https://github.com/alandotcom/wfgraph/pull/204) [`f45415e`](https://github.com/alandotcom/wfgraph/commit/f45415eb56b5383acf2aaa0f108f2ca5cdc4e211) Thanks [@alandotcom](https://github.com/alandotcom)! - Add a Cancel Filter to each Cancel Event. The filter checks the arriving payload before cancellation and before the Correlation Path is required.

  A declined or unevaluable filter leaves active runs unchanged and records why cancellation did not occur. Wait Subscriptions still receive the Event.

  The Lifecycle panel and build agent support shared or per-Event Cancel Filters with the same condition editor used by Start Filters.

  The release adds workflow audit indexes for efficient Refused Starts and Cancellation Failures queries. PostgreSQL deployments must run migrations. SQLite migrates on open.

- [#157](https://github.com/alandotcom/wfgraph/pull/157) [`dea6043`](https://github.com/alandotcom/wfgraph/commit/dea6043a2455cda99058ac23d6e4421751c1e606) Thanks [@alandotcom](https://github.com/alandotcom)! - Disconnecting OAuth now removes a connection the grant supplied on its own. Previously the row was kept with the grant stripped out, which left a connection holding no credential at all: it stayed in the node's connection picker, drew a check when a node selected it, and failed only at run time. A connection carrying a credential the operator entered themselves is still kept, which is the case the disconnect-as-escape-hatch exists for.

  `integration.disconnectOAuth` answers `removed` alongside `success`, saying which of the two happened. The editor closes the dialog and repairs the nodes that named the connection when it is gone, taking the same path a delete takes.

  Disconnecting confirms before it acts, and the confirmation says which of the two outcomes applies: it names the connection being removed when the grant is its only credential, and says the credentials the operator entered themselves survive when they do. Revoking the grant at the provider cannot be undone from the editor, so the click that starts it is no longer the click that does it.

- [#303](https://github.com/alandotcom/wfgraph/pull/303) [`1dd921e`](https://github.com/alandotcom/wfgraph/commit/1dd921e80f0938b9a8c0605932aac9a800da480c) Thanks [@alandotcom](https://github.com/alandotcom)! - Expose current tracked Entity State as a virtual template source when Entity Eligibility is configured. Each consuming node resolves its referenced fields immediately before execution, shares that snapshot with before-node Eligibility, and retains only projected values for durable replay.

- [#305](https://github.com/alandotcom/wfgraph/pull/305) [`6a353f1`](https://github.com/alandotcom/wfgraph/commit/6a353f102bad16b193bbac256617d0f7dc484b37) Thanks [@alandotcom](https://github.com/alandotcom)! - Show Event descriptions throughout the editor, derive readable field labels from property keys, and use JSON Schema `title` as an optional label override and `description` as help text across Event payloads, Action forms, references, agent tools, and built-in integrations.

- [#235](https://github.com/alandotcom/wfgraph/pull/235) [`af1be0d`](https://github.com/alandotcom/wfgraph/commit/af1be0d713031db1774c9c17e7dd4099bcc99bb0) Thanks [@alandotcom](https://github.com/alandotcom)! - Improve Lifecycle configuration with clearer run behavior, optional Entity eligibility, binding diagnostics, and compact outcome summaries.

  Add enum set conditions with multi-select values and add the `entityResolverTimeoutMs` host option, which defaults to 10 seconds.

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

- [#315](https://github.com/alandotcom/wfgraph/pull/315) [`00ea0d1`](https://github.com/alandotcom/wfgraph/commit/00ea0d1620c892462e5a8d00c9bae51bb373c54a) Thanks [@alandotcom](https://github.com/alandotcom)! - Show schema-defined enum option labels in action inputs, conditions, and Test Run payload fields while preserving the original stored values.

- [#157](https://github.com/alandotcom/wfgraph/pull/157) [`dea6043`](https://github.com/alandotcom/wfgraph/commit/dea6043a2455cda99058ac23d6e4421751c1e606) Thanks [@alandotcom](https://github.com/alandotcom)! - A node missing a value its template needs is now a blocking issue, so it carries a badge on the canvas, counts in the status strip, and stops a publish. Previously the config panel marked the empty input red while the canvas said the node was fine and publish let it through.

  The shared collector cannot raise these: which variables a provider has no default for is the operator's own connection to answer. The editor asks that question for every node rather than only the open one. Passive badges and issue counts stay quiet while an answer is pending, because absence is not evidence that a value is missing. Run and Publish recheck the exact current nodes and wait for every answer; a failed check blocks the action instead of letting an unverified workflow through.

- [#157](https://github.com/alandotcom/wfgraph/pull/157) [`dea6043`](https://github.com/alandotcom/wfgraph/commit/dea6043a2455cda99058ac23d6e4421751c1e606) Thanks [@alandotcom](https://github.com/alandotcom)! - Pick a Resend template from the connection instead of typing its id. The Send Email action's Template field lists the account's own templates, drafts labelled as such, and the Template Variables field draws one input per variable that template declares. A variable Resend has a fallback for is prefilled with it and left out of what is sent, so Resend applies it; a variable with no fallback is marked required, because Resend refuses the send without one.

  Reading templates needs Resend's full-access grant, which its own scope vocabulary offers nothing narrower than. A send-only connection says so in the field and keeps the plain id input, so nothing that worked before stops working.

  A provider may report a field as `required` on `ConfigOptionField`, which the editor draws as a required input.

  Fixes an OAuth adapter's granted-access label being able to fail a token refresh: `grantedAccessLabel` is what a dialog draws, so a scope the adapter cannot word now answers nothing rather than turning a working grant into one an operator has to reauthorize.

- [`0855976`](https://github.com/alandotcom/wfgraph/commit/085597604288e583e42219397121589ece258d74) Thanks [@alandotcom](https://github.com/alandotcom)! - Workflow Graph can delete old run history when a host asks. `runs: { retentionMs }` on `createWfGraphApp`, `createWfGraphRunner` and the `wfWorker` config sets how long an ended run is kept after it completed. Once an hour, in the same upkeep that sweeps the event inbox, the worker loop deletes ended Executions older than the window with their node logs, wait rows and timelines, then workflow audit rows that name no run, such as Refused Starts, then draft snapshots that no Execution references and no Draft run has pinned within the window. A Worker runs the sweep on its Cron Trigger tick. A run in flight is never deleted, and published versions always stay. A run that an Event's delivery opened, and a Refused Start recorded for a delivery, are kept while that delivery's inbox row exists, because a redelivered inbox row is answered from them and deleting either early would open a second run. The option is off by default, so a host that leaves it out keeps every run. Every sweep, the event inbox's included, deletes at most 500 rows per batch, down from 1,000 for the inbox, so one batch holds SQLite's single writer for about half as long. Startup refuses a `runs.retentionMs` that is not an integer from one hour to 100 years, and an `events.retentionMs` that is not a positive integer of at most 100 years. Migrations on both backends add a `last_pinned_at` column to `workflow_versions`, which records when a Draft run last pinned a snapshot, and partial indexes on `workflow_executions.completed_at` and on draft snapshots' `last_pinned_at`. On SQLite they also add indexes on `workflow_executions.workflow_version_id` and `workflows.published_version_id`, which serve the sweep and the deletes it cascades into.

  The editor states the window so a builder knows why old runs are gone: a workflow's Runs list and the All Runs list read "Runs are deleted 30 days after they finish." for a 30-day window, and say nothing when the host keeps every run. `getExecutions` and `getExecutionsGlobal` carry the window as `runRetentionMs`, null when unset, so the client and core must be on the same version.

- [`ab62482`](https://github.com/alandotcom/wfgraph/commit/ab62482e3d11e55a5bc15edce572bdb097f5227b) Thanks [@alandotcom](https://github.com/alandotcom)! - The Runs view says what the database executor is doing about a run in progress. The run overview names the worker running a step, a step's next try ("Retrying “Send reminder” at 11:40:34, try 3 of 5"), a run whose worker stopped renewing its lease, a run no worker has claimed past the host's stall threshold, and a run resuming from an Event, a resume or a deadline, with the raw schedule fields under "Executor details". A retrying node reads "Retrying" on the canvas and in the run's node journey, its evidence names the next try, and both run lists say when a run is retrying, stalled or unclaimed. Each node log keeps its retry count after the run ends, so a finished node reads "Succeeded on try 3".

  `getExecutionLogs`, `getExecutions`, `getExecutionsGlobal` and `getExecutionStatus` carry the new fields, and the client and core must be on the same version. Two migrations add `retries` to the node log, the running node to the schedule row, the node id to each step memo row, and a unique index on one log row per run and node. A run that finishes on SQLite now stores its duration as whole milliseconds, so the run history reads "55.05s" in place of "55051.0".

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

- [#193](https://github.com/alandotcom/wfgraph/pull/193) [`b54de05`](https://github.com/alandotcom/wfgraph/commit/b54de05181ee752cff7b9af7598abc715f2b2c19) Thanks [@alandotcom](https://github.com/alandotcom)! - Add a Start Filter to each Start Event: the condition an arrival must satisfy before a run opens. It is read after the Event is confirmed to hold the start role and before Concurrency, so an arrival the filter declines opens no Execution and displaces nothing under newest-wins. A Condition node behind the Started outlet cannot do this, because by the time it runs the Execution already exists and Concurrency has already superseded whatever was in flight (ADR-0016).

  A declined arrival writes one `run_refused` audit row and appears in the Refused Starts panel; parked Wait nodes in the same workflow still receive the Event. A filter that cannot be evaluated against the payload declines the start too, on the same reasoning a Wait match uses, and says so on the row.

  The Lifecycle panel collapses the filter onto the Start Events that agree, offering the fields all of them declare plus the row naming the arriving Event, and splits into one control per Event on request or when the filters diverge. Publishing refuses a filter that is unfinished, that reads a field its Start Event does not declare, or that compares against a value only a run would hold.

- [#175](https://github.com/alandotcom/wfgraph/pull/175) [`351ff6b`](https://github.com/alandotcom/wfgraph/commit/351ff6bd22b8d007905beda8c1e564cbf173d962) Thanks [@alandotcom](https://github.com/alandotcom)! - A publish refused because publication moved now says so in a form the editor can act on. The two refusals carry a machine-readable code beside their sentence: `workflow_publish_stale` when the version the draft was reviewed against is no longer current, and `workflow_already_published` when the graph offered is the one already published. Each stays a 409 over oRPC and over HTTP, keeping the wording an operator reads. `@wfgraph/shared/rpc/error-codes` is the one home of those codes, which both ends import.

  The editor branches on the code. A stale refusal closes the obsolete review, re-reads the workflow's publication state and version history, and asks the operator to review again, with the canvas still holding the draft. An already-published refusal closes the review and reports that there were no changes to publish. Every other publish failure behaves as before, including the toast it has always raised.

  `ApiError` in `@wfgraph/client` carries the `code` an oRPC failure arrived with, alongside the status and message it has always had. `code` is set when the payload carries one as a non-empty string, and stays unset otherwise.

- [#308](https://github.com/alandotcom/wfgraph/pull/308) [`39db189`](https://github.com/alandotcom/wfgraph/commit/39db189784b927b438add117a7dc30a40af9c4ea) Thanks [@alandotcom](https://github.com/alandotcom)! - Expose tracked Entity State to text autocomplete and Condition nodes without requiring Entity Eligibility. Each consuming node resolves only the referenced fields, and a before-node Eligibility check shares that snapshot when configured.

- [#314](https://github.com/alandotcom/wfgraph/pull/314) [`98a7b56`](https://github.com/alandotcom/wfgraph/commit/98a7b56b88e091dcd258ffa8115903b753b0af7d) Thanks [@alandotcom](https://github.com/alandotcom)! - Add a maximum-lateness policy to time-based Wait steps. A Wait can now continue when its target is only slightly late, skip the branch after a configured duration, and evaluate that limit before applying its allowed-hours window.

- [#157](https://github.com/alandotcom/wfgraph/pull/157) [`dea6043`](https://github.com/alandotcom/wfgraph/commit/dea6043a2455cda99058ac23d6e4421751c1e606) Thanks [@alandotcom](https://github.com/alandotcom)! - Let a Resend connection be granted full access, which is what Resend requires to read templates. The client metadata document now registers both of Resend's scopes rather than `emails:send` alone. The registered set is the ceiling on what an operator may grant, so registering one scope was what grayed out "Full access" on Resend's consent page; registering both makes the page's own Permission chooser live. The authorization names no scope, which asks for the whole registered set and leaves the choice where it is made.

  An `IntegrationOAuth` adapter can report `grantedAccessLabel` on its token set: how much access the provider granted, in the provider's own words, read off the token response rather than assumed from the request. Both `exchange` and `refresh` return it, so a provider that narrows a grant is recorded rather than left claiming the old access. The connection dialog shows it read-only beside the account, and offers Reconnect on a working connection, which is the only thing that can change a grant.

### Patch Changes

- [#335](https://github.com/alandotcom/wfgraph/pull/335) [`cd047fc`](https://github.com/alandotcom/wfgraph/commit/cd047fc411c364a8aaad62ee00fc08e413525955) Thanks [@alandotcom](https://github.com/alandotcom)! - An RPC procedure now stops when its client aborts the request. The request's abort signal used to reach only the streaming procedures, so an aborted unary call kept running to completion.

  The start-up notice about logging now also appears when a host configured LogTape without a sink that receives the `wfgraph` category. It used to check only whether any configuration was installed, so a host that configured LogTape for its own categories alone lost every Workflow Graph record without a word.

  A bigint in a log message now renders as its digits. `JSON.stringify` threw on one, which broke the pretty console formatter and the `logger` bridge. Each LogTape meta logger record is also delivered once; it used to reach the sink twice.

  Closing the last overlay in the editor now plays its exit animation.

- [#340](https://github.com/alandotcom/wfgraph/pull/340) [`7df5c6f`](https://github.com/alandotcom/wfgraph/commit/7df5c6f33e164f74a844b1ef314d55f8a20ac9b5) Thanks [@alandotcom](https://github.com/alandotcom)! - The agent panel now shows how long each tool call took, and its reasoning panel settles to "Thought for Ns" rather than "Done thinking". The chat adapter stamps assistant-ui's part timing on each reasoning passage and tool call, which `useLocalRuntime` does not measure for an adapter.

- [#198](https://github.com/alandotcom/wfgraph/pull/198) [`15e56eb`](https://github.com/alandotcom/wfgraph/commit/15e56eb40f4cc82b9a1bbb8c157078f8aa1ba579) Thanks [@alandotcom](https://github.com/alandotcom)! - Improve Lifecycle controls and let long canvas node titles wrap.

- [#157](https://github.com/alandotcom/wfgraph/pull/157) [`dea6043`](https://github.com/alandotcom/wfgraph/commit/dea6043a2455cda99058ac23d6e4421751c1e606) Thanks [@alandotcom](https://github.com/alandotcom)! - Keep OAuth-provided credentials read-only while allowing other connection settings to be edited and tested with the saved OAuth grant, including Resend grants limited to email sending. A connection test now learns which credentials an OAuth grant issued, through a second `IntegrationTestContext` argument on the integration `test` function. The editor reports a credential field as configured from what the server actually stored, so a disconnected connection shows an empty field rather than a filled one, and it keeps offering the OAuth flow so a disconnect stays reversible. `slack({ oauthClient })` reads a pair that is blank on both sides as manual-only, which lets a host pass its environment straight through.

- [#313](https://github.com/alandotcom/wfgraph/pull/313) [`e37b73d`](https://github.com/alandotcom/wfgraph/commit/e37b73d126f8ebc1901dfd28844cbcb48039deda) Thanks [@alandotcom](https://github.com/alandotcom)! - Close Event pickers after each selection.

- [#171](https://github.com/alandotcom/wfgraph/pull/171) [`3929461`](https://github.com/alandotcom/wfgraph/commit/39294610bdd5ba9d79123104c9b46235efc84093) Thanks [@alandotcom](https://github.com/alandotcom)! - Stop the command palette from highlighting the first row when the pointer is over a disabled command.

- [#306](https://github.com/alandotcom/wfgraph/pull/306) [`ebf9419`](https://github.com/alandotcom/wfgraph/commit/ebf9419b9fe2dcbfc1a5bc737c0e6658c7deafb0) Thanks [@alandotcom](https://github.com/alandotcom)! - Keep condition set-value controls at a stable width, and close the Start Event picker after a selection.

- [#195](https://github.com/alandotcom/wfgraph/pull/195) [`a4ea00d`](https://github.com/alandotcom/wfgraph/commit/a4ea00dc09c27261e3c9db321fc4efc7fb3548fa) Thanks [@alandotcom](https://github.com/alandotcom)! - Bump es-toolkit to 1.52 and import it by subpath. The published option types now declare `| undefined` on their optional properties, which matters to an adopter compiling with `exactOptionalPropertyTypes`: a maybe-undefined value can now be passed straight into an optional field instead of being filtered out first.

- [#317](https://github.com/alandotcom/wfgraph/pull/317) [`3cd3cc9`](https://github.com/alandotcom/wfgraph/commit/3cd3cc9a110220e6889ab345499a32c04d88633a) Thanks [@alandotcom](https://github.com/alandotcom)! - Clarify workflow editor choices, outcomes, and repair actions. Lifecycle rules now separate Event eligibility from Entity identity, Condition controls use rule-set language, and Wait explanations live in contextual help instead of low-contrast inline copy.

- [#312](https://github.com/alandotcom/wfgraph/pull/312) [`68c2711`](https://github.com/alandotcom/wfgraph/commit/68c271129ca64dae61440480bc5f5e62bd41e4b7) Thanks [@alandotcom](https://github.com/alandotcom)! - Keep ordinary canvas clicks to one selected node, and let Delete or Backspace remove the selected node while its desktop editor is open.

- [#320](https://github.com/alandotcom/wfgraph/pull/320) [`1f6c01e`](https://github.com/alandotcom/wfgraph/commit/1f6c01eaf06c72b020cdf4a47535a148ca7b86ee) Thanks [@alandotcom](https://github.com/alandotcom)! - Group template autocomplete choices by source and match the menu width to its field.

- [#186](https://github.com/alandotcom/wfgraph/pull/186) [`4aec2c5`](https://github.com/alandotcom/wfgraph/commit/4aec2c57e6b9f13c0384777f74d3f1577e713217) Thanks [@alandotcom](https://github.com/alandotcom)! - Settle the node configuration panel's controls.

  Lifecycle Rules renders one mode instead of switching between a text summary and
  its controls, and Concurrency became a dropdown. Template fields, reference
  badges and the connection picker now share the height and type size of every
  other control in the panel. A configured condition can be deleted: removing the
  last rule clears the whole condition, where both trash buttons used to be
  disabled with no way back.

  Choosing a connection is a dropdown, and creating, editing and deleting one use
  the Connections manager. Connection changes repair Action, Lifecycle, and Wait
  bindings in the open graph, so a step stops naming a deleted connection.
  Missing connections link directly to that manager, and read-only workflow panels
  cannot open connection-editing controls. Provider-backed fields preserve their
  value when switching input modes, and template inputs retain mobile-safe text.

- [#311](https://github.com/alandotcom/wfgraph/pull/311) [`37d75bd`](https://github.com/alandotcom/wfgraph/commit/37d75bd8d020dd5f7d0f454a9ad71f622dc6e7bf) Thanks [@alandotcom](https://github.com/alandotcom)! - Hide stored condition paths, compiled CEL expressions, and the Wait node's internal `hops` output from workflow authoring. Existing references to `hops` remain valid.

- [#181](https://github.com/alandotcom/wfgraph/pull/181) [`cbd75a8`](https://github.com/alandotcom/wfgraph/commit/cbd75a8e57b27d242ffededcd1d866d92fa377f1) Thanks [@alandotcom](https://github.com/alandotcom)! - Reopening the workflow already on screen no longer discards edits the server has not stored. The route loader refetched the workflow and hydrated it unconditionally, and selecting a run or leaving Runs re-runs that loader, so a graph the autosave queue was still holding could be replaced by the server's older copy.

  The case this loses work in is a failed save. The dirty flag stays raised on that path by design, so the editor keeps showing the edit and the strip keeps reporting the failure. A route re-run then installed the server's graph and lowered the flag, taking the edit and the failure notice together and leaving nothing on screen to say the work had gone.

  Hydration now keeps the local graph when the route resolves the workflow already open and the client is ahead of the server, meaning there are unsaved changes or a write in flight. Opening a different workflow still replaces the graph, and so does reopening this one once the save queue has drained.

- [#182](https://github.com/alandotcom/wfgraph/pull/182) [`30d78c4`](https://github.com/alandotcom/wfgraph/commit/30d78c4e4c07e571ab84974aa987e9d8491846dc) Thanks [@alandotcom](https://github.com/alandotcom)! - Draw key-value Name and Value as matching compact inputs.

- [#218](https://github.com/alandotcom/wfgraph/pull/218) [`9b06194`](https://github.com/alandotcom/wfgraph/commit/9b06194403dadd6c12c47ec7d7d7cb1471625832) Thanks [@alandotcom](https://github.com/alandotcom)! - Improve large workflow canvas fitting, navigation, layout spacing, and description access.

- [#216](https://github.com/alandotcom/wfgraph/pull/216) [`66e79c9`](https://github.com/alandotcom/wfgraph/commit/66e79c9a4997f3df78ac92bd94d5850fe845c45b) Thanks [@alandotcom](https://github.com/alandotcom)! - Show external MCP edits live on a clean open workflow canvas, preserve local
  edits when revisions conflict, and refresh workflow lists after MCP creation.

- [#344](https://github.com/alandotcom/wfgraph/pull/344) [`a92cea1`](https://github.com/alandotcom/wfgraph/commit/a92cea1542754e2e7ab5a2ff4c6271b26f706e44) Thanks [@alandotcom](https://github.com/alandotcom)! - Update `lucide-react`, which the editor bundle carries, from 1.62.0 to 1.64.0.

- [#310](https://github.com/alandotcom/wfgraph/pull/310) [`edc6c58`](https://github.com/alandotcom/wfgraph/commit/edc6c584729f97e57d226d128a4abebe48066309) Thanks [@alandotcom](https://github.com/alandotcom)! - Delete canvas selections as one undoable graph update and save only the completed graph.

- [#182](https://github.com/alandotcom/wfgraph/pull/182) [`30d78c4`](https://github.com/alandotcom/wfgraph/commit/30d78c4e4c07e571ab84974aa987e9d8491846dc) Thanks [@alandotcom](https://github.com/alandotcom)! - Keep waiting for an OAuth grant after the provider page severs the popup handle, so the connection list updates without a full refresh.

- [`06e3e41`](https://github.com/alandotcom/wfgraph/commit/06e3e41d6a273fe80b89fc66a638a54bcdffe1c2) Thanks [@alandotcom](https://github.com/alandotcom)! - Update the six `@orpc` packages from 2.0.0-beta.47 to 2.0.0-beta.48. The editor bundle and the server move together, so their oRPC contract still matches. The REST routes now resolve through oRPC's new OpenAPI router. Where a literal path segment and a parameter overlap, as `/workflows/current` and `/workflows/{workflowId}` do, the literal route answers, which is how those routes already resolved.

- [#338](https://github.com/alandotcom/wfgraph/pull/338) [`4204be6`](https://github.com/alandotcom/wfgraph/commit/4204be67e5a3c9cfa7a8db2688164110ff12c625) Thanks [@alandotcom](https://github.com/alandotcom)! - The editor now reports the HTTP status a failed call was answered with. It used to derive the status from the error code, so a code outside oRPC's common table read as 500 whatever the server answered, and a proxy's 502 page reached the editor as 500. The workflow list and draft subscriptions now leave retry decisions to oRPC's default check, which stops on a 4xx other than 408 and 429.

- [#157](https://github.com/alandotcom/wfgraph/pull/157) [`dea6043`](https://github.com/alandotcom/wfgraph/commit/dea6043a2455cda99058ac23d6e4421751c1e606) Thanks [@alandotcom](https://github.com/alandotcom)! - Run and Publish no longer dead-end when a connection cannot answer for a provider-backed field. The click-time recheck asked every such field at once and rejected on the first refusal, so a single expired grant ended every Run and Publish at "Could not verify provider-backed fields", with nothing the operator could do to clear it. The missing-connection and required-field issues naming the node at fault were never collected at all. Each question now answers for itself: a refusal arrives as a warning naming its node and field, listed under "Unchecked Fields" with a Fix button, and the rest of the list reaches the reader. Run Anyway stays available, and Publish still goes to the server for the authoritative check.

  A second Run or Publish while a check is already running says so instead of doing nothing, which is what Cmd+Enter had been doing on a slow provider.

  Saving a connection, adding one, and completing OAuth no longer hold their dialog open for a round trip to the provider. The connection list is what those call sites wait on; the affected connection's provider options are refreshed alongside it.

  `redactSensitiveData` and the workflow-graph redaction beneath it build their answer with `Object.fromEntries`, so a payload carrying an own `__proto__` key travels through as data rather than reaching `Object.prototype`'s setter.

  `setValueByPath` in `@wfgraph/shared` answers a boolean saying whether the write landed, in place of the target it was handed. The test-payload form drops a field whose path names a reserved record key rather than drawing an input whose value would go nowhere.

  The SQLite migration that added `integrations.refresh_state` spells its three values out instead of reading `INTEGRATION_REFRESH_STATES`. A database past that version never runs the migration again, so interpolating the shared list would have widened the CHECK on new databases alone. A test now holds the pair together.

  A confirmation dialog's message keeps its line breaks, so a warning written as two paragraphs reads as two.

- [#324](https://github.com/alandotcom/wfgraph/pull/324) [`8455565`](https://github.com/alandotcom/wfgraph/commit/845556529604ebc381ffb45c651f6937693a9b46) Thanks [@alandotcom](https://github.com/alandotcom)! - Resolve and preview Wait timestamps without an explicit timezone in UTC, matching the editor's default regardless of the server timezone.

- [#236](https://github.com/alandotcom/wfgraph/pull/236) [`f034d59`](https://github.com/alandotcom/wfgraph/commit/f034d596a3aa7f3f716777c04abc2a86174ae84c) Thanks [@alandotcom](https://github.com/alandotcom)! - Remeasure node handles after switching canvas presentations so Draft edges remain visible after viewing a run.

- [#318](https://github.com/alandotcom/wfgraph/pull/318) [`9471276`](https://github.com/alandotcom/wfgraph/commit/9471276428a5fda627956da97784d5903a3ccfcd) Thanks [@alandotcom](https://github.com/alandotcom)! - Keep inserted workflow steps above their target by opening a new row in the canvas.

- [`f08fc8b`](https://github.com/alandotcom/wfgraph/commit/f08fc8b0e728814929ed25427af097c745531af0) Thanks [@alandotcom](https://github.com/alandotcom)! - Take the latest minor and patch releases of the runtime dependencies. `@wfgraph/core` now needs `@hono/node-server` `^2.1.6` and `@opentelemetry/semantic-conventions` `^1.44.0`, and its `hono` peer range rises to `^4.13.16` and its optional `inngest` peer range to `^4.26.2`. `@wfgraph/plugins` now needs `@clerk/backend` `^3.27.0`. The editor bundle in `@wfgraph/client` carries `@tanstack/react-query` 5.106.1, `@xyflow/react` 12.12.1, `lucide-react` 1.69.0 and `motion` 14.9.1.

- [#184](https://github.com/alandotcom/wfgraph/pull/184) [`6bedfee`](https://github.com/alandotcom/wfgraph/commit/6bedfeea1beef8e10d37d03f2fe922eb9a7c78f1) Thanks [@alandotcom](https://github.com/alandotcom)! - Keep Draft edges visible when leaving a workflow run and reloading the open workflow.

- [#302](https://github.com/alandotcom/wfgraph/pull/302) [`7bb0946`](https://github.com/alandotcom/wfgraph/commit/7bb0946a50e9f3dd9d0b7c927f7c59ef22d852f4) Thanks [@alandotcom](https://github.com/alandotcom)! - Keep Canvas Reveal at one manually chosen width across subjects, summaries, and editors, and clarify Entity-based event matching.

- [#303](https://github.com/alandotcom/wfgraph/pull/303) [`1dd921e`](https://github.com/alandotcom/wfgraph/commit/1dd921e80f0938b9a8c0605932aac9a800da480c) Thanks [@alandotcom](https://github.com/alandotcom)! - Keep template autocomplete suggestions visible when filtering by a node and field path.

- [`d4527c3`](https://github.com/alandotcom/wfgraph/commit/d4527c3c3fcefe7ed710ed5d713495067b2ee6f5) Thanks [@alandotcom](https://github.com/alandotcom)! - Update the remaining runtime, integration, UI, and development dependencies. Raise the supported Hono and Inngest peer ranges to match the tested releases.

- [`d5d271f`](https://github.com/alandotcom/wfgraph/commit/d5d271fd3e70886a5db62e9f3577d5765c5ea13c) Thanks [@alandotcom](https://github.com/alandotcom)! - Update Effect to 4.0.2, oRPC to 2.0.0-beta.43, and TanStack dependencies to their current releases.

  Generated OpenAPI documents now use OpenAPI 3.2. Effect's AI spans use the updated OpenTelemetry GenAI attribute names, including `gen_ai.provider.name`.

- [#301](https://github.com/alandotcom/wfgraph/pull/301) [`8f2e421`](https://github.com/alandotcom/wfgraph/commit/8f2e421e8a0f0a799e6f1b3826207a152123a52e) Thanks [@alandotcom](https://github.com/alandotcom)! - Update runtime and development dependencies to their latest compatible releases.

- [#174](https://github.com/alandotcom/wfgraph/pull/174) [`1ff6282`](https://github.com/alandotcom/wfgraph/commit/1ff62820cae7e2311438e4d124f9cf1e74ecf9fc) Thanks [@alandotcom](https://github.com/alandotcom)! - Stop the template autocomplete from covering the caret when it would overflow the viewport.

- [#322](https://github.com/alandotcom/wfgraph/pull/322) [`ec8379f`](https://github.com/alandotcom/wfgraph/commit/ec8379f659368fb89d30df1b86acb4fde07d0072) Thanks [@alandotcom](https://github.com/alandotcom)! - Restore namespaced paths in template autocomplete and support searches containing spaces in node titles and field labels.

- [#201](https://github.com/alandotcom/wfgraph/pull/201) [`4acbfe8`](https://github.com/alandotcom/wfgraph/commit/4acbfe8e31ec5a85745a7790536c8a7492eb6116) Thanks [@alandotcom](https://github.com/alandotcom)! - Lay out and fit workflows after each agent edit. The build agent can write Lifecycle Start Filters and timestamp-based Wait steps. Larger workflows can finish in one turn.

- [#307](https://github.com/alandotcom/wfgraph/pull/307) [`d3567c0`](https://github.com/alandotcom/wfgraph/commit/d3567c0e8371c1e072550f1aeebfee896ea9514d) Thanks [@alandotcom](https://github.com/alandotcom)! - Mark arriving Event fields nullable below an Event Wait that continues after timing out.

- [#176](https://github.com/alandotcom/wfgraph/pull/176) [`ba1046a`](https://github.com/alandotcom/wfgraph/commit/ba1046a97333d6e0ab7989d828489673315a5944) Thanks [@alandotcom](https://github.com/alandotcom)! - Drop the "Workflow Dashboard" heading from the workflows page and match the workflows table's column headers to the run history table's.

## 3.1.1

### Patch Changes

- [#156](https://github.com/alandotcom/wfgraph/pull/156) [`db14e3f`](https://github.com/alandotcom/wfgraph/commit/db14e3ff495daf49d651b8526d92bcb1c8db0e84) Thanks [@alandotcom](https://github.com/alandotcom)! - Keep workflow nodes visible while switching between Draft, Runs, and Changes,
  and keep the viewport stable while dragging Lifecycle.

## 3.1.0

### Minor Changes

- [#154](https://github.com/alandotcom/wfgraph/pull/154) [`6a0cd6e`](https://github.com/alandotcom/wfgraph/commit/6a0cd6e41b06ed56d8f2d78f36d05efedaedf2dc) Thanks [@alandotcom](https://github.com/alandotcom)! - Move Draft, Runs, and Changes into a persistent workflow workspace switcher, with stable loading transitions and matching canvas, inspector, and status-strip behavior.

- [#154](https://github.com/alandotcom/wfgraph/pull/154) [`6a0cd6e`](https://github.com/alandotcom/wfgraph/commit/6a0cd6e41b06ed56d8f2d78f36d05efedaedf2dc) Thanks [@alandotcom](https://github.com/alandotcom)! - Add durable workflow version history, semantic publication review, and restore as draft.

### Patch Changes

- [#154](https://github.com/alandotcom/wfgraph/pull/154) [`6a0cd6e`](https://github.com/alandotcom/wfgraph/commit/6a0cd6e41b06ed56d8f2d78f36d05efedaedf2dc) Thanks [@alandotcom](https://github.com/alandotcom)! - Make workflow menus hand off on hover, add workflow actions to the command palette, and let node context menus enable or disable eligible steps.

- [#154](https://github.com/alandotcom/wfgraph/pull/154) [`6a0cd6e`](https://github.com/alandotcom/wfgraph/commit/6a0cd6e41b06ed56d8f2d78f36d05efedaedf2dc) Thanks [@alandotcom](https://github.com/alandotcom)! - Prevent stale workflow viewport fitting from hiding the current canvas and reduce comparison and version lookup work.

- [#153](https://github.com/alandotcom/wfgraph/pull/153) [`8c52eeb`](https://github.com/alandotcom/wfgraph/commit/8c52eeba4162b7d3962743950eac4aab4c3eff59) Thanks [@alandotcom](https://github.com/alandotcom)! - Redesign the editor Runs panel as an Execution Inspector with event-led run identities, outcome summaries, a canvas-synchronized node journey, friendly action results, and a docked raw-payload console.

## 3.0.0

### Minor Changes

- [#128](https://github.com/alandotcom/wfgraph/pull/128) [`c2ae17b`](https://github.com/alandotcom/wfgraph/commit/c2ae17b9da06d723443386d04cd1852b800fedf2) Thanks [@alandotcom](https://github.com/alandotcom)! - Add a build agent to the workflow editor: a chat panel that reads the extension
  catalog and the open workflow, then edits the canvas as it answers.

  A host turns it on with a new `agent` option on `createWfGraphApp`, carrying an
  OpenAI API key and optionally a model id and an OpenAI-compatible endpoint.
  Absent or blank, the agent is off: no model is called and the editor shows no
  panel, so an adopter who wants no AI in their editor writes nothing.

  The agent has fourteen tools. Seven read (search the action catalog, describe one
  action's config and output fields, list Events and integrations, read the graph,
  list the template tokens a step may reference, and validate the workflow) and
  seven write (add, update and delete a step, connect and disconnect steps, declare
  the Lifecycle Rules, and write a Condition's test). They run on the server against
  the graph the editor sends with each turn, and the resulting graph streams back
  so the canvas redraws as the agent works. The edit lands through the editor's own
  save path, so it is one undo step and the autosave persists it.

  `GET /api/extensions` now answers `agent: { enabled }` beside `catalog`, which is
  how the editor knows whether to offer the panel. `agent.chat` is the first
  streaming RPC procedure in the contract, declared as an oRPC event iterator.

  The `effect` catalog moves to `4.0.0-rc.110`, which the `@effect/ai-openai`
  provider names as its peer.

### Patch Changes

- [#146](https://github.com/alandotcom/wfgraph/pull/146) [`04f4fd1`](https://github.com/alandotcom/wfgraph/commit/04f4fd1fb4c1c437550dbac7b83705d1d0d81dd2) Thanks [@alandotcom](https://github.com/alandotcom)! - Improve canvas selection, connection feedback, issue counts, keyboard shortcut discovery, and graph accessibility.

- [#150](https://github.com/alandotcom/wfgraph/pull/150) [`60caf9a`](https://github.com/alandotcom/wfgraph/commit/60caf9a27252e8027ead65281a1dedb83aad3c21) Thanks [@alandotcom](https://github.com/alandotcom)! - Restore a run's pinned graph and running animation after navigating back to it. A same-workflow hydrate was clearing the overlay, so the canvas stayed on the draft while the Runs panel still showed the open run.

- [#148](https://github.com/alandotcom/wfgraph/pull/148) [`01da8e0`](https://github.com/alandotcom/wfgraph/commit/01da8e01080e2c7847f4d43663f9552515a76d06) Thanks [@alandotcom](https://github.com/alandotcom)! - Stop sending start and result payloads on the run-list procedures.

  `getExecutions` polls every two seconds while the Runs tab is open, and
  `getExecutionsGlobal` pages the dashboard. Neither list paints `input` or
  `output`, yet both selected those JSONB columns and redacted them on every
  answer. Payloads stay on `getExecutionLogs`, which is fetched for the one open
  run.

- [#149](https://github.com/alandotcom/wfgraph/pull/149) [`384e8ca`](https://github.com/alandotcom/wfgraph/commit/384e8ca64274ffdb47439f77e3802444ea91be38) Thanks [@alandotcom](https://github.com/alandotcom)! - Replace the dashboard run-history status chips with a searchable, filterable, virtualized table.

## 2.5.0

### Minor Changes

- [#142](https://github.com/alandotcom/wfgraph/pull/142) [`5bae4ed`](https://github.com/alandotcom/wfgraph/commit/5bae4edec32749af8ae82b978e258042370e0f0f) Thanks [@alandotcom](https://github.com/alandotcom)! - ⌘K opens a command palette whose first job is adding a step and choosing its type.

  The search box slice 3 put in the menu bar was decoration; it is now the palette's trigger and
  carries the chord it answers to. ⌘K reaches it from anywhere in the editor, on the capture
  phase so a focused canvas field cannot eat the keystroke, and leaves the chord alone while
  somebody is typing in a text field. The palette opens at a root page holding "Add step" beside
  the Actions menu's own commands, each carrying that menu's disabled rule so a pinned run or a
  generation in flight refuses them in both places alike.

  "Add step" leads to the node types the extension catalog offers, grouped by category with
  System first. They answer to more than their labels: "delay" finds Wait, "branch" finds
  Condition, and "race" finds Event Split. Choosing one creates the step, selects it, and opens
  its configuration, which is one stage where it used to be two.

  The canvas skips the root. "Add Step" in the graph's context menu opens the palette straight on
  the node types, carrying the spot that was right-clicked. The Actions menu's own "Add step"
  opens the same page and puts the step in the middle of the canvas, moved clear of whatever is
  already there.

  Escape is contested and the palette wins the first press: it goes back a page while there is
  one to go back to, and closes at the root. Backspace on an empty search box does the same. Both
  clear what was typed, because a word typed on one page filters the next one to nothing.

  Built on Base UI's Autocomplete inside a Dialog, which is the shape their own command-palette
  example takes. shadcn's `command` is backed by cmdk, which declares four `@radix-ui/*` packages
  this repository has none of.

  The palette names itself for a screen reader: the search box, the option list, the page it is
  on as a live region, and a close control for a touch reader with no Escape key. It refuses to
  open whenever the Actions menu would refuse "Add step" — a run pinned to the canvas, or a
  generation rewriting the graph — and says which, rather than swallowing the keystroke. A
  non-owner is offered no way into it, opening another workflow throws a held one away, and a
  workflow that has not been saved yet has no palette.

  The action grid in the config panel now searches and groups node types through the same module
  the palette does, so "delay" finds Wait in both. It used to read three fields of its own.

- [#142](https://github.com/alandotcom/wfgraph/pull/142) [`5bae4ed`](https://github.com/alandotcom/wfgraph/commit/5bae4edec32749af8ae82b978e258042370e0f0f) Thanks [@alandotcom](https://github.com/alandotcom)! - The editor's primitives are current shadcn, in the `mira` style.

  `components.json` moves into `packages/client`, where its `#src/*` aliases resolve; from the
  repository root the CLI could not read them at all. Its `style` becomes `base-mira`, which now
  names both the primitive family and the visual style, and `rsc` becomes false for a Vite SPA.
  Sixteen registry components are re-pulled at that style, bringing `textarea` and `input-group`
  with them, and `shadcn/tailwind.css` is imported for the nine `data-*` variants their state
  styling compiles against.

  `mira` is a dense style: a default button is 28px against the previous 36px, and body text
  12px against 14px. Every control in the editor and the dashboard is smaller. The canvas is
  untouched, node geometry included.

  Three behaviours moved with the primitives. `whenChosen` is now in `#src/lib/select-choice`,
  outside the file the CLI overwrites, and each Select feeds its explicit options to Base UI's
  own `items` prop so the trigger and popup share one label source. `ComboboxInputGroup` and
  `ComboboxClear` are gone, absorbed into `ComboboxInput` behind `showTrigger` and `showClear`,
  which takes a `triggerLabel` so the button it renders has an accessible name. `Radio` is
  `RadioGroupItem` and `ComboboxGroupLabel` is `ComboboxLabel`.

  Two defects fixed on the way. A Select trigger rendered a stray `▼` inside its chevron, because
  Base UI's `Select.Icon` defaults its children to that glyph and the registry component passes
  only `render`. And the dashboard's mode badge was `text-zinc-700` with no dark counterpart, so
  it was unreadable against a dark row.

- [#142](https://github.com/alandotcom/wfgraph/pull/142) [`5bae4ed`](https://github.com/alandotcom/wfgraph/commit/5bae4edec32749af8ae82b978e258042370e0f0f) Thanks [@alandotcom](https://github.com/alandotcom)! - Replace the editor's icon toolbar with two menus on a fixed-height bar.

  Nine controls, six of them identical grey squares you had to hover to identify,
  become one 44px line: the dashboard, a menu on the workflow's name, an Actions
  menu, the command palette's trigger, and Publish with a written label. The
  Actions menu names what it does and shows the shortcut each item is bound to,
  and the Live/Test pair becomes a single "Switch to <other> mode", since the
  status strip already says which mode the workflow is in. The workflow menu adds
  Rename and Delete Workflow beside the switcher and prints the workflow's id.

  The Save button is gone. Autosave writes the draft, the strip says when it last
  landed, and Cmd+S still forces one.

  Renaming a workflow now waits on the request rather than on the autosave
  debounce, and a name the server refuses is taken back off the editor and out of
  the save queue. Left parked, a refused name rode along with every later graph
  write and failed it too, so one rejected rename stopped the editor saving
  anything for the rest of the session.

  "Tidy layout" in the Actions menu and the reflow control at the canvas's bottom
  left now run one shared pass, and Add step, Undo, Redo and Tidy layout all
  refuse while a past run is pinned to the canvas, which the buttons they replace
  did not.

- [#142](https://github.com/alandotcom/wfgraph/pull/142) [`5bae4ed`](https://github.com/alandotcom/wfgraph/commit/5bae4edec32749af8ae82b978e258042370e0f0f) Thanks [@alandotcom](https://github.com/alandotcom)! - Add a status strip along the bottom of the editor canvas.

  The workflow's state used to be assembled from chips scattered through the menu
  bar, and a run pinned to the canvas refused every edit with nothing on screen
  saying why. One fixed-height row now states mode, publication and save state
  with the issue count; when a past run is pinned it reports that run and carries
  the way back to the draft, which was previously reachable only from inside the
  run panel. The menu bar keeps the controls and loses the badges, and the
  bottom-centre test-mode banner is gone: what it explained is on the mode label.

- [#142](https://github.com/alandotcom/wfgraph/pull/142) [`5bae4ed`](https://github.com/alandotcom/wfgraph/commit/5bae4edec32749af8ae82b978e258042370e0f0f) Thanks [@alandotcom](https://github.com/alandotcom)! - Give a node's configuration a view mode.

  A node's configuration now reads back as plain text and opens all of its
  controls on one Edit button, which becomes Done. The Lifecycle Node's rules are
  one block of it; so is a condition builder.
  A Start Event reads as its name and the path runs are correlated on. A condition
  reads as one line per rule, with its group shown as a left rule with the rows
  indented behind it and the and/or joiner sitting on the divider between groups.

  A rule that is not finished, points at a field the graph no longer offers, or
  compares against a value its field no longer names says so on its own line, so
  reading a configuration back tells you as much as opening it does.

  The explanatory paragraphs that ran between the controls, including
  Concurrency's three option descriptions, moved into a help popover beside each
  block's label. It opens on a click, with the option in force listed first.

  The Condition node's builder is now headed "Continue when".

  With nothing selected the panel shows an empty state. Everything it used to
  offer about the workflow itself lives in the menu beside the workflow's name,
  which gains a Clear workflow item.

### Patch Changes

- [#142](https://github.com/alandotcom/wfgraph/pull/142) [`5bae4ed`](https://github.com/alandotcom/wfgraph/commit/5bae4edec32749af8ae82b978e258042370e0f0f) Thanks [@alandotcom](https://github.com/alandotcom)! - The editor's mobile sheet is Base UI's Drawer, and `vaul` is gone from the dependency tree.

  `vaul` was the last package pulling Radix into an install of Workflow Graph: 64 `@radix-ui`
  entries in the lockfile, now zero. Base UI's Drawer covers what it did, and `@base-ui/react`
  was already installed for the rest of the editor's primitives.

  The parts map one to one except for the frame. `Drawer.Viewport` has no vaul counterpart and
  is required: it owns the swipe gesture and the touch scroll lock, so it is now the fixed,
  full-screen, bottom-aligned box and the sheet inside it is a laid-out flex item rather than a
  fixed one. Its bounds are unchanged at `max-h-[90vh]`, and the sheet is still a bounded flex
  column, which is what the node config panel's internal scrollers need.

  Base UI animates the sheet from CSS rather than from JS: `data-starting-style` and
  `data-ending-style` carry the enter and exit frames, `--drawer-swipe-movement-y` follows the
  finger, and `--drawer-swipe-progress` fades the backdrop in step with a drag.

  The sheet's bottom inset now works. It was a spacer div classed `h-safe-area-inset-bottom`,
  which compiles to nothing under Tailwind v4, and is `pb-[env(safe-area-inset-bottom,0px)]` on
  the sheet itself.

  Dismissal is unchanged: the close button and the sheet's own dismiss reach `closeAll`, Escape
  reaches `pop`, and a press outside the sheet closes it.

- [#142](https://github.com/alandotcom/wfgraph/pull/142) [`5bae4ed`](https://github.com/alandotcom/wfgraph/commit/5bae4edec32749af8ae82b978e258042370e0f0f) Thanks [@alandotcom](https://github.com/alandotcom)! - Sit the editor inside a margin, on a page a step off the shell.

  The editor used to fill the viewport edge to edge, which left it looking like
  the window rather than something in it. It now sits 12px in on all four sides,
  with a `--radius-xl` corner, a hairline border and a whisper of shadow. The
  surface behind it is a new token, `--page` (`bg-page`), a step off the base
  surface in whichever direction the theme layers: down from Paper in light, and
  up from Void in dark, where nothing renders darker and the shell has to stay
  Void because that is the field the graph floats on. Below `md` the inset, the
  corner and the border all go, since 24px of a phone's width buys nothing and the
  status strip needs the bottom edge of the screen for the home indicator.

  The properties panel's width is now a share of that inset shell rather than of
  the window, and its resize drag measures the same box, so the released edge
  still lands under the pointer.

  Dropping a connection on empty canvas now creates the node under the cursor. The
  release point was being measured from the canvas pane's own corner and handed to
  a converter that wanted window coordinates, which placed every such node up and
  to the left by however far the pane sat from the window's corner.

## 2.4.0

## 2.3.0

### Minor Changes

- [#135](https://github.com/alandotcom/wfgraph/pull/135) [`6b19caa`](https://github.com/alandotcom/wfgraph/commit/6b19caa92ea21447eda5dcf4e99402c44a3f91b6) Thanks [@alandotcom](https://github.com/alandotcom)! - Add optional `hidden` flag on actions so retired actions stay runnable while the editor picker omits them. Document forward-compatible action evolution in `docs/integrations.md`.

## 2.2.3

### Patch Changes

- [#132](https://github.com/alandotcom/wfgraph/pull/132) [`da8560d`](https://github.com/alandotcom/wfgraph/commit/da8560d12d51ce7395f06c746be3db7deb1c22a6) Thanks [@alandotcom](https://github.com/alandotcom)! - Auto-layout keeps a branch in its own column. An outlet a Lifecycle or Condition
  node draws now holds its column whether or not anything is wired to it, so a
  workflow with no Cancel branch still reads as a tree and wiring that branch later
  moves nothing already placed. A Group frame no longer sends the graph to the
  dagre fallback either: a rank is now as tall as the tallest node standing in it,
  so a frame takes a rank of its own and the chain around it stays centred.

## 2.2.2

### Patch Changes

- [#126](https://github.com/alandotcom/wfgraph/pull/126) [`d08d43f`](https://github.com/alandotcom/wfgraph/commit/d08d43fc37687a8e767ed47493c7e9a66c56d88d) Thanks [@alandotcom](https://github.com/alandotcom)! - Keep the canvas context menu inside the window. An item that explains why it is
  disabled now wraps its reason at a capped width rather than stretching the menu
  off the right edge, the menu opens upward when the pointer sits near the bottom,
  and it renders on the body so the properties panel no longer paints over it. A
  disabled row drops its keyboard shortcut, since the key does nothing there.

- [#126](https://github.com/alandotcom/wfgraph/pull/126) [`d08d43f`](https://github.com/alandotcom/wfgraph/commit/d08d43fc37687a8e767ed47493c7e9a66c56d88d) Thanks [@alandotcom](https://github.com/alandotcom)! - Paint the Group frame once, and give it back its side gutters. The frame node is
  typed `group`, which is also a React Flow built-in type, so its wrapper was
  picking up the library's default node border, fill and 10px of padding: a second
  rectangle around the frame, inset far enough that the member cards left a 2px gap
  at each edge instead of the 12px the layout reserves. The frame's label also
  takes the theme's foreground colour in dark mode now, rather than React Flow's
  fixed dark grey.

## 2.2.1

### Patch Changes

- [#121](https://github.com/alandotcom/wfgraph/pull/121) [`b15ee18`](https://github.com/alandotcom/wfgraph/commit/b15ee184c717d8053ab8cd8f75134bbc23095c27) Thanks [@alandotcom](https://github.com/alandotcom)! - Loading a workflow drops the previous one's issues.

  `loadWorkflowGraphAtom` cleared selection, undo history and the dirty flag, and
  left `workflowIssuesAtom` holding what the last graph was accused of. The
  collector is debounced by 300ms, so for that window the toolbar chip counted
  faults against a canvas whose node ids no longer matched, and the badges it
  claims to agree with had already gone with the old nodes. The load now empties
  the list, which is the state a first open already starts in.

## 2.2.0

### Minor Changes

- [#119](https://github.com/alandotcom/wfgraph/pull/119) [`ca0de9a`](https://github.com/alandotcom/wfgraph/commit/ca0de9a4d8be996e1430da6c7cee783be1bf76e2) Thanks [@alandotcom](https://github.com/alandotcom)! - Draw the canvas in a stroke a reader can follow.

  A node card is Paper on a Paper canvas, so its border is the whole card edge,
  and it was a `--border` hairline measuring 1.20:1. Edges came off the same
  token, and an edge into a subtree the run cannot reach then had 40% opacity
  laid over that, leaving nothing on screen. Two tokens replace it:
  `--canvas-line` at 3.95:1 on Paper and 3.21:1 on Void, carrying a node's
  resting border at 1.5px and the live wire; `--canvas-line-muted` at 2.0:1 in
  both themes for an unreachable edge, which now says so with a wider dash gap
  and a stopped march rather than by fading out.

  A Group frame was `bg-muted/40`, which lands near oklch(0.988) over the canvas
  and read as transparent. It is a solid fill behind the same 1.5px border, with
  a rule under its title, so the canvas, the frame and the member cards are three
  tones the eye can order.

  Node icons go from 24px to 20px, and the way back to the dashboard is a
  breadcrumb beside the workflow switcher rather than the first item inside it.

- [#119](https://github.com/alandotcom/wfgraph/pull/119) [`ca0de9a`](https://github.com/alandotcom/wfgraph/commit/ca0de9a4d8be996e1430da6c7cee783be1bf76e2) Thanks [@alandotcom](https://github.com/alandotcom)! - A draft always saves; an invalid graph never publishes.

  `prepareGraphSave` refused a graph whose nodes were half-built, which is the
  ordinary state of an editor session. The editor suppressed that 400 for
  autosaves, so the canvas sat dirty with nothing said and a reload discarded the
  work. The battery is split: the save asks only what has to be true of a graph in
  a row (it parses, and its stored expressions are ones the compiler produced), and
  the readiness half moves to `checkPublishReadiness` in `publish-checks.ts`.

  Nothing loses a guard. No run reads the draft column — both start paths load the
  published version row and refuse when there is none — and publish is the sole
  writer of the event subscription index, so an Event cannot reach a draft either.
  Publish is the one gate that makes a graph runnable, and it now runs required
  fields, Events, Event Split outlets, template references, connections and the
  unreachable-subtree check together. Draft saves also stop costing a query, since
  nothing left in that path reads the catalog or the database.

  In the editor, validation runs continuously against the graph rather than only
  when Run is pressed ([#2](https://github.com/alandotcom/wfgraph/issues/2)). Broken nodes wear a warning badge, the toolbar carries
  an issue count that opens the existing issues list, and Publish opens that list
  instead of spending a round trip on a refusal the canvas was already showing.
  The connection-missing triangle each action card used to draw from its own
  reading of the connection list is now one rule inside the shared collector, and
  every caller normalises its nodes the same way, so the canvas and the pre-run
  check cannot disagree about a node. Nothing is reported until the connection
  list has actually arrived: an empty list is a real answer, and using it for
  "not asked yet" would accuse every node that names a connection.

  Save state is a word rather than a dot — "Saving", "Unsaved changes", "Saved",
  "Save failed" — and closing or reloading the tab with an edit still in the
  debounce window asks first. Both are owner-only: a viewer of a public workflow
  can still nudge a node, and the refused save that follows would otherwise leave
  them holding a dirty flag and a leave-prompt they could never clear.

### Patch Changes

- [#116](https://github.com/alandotcom/wfgraph/pull/116) [`386e630`](https://github.com/alandotcom/wfgraph/commit/386e6308138f1a3cc2212d72575076ebfa4c9191) Thanks [@alandotcom](https://github.com/alandotcom)! - Order a loaded Group graph rest → frames → members so the canvas can reuse the
  store array instead of reallocating on every read.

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

- [#115](https://github.com/alandotcom/wfgraph/pull/115) [`4f34676`](https://github.com/alandotcom/wfgraph/commit/4f34676d7049a9a2577e873c1a79da9a89d43e09) Thanks [@alandotcom](https://github.com/alandotcom)! - A disabled step now ends its branch, whatever kind of step it is, and the canvas
  draws what that costs.

  The engine used to stop only at a disabled Condition or Event Split. A disabled
  lookup handed its null output on, and the step below read that null as an
  answer. One rule replaces the two: a disabled node is skipped, recorded with a
  null output, and nothing past it is scheduled. A saved workflow holding a
  disabled step therefore runs less of itself than it did before, which a minor
  bump carries because a disabled step was already a request to leave work out,
  and the old behaviour left the step below reading a null it could not tell from
  a real answer.

  The editor mutes every step the run cannot reach, which until now was drawn only
  for a Canceled subtree with no Cancel Event declared. A muted card sits at 50%
  opacity and its incoming edge stops animating, so the dead part of a graph reads
  as still. The disabled step itself keeps its own face, since a person needs to
  tell the step they switched off from the steps that lost their path because of
  it.

  Disabled belongs to a Group as a whole. Selecting the frame offers the toggle
  and writes the flag onto every member, which is what the engine walks. A member
  selected on its own no longer offers it, the same way it offers no Delete, since
  a frame with some members off and some on has no face it could honestly wear.
  Grouping a step that was already off takes the whole frame with it.

### Patch Changes

- [#115](https://github.com/alandotcom/wfgraph/pull/115) [`4f34676`](https://github.com/alandotcom/wfgraph/commit/4f34676d7049a9a2577e873c1a79da9a89d43e09) Thanks [@alandotcom](https://github.com/alandotcom)! - Centre the title and description on a canvas node again. Both are full-width
  truncating blocks, so the stack's `items-center` was centring the icon alone and
  leaving the words against the left edge.

  Draw a node's icon at 24px rather than 32px, which gives the two lines of text
  more of the card.

- [#109](https://github.com/alandotcom/wfgraph/pull/109) [`abba0dd`](https://github.com/alandotcom/wfgraph/commit/abba0dd82fa7896062cb6e38713e4254dd3e006c) Thanks [@alandotcom](https://github.com/alandotcom)! - Make the condition field picker a combobox so a long list of upstream paths can be typed to filter.

- [#110](https://github.com/alandotcom/wfgraph/pull/110) [`d6131a9`](https://github.com/alandotcom/wfgraph/commit/d6131a9dc95aefdd1ba4dffb5aad02991dda6e0a) Thanks [@alandotcom](https://github.com/alandotcom)! - Copy and paste selected canvas nodes, including a multi-node subgraph.

  Cmd/Ctrl+C, V, and D (and the node/pane context menus) copy action nodes
  without the Lifecycle Node, keep edges that ran between them, mint fresh ids
  on paste, and rewrite template tokens that named a copied node.

- [#112](https://github.com/alandotcom/wfgraph/pull/112) [`c2a626c`](https://github.com/alandotcom/wfgraph/commit/c2a626c8c6f115f580666ee4fffafe42cb334136) Thanks [@alandotcom](https://github.com/alandotcom)! - Make the canvas denser: 192×112px rectangular nodes and rounded orthogonal edges.

- [#115](https://github.com/alandotcom/wfgraph/pull/115) [`4f34676`](https://github.com/alandotcom/wfgraph/commit/4f34676d7049a9a2577e873c1a79da9a89d43e09) Thanks [@alandotcom](https://github.com/alandotcom)! - Drop `react-grab`. It was a dependency of the published editor for the sake of
  one development-only dynamic import, so every adopter installed it to run code
  that a production build never reaches.

- [#115](https://github.com/alandotcom/wfgraph/pull/115) [`4f34676`](https://github.com/alandotcom/wfgraph/commit/4f34676d7049a9a2577e873c1a79da9a89d43e09) Thanks [@alandotcom](https://github.com/alandotcom)! - Drop the `Temporary` edge component. Nothing built an edge of that type, so the
  canvas registered a component it could never resolve to.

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

- [#115](https://github.com/alandotcom/wfgraph/pull/115) [`4f34676`](https://github.com/alandotcom/wfgraph/commit/4f34676d7049a9a2577e873c1a79da9a89d43e09) Thanks [@alandotcom](https://github.com/alandotcom)! - Draw a Group's interior edges, so parallel members read as parallel. The frame
  already kept the store edges naming its children, and the engine still ran them
  side by side and joined them at the exit; the canvas painted the members as a
  bare grid with no handles, which made a fan-out look like a sequence.

  A nested card now carries invisible handles for those edges to meet at, a row
  narrower than the widest one is centred so a join sits under everything it
  joins, and the rows are spaced far enough apart for the path to be read. A
  nested Condition keeps its two branches on the offsets a standalone Condition
  uses, so a fan-out inside a frame paints as two paths. An interior edge is
  display only: the frame owns every edit, since deleting one would strand a
  member.

  Ungrouping rebuilds the freed steps at the pitch auto-layout uses, rather than
  leaving them overlapping at the compact spacing they had inside the frame.

  Hold a member inside its frame until the frame goes. Deleting one on its own
  left the frame naming an exit that no longer existed, and the next edge painted
  off the frame's outlet named that dead step too; graphology then invented a node
  for it and the save failed on an unreadable `Missing key at ["nodes"][6]`. Every
  delete path asks one question and gives one answer: the delete key, the context
  menu, and the panel's own button all refuse a selection that reaches into a
  frame without taking the frame, and each says to ungroup first rather than
  doing nothing. `createSerializedWorkflowGraph` now refuses an edge naming a node
  the graph has no node for, and says which edge.

- [#115](https://github.com/alandotcom/wfgraph/pull/115) [`4f34676`](https://github.com/alandotcom/wfgraph/commit/4f34676d7049a9a2577e873c1a79da9a89d43e09) Thanks [@alandotcom](https://github.com/alandotcom)! - Group lookup and Condition steps on the canvas as a single-entry, single-exit
  frame so a sequence can copy-paste the same fetch-and-stop after each Wait.
  Lookups inside the frame may run side by side and AND-join at the Condition.

## 2.0.2

## 2.0.1

## 2.0.0

### Patch Changes

- [#100](https://github.com/alandotcom/wfgraph/pull/100) [`73feb18`](https://github.com/alandotcom/wfgraph/commit/73feb18706a0d38157a5e8c9899b4644b210c04a) Thanks [@alandotcom](https://github.com/alandotcom)! - Release the editor canvas whenever no surface is left showing the open run.

  Opening a run pins its published graph to the canvas and locks editing, and only
  the Runs panel's own controls released it. Two ways of hiding the panel did not:
  closing the node config sheet on a narrow viewport, and collapsing the rail on a
  wide one. Both leave the Runs tab selected with its tab bar off screen, so the
  run stayed pinned and every edit was refused with nothing on screen to say why.
  Each now closes the run as it goes, and the panel comes back on Properties.

  Opening an overlay now runs the `onClose` of whatever it replaces, matching every
  other path that takes an overlay off the stack. Tapping Test Run while the config
  sheet was up discarded the sheet silently, which was the same locked canvas by a
  third route.

  The Runs panel's Back button no longer leaves the Runs tab. It clears the open
  run and returns to the runs list its label names, which is what the route's tab
  rule now allows: a run in the URL opens the Runs tab, and its absence leaves the
  panel's own tab alone.

- [#95](https://github.com/alandotcom/wfgraph/pull/95) [`a9f08b4`](https://github.com/alandotcom/wfgraph/commit/a9f08b4883375cc8492ae4f53eae4e4876ea7fdc) Thanks [@alandotcom](https://github.com/alandotcom)! - Fix the editor canvas staying read-only after the user leaves the Runs tab.
  Opening a run pins its published graph to the canvas and locks editing, and the
  Runs panel's Back button was the only control that released it. A switch to the
  Workflow tab left the run id in the URL, so the canvas kept refusing every edit
  with nothing on screen to say why. The pinned graph now reads through the same
  Runs-tab gate that the run's status chips already used.

## 1.0.0

## 0.3.0

## 0.2.0

## 0.1.0

## 0.0.2

### Patch Changes

- [#84](https://github.com/alandotcom/wfgraph/pull/84) [`33a616f`](https://github.com/alandotcom/wfgraph/commit/33a616f4118adb125f578627a21310a1ca24912f) Thanks [@alandotcom](https://github.com/alandotcom)! - Each package now ships its own README, so its npm page describes what it is rather than
  offering to let someone add one, and declares `engines.node` at the Node 24 floor the repo
  already builds against, so an install on an older runtime warns instead of failing later.

## 0.0.1

### Patch Changes

- First published release. `@wfgraph/core` carries the run engine, the authoring
  vocabulary and `createWfGraphApp`; `@wfgraph/client` carries the editor bundle a
  host hands it; `@wfgraph/plugins` carries the six built-in integrations.
