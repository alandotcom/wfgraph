# Workflow Graph

Workflow Graph lets a developer embed a workflow engine in their app and hand a visual
editor to the people who build workflows on top of it. Two personas share the
system, and most of this vocabulary exists to keep their responsibilities
apart: the Event Author supplies vocabulary, the Workflow Builder assigns it
meaning per workflow.

## Language

### Personas

**Event Author**:
The developer embedding the library who defines Events and Entities in code:
their names, payload or state shapes, Entity bindings, and resolvers.
_Avoid_: Trigger Author (retired with the authored trigger), developer
(ambiguous), integrator

**Workflow Builder**:
The person in the visual editor who assembles a workflow and declares its
Lifecycle Rules. Owns every lifecycle decision for their workflow.
_Avoid_: user (ambiguous), operator

### Events

**Event**:
A named payload shape declared in code: name, label, payload schema, optional
Correlation Path, and optional Entity bindings. An Event carries no lifecycle
role; roles are assigned per workflow by the Workflow Builder.
_Avoid_: trigger (the retired authored bundle of events and policy)

**Integration Event**:
An Event declared on `defineIntegration` rather than by the host. The catalog
stamps `EventMetadata.integration`. A Workflow Builder names one Connection
per integration those Events belong to at Publish.

**Webhook intake**:
The ungated POST that turns a vendor callback into an Event send. Addressed at
a Connection (`POST {basePath}/api/webhooks/{type}/{connectionId}`), mounted
on machine routes so host `auth` does not consume the body. The vendor
signature is the credential. The Connection id travels as delivery metadata,
not as a payload field.

**Event inbox**:
The table every Event arrival is recorded in before anything acts on it
(`workflow_event_inbox`). Every source writes one row per arrival: a host's
`app.events.send`, `POST {basePath}/api/events`, Webhook intake, the Inngest
forwarders, and a host's own insert in its own transaction. The row's id is
the delivery id of every run the arrival opens. The database executor delivers
each `pending` row once and marks it `delivered` or `failed`, and a sweep
deletes settled rows past the retention window, which is also the window an
idempotency key deduplicates within.
_Avoid_: queue, outbox (the inbox is the arrival's record, which a host may
fill from its own transaction)

**Correlation Path**:
The payload path on an Event where its Entity Value sits. The Event Author
declares one as the default; the Workflow Builder sets the path their own
workflow reads it at, and that one wins.

**Entity Value**:
The legacy untyped string a workflow without a tracked Entity uses for
Concurrency and cancellation, read from an Event payload at its Correlation
Path. Two Events describe the same thing when their Entity Values are equal,
even when their Correlation Paths differ. A start with no payload uses the
workflow itself as its Entity Value, so Concurrency stays meaningful on
scheduled workflows.
_Avoid_: correlation key (the retired implicit wait-match model)

**Entity**:
A reusable host-authored definition of a tracked thing. Its stable `type`,
human label, current-state schema, and read-only resolver are declared once
with `defineEntity`; Events refer to that object through named, typed bindings.
The Workflow Builder chooses one Entity type and one compatible binding for
every Lifecycle Event. Workflow Graph persists the resulting Entity type and
ID as the Execution's immutable typed identity.

**Entity State**:
The current JSON-object state a host Entity resolver returns for one Entity ID.
The host remains its system of record. Tracking an Entity makes its declared
fields available to text templates and Condition nodes. Workflow Graph resolves
only the fields a node reads, immediately before that node runs on either
Lifecycle side. A before-node Eligibility check and that node's reads share one
snapshot. Workflow Graph retains the projected values at the durable node
boundary for replay; Entity State is never a Lifecycle payload or node output and
stays out of logs and audit metadata. A `null` result means that the Entity no
longer exists; a timeout, thrown error, or schema-invalid result is an operational
failure.

### Lifecycle

