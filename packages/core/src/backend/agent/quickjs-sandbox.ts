/**
 * `ScriptSandbox` on QuickJS-NG compiled to WebAssembly (`quickjs-wasi`).
 *
 * The only module that calls QuickJS's API. Each run gets a fresh interpreter with
 * its own linear memory, so nothing a script leaves behind reaches the next
 * one. The interpreter has no `fetch`, `process`, `require`, timers or
 * `console`; what a script can reach is the host functions it is handed. Only
 * strings cross the boundary: a small bootstrap inside the interpreter turns a
 * call into JSON and a refusal back into a thrown `Error`, which is what puts
 * the script's own line in the failure's stack. Where the compiled interpreter
 * comes from differs by runtime, so the caller hands it in: Node reads and
 * compiles the binary, and a Worker imports it as a module wrangler bundled.
 */

import { Effect } from "effect";
import { JSException, type JSValueHandle, QuickJS } from "quickjs-wasi";
import type {
  ScriptHostAnswer,
  ScriptHostFunction,
  ScriptOutcome,
  ScriptRunInput,
  ScriptSandboxService,
} from "@wfgraph/agent/script/sandbox";
import { readJsonValue } from "@wfgraph/shared/types/json";

/** The file name the script is evaluated under, which its stack frames carry. */
const SCRIPT_FILE = "script.js";

/** The prefix each raw host callback is registered under before the bootstrap renames it. */
const RAW_PREFIX = "__wfHost_";

/**
 * Installs each host function as a global that throws on a refusal. The raw
 * callbacks are deleted from the global object once captured, so the script
 * sees only the wrapped names.
 */
function bootstrapSource(names: readonly string[]): string {
  return `(function (names) {
  const stringify = JSON.stringify;
  const parse = JSON.parse;
  for (const name of names) {
    const raw = globalThis[${JSON.stringify(RAW_PREFIX)} + name];
    delete globalThis[${JSON.stringify(RAW_PREFIX)} + name];
    globalThis[name] = function (...args) {
      const answer = parse(raw(stringify(args)));
      if (!answer.ok) throw new Error(answer.message);
      return answer.value;
    };
  }
})(${JSON.stringify(names)});`;
}

/** The script line a stack names, from its first frame in the script file. */
function scriptLine(stack: string | undefined): number | undefined {
  const match = /script\.js:(\d+)/u.exec(stack ?? "");
  return match?.[1] === undefined ? undefined : Number(match[1]);
}

/**
 * A failure the interpreter raised, as the outcome a caller reads.
 * `interruptedBy` names the limit the interrupt handler stopped the run on.
 */
function failureOutcome(
  error: JSException,
  interruptedBy: "time" | "steps"
): ScriptOutcome {
  const { name, message, stack } = error;
  error.dispose();
  if (name === "InternalError" && message === "out of memory") {
    return { status: "limit", limit: "memory" };
  }
  if (name === "InternalError" && message === "interrupted") {
    return { status: "limit", limit: interruptedBy };
  }
  return { status: "threw", name, message, line: scriptLine(stack) };
}

/** What a host callback answers the bootstrap, as the JSON text it parses. */
function answerText(answer: ScriptHostAnswer): string {
  return JSON.stringify(answer);
}

/**
 * Runs the bootstrap, the prelude and the script in `vm`. A host function
 * that throws is recorded as `defect` and answered to the script as a
 * refusal, so the interpreter unwinds normally before the run dies with it.
 * The interpreter failing inside a host call, such as running out of memory
 * while it builds the answer, is no defect: that `JSException` propagates
 * into the script, which ends the run with the interpreter's own outcome.
 */
