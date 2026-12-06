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
 * The script runs on a `ScriptExecutor`, through one provider namespace whose
 * functions wrap the builder's synchronous host functions. The wrappers hold
 * every executor to the same limits on what reaches the builder: a number of
 * calls, arguments that are JSON of bounded depth and length, and no call
 * answered once the run has settled.
 *
 * A host that passes a provider function's value as `agent` runs this
 * toolkit, and the provider entry supplies the executor, the host's own or
 * QuickJS. A host's own runner and the MCP endpoint offer the authoring tools
 * in `#src/toolkit`.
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
import type {
  BuilderRefusals,
  ScriptHostAnswer,
  ScriptHostFunction,
} from "#src/script/builder-functions";
import {
  builderPrelude,
  ROUND_TRIP_FUNCTION,
} from "#src/script/builder-prelude";
import {
  MAX_SCRIPT_JSON_DEPTH,
  type ScriptExecuteResult,
  ScriptExecutor,
} from "#src/script/executor";
import { nestsDeeperThan, readHostArguments } from "#src/script/script-json";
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

/**
 * The longest returned text the host parses, ten times what the answer
 * carries. Longer text is never parsed or walked: the answer quotes its
 * start in `resultNote`, so a script cannot spend the host's memory and time
 * on a value it will not answer anyway.
 */
const MAX_PARSED_RESULT_CHARS = 10 * MAX_RESULT_CHARS;

/**
 * The most builder calls one script can make. A call past it is refused, and
 * the script fails on it even when the script catches the refusal. The most
 * any of 4,209 recorded eval scripts made is 70, a `readable` call for each
 * step of a large workflow.
 */
export const MAX_BUILDER_CALLS = 500;

/**
 * The longest error text a stopped script's reason quotes, in characters. A
 * script chooses its own error's message and name, so the text is cut before
 * the reason enters the chat history.
 */
const MAX_ERROR_MESSAGE_CHARS = 2_000;

/** The name of the builder's provider namespace where the script runs. */
const BUILDER_PROVIDER = "wfgraph";

/** The most labels a change summary names before it counts the rest. */
const NAMED_LABELS = 8;

const validationFields = ValidateWorkflow.successSchema.fields;