**Lifecycle Rules**:
The Workflow Builder's per-workflow declaration of a run's lifetime: Start
Events and their Start Filters, Cancel Events and their Cancel Filters, Entity
Eligibility when configured, Concurrency, whether manual starts are allowed,
and the cron schedules that start a run. Lives on the Lifecycle Node. One
Event never holds the start role and the cancel role in the same workflow; the
editor rejects that configuration.
_Avoid_: Routing Policy (the retired per-event verb table), Replace, Ignore
(retired verbs of that table)

**Lifecycle Node**:
The workflow's entry node on the canvas. Carries the Lifecycle Rules and two
outlets, Started and Canceled. Scheduled and manual runs enter as start
sources on this node. An unconnected outlet ends the run quietly.

**Start Event**:
An Event the Lifecycle Rules name as starting a run. When one arrives, its
Start Filter decides whether the arrival counts, then Concurrency applies, then
a new Execution enters through the Started outlet carrying the payload. A
workflow may name several, which is how one graph answers an appointment being
booked and being moved; a node behind Started may then be reached by any of
them, and an Event Split is what tells them apart. A tracked workflow selects
its Entity ID before Concurrency. When it also declares Entity Eligibility, the
resolver and eligibility check run between Entity ID selection and Concurrency.

**Schedule**:
A cron expression and an IANA time zone on the Lifecycle Rules that starts a
run at each time it names. A scheduled run is a run of the published version
that names no Event and carries no payload, so it uses the workflow itself as
its Entity Value and an Event Split stops it. A schedule takes effect at
Publish, a paused workflow does not fire, and a time missed while no worker
ran fires once, for the latest one. A workflow that tracks an Entity cannot
hold one.
_Avoid_: cron job, trigger (a schedule is a start source on the Lifecycle Node)

**Start Filter**:
The condition an arrival must satisfy before a run opens, written per Start
Event. An arrival that does not satisfy it opens no Execution and is recorded
as a Refused Start, which is what separates it from a Condition node behind
Started: by the time that node runs, Concurrency has already displaced whatever
was in flight (ADR-0016). It compares payload fields and the Arriving Event
against literals, having no run to read a value from. Optional, and one filter
covers several Start Events for as long as it reads only the paths they agree
on. It governs arrivals alone: a manual run is a person asking for this run, and
starts whatever the filter says.

**Entity Eligibility**:
A positive Lifecycle condition over current Entity State. The Workflow Builder
chooses one or both checkpoints: before opening an Execution, before each
enabled executable node on the Started side. An admission refusal opens no
Execution. An in-run refusal claims an execution-wide Exit before the node,
prevents later nodes from starting, and skips the Canceled outlet. Work already
admitted may finish. Entity Eligibility is distinct from payload Start Filters
and host-sent Cancel Events.

**Exited**:
How an Execution ends when an in-run Entity Eligibility check fails because its
condition is false or the Entity no longer exists. Expected business outcome,
with no Canceled outlet and no engine failure. Run history records the reason,
Entity type, condition identifier, blocked node, and check time, but no Entity
ID or Entity State.

**Event Split**:
A node whose outlets are the Events that can reach it, one each, derived
rather than configured. A run leaves by the outlet naming its Arriving Event,
and an unconnected outlet ends the run quietly. Optional: several Events share
one branch for as long as it reads only the paths they agree on (ADR-0010).

**Reachable Field**:
One path a node may address on the Lifecycle Node, as the Events reaching it
agree on it. A path all of them declare keeps its type; a path some of them
declare is nullable, because a run can arrive without it; a path they type
differently has no type at all, and needs an Event Split above the node before
anything can read it.

**Template Reference**:
A `{{@nodeId:Label.path}}` token in a node's config, which the engine replaces
with that path of the named node's output just before the node holding it runs.
It may name any node upstream of the node holding it, the Lifecycle Node
included, and a node behind the Canceled outlet may also name a node behind the
Started outlet. Publish, a draft run and the editor refuse a reference to any
other node of the graph, such as one on a parallel branch, because that node may
or may not have run by then.