function evaluate(
  vm: QuickJS,
  input: ScriptRunInput,
  interruptedBy: () => "time" | "steps"
): { readonly outcome: ScriptOutcome; readonly defect?: unknown } {
  let defect: unknown;
  // The trampoline that calls a host callback takes its own reference to the
  // handle the callback returns, and the callback keeps ownership of that
  // handle. Each answer is disposed on the next call, or when the run ends,
  // so a script's host calls do not each keep an answer against its memory.
  let previousAnswer: JSValueHandle | undefined;
  const answer = (text: string): JSValueHandle => {
    previousAnswer?.dispose();
    previousAnswer = undefined;
    const created = vm.newString(text);
    previousAnswer = created;
    return created;
  };
  /** The host's answer to one call, as text. Only host code runs here. */
  const answerFor = (
    hostFunction: ScriptHostFunction | undefined,
    argsText: string
  ): string => {
    if (hostFunction === undefined) {
      return answerText({
        ok: false,
        message: "That function is not defined.",
      });
    }
    try {
      const parsed = readJsonValue(JSON.parse(argsText));
      const args = Array.isArray(parsed) ? parsed : [];
      return answerText(hostFunction(args));
    } catch (error) {
      defect ??= error;
      return answerText({
        ok: false,
        message: "The host failed while answering this call.",
      });
    }
  };
  const names = Object.keys(input.hostFunctions);
  for (const name of names) {
    const hostFunction = input.hostFunctions[name];
    const callback = vm.newFunction(`${RAW_PREFIX}${name}`, (argsText) =>
      // Reading the arguments and building the answer are the interpreter's
      // work, outside answerFor's catch, so a JSException either raises
      // reaches the script as the interpreter's failure.
      answer(answerFor(hostFunction, argsText?.toString() ?? "[]"))
    );
    vm.setProp(vm.global, `${RAW_PREFIX}${name}`, callback);
    callback.dispose();
  }

  try {
    vm.evalCode(bootstrapSource(names), "host.js").dispose();
    // Captured before the prelude or the script runs, so neither can replace
    // the serializer the result is read with.
    using stringify = vm.evalCode("JSON.stringify", "host.js");
    vm.evalCode(input.prelude, "prelude.js").dispose();
    // The opening of the wrapper stays on the script's first line, so the
    // line numbers in a failure are the lines the model wrote.
    using returned = vm.evalCode(
      `(function () {${input.source}\n})()`,
      SCRIPT_FILE
    );
    if (returned.isUndefined) {
      return { outcome: { status: "returned" }, defect };
    }
    using text = vm.callFunction(stringify, vm.undefined, returned);
    const value = text.isUndefined
      ? undefined
      : readJsonValue(JSON.parse(text.toString()));
    return {
      outcome: { status: "returned", value: value ?? undefined },
      defect,
    };
  } catch (error) {
    if (error instanceof JSException) {
      return { outcome: failureOutcome(error, interruptedBy()), defect };
    }
    throw error;
  } finally {
    previousAnswer?.dispose();
  }
}

function run(
  input: ScriptRunInput,
  compiledInterpreter: () => Promise<WebAssembly.Module>
): Effect.Effect<ScriptOutcome> {
  return Effect.gen(function* () {
    const wasm = yield* Effect.promise(compiledInterpreter);
    // The run stops on the clock or on the check budget, whichever comes
    // first; ScriptRunInput.maxInterruptChecks says why both are needed.
    let deadline = Number.POSITIVE_INFINITY;
    let checks = 0;
    const result = yield* Effect.acquireUseRelease(
      Effect.promise(() =>
        QuickJS.create({
          wasm,
          memoryLimit: input.memoryLimitBytes,
          interruptHandler: () => {
            checks += 1;
            return checks > input.maxInterruptChecks || Date.now() > deadline;
          },
        })
      ),
      (vm) =>
        Effect.sync(() => {
          deadline = Date.now() + input.timeoutMs;
          checks = 0;
          return evaluate(vm, input, () =>
            checks > input.maxInterruptChecks ? "steps" : "time"
          );
        }),
      (vm) => Effect.sync(() => vm.dispose())
    );
    if (result.defect !== undefined) {
      return yield* Effect.die(result.defect);
    }
    return result.outcome;
  });
}

/**
 * The sandbox on the interpreter `compiledInterpreter` answers. It is called
 * once per run, so it should answer the same compiled module each time:
 * instantiating a VM from a compiled module is cheap, and compiling is not.
 */
export function makeQuickJsSandbox(
  compiledInterpreter: () => Promise<WebAssembly.Module>
): ScriptSandboxService {
  return { run: (input) => run(input, compiledInterpreter) };
}
