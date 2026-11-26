/**
 * `run_script`: the built-in build agent's single build tool, which runs a
 * short JavaScript program against the workflow builder, and the toolkit that
 * offers it beside the run tools.
 *
 * A script runs in the turn's draft through one transaction. When it throws
 * or hits a limit, nothing it did is kept and the draft is as it was before
 * the script ran; when it finishes, all of its edits are stored as one
 * revision, and a script that changed nothing stores none. The answer carries what the script returned, a sentence or two
 * on what changed, the validation result and each step's current number and
 * label, so a model can reply without another call.
 *
 * A host that passes a provider function's value as `agent` runs this
 * toolkit, and the provider entry supplies the `ScriptSandbox`
 * implementation. A host's own runner and the MCP endpoint offer the
 * authoring tools in `#src/toolkit`.
 */

import { Data, Effect, Schema } from "effect";
import { Tool, Toolkit } from "effect/ai";
import type { ExtensionCatalog } from "@wfgraph/shared/extensions/catalog";
import { isGroupNode } from "@wfgraph/shared/graph/group-boundary";
import { getNodeDisplayName } from "@wfgraph/shared/graph/node-display";
import type { WorkflowNode } from "@wfgraph/shared/graph/types";
import {
  isJsonObject,
  type JsonValue,
  readJsonValue,
} from "@wfgraph/shared/types/json";
import { isBlank } from "@wfgraph/shared/types/string";
import { generateId } from "@wfgraph/shared/utils/id";
import { omitUndefined } from "@wfgraph/shared/utils/omit-undefined";
import { type AgentDocument, WorkflowDraft } from "#src/document";
import {
  graphReadToolHandlers,
  ValidateWorkflow,
} from "#src/tools/graph-read-tools";
import { referencesBrokenBetween } from "#src/tools/reference-diagnosis";
import {
  ListFieldOptions,
  ListRuns,
  ReadRun,
  runToolHandlers,
  StartTestRun,
} from "#src/tools/run-tools";
import { writeHints } from "#src/tools/tool-hints";
import { makeBuilderHost } from "#src/script/builder";
import type { BuilderRefusals } from "#src/script/builder-functions";
import { builderPrelude } from "#src/script/builder-prelude";
import {
  HOST_CALL_CHECKS,
  type ScriptOutcome,
  ScriptSandbox,
} from "#src/script/sandbox";
import {
  checkReference,
  MARKER_PATTERN,
  type ReferenceMarkers,
  referenceMarkers,
} from "#src/script/script-references";
import type { Resolution } from "#src/script/script-specs";
import { quotedLabel } from "#src/script/script-views";

/** The longest script source one call takes, in characters. */
export const MAX_SCRIPT_CHARS = 20_000;

/** The longest returned value the answer carries, as JSON text. */
export const MAX_RESULT_CHARS = 12_000;

/** How long one script may run. */
const SCRIPT_TIMEOUT_MS = 5_000;

/**
 * How many interrupt checks one script may use, each builder call counting as
 * `HOST_CALL_CHECKS`. On Node a loop that does almost nothing on each pass
 * reaches this budget before the 5-second clock: `while (true) {}` stops
 * after about 0.8 seconds, and a loop that increments a counter after about
 * 4 seconds. A loop that does more on each pass, such as calling a function
 * or allocating, makes fewer checks a second and is stopped by the clock at
 * 5 seconds. A loop of builder calls stops after `MAX_BUILDER_CALLS` of them,
 * or at 5 seconds when the calls are slow. On a deployed Cloudflare Worker
 * the clock does not advance while a script runs, so there this budget is
 * what stops a runaway loop.
 */
const SCRIPT_INTERRUPT_CHECKS = 50_000;

/**
 * The most builder calls one script can make: the check
 * budget spent on builder calls alone. The most any of 4,209 recorded eval
 * scripts made is 70, a `readable` call for each step of a large workflow.
 */
