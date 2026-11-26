/**
 * The `@wfgraph/core/openrouter` entry a Cloudflare Worker resolves, through the
 * `workerd` export condition wrangler bundles with. It answers what
 * `src/openrouter.ts` answers, with each script the agent writes run on the
 * QuickJS module wrangler bundles beside the Worker.
 */

import type { WfGraphAgentModel } from "#src/backend/agent/config";
import {
  openRouterAgentModel,
  type OpenRouterAgentOptions,
} from "#src/backend/agent/providers/openrouter";
import { workerdScriptSandbox } from "#src/backend/agent/quickjs-sandbox-workerd";

/** Runs the build agent on OpenRouter; `src/openrouter.ts` documents its options. */
export function wfOpenRouter(
  options: OpenRouterAgentOptions
): WfGraphAgentModel {
  return openRouterAgentModel(options, workerdScriptSandbox);
}
