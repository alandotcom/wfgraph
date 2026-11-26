/**
 * One turn of the build agent, as a stream the RPC procedure hands to the
 * browser.
 *
 * Everything a turn needs arrives with the request: the conversation so far, the
 * graph the editor has open, and the connections the operator has made. Nothing
 * is kept between turns, so any server can answer any request.
 *
 * A `graph` part is emitted after every write tool, which is what makes the
 * canvas redraw as the agent works. The graph is read off the draft rather than
 * out of the tool's answer, so the editor always receives the whole document
 * even when a tool reports one sentence.
 */

import { Effect, type Layer, Stream } from "effect";
import {
  AiError,
  Chat,
  type LanguageModel,
  Prompt,
  type Tool,
  type Toolkit,
} from "effect/ai";
import { WRITE_TOOL_NAMES } from "@wfgraph/agent/toolkit";
import type { AgentDocument } from "@wfgraph/agent/document";
import { buildSystemPrompt } from "@wfgraph/agent/prompt";
import { scriptCallChangedGraph } from "@wfgraph/agent/script/run-script";
import type { ScriptSandboxService } from "@wfgraph/agent/script/sandbox";
import { buildScriptSystemPrompt } from "@wfgraph/agent/script/script-prompt";
import { createSerializedWorkflowGraph } from "@wfgraph/shared/graph/graph";
import type {
  AgentMessage,
  AgentStreamPart,
  AgentTurnRecord,
} from "@wfgraph/shared/rpc/agent-stream";
import { isBlank } from "@wfgraph/shared/types/string";
import type { EnabledAgentSettings } from "#src/backend/agent/config";
import type {
  AgentRunner,
  AgentRunnerInput,
  WfGraphAgentRunner,
  WfGraphAgentSelectedNode,
  WfGraphAgentTurn,
} from "#src/backend/agent/runner";
import type { AgentToolSession } from "#src/backend/agent/tool-session";
import {
  AGENT_TURN_STEP_LIMIT,
  runAgentStepLoop,
} from "#src/backend/agent/step-loop";
import { toAgentStreamPart } from "#src/backend/agent/stream";
import { omitUndefined } from "@wfgraph/shared/utils/omit-undefined";
import {
  finishReasonFailure,
  traceResponsePart,
  type AgentTraceObserver,
} from "#src/backend/agent/trace";

type AgentStreamPartIn = Parameters<typeof toAgentStreamPart>[0];

/**
 * The conversation, in the shape the language model takes it, under the
 * authoring tools' system prompt, or under `systemPrompt` when a toolset
 * supplies its own.
 *
 * The system prompt rides on the prompt rather than beside it, because
 * `LanguageModel.streamText` takes no separate system option.
 */
export function agentPrompt(input: {
  readonly messages: readonly AgentMessage[];
  readonly selectedNodes: readonly WfGraphAgentSelectedNode[];
  readonly systemPrompt?: string | undefined;
}): Prompt.Prompt {
  const newest = input.messages.length - 1;
  return Prompt.make(
    input.messages.map((message, index) => ({
      role: message.role,
      content:
        message.role === "assistant"
          ? withTurnRecord(message.content, message.record)
          : index === newest
            ? withSelectionNote(message.content, input.selectedNodes)
            : message.content,
    }))
  ).pipe(Prompt.setSystem(input.systemPrompt ?? buildSystemPrompt()));
}

function quotedNodes(nodes: readonly WfGraphAgentSelectedNode[]): string {
  return nodes.length === 0
    ? "none"
    : nodes
        .map((node) => `${JSON.stringify(node.label)} (id ${node.id})`)
        .join(", ");
}

/**
 * A past assistant turn with the editor's record of it written under its
 * text, so the next turn knows the node ids it created, the refusals it was
 * given, and that the person stopped it.
 *
 * Bracketed and attributed to the editor, because it is not something the
 * model wrote and a reply that copied its form would read as a forgery.
 */
