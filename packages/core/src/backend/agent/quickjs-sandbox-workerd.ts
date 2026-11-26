/**
 * The QuickJS script sandbox on a Cloudflare Worker. A Worker may not compile
 * WebAssembly from bytes at runtime, so the interpreter arrives as a module:
 * wrangler bundles `quickjs-wasi/quickjs.wasm` beside the Worker and the
 * import answers the `WebAssembly.Module` the runtime compiled at upload.
 */

import quickJsInterpreter from "quickjs-wasi/quickjs.wasm";
import type { ScriptSandboxService } from "@wfgraph/agent/script/sandbox";
import { makeQuickJsSandbox } from "#src/backend/agent/quickjs-sandbox";

export const workerdScriptSandbox: ScriptSandboxService = makeQuickJsSandbox(
  () => Promise.resolve(quickJsInterpreter)
);
