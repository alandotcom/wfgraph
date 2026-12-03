/**
 * Anthropic's Messages API as the build agent's model. Pass what
 * `wfAnthropic` returns as the `agent` option.
 *
 * This file is the entry Node resolves. When the host passes no `executor`,
 * it runs each script the agent writes on QuickJS compiled from the
 * installed binary.
 */

import type { ScriptExecutor } from "@wfgraph/agent/script/executor";
import type { WfGraphAgentModel } from "#src/backend/agent/config";
import {
  anthropicAgentModel,
  type AnthropicAgentOptions,
} from "#src/backend/agent/providers/anthropic";
import { nodeScriptExecutor } from "#src/backend/agent/quickjs-executor-node";

export type { AnthropicAgentOptions, ScriptExecutor };

/**
 * Runs the build agent on Anthropic's Messages API, with adaptive thinking,
 * which a Claude model from the 4.6 generation on accepts. Pass what it
 * returns as `agent`. A blank `apiKey` leaves the agent off; a blank `model`
 * or a `maxConcurrentTurns` that is not a positive integer throws.
 */
export function wfAnthropic(options: AnthropicAgentOptions): WfGraphAgentModel {
  return anthropicAgentModel(options, nodeScriptExecutor);
}
