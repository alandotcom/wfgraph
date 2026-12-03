/**
 * The `@wfgraph/core/anthropic` entry a Cloudflare Worker resolves, through the
 * `workerd` export condition wrangler bundles with. It answers what
 * `src/anthropic.ts` answers. When the host passes no `executor`, each script the agent
 * writes runs on the QuickJS module wrangler bundles beside the Worker.
 */

import type { WfGraphAgentModel } from "#src/backend/agent/config";
import {
  anthropicAgentModel,
  type AnthropicAgentOptions,
} from "#src/backend/agent/providers/anthropic";
import { workerdScriptExecutor } from "#src/backend/agent/quickjs-executor-workerd";

/** Runs the build agent on Anthropic's Messages API; `src/anthropic.ts` documents its options. */
export function wfAnthropic(options: AnthropicAgentOptions): WfGraphAgentModel {
  return anthropicAgentModel(options, workerdScriptExecutor);
}