export function withTurnRecord(
  content: string,
  record: AgentTurnRecord | undefined
): string {
  if (!record) {
    return content;
  }
  const lines = [
    ...(record.tools ?? []).map((tool) =>
      tool.failed
        ? `- ${tool.name} was refused: ${tool.summary ?? "no reason given"}`
        : `- ${tool.name}${tool.summary ? `: ${tool.summary}` : ""}`
    ),
    ...(record.nodes
      ? [
          `Nodes added: ${quotedNodes(record.nodes.added)}. Changed: ${quotedNodes(record.nodes.changed)}. Removed: ${quotedNodes(record.nodes.removed)}.`,
        ]
      : []),
    ...(record.error ? [`The turn ended on an error: ${record.error}`] : []),
    ...(record.stopped
      ? ["The person stopped this turn before it finished."]
      : []),
  ];
  if (lines.length === 0) {
    return content;
  }
  const note = `[The editor's record of this turn:\n${lines.join("\n")}]`;
  return isBlank(content) ? note : `${content}\n\n${note}`;
}

/**
 * One attached step as the note names it: its step number when the outline
 * gives it one, then its label and id, such as `step 7 "Wait" (id n7)`.
 */
function attachedStep(node: WfGraphAgentSelectedNode): string {
  const named = `${JSON.stringify(node.label)} (id ${node.id})`;
  return node.stepNumber === undefined
    ? named
    : `step ${node.stepNumber} ${named}`;
}

/**
 * The newest message with the steps the person attached to it named under it.
 *
 * The attachment belongs to the message it was sent with, so it rides on that
 * message alone: an older message's "this step" meant whatever was attached
 * then, which the browser no longer knows. Labels are quoted as JSON strings,
 * because they are text a person typed.
 */
export function withSelectionNote(
  content: string,
  selectedNodes: readonly WfGraphAgentSelectedNode[]
): string {
  if (selectedNodes.length === 0) {
    return content;
  }
  const named = selectedNodes.map(attachedStep).join(", ");
  return `${content}\n\n[The person attached these steps to this message: ${named}. "This", "this step" or "these" refers to them.]`;
}

/** The draft as the editor reads a graph, for a `graph` part. */
function graphPartOf(document: AgentDocument): AgentStreamPart {
  return {
    type: "graph",
    graph: createSerializedWorkflowGraph({
      nodes: [...document.nodes],
      edges: [...document.edges],
    }),
  };
}

/**
 * What a built-in turn offers the model: its system prompt, its model steps
 * over a toolkit bound to the turn's session, and which successful tool
 * results changed the graph, after each of which the stream carries a
 * `graph` part.
 *
 * `makeBuiltInAgentRunner` runs `scriptToolset`. `authoringToolset` is the
 * set of tools a host's own runner and the MCP endpoint offer, run under the
 * built-in loop; the eval harness measures it through
 * `makeToolsetAgentRunner`. No option an adopter sets chooses a toolset.
 */
export type AgentToolset = {
  readonly systemPrompt: string;
  /**
   * `agenticSteps` over the chat and this toolset's toolkit. The toolkit must
   * write through `session.draft`, because the `graph` parts are read from it.
   */
  readonly steps: (input: {
    readonly chat: Chat.Chat;
    readonly session: AgentToolSession;
    readonly observeTrace: AgentTraceObserver;
  }) => Effect.Effect<
    Stream.Stream<SteppedAgentPart, unknown, LanguageModel.LanguageModel>
  >;
  readonly writesGraph: GraphWritePredicate;
};

/**
 * Whether a successful tool result changed the graph, from the tool's name and
 * its encoded result. Today's tools decide by name alone; a tool that may or
 * may not edit, such as `run_script`, says so in its result.
 */
export type GraphWritePredicate = (result: {
  readonly name: string;
  readonly result: unknown;
}) => boolean;

/** Today's write tools, each of which changes the graph whenever it succeeds. */
const builtInWritesGraph: GraphWritePredicate = ({ name }) =>
  WRITE_TOOL_NAMES.has(name);

