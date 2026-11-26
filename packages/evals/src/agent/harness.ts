import { Cause, Effect, Stream } from "effect";
import { wfAnthropic } from "@wfgraph/core/anthropic";
import {
  authoringToolset,
  makeBuiltInAgentRunner,
  makeToolsetAgentRunner,
} from "@wfgraph/core/backend/agent/chat";
import {
  agentModelSettings,
  type EnabledAgentSettings,
} from "@wfgraph/core/backend/agent/config";
import {
  type AgentReasoningEffort,
  AGENT_REASONING_EFFORTS,
} from "@wfgraph/core/backend/agent/model";
import { wfOpenAi } from "@wfgraph/core/openai";
import { wfOpenRouter } from "@wfgraph/core/openrouter";
import { validateAgentDraft } from "@wfgraph/core/backend/agent/publication-validation";
import {
  runAgentRunner,
  type AgentRunner,
} from "@wfgraph/core/backend/agent/runner";
import { ALL_AGENT_TOOLS_ALLOWED } from "@wfgraph/core/backend/agent/tool-permissions";
import { makeAgentToolSession } from "@wfgraph/core/backend/agent/tool-session";
import {
  summarizeAgentTrace,
  type AgentTraceEvent,
} from "@wfgraph/core/backend/agent/trace";
import { getErrorMessage } from "@wfgraph/shared/utils";
import type { AgentStreamPart } from "@wfgraph/shared/rpc/agent-stream";
import { collectCompletionFacts } from "#src/agent/completion-facts";
import {
  normalizeAgentEvalDocument,
  normalizeJsonEvidence,
  normalizeJsonObjectEvidence,
} from "#src/agent/evidence";
import { collectAgentEvalResult } from "#src/agent/result";
import { buildAgentTrajectory } from "#src/agent/trajectory";
import type {
  AgentEvalInput,
  AgentEvalOutput,
  EvalToolset,
} from "#src/agent/types";
import type { Harness } from "#src/eval/types";

const AGENT_PROVIDER_ENV = "WFGRAPH_EVAL_AGENT_PROVIDER";
const TOOLSET_ENV = "WFGRAPH_EVAL_TOOLSET";
const AGENT_MODEL_ENV = "WFGRAPH_EVAL_AGENT_MODEL";
const REASONING_EFFORT_ENV = "WFGRAPH_EVAL_REASONING_EFFORT";

/** The providers a run can measure, each with the variable its key is read from. */
const PROVIDER_KEY_ENV = {
  openai: "OPENAI_API_KEY",
  anthropic: "ANTHROPIC_API_KEY",
  openrouter: "OPENROUTER_API_KEY",
} as const;

type EvalProvider = keyof typeof PROVIDER_KEY_ENV;

/**
 * The provider this run measures, `openai` when the variable is unset,
 * refusing an unknown one for the reason `readReasoningEffort` gives.
 */
export function readEvalProvider(): EvalProvider {
  const requested = process.env[AGENT_PROVIDER_ENV]?.trim();
  if (!requested) {
    return "openai";
  }
  const provider = Object.keys(PROVIDER_KEY_ENV).find(
    (known): known is EvalProvider => known === requested
  );
  if (!provider) {
    throw new Error(
      `${AGENT_PROVIDER_ENV} is "${requested}". Use one of ${Object.keys(PROVIDER_KEY_ENV).join(", ")}.`
    );
  }
  return provider;
}

const EVAL_TOOLSETS: readonly EvalToolset[] = ["tools", "script"];

/**
 * The toolset this run measures, refusing an unknown one for the reason
 * `readReasoningEffort` gives. Unset, it is `script`, the toolset the
 * built-in agent runs; `tools` measures the authoring tools a host's own
 * runner and an MCP client use.
 */
export function readEvalToolset(): EvalToolset {
  const requested = process.env[TOOLSET_ENV]?.trim();
  if (!requested) {
    return "script";
  }
  const toolset = EVAL_TOOLSETS.find((known) => known === requested);
  if (!toolset) {
    throw new Error(
      `${TOOLSET_ENV} is "${requested}". Use one of ${EVAL_TOOLSETS.join(", ")}.`
    );
  }
  return toolset;
}

