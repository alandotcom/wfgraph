/**
 * A server implementing OpenAI's Chat Completions API as the build agent's
 * model. Pass what `wfOpenAiCompatible` returns as the `agent` option.
 *
 * This file is the entry Node resolves. When the host passes no `executor`,
 * it runs each script the agent writes on QuickJS compiled from the
 * installed binary.
 */

import type { ScriptExecutor } from "@wfgraph/agent/script/executor";
import type { WfGraphAgentModel } from "#src/backend/agent/config";
import {
  openAiCompatibleAgentModel,
  type OpenAiCompatibleAgentOptions,
} from "#src/backend/agent/providers/openai-compatible";
import { nodeScriptExecutor } from "#src/backend/agent/quickjs-executor-node";

export type { OpenAiCompatibleAgentOptions, ScriptExecutor };

/**
 * Runs the build agent on a server implementing OpenAI's Chat Completions
 * API, such as vLLM, Ollama, LiteLLM and most gateways. Pass what it returns
 * as `agent`. A blank `baseUrl` leaves the agent off; a blank `model` or a
 * `maxConcurrentTurns` that is not a positive integer throws.
 */
export function wfOpenAiCompatible(
  options: OpenAiCompatibleAgentOptions
): WfGraphAgentModel {
  return openAiCompatibleAgentModel(options, nodeScriptExecutor);
}
