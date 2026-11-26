/**
 * The `@wfgraph/core/openai` entry a Cloudflare Worker resolves, through the
 * `workerd` export condition wrangler bundles with. It answers what
 * `src/openai.ts` answers. When the host passes no `executor`, each script the agent
 * writes runs on the QuickJS module wrangler bundles beside the Worker.
 */

import type { WfGraphAgentModel } from "#src/backend/agent/config";
import {
  openAiAgentModel,
  type OpenAiAgentOptions,
} from "#src/backend/agent/providers/openai";
import { workerdScriptExecutor } from "#src/backend/agent/quickjs-executor-workerd";

/** Runs the build agent on OpenAI's Responses API; `src/openai.ts` documents its options. */
export function wfOpenAi(options: OpenAiAgentOptions): WfGraphAgentModel {
  return openAiAgentModel(options, workerdScriptExecutor);
}