export const RunScript = Tool.make("run_script", {
  description:
    "Run a short JavaScript program against the workflow builder the instructions describe. The program reads the catalog and the workflow, edits the workflow, and returns a value. Whatever it returns is answered back. When it throws, nothing it did is kept. When it finishes, its edits are kept as one change, and the answer gives the validation result and every step's number and label.",
  parameters: Schema.Struct({
    source: Schema.String.annotate({
      description: `The program, run as the body of an async function, so return hands back a value. At most ${MAX_SCRIPT_CHARS} characters.`,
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

/** The reason a script fails when it makes more builder calls than `MAX_BUILDER_CALLS`. */
const TOO_MANY_CALLS = `The script ran more steps, or made more builder calls, than one script is allowed (at most ${MAX_BUILDER_CALLS} builder calls) and was stopped. Look for a loop that never ends, or split the work across scripts.`;

/** What a builder call that arrives after the run settled is refused with. */
const LATE_CALL =
  "The script had already finished when this call arrived. Await every builder call before the script returns.";

/** What a script reads when a host function threw rather than answering. */
const HOST_FAILED = "The host failed while answering this call.";

/** The reason a script fails when its result does not arrive as JSON text. */
const RESULT_NOT_JSON =
  "The script's returned value did not reach the host as JSON text.";

/**
 * The reason a stopped script answers: the executor's account of where it
 * stopped and why, cut when it is long, and that nothing was kept.
 */
export function scriptFailureReason(error: string): string {
  const text =
    error.length <= MAX_ERROR_MESSAGE_CHARS
      ? error
      : `${error.slice(0, MAX_ERROR_MESSAGE_CHARS)} (The error message was ${error.length} characters, more than the ${MAX_ERROR_MESSAGE_CHARS} this tool answers, so it was cut here.)`;
  return `${text} ${NOTHING_KEPT}`;
}

/**
 * The code an executor runs: the model's source as the body of an async
 * function, whose returned value the prelude's `finish` hands back as JSON
 * text. The source starts on the code's first line, so a line number in a
 * failure is the line the model wrote.
 */
function scriptCode(source: string): string {
  return `async () => { return await ${BUILDER_PROVIDER}.finish(await (async () => {${source}\n})()); }`;
}

/**
 * What the builder call wrappers of one run have seen. These wrappers are the
 * security boundary between a script and the draft: they apply the caller's
 * grants, read every argument, hold the call limit, and answer nothing once
 * the run has settled, whatever the script or its executor does. The
 * prelude's await guards only catch a model's own mistakes.
 */
type HostCalls = {
  /** Set once `execute` has settled; a call after it is refused. */
  settled: boolean;
  count: number;
  /** Whether a call was refused for going past `MAX_BUILDER_CALLS`. */
  overLimit: boolean;
  /** The first error a host function threw, which ends the run as a defect. */
  defect: { readonly cause: unknown } | undefined;
};

/** One host function's answer, with a throw recorded on `calls` as a defect. */
function answerOf(
  hostFunction: ScriptHostFunction,
  values: Parameters<ScriptHostFunction>[0],
  calls: HostCalls
): ScriptHostAnswer {
  try {
    return hostFunction(values);
  } catch (cause) {
    calls.defect ??= { cause };
    return { ok: false, message: HOST_FAILED };
  }
}

/**
 * The provider functions over the builder's host functions. Each one counts
 * itself against `MAX_BUILDER_CALLS`, reads its arguments with
 * `readHostArguments`, and rejects with an `Error` carrying the message of a
 * refusal.
 */
function builderFns(
  host: Readonly<Record<string, ScriptHostFunction>>,
  calls: HostCalls
): Record<string, (...args: unknown[]) => Promise<unknown>> {
  const wrapped = (hostFunction: ScriptHostFunction) =>
    async function (...args: unknown[]): Promise<unknown> {
      if (calls.settled) {
        throw new Error(LATE_CALL);
      }
      calls.count += 1;
      if (calls.count > MAX_BUILDER_CALLS) {
        calls.overLimit = true;
        throw new Error(TOO_MANY_CALLS);
      }
      const read = readHostArguments(args);
      if (!read.ok) {
        throw new Error(read.message);
      }
      const answer = answerOf(hostFunction, read.values, calls);
      if (!answer.ok) {
        throw new Error(answer.message);
      }
      return answer.value;
    };
  // Null-prototype so a proxy-based executor cannot reach Object.prototype
  // methods on the host. The prelude's round-trip helper runs at most once
  // with no arguments and refuses calls once the run has settled.
  let roundTrips = 0;
  const fns: Record<string, (...args: unknown[]) => Promise<unknown>> =
    Object.create(null);
  fns[ROUND_TRIP_FUNCTION] = async (...args: unknown[]) => {
    if (calls.settled) {
      throw new Error(LATE_CALL);
    }
    if (args.length > 0) {
      throw new Error("The round-trip helper takes no arguments.");
    }
    roundTrips += 1;
    if (roundTrips > 1) {
      calls.overLimit = true;
      throw new Error(TOO_MANY_CALLS);
    }
    return null;
  };
  for (const [name, hostFunction] of Object.entries(host)) {
    fns[name] = wrapped(hostFunction);
  }
  return fns;
}

/** How one `execute` call settled. */
type Execution =
  | { readonly rejected: false; readonly result: ScriptExecuteResult }
  | { readonly rejected: true; readonly error: unknown };

/** The message an executor's rejection carries. */
function rejectionMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return typeof error === "string" ? error : "The executor failed.";
}

/**
 * What a settled run answers: the value the script returned, absent when it
 * returned nothing, or the reason it failed, before the sentence saying
 * nothing was kept.
 */
function executionOutcome(
  execution: Execution,
  calls: HostCalls
):
  | { readonly ok: true; readonly value: JsonValue | undefined }
  | { readonly ok: true; readonly cut: string }
  | { readonly ok: false; readonly error: string } {
  if (calls.overLimit) {
    return { ok: false, error: TOO_MANY_CALLS };
  }
  if (execution.rejected) {
    return { ok: false, error: rejectionMessage(execution.error) };
  }
  const { error, result } = execution.result;
  if (error !== undefined) {
    return { ok: false, error };
  }
  if (result === undefined) {
    return { ok: true, value: undefined };
  }
  if (typeof result !== "string") {
    return { ok: false, error: RESULT_NOT_JSON };
  }
  if (result.length > MAX_PARSED_RESULT_CHARS) {
    return { ok: true, cut: result };
  }
  if (nestsDeeperThan(result, MAX_SCRIPT_JSON_DEPTH)) {
    return {
      ok: false,
      error: `The script returned a value nested more than ${MAX_SCRIPT_JSON_DEPTH} levels deep. Return a flatter value.`,
    };
  }
  try {
    return { ok: true, value: readJsonValue(JSON.parse(result)) };
  } catch {
    return { ok: false, error: RESULT_NOT_JSON };
  }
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
  const startCleared = before.nodes.some(
    (node) => node.data.type === "lifecycle" && !afterIds.has(node.id)
  );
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
    startChanged
      ? "Set the start rules."
      : startCleared
        ? "Cleared the start rules."
        : undefined,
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
 * A returned value with each reference marker, in a string or an object key,
 * written as a plain description of what it reads, so a marker never reaches
 * the model as text to copy. A description quotes no marker bracket of its
 * own, so a forged marker whose path holds marker text cannot pass one on. A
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
  /** Text with each marker written as its description. */
  const describedText = (text: string): string =>
    text.replaceAll(MARKER_PATTERN, (marker) => {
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
      const node =
        source.kind === "step"
          ? input.document.nodes.find(
              (candidate) => candidate.id === source.nodeId
            )
          : undefined;
      const name =
        source.kind !== "step"
          ? source.kind
          : node
            ? quotedLabel(node, input.catalog)
            : "step";
      return `[reference ${withoutMarkerBrackets(`${name}.${path}`)}]`;
    });
  const described = (value: JsonValue): JsonValue => {
    if (typeof value === "string") {
      return describedText(value);
    }
    if (Array.isArray(value)) {
      return value.map(described);
    }
    if (isJsonObject(value)) {
      // oxlint-disable-next-line wfgraph/no-entries-round-trip -- the value is JSON a script returned, so it can carry an own __proto__ key. Object.fromEntries defines that key as an own property; mapValues would reach the prototype setter and lose it.
      return Object.fromEntries(
        Object.entries(value).map(([key, item]) => [
          describedText(key),
          described(item),
        ])
      );
    }
    return value;
  };
  const value = described(input.value);
  return refusal === undefined
    ? { ok: true, value }
    : { ok: false, reason: refusal };
}

/** Text with the two characters that open and close a marker taken out. */
function withoutMarkerBrackets(text: string): string {
  return text.replaceAll(/[⟦⟧]/gu, "");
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
  return { resultNote: cutResultNote(text.length, text) };
}

/** Why a returned value is cut, and its start. */
function cutResultNote(length: number, text: string): string {
  return `The returned value was ${length} characters, more than the ${MAX_RESULT_CHARS} this tool answers, so it was cut. Return fewer fields, or filter the list in the script. It began: ${text.slice(0, MAX_RESULT_CHARS)}`;
}

/**
 * The note for returned text too long to parse: its start, with every
 * marker in it, and a marker the cut leaves open at the end, written as
 * `[reference]`.
 */
function unparsedResultNote(text: string): string {
  const start = text
    .slice(0, MAX_RESULT_CHARS)
    .replaceAll(MARKER_PATTERN, "[reference]")
    .replace(/⟦[^⟧]*$/u, "[reference]");
  return cutResultNote(text.length, start);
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
    const executor = yield* ScriptExecutor;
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
                const calls: HostCalls = {
                  settled: false,
                  count: 0,
                  overLimit: false,
                  defect: undefined,
                };
                const provider = {
                  name: BUILDER_PROVIDER,
                  fns: builderFns(host, calls),
                  prelude: builderPrelude({
                    provider: BUILDER_PROVIDER,
                    nonce: markers.nonce,
                  }),
                };
                // The scratch draft is held across this await with no lock:
                // the turn runs its tool calls one at a time (concurrency: 1
                // in core's agent/chat.ts), so nothing else reads or writes
                // the draft while the script runs.
                const execution = yield* Effect.promise(
                  (): Promise<Execution> =>
                    executor.execute(scriptCode(input.source), [provider]).then(
                      // Each handler closes the gate before anything else
                      // runs, so a call queued just after execute settles is
                      // refused rather than answered and kept.
                      (result) => {
                        calls.settled = true;
                        return { rejected: false, result };
                      },
                      (error: unknown) => {
                        calls.settled = true;
                        return { rejected: true, error };
                      }
                    )
                ).pipe(
                  // An interrupted run closes the gate too.
                  Effect.ensuring(
                    Effect.sync(() => {
                      calls.settled = true;
                    })
                  )
                );
                if (calls.defect !== undefined) {
                  return yield* Effect.die(calls.defect.cause);
                }
                const outcome = executionOutcome(execution, calls);
                if (!outcome.ok) {
                  return yield* Effect.fail({
                    reason: scriptFailureReason(outcome.error),
                  });
                }

                const after = yield* scratch.current;
                const described =
                  "cut" in outcome || outcome.value === undefined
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
                const returned =
                  "cut" in outcome
                    ? { resultNote: unparsedResultNote(outcome.cut) }
                    : boundedResult(described?.value);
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
