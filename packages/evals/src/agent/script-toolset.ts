/**
 * The experimental script toolset as a runner toolset: `run_script` and the
 * run tools over the turn's session, on the QuickJS sandbox, under the
 * script-mode system prompt. `WFGRAPH_EVAL_TOOLSET=script` selects it.
 */

import { Effect } from "effect";
import { scriptCallChangedGraph } from "@wfgraph/agent/script/run-script";
import { buildScriptSystemPrompt } from "@wfgraph/agent/script/script-prompt";
import {
  agenticSteps,
  type AgentToolset,
} from "@wfgraph/core/backend/agent/chat";
import { nodeScriptSandbox } from "@wfgraph/core/backend/agent/quickjs-sandbox-node";

/** The script toolset over each turn's session, which answers its runs from the scenario's operations. */
export function scriptToolset(): AgentToolset {
  return {
    systemPrompt: buildScriptSystemPrompt(),
    steps: ({ chat, session, observeTrace }) =>
      Effect.map(session.scriptToolkit(nodeScriptSandbox), (toolkit) =>
        agenticSteps({ session: chat, toolkit, observeTrace })
      ),
    writesGraph: scriptCallChangedGraph,
  };
}