/** Whether the measured provider's API key is set, which a suite skips without. */
export function evalProviderKeyIsSet(): boolean {
  return Boolean(process.env[PROVIDER_KEY_ENV[readEvalProvider()]]?.trim());
}

/**
 * The effort this run measures, refusing an unknown one, or undefined for the
 * provider's default.
 *
 * A typo would otherwise be silently dropped and the run would report the
 * default's numbers under the name of whatever was asked for.
 */
function readReasoningEffort(): AgentReasoningEffort | undefined {
  const requested = process.env[REASONING_EFFORT_ENV]?.trim();
  if (!requested) {
    return undefined;
  }

  const effort = AGENT_REASONING_EFFORTS.find((known) => known === requested);
  if (!effort) {
    throw new Error(
      `${REASONING_EFFORT_ENV} is "${requested}". Use one of ${AGENT_REASONING_EFFORTS.join(", ")}.`
    );
  }
  return effort;
}

/**
 * The settings a run measures against, resolved the way a host's would be.
 *
 * The provider functions own every default and the rule for a blank value, so
 * a change to how the application resolves its model cannot leave the evals
 * measuring the old one. What is added here is where the values come from, the
 * environment rather than an option, and that a missing key is fatal to a run
 * whose whole purpose is to call a model. Every provider but OpenAI has no
 * default model, so `WFGRAPH_EVAL_AGENT_MODEL` is required with one.
 */
export function readEvalModelSettings(
  modelOverride?: string
): EnabledAgentSettings {
  const provider = readEvalProvider();
  const keyEnv = PROVIDER_KEY_ENV[provider];
  const apiKey = process.env[keyEnv];
  const model = modelOverride?.trim() || process.env[AGENT_MODEL_ENV];
  const reasoningEffort = readReasoningEffort();

  const settings = agentModelSettings(
    readProviderSettings({ provider, apiKey, model, reasoningEffort })
  );
  if (settings === undefined || !settings.enabled) {
    throw new Error(
      `Set ${keyEnv} before running the model-backed agent evals on ${provider}.`
    );
  }
  return settings;
}

/** The measured provider's function, each with its own effort scale. */
function readProviderSettings(input: {
  provider: EvalProvider;
  apiKey: string | undefined;
  model: string | undefined;
  reasoningEffort: AgentReasoningEffort | undefined;
}) {
  const { apiKey, reasoningEffort } = input;
  if (input.provider === "openai") {
    return wfOpenAi({
      apiKey,
      model: input.model,
      reasoningEffort,
      baseUrl: process.env.OPENAI_BASE_URL,
    });
  }
  const model = input.model?.trim();
  if (!model) {
    throw new Error(
      `Set ${AGENT_MODEL_ENV} to run the evals on ${input.provider}, which has no default model.`
    );
  }
  switch (input.provider) {
    case "anthropic":
      if (reasoningEffort === "none") {
        throw new Error(
          `${REASONING_EFFORT_ENV} is "none", which Anthropic does not take. Use low, medium, high, xhigh or max.`
        );
      }
      return wfAnthropic({ apiKey, model, reasoningEffort });
    default:
      return wfOpenRouter({ apiKey, model, reasoningEffort });
  }
}

/** Builds one turn and collects its stream under the same interruption signal. */
export function collectAgentTurn(
  turn: Effect.Effect<Stream.Stream<AgentStreamPart, unknown>>,
  signal: AbortSignal | undefined
): Promise<AgentStreamPart[]> {
  const collected = Effect.gen(function* () {
    const stream = yield* turn;
    const observed: Stream.Stream<AgentStreamPart> = stream.pipe(
      Stream.catchCause((cause) =>
        Stream.succeed<AgentStreamPart>({
          type: "error",
          message: getErrorMessage(Cause.squash(cause)),
        })
      )
    );
    return Array.from(yield* Stream.runCollect(observed));
  });
  return Effect.runPromise(collected, { signal });
}

export type AgentEvalRunner = (input: AgentEvalInput) => AgentRunner;

