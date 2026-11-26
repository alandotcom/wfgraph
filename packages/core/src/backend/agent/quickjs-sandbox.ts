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
import {
  HOST_CALL_CHECKS,
  MAX_HOST_ARGUMENT_CHARS,
  MAX_SCRIPT_JSON_DEPTH,
  type ScriptHostAnswer,
  type ScriptHostFunction,
  type ScriptOutcome,
  type ScriptRunInput,
  type ScriptSandboxService,
} from "@wfgraph/agent/script/sandbox";
import { readJsonValue } from "@wfgraph/shared/types/json";

/** The file name the script is evaluated under, which its stack frames carry. */
const SCRIPT_FILE = "script.js";

/** The prefix each raw host callback is registered under before the bootstrap renames it. */
const RAW_PREFIX = "__wfHost_";

/**
 * What a host callback answers once the run has reached a limit. The
 * bootstrap then loops until the interrupt handler, which reports the same
 * limit, stops the run with an error the script cannot catch.
 */
const STOP_ANSWER = JSON.stringify({ ok: false, stop: true, message: "" });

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
      if (answer.stop) for (;;) {}
      if (!answer.ok) throw new Error(answer.message);
      return answer.value;
    };
  }
})(${JSON.stringify(names)});`;
}

/**
 * One run's deadline and check budget, which the interrupt handler and every
 * host call spend from. Once either is passed the run stays stopped on that
 * limit, so every later check answers true.
 */
type RunLimits = {
  /** Starts the clock and the count, just before the run evaluates anything. */
  readonly start: () => void;
  /** Spends `checks` and answers whether the run must stop. */
  readonly spend: (checks: number) => boolean;
  /** The limit the run stopped on. */
  readonly stoppedBy: () => "time" | "steps";
};

function runLimits(input: ScriptRunInput): RunLimits {
  let deadline = Number.POSITIVE_INFINITY;
  let spent = 0;
  let stopped: "time" | "steps" | undefined;
  return {
    start: () => {
      deadline = Date.now() + input.timeoutMs;
      spent = 0;
    },
    spend: (checks) => {
      if (stopped === undefined) {
        spent += checks;
        if (spent > input.maxInterruptChecks) {
          stopped = "steps";
        } else if (Date.now() > deadline) {
          stopped = "time";
        }
      }
      return stopped !== undefined;
    },
    stoppedBy: () => stopped ?? "time",
  };
}

/** The length of a host call's argument text, read without copying the text out. */
function argumentLength(argsText: JSValueHandle): number {
  using length = argsText.getProp("length");
  return length.toNumber();
}

/**
 * Whether JSON text nests arrays and objects more than `limit` levels deep.
 * It reads the text rather than a parsed value, so a value deep enough to
 * overflow a recursive walk is refused before anything parses or walks it.
 */
function nestsDeeperThan(text: string, limit: number): boolean {
  let depth = 0;
  let inString = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (inString) {
      if (char === "\\") {
        index += 1;
      } else if (char === '"') {
        inString = false;
      }
    } else if (char === '"') {
      inString = true;
    } else if (char === "[" || char === "{") {
      depth += 1;
      if (depth > limit) {
        return true;
      }
    } else if (char === "]" || char === "}") {
      depth -= 1;
    }
  }
  return false;
}

/** The script line a stack names, from its first frame in the script file. */
function scriptLine(stack: string | undefined): number | undefined {
  const match = /script\.js:(\d+)/u.exec(stack ?? "");
  return match?.[1] === undefined ? undefined : Number(match[1]);
}

/**
 * A failure the interpreter raised, as the outcome a caller reads.
 * `interruptedBy` names the limit the run stopped on.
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

/**
 * Whether an error is V8 running out of native stack. Recursion inside the
 * interpreter, such as `JSON.stringify` of an array nested a few thousand
 * levels deep or a JavaScript function calling itself 100,000 times, runs
 * out of V8's stack before QuickJS's own stack guard trips, and V8 raises
 * this `RangeError` out of the WebAssembly call.
 */
function isNativeStackOverflow(error: unknown): boolean {
  return error instanceof RangeError && error.message.includes("call stack");
}

/** What a script that exhausted the native stack answers. */
const STACK_OVERFLOW: ScriptOutcome = {
  status: "threw",
  name: "RangeError",
  message:
    "The script nested its calls or values too deeply for the interpreter's stack. Replace deep recursion with a loop, and keep values flatter.",
};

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
 * Neither is running out of native stack, which ends the run as
 * `STACK_OVERFLOW` wherever it happens.
 */
function evaluate(
  vm: QuickJS,
  input: ScriptRunInput,
  limits: RunLimits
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
    // The arguments arrive as one array, which is a level of its own.
    if (nestsDeeperThan(argsText, MAX_SCRIPT_JSON_DEPTH + 1)) {
      return answerText({
        ok: false,
        message: `The arguments of this call nest more than ${MAX_SCRIPT_JSON_DEPTH} levels deep. Pass flatter values.`,
      });
    }
    try {
      const parsed = readJsonValue(JSON.parse(argsText));
      const args = Array.isArray(parsed) ? parsed : [];
      return answerText(hostFunction(args));
    } catch (error) {
      if (isNativeStackOverflow(error)) {
        return answerText({
          ok: false,
          message:
            "This call came from code nested too deeply for the host to answer it. Replace deep recursion with a loop.",
        });
      }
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
    // Reading the arguments and building the answer are the interpreter's
    // work, outside answerFor's catch, so a JSException either raises
    // reaches the script as the interpreter's failure.
    const callback = vm.newFunction(`${RAW_PREFIX}${name}`, (argsText) => {
      if (limits.spend(HOST_CALL_CHECKS)) {
        return answer(STOP_ANSWER);
      }
      if (
        argsText !== undefined &&
        argumentLength(argsText) > MAX_HOST_ARGUMENT_CHARS
      ) {
        return answer(
          answerText({
            ok: false,
            message: `The arguments of this call are longer than ${MAX_HOST_ARGUMENT_CHARS} characters as JSON. Pass less in one call.`,
          })
        );
      }
      return answer(answerFor(hostFunction, argsText?.toString() ?? "[]"));
    });
    vm.setProp(vm.global, `${RAW_PREFIX}${name}`, callback);
    callback.dispose();
  }

  // The handles the run holds until it ends. After V8 runs out of native
  // stack inside the interpreter, the interpreter's own state is unknown, so
  // nothing calls into it again and disposing the VM releases them all.
  const held: JSValueHandle[] = [];
  const hold = (handle: JSValueHandle): JSValueHandle => {
    held.push(handle);
    return handle;
  };
  let stackExhausted = false;
  try {
    vm.evalCode(bootstrapSource(names), "host.js").dispose();
    // Captured before the prelude or the script runs, so neither can replace
    // the serializer the result is read with.
    const stringify = hold(vm.evalCode("JSON.stringify", "host.js"));
    vm.evalCode(input.prelude, "prelude.js").dispose();
    // The opening of the wrapper stays on the script's first line, so the
    // line numbers in a failure are the lines the model wrote.
    const returned = hold(
      vm.evalCode(`(function () {${input.source}\n})()`, SCRIPT_FILE)
    );
    if (returned.isUndefined) {
      return { outcome: { status: "returned" }, defect };
    }
    const text = hold(vm.callFunction(stringify, vm.undefined, returned));
    const json = text.isUndefined ? undefined : text.toString();
    if (json !== undefined && nestsDeeperThan(json, MAX_SCRIPT_JSON_DEPTH)) {
      return {
        outcome: {
          status: "threw",
          name: "Error",
          message: `The script returned a value nested more than ${MAX_SCRIPT_JSON_DEPTH} levels deep. Return a flatter value.`,
        },
        defect,
      };
    }
    const value =
      json === undefined ? undefined : readJsonValue(JSON.parse(json));
    return {
      outcome: { status: "returned", value: value ?? undefined },
      defect,
    };
  } catch (error) {
    if (error instanceof JSException) {
      return { outcome: failureOutcome(error, limits.stoppedBy()), defect };
    }
    if (isNativeStackOverflow(error)) {
      stackExhausted = true;
      return { outcome: STACK_OVERFLOW, defect };
    }
    throw error;
  } finally {
    if (!stackExhausted) {
      for (const handle of held) {
        handle.dispose();
      }
      previousAnswer?.dispose();
    }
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
    const limits = runLimits(input);
    const result = yield* Effect.acquireUseRelease(
      Effect.promise(() =>
        QuickJS.create({
          wasm,
          memoryLimit: input.memoryLimitBytes,
          interruptHandler: () => limits.spend(1),
        })
      ),
      (vm) =>
        Effect.sync(() => {
          limits.start();
          return evaluate(vm, input, limits);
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