/**
 * Runs one turn and answers the parts the panel renders.
 *
 * The runner uses the draft from the request-scoped tool session, and the
 * toolkit the toolset builds over it. The write-tool watcher reads the same
 * draft that the handlers update.
 */
function runToolsetAgentTurn(
  settings: EnabledAgentSettings,
  toolset: AgentToolset,
  input: AgentRunnerInput
): Effect.Effect<Stream.Stream<AgentStreamPart, unknown>> {
  const model = settings.modelLayer({ workflowId: input.workflowId });
  return Effect.gen(function* () {
    const chat = yield* Chat.fromPrompt(
      agentPrompt({
        messages: input.messages,
        selectedNodes: input.selectedNodes,
        systemPrompt: toolset.systemPrompt,
      })
    ).pipe(Effect.provide(model));

    const steps = yield* toolset.steps({
      chat,
      session: input.session,
      observeTrace: input.observeTrace,
    });
    const parts = steps.pipe(Stream.provide(model));

    return withGraphParts(
      parts,
      input.session,
      input.observeTrace,
      toolset.writesGraph
    );
  });
}

/** A runner backed by the configured Effect AI model, over the given toolset. */
export function makeToolsetAgentRunner(
  settings: EnabledAgentSettings,
  toolset: AgentToolset
): AgentRunner {
  return {
    metadata: { provider: settings.provider, model: settings.model },
    run: (input) => runToolsetAgentTurn(settings, toolset, input),
  };
}

/** Today's authoring tools, under the system prompt written for them. */
export const authoringToolset: AgentToolset = {
  systemPrompt: buildSystemPrompt(),
  steps: ({ chat, session, observeTrace }) =>
    Effect.succeed(
      agenticSteps({ session: chat, toolkit: session.toolkit, observeTrace })
    ),
  writesGraph: builtInWritesGraph,
};

/**
 * `run_script` and the run tools, with each script run on `sandbox`, under
 * the system prompt that teaches the script builder.
 */
export function scriptToolset(sandbox: ScriptSandboxService): AgentToolset {
  return {
    systemPrompt: buildScriptSystemPrompt(),
    steps: ({ chat, session, observeTrace }) =>
      Effect.map(session.scriptToolkit(sandbox), (toolkit) =>
        agenticSteps({ session: chat, toolkit, observeTrace })
      ),
    writesGraph: scriptCallChangedGraph,
  };
}

/**
 * The runner a host gets by passing a provider function's value as `agent`:
 * the configured model on `scriptToolset`, over the provider's sandbox.
 */
export function makeBuiltInAgentRunner(
  settings: EnabledAgentSettings
): AgentRunner {
  return makeToolsetAgentRunner(settings, scriptToolset(settings.sandbox));
}

/**
 * The tool whose call the model provider could not parse, when `failure` is
 * that refusal, and undefined for any other failure. A provider fails the
 * whole step when a tool call's arguments are not valid JSON, as a runaway
 * call cut off mid-object is, before the call reaches the step's parts. The
 * toolkit raises the same reason for arguments that parse but do not match a
 * tool's parameters, after the call is already in the history, and that
 * failure is left to end the turn.
 */
function toolWithUnparsableArguments(failure: unknown): string | undefined {
  return AiError.isAiError(failure) &&
    failure.module !== "Toolkit" &&
    failure.reason._tag === "ToolParameterValidationError"
    ? failure.reason.toolName
    : undefined;
}

/**
 * The message the retried step opens with, telling the model why its call
 * did not run. The rejected arguments stay out of it.
 */
function unparsableArgumentsNote(toolName: string): string {
  return `Your call to ${toolName} did not run because its arguments were not valid JSON. Nothing changed. Call ${toolName} again with one complete JSON object, and split a large change into several smaller calls.`;
}

