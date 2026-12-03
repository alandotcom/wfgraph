/**
 * The `@wfgraph/core/openrouter` entry a Cloudflare Worker resolves, through the
 * `workerd` export condition wrangler bundles with. It answers what
 * `src/openrouter.ts` answers. When the host passes no `executor`, each script the agent
 * writes runs on the QuickJS module wrangler bundles beside the Worker.
 */

import type { WfGraphAgentModel } from "#src/backend/agent/config";
import {
  openRouterAgentModel,
  type OpenRouterAgentOptions,
} from "#src/backend/agent/providers/openrouter";
import { workerdScriptExecutor } from "#src/backend/agent/quickjs-executor-workerd";

/** Runs the build agent on OpenRouter; `src/openrouter.ts` documents its options. */
export function wfOpenRouter(
  options: OpenRouterAgentOptions
): WfGraphAgentModel {
  return openRouterAgentModel(options, workerdScriptExecutor);
}