**Condition Source**:
The node a Condition rule's field comes from, stored in the field as
`$node:<node id>.<path>`. The rule reads that node's output the way a Template
Reference does, the Lifecycle Node's being the payload of the Arriving Event on
the Condition's branch, so two nodes offering one path stay two values. Publish,
a draft run and the editor refuse a Condition Source that is not upstream of
the Condition or no longer in the graph. A rule stored without one reads its
path from every finished output folded together in the graph's node order,
where the later node wins; such a rule keeps running that way, and the editor
warns where more than one node above the Condition offers its path.

**Cancel Event**:
An Event the Lifecycle Rules list as canceling runs. When one arrives and its
Cancel Filter accepts it, every matching in-flight Execution jumps to the Canceled
outlet at its next step boundary. Tracked workflows match immutable Entity type and
ID; untracked workflows match the Correlation Path's Entity Value. A run an older
published version started under the other of those two forms is matched in its own
form, read from that version's Lifecycle Rules, and Concurrency compares it the same
way. A Cancel
Event reaches a run whose Start Event was received no later than it, whichever of
the two is delivered first, and never a run whose Start Event was received after
it. Stopping a
sequence mid-graph is an unwired Condition False, not a Cancel Event.

**Cancel Filter**:
The condition an arrival must satisfy before it can cancel a run, written per
Cancel Event. A declined arrival leaves every Execution active and still reaches
Wait Subscriptions. The filter compares payload fields and the Arriving Event
against literals. The filter runs before the workflow selects an Entity binding
or requires an Entity Value.

**Arriving Event**:
The Event that put a branch of a run where it is: the Start Event it began on,
the Cancel Event below the Canceled outlet, and the Event that woke an
event-mode Wait for everything below that Wait. Each branch carries its own,
so a node reads the arrival of the nearest Wait above it on its own path, and
addresses that Event's payload where it addresses the entry node. A node
joining branches that carry different arrivals takes the one on its incoming
edge listed first in the graph. A timeout that continues
below an event-mode Wait names none, so an Event Split there stops rather
than taking a Start Event outlet. A manual run names one of the Start Events
to stand in for, or none at all, and one naming none reaches an Event Split
and stops there, which is why such a graph refuses it outright. A
Condition node reads it as a field of its own, which is what lets one branch
answer several Events, since an outlet is one outlet however many feed it. Once
such a Condition has decided, the editor offers the nodes on each of its lines
only the Events still possible there.

**Concurrency**:
How many Executions may exist per Entity Value: one at a time with newest
wins, one at a time with first wins, or unlimited. Newest wins is how a
reschedule replaces a run; the retired word for that was Replace.

**Superseded**:
How an Execution ends when newest-wins Concurrency lets a newer start take
its place. Quiet: no outlet fires, and run history records the status.

**Refused Start**:
A start that opened no Execution, because the Start Event's Start Filter
declined the arrival, first-wins Concurrency found a run for the entity already
going, the payload carried nothing at the Correlation Path Concurrency needs, a
manual start was not allowed, or a manual start named no Event into a graph that
splits on one. A schedule's slot that did not run is one too: the published
version no longer passed the checks a run starts with, or the fire failed on
every retry. Recorded as an audit row with no Execution behind it.

**Canceled Branch**:
The branch behind the Canceled outlet. Runs inside the same Execution, so it
reads the run's earlier node outputs and the canceling payload. Terminal: a
run inside it finishes it regardless of later Events. The Execution then ends
with status canceled. It cannot rejoin the Started branch. It may park on a
Wait and be handed to a branch run of its own, the same way the Started branch
is. A Cancel claim on the Execution admits Canceled-side work and refuses
Started-side work; an Exit claim refuses both. The claim also releases the
Entity's Concurrency slot, so a later Event for the same Entity opens a run
beside this branch rather than waiting for it to finish.

