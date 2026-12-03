/**
 * OpenRouter as the build agent's model. Pass what `wfOpenRouter` returns as
 * the `agent` option.
 *
 * This file is the entry Node resolves. When the host passes no `executor`,
 * it runs each script the agent writes on QuickJS compiled from the
 * installed binary.
 */

import type { ScriptExecutor } from "@wfgraph/agent/script/executor";
import type { WfGraphAgentModel } from "#src/backend/agent/config";
import {
  openRouterAgentModel,
  type OpenRouterAgentOptions,
} from "#src/backend/agent/providers/openrouter";
import { nodeScriptExecutor } from "#src/backend/agent/quickjs-executor-node";

export type { OpenRouterAgentOptions, ScriptExecutor };

/**
 * Runs the build agent on OpenRouter. Pass what it returns as `agent`. A blank
 * `apiKey` leaves the agent off; a blank `model` or a `maxConcurrentTurns`
 * that is not a positive integer throws.
 */
export function wfOpenRouter(
  options: OpenRouterAgentOptions
): WfGraphAgentModel {
  return openRouterAgentModel(options, nodeScriptExecutor);
}