export const MAX_BUILDER_CALLS = SCRIPT_INTERRUPT_CHECKS / HOST_CALL_CHECKS;

/** How much memory one script may allocate. */
const SCRIPT_MEMORY_BYTES = 32 * 1024 * 1024;

/**
 * The longest error message a stopped script's reason quotes, in characters.
 * A script chooses its own error's message and name, so both are cut before
 * the reason enters the chat history.
 */
const MAX_ERROR_MESSAGE_CHARS = 2_000;

/** The longest error name a stopped script's reason quotes, in characters. */
const MAX_ERROR_NAME_CHARS = 100;

/** The most labels a change summary names before it counts the rest. */
const NAMED_LABELS = 8;

const validationFields = ValidateWorkflow.successSchema.fields;

export const RunScript = Tool.make("run_script", {
  description:
    "Run a short JavaScript program against the workflow builder the instructions describe. The program reads the catalog and the workflow, edits the workflow, and returns a value. Whatever it returns is answered back. When it throws, nothing it did is kept. When it finishes, its edits are kept as one change, and the answer gives the validation result and every step's number and label.",
  parameters: Schema.Struct({
    source: Schema.String.annotate({
      description: `The program, run as the body of a function, so return hands back a value. At most ${MAX_SCRIPT_CHARS} characters.`,
    }),
  }),
  success: Schema.Struct({
    /** What changed, in a sentence or two, or that nothing did. */
    summary: Schema.String,
    changedGraph: Schema.Boolean,
    /** What the script returned, absent when it returned nothing or too much. */
    result: Schema.optionalKey(Schema.MutableJson),
    /** Why `result` is cut, and the start of the returned value. */
    resultNote: Schema.optionalKey(Schema.String),
    /** Config values this script left unreadable, which nothing else reports before Publish. */
    notes: Schema.optionalKey(Schema.Array(Schema.String)),
    validation: Schema.optionalKey(
      Schema.Struct({
        canSave: validationFields.canSave,
        saveIssues: validationFields.saveIssues,
        canPublish: validationFields.canPublish,
        publishBlockers: validationFields.publishBlockers,
        warnings: validationFields.warnings,
      })
    ),
    steps: Schema.optionalKey(validationFields.steps),
  }),
  failure: Schema.Struct({ reason: Schema.String }),
  failureMode: "return",
}).annotateMerge(
  writeHints({ title: "Run a script", destructive: true, idempotent: false })
);

/** The sentence every failed script's reason ends with. */
const NOTHING_KEPT =
  "Nothing the script did was kept: the workflow is as it was before this script ran.";

/** The sentence a stopped script answers: where it stopped, why, and that nothing was kept. */
export function scriptFailureReason(
  outcome: Exclude<ScriptOutcome, { readonly status: "returned" }>
): string {
  if (outcome.status === "limit") {
    switch (outcome.limit) {
      case "time":
        return `The script ran longer than its ${SCRIPT_TIMEOUT_MS / 1000}-second limit and was stopped. Look for a loop that never ends. ${NOTHING_KEPT}`;
      case "steps":
        return `The script ran more steps, or made more builder calls, than one script is allowed (at most ${MAX_BUILDER_CALLS} builder calls) and was stopped. Look for a loop that never ends, or split the work across scripts. ${NOTHING_KEPT}`;
      default:
        return `The script used more than its ${SCRIPT_MEMORY_BYTES / (1024 * 1024)} MB memory limit and was stopped. ${NOTHING_KEPT}`;
    }
  }
  const where = outcome.line === undefined ? "" : `Line ${outcome.line}: `;
  const message = cutErrorText({
    text: outcome.message,
    limit: MAX_ERROR_MESSAGE_CHARS,
    what: "error message",
  });
  const what =
    outcome.name === "Error"
      ? message
      : `${cutErrorText({ text: outcome.name, limit: MAX_ERROR_NAME_CHARS, what: "error name" })}: ${message}`;
  return `${where}${what} ${NOTHING_KEPT}`;
}