/**
 * The turn as a loop: one model call, then another if it asked for a tool.
 *
 * `Chat` keeps the history, so each step sees the tool results of the one before
 * it. `streamText` answers a single round trip, which is why the loop is here:
 * without it the agent reads the graph, stops, and says nothing.
 *
 * The next step is decided by whether this one called a tool, which is only
 * known once the stream has finished, so it is read through a flag and the
 * continuation is suspended until then.
 *
 * A step that fails because the provider could not parse a tool call's
 * arguments runs once more, opening with a note that names the tool. `Chat`
 * keeps what the failed step streamed before the failure, and the unparsed
 * call itself never reached the history.
 *
 * Generic over the toolkit so a toolset other than today's tools runs the
 * same loop. The stream needs the language model and whatever services the
 * toolkit's tools declare, which is none for a toolkit whose handlers are
 * already provided, as every toolkit here is.
 */
export function agenticSteps<Tools extends Record<string, Tool.Any>>(input: {
  readonly session: Chat.Chat;
  readonly toolkit: Toolkit.WithHandler<Tools>;
  readonly observeTrace: AgentTraceObserver;
}) {
  // An empty prompt continues the conversation the chat already holds: the tool
  // results of the previous step are in its history, and this step is the model
  // reading them.
  return runAgentStepLoop({
    limit: AGENT_TURN_STEP_LIMIT,
    step: (step, retry) => {
      const toolName = retry && toolWithUnparsableArguments(retry.failure);
      return input.session
        .streamText({
          prompt: toolName ? unparsableArgumentsNote(toolName) : [],
          toolkit: input.toolkit,
          concurrency: 1,
        })
        .pipe(Stream.map((part) => ({ step, part })));
    },
    retryable: (failure) => toolWithUnparsableArguments(failure) !== undefined,
    calledTool: ({ part }) => part.type === "tool-call",
    stepCompletion: ({ part }) => {
      if (part.type !== "finish") {
        return undefined;
      }
      return {
        calledTool: part.reason === "tool-calls",
        failure: finishReasonFailure(part.reason),
      };
    },
    stepFailure: ({ part }) =>
      part.type === "error" ? finishReasonFailure("error") : undefined,
    onStepStart: (startedStep) =>
      input.observeTrace({ type: "model-step-start", step: startedStep }),
  });
}

export type SteppedAgentPart = {
  readonly step: number;
  readonly part: AgentStreamPartIn;
};

/**
 * Every response part as a wire part, with the graph folded in after each write.
 *
 * A tool result names the tool, so the write set decides where the canvas has
 * something new to draw; a read tool leaves the graph as it found it and adds
 * nothing here. The predicate is today's write tools unless a toolset gives
 * its own.
 */
export function withGraphParts(
  parts: Stream.Stream<SteppedAgentPart, unknown>,
  session: Pick<AgentToolSession, "draft">,
  observeTrace: AgentTraceObserver,
  writesGraph: GraphWritePredicate = builtInWritesGraph
): Stream.Stream<AgentStreamPart, unknown> {
  return parts.pipe(
    Stream.mapEffect(({ part, step }) =>
      Effect.gen(function* () {
        const wroteGraph =
          part.type === "tool-result" &&
          !part.isFailure &&
          writesGraph({ name: part.name, result: part.encodedResult });
        const graphRevision = wroteGraph
          ? yield* session.draft.latest
          : undefined;
        const traceEvent = traceResponsePart({
          step,
          part,
          graphRevision: graphRevision?.revision,
        });
        if (traceEvent) {
          observeTrace(traceEvent);
        }

        // The step loop turns a provider error or error finish into one safe
        // browser error, so the provider part stays out of the browser stream.
        const mapped =
          part.type === "error" ? undefined : toAgentStreamPart(part);
        if (!mapped) {
          return [];
        }

        if (wroteGraph && graphRevision !== undefined) {
          observeTrace({
            type: "graph-revision",
            step,
            toolCallId: part.id,
            revision: graphRevision.revision,
            document: graphRevision.document,
          });
          return [mapped, graphPartOf(graphRevision.document)];
        }

        return [mapped];
      })
    ),
    Stream.flattenIterable
  );
}

