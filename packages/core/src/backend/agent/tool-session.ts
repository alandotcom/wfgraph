/**
 * One request-scoped workflow draft with the toolkits that act on it.
 *
 * The runner receives this session instead of constructing tool state itself.
 * The session keeps the draft, the handlers and the caller's grants under one
 * owner and one lifetime, and both toolsets are built from it: today's
 * authoring tools, and `run_script` beside the run tools.
 */

import { Effect, Layer, Stream } from "effect";
import type { Tool, Toolkit } from "effect/ai";
import {
  layerFromDraft,
  makeWorkflowDraft,
  type WorkflowDraftInput,
  type WorkflowDraftService,
} from "@wfgraph/agent/document";
import {
  WorkflowOperations,
  type WorkflowOperationsService,
} from "@wfgraph/agent/operations";
import {
  scriptToolkit,
  scriptToolkitLayer,
} from "@wfgraph/agent/script/run-script";
import {
  ScriptSandbox,
  type ScriptSandboxService,
} from "@wfgraph/agent/script/sandbox";
import { agentToolkit, agentToolkitLayer } from "@wfgraph/agent/toolkit";
import { serializeWorkflowGraphData } from "@wfgraph/shared/graph/graph";
import type { AgentToolDenials } from "#src/backend/agent/tool-permissions";
import { validateGraphSaveShape } from "#src/backend/services/workflows/graph-save";

/** What a refused tool answers the model. */
const TOOL_FORBIDDEN_REASON =
  "The person using the editor does not have permission for this tool. Tell them what it would need, and continue without it.";

/** What a refused builder function throws inside the script. */
const BUILDER_FUNCTION_FORBIDDEN_REASON =
  "The person using the editor does not have permission for this function. Tell them what it would need, and continue without it.";

export type ScriptAgentToolkit = Toolkit.WithHandler<
  Toolkit.Tools<typeof scriptToolkit>
>;

export type AgentToolSession = {
  /** The mutable draft shared by every tool call in this turn. */
  readonly draft: WorkflowDraftService;
  /** Today's authoring tools, bound to the session draft. */
  readonly toolkit: Toolkit.WithHandler<Toolkit.Tools<typeof agentToolkit>>;
  /**
   * `run_script` and the run tools, bound to the same draft, operations and
   * grants, with each script run on `sandbox`.
   */
  readonly scriptToolkit: (
    sandbox: ScriptSandboxService
  ) => Effect.Effect<ScriptAgentToolkit>;
};

/**
 * Creates the isolated draft and handlers used for one agent turn. Each tool
 * `denied` names answers a refusal instead of running, and each builder
 * function it names throws one inside the script.
 */
export const makeAgentToolSession = Effect.fn("makeAgentToolSession")(
  function* (
    input: Omit<WorkflowDraftInput, "validateUpdate"> & {
      /** Runs, test runs and field choices; absent, those tools refuse. */
      readonly operations?: WorkflowOperationsService | undefined;
      /**
       * What the caller may not use. Absent, nothing is refused, which is
       * right for a caller that checks each call's grants itself, as the MCP
       * endpoint does.
       */
      readonly denied?: AgentToolDenials | undefined;
    }
  ) {
    const { operations, denied, ...draftInput } = input;
    const draft = yield* makeWorkflowDraft({
      ...draftInput,
      validateUpdate: (document) => {
        const validation = validateGraphSaveShape(
          serializeWorkflowGraphData(document)
        );
        return validation.valid ? null : validation.error;
      },
    });
    const services = Layer.merge(
      layerFromDraft(draft),
      operations === undefined
        ? Layer.empty
        : Layer.succeed(WorkflowOperations, operations)
    );
    const refusedTools: ReadonlySet<string> = denied?.tools ?? new Set();
    const toolkit = withRefusedTools(
      yield* Effect.provide(
        agentToolkit,
        agentToolkitLayer.pipe(Layer.provide(services))
      ),
      refusedTools
    );
    const builderRefusals = {
      functions: denied?.builderFunctions ?? new Set(),
      reason: BUILDER_FUNCTION_FORBIDDEN_REASON,
    };
    const scriptToolkitOn = (sandbox: ScriptSandboxService) =>
      Effect.map(
        Effect.provide(
          scriptToolkit,
          scriptToolkitLayer(builderRefusals).pipe(
            Layer.provide(
              Layer.merge(services, Layer.succeed(ScriptSandbox, sandbox))
            )
          )
        ),
        (handled) => withRefusedTools(handled, refusedTools)
      );

    return {
      draft,
      toolkit,
      scriptToolkit: scriptToolkitOn,
    } satisfies AgentToolSession;
  }
);

/**
 * A refusal in the shape a handler answers, for a tool the caller may not use.
 *
 * Built here rather than by the tool, because the refusal is the caller's and
 * not the tool's: the model reads `{ reason }` as it reads any refused call,
 * and the panel shows the reason.
 */
function refusedToolResult(): Tool.HandlerResult<Tool.Any> {
  const refusal = { reason: TOOL_FORBIDDEN_REASON };
  return {
    result: refusal,
    encodedResult: refusal,
    isFailure: true,
    preliminary: false,
  };
}

/**
 * The toolkit with each named tool answering a refusal instead of running.
 *
 * The model still sees every tool, so the system prompt's references to one
 * stay true; calling a refused one tells it why, and it can say so.
 */
function withRefusedTools<Tools extends Record<string, Tool.Any>>(
  toolkit: Toolkit.WithHandler<Tools>,
  refused: ReadonlySet<string>
): Toolkit.WithHandler<Tools> {
  if (refused.size === 0) {
    return toolkit;
  }
  return {
    ...toolkit,
    handle: (name, parameters, toolCallId, options) =>
      refused.has(String(name))
        ? Effect.succeed(Stream.succeed(refusedToolResult()))
        : toolkit.handle(name, parameters, toolCallId, options),
  };
}