/** An error's text as a reason quotes it: its start, and a note, when it is longer than `limit`. */
function cutErrorText(input: {
  readonly text: string;
  readonly limit: number;
  readonly what: string;
}): string {
  const { text, limit, what } = input;
  return text.length <= limit
    ? text
    : `${text.slice(0, limit)} (The ${what} was ${text.length} characters, more than the ${limit} this tool answers, so it was cut here.)`;
}

function named(labels: readonly string[]): string {
  const shown = labels.slice(0, NAMED_LABELS).join(", ");
  return labels.length > NAMED_LABELS
    ? `${shown} and ${labels.length - NAMED_LABELS} more`
    : shown;
}

function edgeKeys(document: AgentDocument): Set<string> {
  return new Set(
    document.edges.map(
      (edge) => `${edge.source} ${edge.target} ${edge.sourceHandle ?? ""}`
    )
  );
}

/** Whether a node is a step a person numbers, rather than the Lifecycle Node or a Group. */
function isStep(node: WorkflowNode): boolean {
  return node.data.type !== "lifecycle" && !isGroupNode(node);
}

/** What changed between two graphs, in a sentence or two. */
export function describeChanges(input: {
  readonly before: AgentDocument;
  readonly after: AgentDocument;
  readonly catalog: ExtensionCatalog;
}): string {
  const { before, after, catalog } = input;
  const beforeById = new Map(before.nodes.map((node) => [node.id, node]));
  const afterIds = new Set(after.nodes.map((node) => node.id));
  const label = (node: WorkflowNode) =>
    JSON.stringify(getNodeDisplayName(catalog, node));

  const added = after.nodes.filter(
    (node) => !beforeById.has(node.id) && isStep(node)
  );
  const removed = before.nodes.filter(
    (node) => !afterIds.has(node.id) && isStep(node)
  );
  const dissolved = before.nodes.filter(
    (node) => !afterIds.has(node.id) && isGroupNode(node)
  );
  const changed = after.nodes.filter((node) => {
    const earlier = beforeById.get(node.id);
    return (
      earlier !== undefined && JSON.stringify(earlier) !== JSON.stringify(node)
    );
  });
  const startChanged =
    changed.some((node) => node.data.type === "lifecycle") ||
    after.nodes.some(
      (node) => node.data.type === "lifecycle" && !beforeById.has(node.id)
    );
  const changedSteps = changed.filter((node) => node.data.type !== "lifecycle");
  const beforeEdges = edgeKeys(before);
  const afterEdges = edgeKeys(after);
  const edgesAdded = [...afterEdges].filter((key) => !beforeEdges.has(key));
  const edgesRemoved = [...beforeEdges].filter((key) => !afterEdges.has(key));

  const sentences = [
    startChanged ? "Set the start rules." : undefined,
    added.length > 0
      ? `Added ${added.length === 1 ? "step" : `${added.length} steps`} ${named(added.map(label))}.`
      : undefined,
    changedSteps.length > 0
      ? `Changed ${named(changedSteps.map(label))}.`
      : undefined,
    removed.length > 0 ? `Removed ${named(removed.map(label))}.` : undefined,
    ...dissolved.map(
      (group) =>
        `Group ${label(group)} was removed because fewer than two steps were left in it.`
    ),
    edgesAdded.length > 0 || edgesRemoved.length > 0
      ? `Edges: ${edgesAdded.length} added, ${edgesRemoved.length} removed.`
      : undefined,
  ];
  return sentences.filter((sentence) => sentence !== undefined).join(" ");
}

/** The sentence naming config values the script left unreadable, if it left any. */
function brokenReferenceNote(input: {
  readonly before: AgentDocument;
  readonly after: AgentDocument;
  readonly catalog: ExtensionCatalog;
}): string | undefined {
  const broken = referencesBrokenBetween(input);
  if (broken.length === 0) {
    return undefined;
  }
  const where = named(
    broken.map(
      (reference) =>
        `${JSON.stringify(reference.nodeLabel)}.${reference.configKey}`
    )
  );
  return `These config values now read something their step can no longer reach: ${where}. Rewrite each with a reference its step can read; readable(step) lists them.`;
}

