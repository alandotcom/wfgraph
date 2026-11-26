/**
 * OpenAI's Responses API as the build agent's model. Pass what `wfOpenAi`
 * returns as the `agent` option.
 *
 * This file is the entry Node resolves. When the host passes no `executor`,
 * it runs each script the agent writes on QuickJS compiled from the
 * installed binary.
 */

import type { ScriptExecutor } from "@wfgraph/agent/script/executor";
import type { WfGraphAgentModel } from "#src/backend/agent/config";
import {
  openAiAgentModel,
  type OpenAiAgentOptions,
} from "#src/backend/agent/providers/openai";
import { nodeScriptExecutor } from "#src/backend/agent/quickjs-executor-node";

export type { OpenAiAgentOptions, ScriptExecutor };

/**
 * Runs the build agent on OpenAI's Responses API. Pass what it returns as
 * `agent`. A blank `apiKey` leaves the agent off; a `maxConcurrentTurns` that
 * is not a positive integer throws.
 */
export function wfOpenAi(options: OpenAiAgentOptions): WfGraphAgentModel {
  return openAiAgentModel(options, nodeScriptExecutor);
}