/**
 * The runner a run on `toolset` measures. For `script` it is the runner the
 * application builds when a host passes a provider function's value as
 * `agent`, from the same function. For `tools` it is the built-in turn loop
 * over the authoring tools and their prompt, which is the loop
 * `streamAgentTurn` gives a host's own runner.
 */
export function evalAgentRunner(
  settings: EnabledAgentSettings,
  toolset: EvalToolset
): AgentRunner {
  return toolset === "script"
    ? makeBuiltInAgentRunner(settings)
    : makeToolsetAgentRunner(settings, authoringToolset);
}

/**
 * Builds the eval harness around the runner under assessment. `toolset` names
 * the tools that runner offers, which the output, the usage and the harness
 * name all carry so a report says which toolset a run measured.
 */
export function createWorkflowAgentHarness(
  resolveRunner: AgentEvalRunner,
  toolset: EvalToolset
): Harness<AgentEvalInput, AgentEvalOutput> {
  return {
    name: `workflow-build-agent (${toolset} toolset)`,
    run: async (input, { setArtifact, signal }) => {
      const runner = resolveRunner(input);
      const trace: AgentTraceEvent[] = [];
      const session = await Effect.runPromise(
        makeAgentToolSession({
          // An eval measures the agent for a caller holding every grant.
          denied: ALL_AGENT_TOOLS_ALLOWED,
          catalog: input.catalog,
          integrations: input.integrations,
          document: input.document,
          operations: input.operations,
          validateDraft: (document) =>
            validateAgentDraft({
              document,
              catalog: input.catalog,
              integrations: input.integrations,
            }),
        }),
        { signal }
      );
      const parts = await collectAgentTurn(
        Effect.succeed(
          runAgentRunner(runner, {
            workflowId: "eval-workflow",
            selectedNodes: [],
            messages: input.messages,
            session,
            observeTrace: (event) => trace.push(event),
          })
        ),
        signal
      );
      const result = collectAgentEvalResult(input.document, parts);
      const events = [
        ...input.messages.map((message) => ({
          type: "message" as const,
          role: message.role,
          content: message.content,
        })),
        ...result.events,
      ];
      const traceSummary = summarizeAgentTrace(trace);
      const trajectory = buildAgentTrajectory(trace);
      const finalDocument = normalizeAgentEvalDocument(result.finalDocument);
      const validation = validateAgentDraft({
        document: finalDocument,
        catalog: input.catalog,
        integrations: input.integrations,
      });
      const completionFacts = collectCompletionFacts({
        validation,
        finalText: result.finalText,
        streamErrors: result.errors,
        finalFinishReason: traceSummary.finishReason,
      });
      const normalizedTraceSummary = normalizeJsonObjectEvidence(
        {
          ...traceSummary,
          finishReason: traceSummary.finishReason ?? null,
        },
        "Agent eval trace summary"
      );
      const output: AgentEvalOutput = {
        toolset,
        finalDocument,
        finalText: result.finalText,
        errors: result.errors,
        completionFacts: normalizeJsonObjectEvidence(
          completionFacts,
          "Agent eval completion facts"
        ),
        trajectory: normalizeJsonObjectEvidence(
          trajectory,
          "Agent eval trajectory"
        ),
        traceSummary: normalizedTraceSummary,
      };

      setArtifact("finalDocument", finalDocument);
      setArtifact(
        "streamParts",
        normalizeJsonEvidence(parts, "Agent eval stream parts")
      );
      setArtifact(
        "agentTrace",
        normalizeJsonEvidence(trace, "Agent eval trace")
      );

      return {
        output,
        events,
        usage: {
          provider: runner.metadata.provider,
          model: runner.metadata.model,
          inputTokens: traceSummary.inputTokens,
          outputTokens: traceSummary.outputTokens,
          reasoningTokens: traceSummary.reasoningTokens,
          totalTokens: traceSummary.totalTokens,
          toolCalls: traceSummary.toolCalls,
          metadata: {
            toolset,
            modelCalls: traceSummary.modelCalls,
            refusals: traceSummary.refusals,
            graphRevisions: traceSummary.graphRevisions,
            finishReason: traceSummary.finishReason ?? "missing",
            finishReasons: traceSummary.finishReasons,
          },
        },
        errors: result.errors,
      };
    },
  };
}