/**
 * A returned value with each reference marker written as a plain description
 * of what it reads, so a marker never reaches the model as text to copy. A
 * marker this run did not write is described as `[reference]`. A marker of
 * this run is checked as a reference first, and the first one that fails is
 * answered as the reason the script fails, as it would be wherever the script
 * used it. A caller who may not read the workflow is told nothing about the
 * step a marker names.
 */
function withMarkersDescribed(input: {
  readonly value: JsonValue;
  readonly markers: ReferenceMarkers;
  readonly document: AgentDocument;
  readonly catalog: ExtensionCatalog;
  readonly canReadWorkflow: boolean;
}): Resolution<JsonValue> {
  let refusal: string | undefined;
  const described = (value: JsonValue): JsonValue => {
    if (typeof value === "string") {
      return value.replaceAll(MARKER_PATTERN, (marker) => {
        const read = input.markers.read(marker);
        if (read === undefined || !input.canReadWorkflow) {
          return "[reference]";
        }
        const checked = checkReference({
          reference: read,
          document: input.document,
          catalog: input.catalog,
        });
        if (!checked.ok) {
          refusal ??= checked.reason;
          return "[reference]";
        }
        const { source, path } = checked.value;
        if (source.kind !== "step") {
          return `[reference ${source.kind}.${path}]`;
        }
        const node = input.document.nodes.find(
          (candidate) => candidate.id === source.nodeId
        );
        return `[reference ${node ? quotedLabel(node, input.catalog) : "step"}.${path}]`;
      });
    }
    if (Array.isArray(value)) {
      return value.map(described);
    }
    if (isJsonObject(value)) {
      // oxlint-disable-next-line wfgraph/no-entries-round-trip -- the value is JSON a script returned, so it can carry an own __proto__ key. Object.fromEntries defines that key as an own property; mapValues would reach the prototype setter and lose it.
      return Object.fromEntries(
        Object.entries(value).map(([key, item]) => [key, described(item)])
      );
    }
    return value;
  };
  const value = described(input.value);
  return refusal === undefined
    ? { ok: true, value }
    : { ok: false, reason: refusal };
}

/** The returned value as the answer carries it, cut with a note when it is too long. */
function boundedResult(value: JsonValue | undefined): {
  readonly result?: JsonValue;
  readonly resultNote?: string;
} {
  if (value === undefined) {
    return {};
  }
  const text = JSON.stringify(value);
  if (text.length <= MAX_RESULT_CHARS) {
    return { result: value };
  }
  return {
    resultNote: `The returned value was ${text.length} characters, more than the ${MAX_RESULT_CHARS} this tool answers, so it was cut. Return fewer fields, or filter the list in the script. It began: ${text.slice(0, MAX_RESULT_CHARS)}`,
  };
}

type RunScriptAnswer = typeof RunScript.successSchema.Type;

/**
 * A script that finished without changing the graph, raised out of its
 * transaction so the draft stores no revision for it, and answered as a
 * success outside.
 */
class ReadOnlyScript extends Data.TaggedError("ReadOnlyScript")<{
  readonly answer: RunScriptAnswer;
}> {}

/**
 * The `run_script` handler over the turn's draft. Each builder function
 * `refused` names throws its reason inside the script instead of running;
 * `ALL_BUILDER_FUNCTIONS_ALLOWED` refuses none.
 */
