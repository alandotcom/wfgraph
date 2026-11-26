/**
 * The QuickJS script executor on a Cloudflare Worker. A Worker may not
 * compile WebAssembly from bytes at runtime, so the interpreter arrives as a
 * module: wrangler bundles `quickjs-wasi/quickjs.wasm` beside the Worker and
 * the import answers the `WebAssembly.Module` the runtime compiled at upload.
 */

import quickJsInterpreter from "quickjs-wasi/quickjs.wasm";
import { makeQuickJsExecutor } from "#src/backend/agent/quickjs-executor";

/** The interpreter wrangler bundled beside the Worker. */
export function workerdQuickJsInterpreter(): Promise<WebAssembly.Module> {
  return Promise.resolve(quickJsInterpreter);
}

export const workerdScriptExecutor = makeQuickJsExecutor(
  workerdQuickJsInterpreter
);