**Join**:
A node with more than one incoming edge. The run reaches it only after every
predecessor has completed successfully and released what is below it
(AND-join), which is how two lookups run side by side and both feed the next
step. Fan-out onto those predecessors is unchanged: an ordinary action (or the
Lifecycle Node's Started outlet) already schedules every outgoing edge
together. A Wait on either arm, a join across exclusive Condition or Event
Split outlets, and a rejoin of Started with Canceled are refused.

**Group**:
An organizational frame the editor draws around executable steps. Each member
names the frame as its parent. The stored edges connect steps to steps, and the
engine walks those edges, so a run takes the same path whether or not its steps
sit in a Group. A frame sits at the top level of the graph and connects to the
graph only through its members. The Group's boundary is derived from membership
and the stored edges: the outside steps that enter the Group, the members they
enter, the members whose edges leave it, the outside steps those edges reach,
and the members where a path ends inside it. A frame has no enabled state or
run behavior of its own. Its config holds one key, `direction`, vertical or
horizontal, which the editor does not read. The editor draws a Group in place
on the one workflow canvas, as a region around its members, which are ordinary
steps whose connections attach to them; a viewer can collapse it to one card
with one inlet and one outlet for the session.
Removing a frame ungroups its members and keeps every stored edge, and an edit
that leaves a Group with fewer than two steps ungroups it the same way. The
editor groups a selection only when the Group it would form meets the Publish
rules below.
A draft save refuses a Group member that is the Lifecycle Node, an Add node,
or another Group, and refuses a stored edge that touches a frame. Publish
refuses a Group that holds an Event Split or holds fewer than two other steps.
Edges may enter the Group from one outside outlet, which may connect to several
members, and a path may end inside the Group. Edges leave the Group as one
continuation. That continuation is one inside outlet, which may be one branch of
a Condition whose other branch ends inside the Group, or several inside outlets
whose edges all reach the same outside step and target handle, which then runs
once after all of them. A join inside a Group takes every arm and every
predecessor from inside the Group. A Group may sit on an arm of a join outside
it. Publish refuses a Group whose Condition sits on an arm of any join, because
the branch the Condition does not take leaves that join unreleased. A draft
that breaks the Publish rules still saves, and a draft run ignores them,
because a Group does not change how a run executes.

**Precedence**:
One fixed order when an Event arrives: Lifecycle Rules apply first, then the
Event reaches the Wait Subscriptions of surviving runs. A start validates its
payload, applies its Start Filter, establishes typed Entity identity and any
admission Eligibility verdict, then applies Concurrency and opens the Execution.
A Cancel Filter runs before Entity binding or Correlation Path selection and
cancellation. These filters let a declined arrival leave every run in flight.

### Waits

**Wait Subscription**:
A Wait node's own subscription to any Event, with an optional match
expression over the arriving payload. Independent of the Lifecycle Rules: an
Event needs no lifecycle role to wake a wait, and waking follows Precedence.
The Events it parks on become the Arriving Event for everything below the
Wait, which is how an Event Split after a Wait tells those arrivals apart.
A Wait that first parks after a matching Event was already delivered, since
its run started, wakes at once with the oldest such Event. The Event that
started the run, the Cancel Event that claimed it, and an Event that already
woke a Wait of the run never count.
A step above a Wait keeps its memoized output when the run resumes, so fresh
data after a Wait comes from a copy of the lookup steps placed below the Wait.

**Hop**:
One park of a Wait node. A Wait parks again on a further hop when a Migration
makes it recompute its parameters. The Wait's output reports the number of parks
in a `hops` field. A recompute resolves durations, targets and allowed hours
from the instant of the first park, so a Migration leaves the clock running from
that instant.

### Runs

**Workflow Version**:
An immutable copy of a workflow's graph, stored with the catalog fingerprint it
was sound against. A version is one of two kinds. A published version is what
each Publish creates; it takes the next number in sequence, and the workflow
points at the newest one. Event starts run the published graph and refuse a
workflow that has never been published. A draft snapshot is the graph a Draft
run freezes for itself. It has no number, stays out of the version history, and
is never published. A draft save edits the workflow's own graph and creates no
version. Published versions form durable history, and an Execution remains
pinned to the version it started against. The run retention sweep deletes a
draft snapshot once no Execution references it and no Draft run has pinned it
within the window, and never deletes a published version.

**Version Usage**:
The current published version and every Workflow Version an active Execution
pins. Usage shows active-run counts and the oldest active run, then compares a
version's catalog fingerprint and action ids with the live catalog so a builder
can see catalog drift or missing actions before those runs need attention.

**Publish**:
The hard gate that turns a draft into a Workflow Version, and the only place a
graph is held to whether it can run: required fields, Events, Event Split
outlets, Group boundaries, template references, connections, and unreachable
subtrees. A draft save asks none of that and stores whatever parses, because a
half-built node is the ordinary state of an editor session. Publish refuses a
draft that is semantically identical to the current version. A confirmed Publish
advances the version number even when the draft restores content from an older
version. A draft snapshot takes no number and never moves the pointer. The event
subscription index tracks the published graph, so a half-built draft cannot
start runs on an Event.

**Paused workflow**:
A workflow its builder has stopped from opening new runs. A pause refuses every
new start: an arrival of a Start Event opens no run, a manual run is recorded as
ignored, and a schedule does not fire. The runs already in flight are untouched:
a Cancel Event still claims them, and an Event still wakes their Waits.
Resuming the workflow lets the next start open a run again.

**Execution**:
One run of one workflow, started by a Start Event, a schedule, or a manual
test. Pins the Workflow Version it started against, and a Migration is the one
way that pin moves. Ends with exactly one status: completed, canceled,
superseded, exited, or failed. An ended Execution is kept until the host's run
retention window passes and, for a run an Event's delivery opened, until that
delivery's inbox row is deleted. A sweep then deletes it with its node logs and
timeline. A host that sets no window keeps every run.
_Avoid_: workflow (a workflow is the definition; an Execution is one run of it)

**Migration**:
Moving an open Execution from the Workflow Version it pinned to another
published version of the same workflow, usually the current one. It reaches a
run parked on a Wait. The parked Wait recomputes its parameters from the new
version's config and parks again on the next hop. Nodes below the Wait then run
the new version's definitions, and nodes above the Wait keep the outputs they
already produced. A preflight report classifies every in-flight run as eligible
or refused before anything moves. A tracked run keeps its immutable typed Entity
identity and is refused when the target tracks another Entity type or its
Eligibility rule does not fit the current Entity schema. A refused run stays on
its old version, so a partial Migration leaves the workflow's runs spread over
two versions.
_Avoid_: rebase, upgrade, hot-swap, version bump

**Draft run**:
One run of the graph on the canvas, started by the Run draft command. It freezes
that graph as a draft snapshot and pins itself to the snapshot, so a workflow
that has never been published can still run. Repeated runs of an unchanged
canvas share one snapshot, from the second run onward. A Draft run always reaches test
recipients, whatever the Published mode is, because nobody has reviewed the
graph it executes.
_Avoid_: current graph, working copy, unsaved changes (the canvas graph is the
Draft)

**Published run**:
One manual run of the published version, named by its number ("Run v7"). It
reaches the recipients the Published mode names, the same recipients an Event
start reaches.
_Avoid_: run workflow (the name must say which of the two graphs runs)

**Try**:
Each time the executor runs a step inside an Execution. A step that fails with
a retriable error is tried again, up to the executor's retry limit, so the Runs
view counts "try N of M": N is the step's failures so far plus one, and M is
the retry limit plus one. A failure counts whether the step threw, its worker
stopped renewing the lease while the step ran, or a host's time budget cut
the step off. A finished node says which try it ended on.
_Avoid_: retry number (a retry is any try after the first)

**Stalled**:
An in-progress Execution whose worker stopped renewing its lease, so no worker
is acting on it until the next one claims it. The Runs view names the node the
worker was running, or says it stalled between steps.
_Avoid_: stuck, crashed, hung

**Unclaimed**:
An in-progress Execution that has been due for longer than its host allows and
that no worker has claimed. The threshold is the host's: two polls of its worker
loop, never under a minute, or two Cron Trigger intervals on a Worker. A due run
inside the threshold is only queued for a worker.
_Avoid_: not claimed, orphaned, stuck

**Published mode**:
A per-workflow setting, live or test, deciding which recipients Events and
Published runs reach. Live means real recipients, and test means the test
recipients each integration defines. The setting does not affect a Draft run,
which is always a test run. The editor shows it beside the version it governs
("v7 · Live").
_Avoid_: run mode, workflow mode, production, sandbox

### Extensions

**Internal Extension**:
Work that runs inside the host's own process. Its Events arrive because the
host sent them, and its actions need no credential and reach nothing over the
network. `defineEvent` and `defineAction` are how one is written. Who wrote it
decides nothing: a published package of pure-compute actions is internal too.

**External System**:
A system Workflow Graph reaches over HTTP, holding credentials an operator supplied.
`defineIntegration` and `defineStep` are how one is written, and
`callExternal` is the one call that reaches it, carrying the timeout, the
retry schedule, and the rule about when a request may be sent twice.
_Avoid_: vendor (the retired word, which named who was called rather than what
the boundary guarantees)

**Connection**:
One authorization for one External System, with an id and a name. It can hold
credentials an operator entered or an OAuth grant the External System issued.
An application may hold several for the same system, which is two Slack
workspaces or two Twilio accounts. An action node names the one it runs as.
An integration-owned Event names the one it arrives through.

**Action Link**:
A labelled URL a host action declares, naming a page the host serves, such as a
preview of the email a node will send. The editor shows it in the Inspector
while the node is selected, and fills in the open workflow's id and the node's
id.
Workflow Graph renders nothing behind it and calls no host code when it is
followed; the host's page reads the node's saved draft with `readDraftNode`
after its own authorization.

### Editor

**Inspector**:
The card floating at the right edge of the canvas that holds the selected
object's editor, or in Runs an open run at Browse and a run node's evidence at
Focus. It has one shape: it opens while there is a subject and closes when the
subject goes, on its close control, or on Escape with nothing left to step back
through. Closed by the person, it stays closed on that subject until another
is selected or a press on the step opens it again. Draft with nothing selected,
two or more selected steps, whose commands are the context menu's, and the run
list show no Inspector. Its title names the subject; in Draft it is where a
step, Group or the Lifecycle Node is renamed. Draft,
each run, and each entered Group remember their own inspected object, scroll
position, and camera. While the review sheet Publish opens is on screen, it
covers the Inspector. On a phone a sequence of sheets takes its place.
_Avoid_: details column, Canvas Reveal (the retired panel that floated over the
canvas), sidebar, inspector panel

**Outline**:
The workflow in run order, one row per step, floating as plain rows at the top
left of the canvas: what starts a run, the numbered steps and an Add a step row
at each open end. In Runs it is the run list, or the open run's outline. A row
and its canvas card answer the same gestures. On a phone it is the main view.
_Avoid_: outline column, step list, sidebar

### Build Agent

**Build Agent**:
The chat in a panel floating over the canvas's bottom corner, a conversation with its prompt line at its foot, that
reads the extension catalog and the open workflow, then edits the canvas on the Workflow Builder's behalf. It writes
through the same tools a person's clicks write through, so what it produces is
a workflow like any other. The built-in Build Agent makes its edits in
`run_script` programs against a workflow builder whose functions run the
authoring tools' handlers, and a host's own runner makes them with the
authoring tools, as an MCP client does. Turned on by a host passing a model
key; absent otherwise, panel and all.
_Avoid_: assistant, copilot (neither says what it acts on)

**Draft Document**:
The nodes and edges one turn of the Build Agent reads and edits. It arrives
with the request, lives for that request, and is handed back for the editor to
apply. It is never the canonical workflow: that stays in the editor and in the
database, and the Draft Document is a copy a turn is allowed to change.

**Turn**:
One exchange: the Workflow Builder's message, the model calls it makes, the
tools those calls run, and the answer it writes. A turn may go back to the
model many times, because the model reads what one tool call answered, such as
a catalog lookup, before it makes the next. Nothing of a turn is kept once it
ends.