export const runScriptHandlers = (refused: BuilderRefusals) =>
  Effect.gen(function* () {
    const draft = yield* WorkflowDraft;
    const sandbox = yield* ScriptSandbox;
    const { catalog } = draft;

    return {
      run_script: (input: { readonly source: string }) =>
        Effect.gen(function* () {
          if (isBlank(input.source)) {
            return yield* Effect.fail({
              reason: "run_script needs a program in source.",
            });
          }
          if (input.source.length > MAX_SCRIPT_CHARS) {
            return yield* Effect.fail({
              reason: `The program is longer than ${MAX_SCRIPT_CHARS} characters. Split it into a script that reads and a script that builds.`,
            });
          }
          const opening = yield* draft.revision(0);
          const before = yield* draft.current;
          const markers = referenceMarkers(generateId().replaceAll("-", ""));

          return yield* draft
            .transaction((scratch) =>
              Effect.gen(function* () {
                const host = makeBuilderHost({
                  scratch,
                  opening,
                  markers,
                  refused,
                });
                const outcome = yield* sandbox.run({
                  source: input.source,
                  prelude: builderPrelude({
                    names: Object.keys(host),
                    nonce: markers.nonce,
                  }),
                  hostFunctions: host,
                  memoryLimitBytes: SCRIPT_MEMORY_BYTES,
                  timeoutMs: SCRIPT_TIMEOUT_MS,
                  maxInterruptChecks: SCRIPT_INTERRUPT_CHECKS,
                });
                if (outcome.status !== "returned") {
                  return yield* Effect.fail({
                    reason: scriptFailureReason(outcome),
                  });
                }

                const after = yield* scratch.current;
                const described =
                  outcome.value === undefined
                    ? undefined
                    : withMarkersDescribed({
                        value: outcome.value,
                        markers,
                        document: after,
                        catalog,
                        canReadWorkflow: !refused.functions.has("workflow"),
                      });
                if (described !== undefined && !described.ok) {
                  return yield* Effect.fail({
                    reason: `${described.reason} ${NOTHING_KEPT}`,
                  });
                }
                const returned = boundedResult(described?.value);
                const changedGraph =
                  JSON.stringify(before) !== JSON.stringify(after);
                if (!changedGraph) {
                  return yield* new ReadOnlyScript({
                    answer: {
                      summary: "The script changed nothing in the workflow.",
                      changedGraph,
                      ...returned,
                    },
                  });
                }
                const validated = yield* Effect.flatMap(
                  Effect.provideService(
                    graphReadToolHandlers,
                    WorkflowDraft,
                    scratch
                  ),
                  (handlers) => handlers.validate_workflow()
                );
                const note = brokenReferenceNote({ before, after, catalog });
                const { steps, ...validation } = validated;
                return omitUndefined({
                  summary: describeChanges({ before, after, catalog }),
                  changedGraph,
                  ...returned,
                  notes: note === undefined ? undefined : [note],
                  validation,
                  steps,
                });
              })
            )
            .pipe(
              Effect.catchTag("ReadOnlyScript", (readOnly) =>
                Effect.succeed(readOnly.answer)
              )
            );
        }),
    };
  });

/**
 * The script toolset: `run_script`, and the run tools as they are, since a
 * run is read, not built.
 */
export const scriptToolkit = Toolkit.make(
  RunScript,
  ListRuns,
  ReadRun,
  StartTestRun,
  ListFieldOptions
);

/** The script toolkit's handlers, with `refused` applied to `run_script`'s builder. */
export const scriptToolkitLayer = (refused: BuilderRefusals) =>
  scriptToolkit.toLayer(
    Effect.gen(function* () {
      const script = yield* runScriptHandlers(refused);
      const runs = yield* runToolHandlers;
      return { ...script, ...runs };
    })
  );

/**
 * Whether a successful call in the script toolset changed the graph, which is
 * when the draft stored a revision for it: a `run_script` whose answer says
 * `changedGraph`. The counterpart of `WRITE_TOOL_NAMES`, read off the answer
 * because a script that only reads stores nothing.
 */
export function scriptCallChangedGraph(input: {
  readonly name: string;
  readonly result: unknown;
}): boolean {
  const result = readJsonValue(input.result) ?? undefined;
  return (
    input.name === RunScript.name &&
    isJsonObject(result) &&
    result.changedGraph === true
  );
}
