/**
 * The `@wfgraph/core/openai-compatible` entry a Cloudflare Worker resolves, through the
 * `workerd` export condition wrangler bundles with. It answers what
 * `src/openai-compatible.ts` answers, with each script the agent writes run on the
 * QuickJS module wrangler bundles beside the Worker.
 */

import type { WfGraphAgentModel } from "#src/backend/agent/config";
import {
  openAiCompatibleAgentModel,
  type OpenAiCompatibleAgentOptions,
} from "#src/backend/agent/providers/openai-compatible";
import { workerdScriptSandbox } from "#src/backend/agent/quickjs-sandbox-workerd";

/** Runs the build agent on a server implementing OpenAI's Chat Completions API; `src/openai-compatible.ts` documents its options. */
export function wfOpenAiCompatible(
  options: OpenAiCompatibleAgentOptions
): WfGraphAgentModel {
  return openAiCompatibleAgentModel(options, workerdScriptSandbox);
}
