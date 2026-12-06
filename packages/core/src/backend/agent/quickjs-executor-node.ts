/**
 * The QuickJS script executor on Node. The interpreter binary is read from
 * the installed `quickjs-wasi` package and compiled on the first run, and
 * every later run in the process instantiates from that compiled module.
 */

import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { makeQuickJsExecutor } from "#src/backend/agent/quickjs-executor";

const requireFromHere = createRequire(import.meta.url);

/** The compiled interpreter, once the first run has asked for it. */
let compiledInterpreter: Promise<WebAssembly.Module> | undefined;

/** The interpreter compiled from the installed binary, compiled once per process. */
export function nodeQuickJsInterpreter(): Promise<WebAssembly.Module> {
  compiledInterpreter ??= readFile(
    requireFromHere.resolve("quickjs-wasi/quickjs.wasm")
  )
    .then((bytes) => WebAssembly.compile(bytes))
    .catch((error: unknown) => {
      compiledInterpreter = undefined;
      throw error;
    });
  return compiledInterpreter;
}

export const nodeScriptExecutor = makeQuickJsExecutor(nodeQuickJsInterpreter);
