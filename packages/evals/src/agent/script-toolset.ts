/**
 * The experimental script toolset as a runner toolset: `run_script` and the
 * run tools over the turn's draft, on the QuickJS sandbox, under the
 * script-mode system prompt. `WFGRAPH_EVAL_TOOLSET=script` selects it.
 */

import { Effect, Layer } from "effect";
import { layerFromDraft } from "@wfgraph/agent/document";
import { WorkflowOperations } from "@wfgraph/agent/operations";
import {
  scriptCallChangedGraph,
  scriptToolkit,
  scriptToolkitLayer,
} from "@wfgraph/agent/script/run-script";
import { buildScriptSystemPrompt } from "@wfgraph/agent/script/script-prompt";
import {
  agenticSteps,
  type AgentToolset,
} from "@wfgraph/core/backend/agent/chat";
import { ScriptSandbox } from "@wfgraph/agent/script/sandbox";
import { nodeScriptSandbox } from "@wfgraph/core/backend/agent/quickjs-sandbox-node";
import type { AgentEvalInput } from "#src/agent/types";

/** The script toolset for one scenario, answering its runs from the scenario's operations. */
export function scriptToolset(input: AgentEvalInput): AgentToolset {
  return {
    systemPrompt: buildScriptSystemPrompt(),
    steps: ({ chat, session, observeTrace }) =>
      Effect.map(
        Effect.provide(
          scriptToolkit,
          scriptToolkitLayer().pipe(
            Layer.provide(
              Layer.mergeAll(
                layerFromDraft(session.draft),
                Layer.succeed(ScriptSandbox, nodeScriptSandbox),
                input.operations === undefined
                  ? Layer.empty
                  : Layer.succeed(WorkflowOperations, input.operations)
              )
            )
          )
        ),
        (toolkit) => agenticSteps({ session: chat, toolkit, observeTrace })
      ),
    writesGraph: scriptCallChangedGraph,
  };
}