/**
 * The agent's turn loop over the authoring tools, on a model the host
 * supplies, as the parts the panel renders.
 *
 * This is what a host's `agent.runner` calls to run the agent's own loop on a
 * gateway or model of its choosing: the steps and the stream mapping are the
 * ones the built-in agent runs, the tools are `turn.toolkit`, and only the
 * `LanguageModel` is the host's.
 */
export function streamAgentTurn(
  turn: WfGraphAgentTurn,
  model: Layer.Layer<LanguageModel.LanguageModel>
): Stream.Stream<AgentStreamPart, unknown> {
  return Stream.unwrap(
    Effect.gen(function* () {
      const session = yield* Chat.fromPrompt(turn.prompt);
      return agenticSteps({
        session,
        toolkit: turn.toolkit,
        observeTrace: () => undefined,
      }).pipe(
        // The step loop fails the stream on a provider error, so the
        // provider's own part stays out of the browser stream.
        Stream.map(({ part }) => {
          const mapped =
            part.type === "error" ? undefined : toAgentStreamPart(part);
          return mapped ? [mapped] : [];
        }),
        Stream.flattenIterable
      );
    })
  ).pipe(Stream.provide(model));
}

/**
 * A host's runner, under the internal contract.
 *
 * The host's stream says which tool calls ran; the draft says what they
 * changed. So the `graph` part after each successful write, and the trace
 * events the turn's log record counts, are added here from the parts the host
 * emitted. A `graph` part of the host's own is dropped, and a `usage` part of
 * its own is folded into the trace the service's closing `usage` part sums.
 */
export function hostAgentRunner(runner: WfGraphAgentRunner): AgentRunner {
  return {
    metadata: { provider: runner.provider, model: runner.model },
    run: (input) =>
      Effect.sync(() =>
        withHostGraphParts(
          runner.run({
            workflowId: input.workflowId,
            selectedNodes: input.selectedNodes,
            messages: input.messages,
            prompt: agentPrompt({
              messages: input.messages,
              selectedNodes: input.selectedNodes,
            }),
            toolkit: input.session.toolkit,
            signal: input.signal,
          }),
          input.session,
          input.observeTrace
        )
      ),
  };
}

/** The canvas parts and trace counts for a stream a host's runner produced. */
export function withHostGraphParts(
  parts: Stream.Stream<AgentStreamPart, unknown>,
  session: Pick<AgentToolSession, "draft">,
  observeTrace: AgentTraceObserver
): Stream.Stream<AgentStreamPart, unknown> {
  // A host's stream carries no model steps, so every event is counted as the
  // turn's first.
  const step = 1;
  return parts.pipe(
    Stream.mapEffect((part) =>
      Effect.gen(function* () {
        switch (part.type) {
          case "graph":
            return [];
          case "usage":
            // The service closes every turn with its own usage part, so the
            // host's counts go to the trace it sums instead.
            observeTrace({
              type: "model-step-finish",
              step,
              reason: "stop",
              usage: {
                inputTokens: {
                  total: part.inputTokens,
                  cacheRead: part.cachedInputTokens,
                },
                outputTokens: {
                  total: part.outputTokens,
                  reasoning: part.reasoningTokens,
                },
              },
            });
            return [];
          case "tool-call":
            observeTrace({
              type: "tool-call",
              step,
              id: part.id,
              name: part.name,
              input: part.input,
            });
            return [part];
          case "tool-result": {
            const writesGraph = !part.failed && WRITE_TOOL_NAMES.has(part.name);
            const graphRevision = writesGraph
              ? yield* session.draft.latest
              : undefined;
            observeTrace(
              omitUndefined({
                type: "tool-result" as const,
                step,
                id: part.id,
                name: part.name,
                result: part.summary ?? null,
                failed: part.failed,
                graphRevision: graphRevision?.revision,
              })
            );
            if (graphRevision === undefined) {
              return [part];
            }
            observeTrace({
              type: "graph-revision",
              step,
              toolCallId: part.id,
              revision: graphRevision.revision,
              document: graphRevision.document,
            });
            return [part, graphPartOf(graphRevision.document)];
          }
          default:
            return [part];
        }
      })
    ),
    Stream.flattenIterable
  );
}
