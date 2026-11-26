/**
 * The QuickJS script sandbox on Node. The interpreter binary is read from the
 * installed `quickjs-wasi` package and compiled on the first run, and every
 * later run in the process instantiates from that compiled module.
 */

import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import type { ScriptSandboxService } from "@wfgraph/agent/script/sandbox";
import { makeQuickJsSandbox } from "#src/backend/agent/quickjs-sandbox";

const requireFromHere = createRequire(import.meta.url);

/** The compiled interpreter, once the first run has asked for it. */
let compiledInterpreter: Promise<WebAssembly.Module> | undefined;

export const nodeScriptSandbox: ScriptSandboxService = makeQuickJsSandbox(
  () => {
    compiledInterpreter ??= readFile(
      requireFromHere.resolve("quickjs-wasi/quickjs.wasm")
    ).then((bytes) => WebAssembly.compile(bytes));
    return compiledInterpreter;
  }
);
