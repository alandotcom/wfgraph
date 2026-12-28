/**
 * `ScriptExecutor` on QuickJS-NG compiled to WebAssembly (`quickjs-wasi`).
 *
 * The only module that calls QuickJS's API. Each run gets a fresh interpreter
 * with its own linear memory, so nothing a script leaves behind reaches the
 * next one. The interpreter has no `fetch`, `process`, `require`, timers or
 * `console`; what a script can reach is the provider namespaces it is handed.
 * Only strings cross the boundary: a namespace method sends its arguments as
 * JSON text, and the host answers each call by settling the promise the
 * method returned. The host runs the interpreter's job queue itself, one host
 * call at a time, so every call into the interpreter is made from this
 * module's loop. Where the compiled interpreter comes from differs by
 * runtime, so the caller hands it in: Node reads and compiles the binary, and
 * a Worker imports it as a module wrangler bundled.
 */

import { JSException, type JSValueHandle, QuickJS } from "quickjs-wasi";
import type {
  ScriptExecuteResult,
  ScriptExecutor,
  ScriptProvider,
} from "@wfgraph/agent/script/executor";
import {
  MAX_HOST_ARGUMENT_CHARS,
  MAX_SCRIPT_JSON_DEPTH,
} from "@wfgraph/agent/script/executor";
import { nestsDeeperThan } from "@wfgraph/agent/script/script-json";
import { readJsonObject } from "@wfgraph/shared/types/json";

/** One executor's limits on every run, which the `Executor` interface leaves to the executor. */
export type QuickJsLimits = {
  /** How long the preludes and the code together may run, in milliseconds. */
  readonly timeoutMs: number;
  /**
   * How many interrupt checks a run may spend before it stops.
   * quickjs-wasi 3.7.0 calls its interrupt handler while JavaScript runs, at
   * a rate that depends on what the code does. Measured on Node, the rate is
   * about 62,000 calls a second for `while (true) {}`, 13,000 for a loop that
   * increments a counter, and 2,500 for a loop that allocates an object on
   * each pass. The handler does not run while the host answers a call, so
   * every host call also spends `hostCallChecks`. The run stops on whichever
   * of this budget and `timeoutMs` it reaches first, checked at each
   * interrupt and at each host call; a host call made once either is spent
   * is refused without running and ends the run on that limit. Both exist
   * because a deployed Cloudflare Worker does not advance `Date.now()` while
   * code runs, so there the deadline never passes during a script and this
   * budget is what stops a runaway loop, host calls included.
   */
  readonly maxInterruptChecks: number;
  /**
   * How many interrupt checks one host call counts as. A host call can cost
   * far more than a guest instruction: an edit on a workflow of a few hundred
   * steps takes milliseconds on Node. The weight caps the host calls one run
   * can make at `maxInterruptChecks` divided by this number, which is what
   * bounds a loop of host calls where the clock does not advance.
   */
  readonly hostCallChecks: number;
  /** The most memory the interpreter may allocate, in bytes. */
  readonly memoryLimitBytes: number;
};

/**
 * The limits a provider entry's executor runs each script under. On Node a
 * loop that does almost nothing on each pass reaches the check budget before
 * the 5-second clock: `while (true) {}` stops after about 0.8 seconds, and a
 * loop that increments a counter after about 4 seconds. A loop that does more
 * on each pass, such as calling a function or allocating, makes fewer checks
 * a second and is stopped by the clock at 5 seconds. A loop of host calls
 * stops after 500 of them, or at 5 seconds when the calls are slow.
 */
export const DEFAULT_QUICKJS_LIMITS: QuickJsLimits = {
  timeoutMs: 5_000,
  maxInterruptChecks: 50_000,
  hostCallChecks: 100,
  memoryLimitBytes: 32 * 1024 * 1024,
};

/** The file name the code is evaluated under, which its stack frames carry. */
const SCRIPT_FILE = "script.js";

/** The global the raw host callback is registered under until the bootstrap captures it. */
const RAW_CALL = "__wfHostCall";

const VALID_IDENTIFIER = /^[A-Za-z_$][\w$]*$/u;

/** The most characters of each field `DESCRIBE_FAILURE` copies out of the interpreter. */
const MAX_FAILURE_FIELD_CHARS = 4_096;

/**
 * Declares each provider as a global constant whose methods send their
 * arguments as JSON to the raw host callback, which is deleted from the
 * global object once captured. A method makes its `Error` before the call,
 * so a refusal thrown after the answer arrives carries the stack of the line
 * that made the call; this interpreter keeps no stack across an `await`.
 */
function bootstrapSource(providers: readonly ScriptProvider[]): string {
  const specs = providers.map((provider, index) => [
    index,
    Object.keys(provider.fns),
  ]);
  return `const [${providers.map((provider) => provider.name).join(", ")}] = (function (call, specs) {
  "use strict";
  const stringify = JSON.stringify;
  const parse = JSON.parse;
  const then = Promise.prototype.then;
  return specs.map(([index, names]) => {
    const namespace = {};
    for (const name of names) {
      namespace[name] = function (...args) {
        const site = new Error();
        const answer = call(index, name, stringify(args));
        // The host answers undefined once the run must stop.
        if (answer === undefined) for (;;) {}
        return then.call(
          answer,
          (text) => parse(text).value,
          (message) => {
            site.message = message;
            throw site;
          }
        );
      };
    }
    return namespace;
  });
})(globalThis.${RAW_CALL}, ${JSON.stringify(specs)});
delete globalThis.${RAW_CALL};`;
}

/**
 * Describes a failure the code raised as JSON text holding its name, message
 * and stack, each read inside the interpreter so a getter the script defined
 * runs under the run's limits. It is evaluated before any prelude or the
 * code, with `JSON.stringify` and `String` captured then, so code that
 * replaces either cannot change what the host parses.
 */
const DESCRIBE_FAILURE = `(function (stringify, toText, slice) {
  return function (error) {
    const text = (value) => {
      try {
        return value === undefined
          ? undefined
          : slice.call(toText(value), 0, ${MAX_FAILURE_FIELD_CHARS});
      } catch (problem) {
        return undefined;
      }
    };
    const isObject = error !== null && typeof error === "object";
    const read = (key) => {
      try {
        return text(error[key]);
      } catch (problem) {
        return undefined;
      }
    };
    return stringify({
      name: isObject ? (read("name") ?? "Error") : "Error",
      message: isObject ? (read("message") ?? "") : (text(error) ?? ""),
      stack: isObject ? read("stack") : undefined,
    });
  };
})(JSON.stringify, String, String.prototype.slice)`;

/** JSON text parsed, or undefined for text that is not JSON. */
function parsedOrUndefined(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/**
 * A failure's name, message and stack, from the JSON text `DESCRIBE_FAILURE`
 * answers. Text that does not parse is described as an error with a generic
 * message.
 */
function readFailure(text: string): {
  readonly name: string;
  readonly message: string;
  readonly stack: string | undefined;
} {
  const parsed = readJsonObject(parsedOrUndefined(text));
  const field = (key: string): string | undefined => {
    const value = parsed?.[key];
    return typeof value === "string" ? value : undefined;
  };
  return {
    name: field("name") ?? "Error",
    message:
      field("message") ??
      "The script failed with an error that could not be read.",
    stack: field("stack"),
  };
}

/** The script line a stack names, from its first frame in the script file. */
function scriptLine(stack: string | undefined): number | undefined {
  const match = /script\.js:(\d+)/u.exec(stack ?? "");
  return match?.[1] === undefined ? undefined : Number(match[1]);
}

/**
 * What a script that ran out of stack is told. QuickJS's own stack guard
 * normally trips first and raises a `RangeError` the script can catch, for
 * JavaScript recursion and for built-ins such as `JSON.stringify` walking a
 * deep value alike. A host already deep in its own stack can still run out
 * inside the interpreter, and V8 then raises its `RangeError` out of the
 * WebAssembly call.
 */
const TOO_DEEP =
  "The script nested its calls or values too deeply for the interpreter's stack. Replace deep recursion with a loop, and keep values flatter.";

/** The sentence a run that exhausted V8's native stack answers, where no script line is known. */
const STACK_OVERFLOW = `RangeError: ${TOO_DEEP}`;

/** Whether an error is V8 running out of native stack. */
function isNativeStackOverflow(error: unknown): boolean {
  return error instanceof RangeError && error.message.includes("call stack");
}

/** The message QuickJS gives the `RangeError` its stack guard raises. */
const GUEST_STACK_OVERFLOW = "Maximum call stack size exceeded";

/** An error as the `error` sentence names it: its line, its name unless plain `Error`, and its message. */
function errorSentence(failure: {
  readonly name: string;
  readonly message: string;
  readonly stack?: string | undefined;
}): string {
  const line = scriptLine(failure.stack);
  const where = line === undefined ? "" : `Line ${line}: `;
  const message =
    failure.name === "RangeError" && failure.message === GUEST_STACK_OVERFLOW
      ? TOO_DEEP
      : failure.message;
  const what =
    failure.name === "Error" ? message : `${failure.name}: ${message}`;
  return `${where}${what}`;
}

/**
 * The most characters of returned text, or of a returned value as JSON, a
 * run hands back to the host, so one run cannot copy tens of megabytes out
 * of the interpreter.
 */
const MAX_RESULT_TEXT_CHARS = 1_000_000;

/** The sentence a run whose returned text is past `MAX_RESULT_TEXT_CHARS` answers. */
function resultTooLong(length: number): string {
  return `The script returned ${length} characters, more than the ${MAX_RESULT_TEXT_CHARS} this interpreter hands back. Return fewer fields, or filter the list in the script.`;
}

/** The sentence a run whose code waits on a promise nothing can settle answers. */
const NEVER_SETTLES =
  "The script waited on a promise that nothing settles, so it was stopped. Await only builder calls, and promises the script resolves itself.";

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
  /** Milliseconds until the deadline, never below zero. */
  readonly remainingMs: () => number;
  /** Marks the run stopped on its clock, for a deadline that passed while the host waited. */
  readonly expire: () => void;
  /** Stops the run at its next interrupt check, whatever its budget and clock. */
  readonly halt: () => void;
  /** The limit the run stopped on. */
  readonly stoppedBy: () => "time" | "steps";
};

function runLimits(limits: QuickJsLimits): RunLimits {
  let deadline = Number.POSITIVE_INFINITY;
  let spent = 0;
  let stopped: "time" | "steps" | undefined;
  return {
    start: () => {
      deadline = Date.now() + limits.timeoutMs;
      spent = 0;
    },
    spend: (checks) => {
      if (stopped === undefined) {
        spent += checks;
        if (spent > limits.maxInterruptChecks) {
          stopped = "steps";
        } else if (Date.now() > deadline) {
          stopped = "time";
        }
      }
      return stopped !== undefined;
    },
    remainingMs: () => Math.max(deadline - Date.now(), 0),
    expire: () => {
      stopped ??= "time";
    },
    halt: () => {
      stopped ??= "steps";
    },
    stoppedBy: () => stopped ?? "time",
  };
}

/** The sentences this executor's limits answer, each naming the limit. */
function limitSentence(
  limit: "time" | "steps" | "memory",
  limits: QuickJsLimits
): string {
  switch (limit) {
    case "time":
      return `The script ran longer than its ${limits.timeoutMs / 1000}-second limit and was stopped. Look for a loop that never ends.`;
    case "steps":
      return `The script ran more steps, or made more builder calls, than one script is allowed (at most ${Math.floor(limits.maxInterruptChecks / limits.hostCallChecks)} builder calls) and was stopped. Look for a loop that never ends, or split the work across scripts.`;
    default:
      return `The script used more than its ${limits.memoryLimitBytes / (1024 * 1024)} MB memory limit and was stopped.`;
  }
}

/** What a run that failed answers. */
function failed(error: string): ScriptExecuteResult {
  return { result: undefined, error };
}

/** A host call waiting for its turn, or for its function's promise to settle. */
type HostCall = {
  /** The provider function's name, as the code called it. */
  readonly name: string;
  readonly fn: ((...args: unknown[]) => Promise<unknown>) | undefined;
  readonly argsText: string;
  readonly answer: ReturnType<QuickJS["newPromise"]>;
  /** How the function settled, once it has: the answer's JSON text, or a refusal's message. */
  settled?: { readonly text: string } | { readonly message: string };
};

/** The message a provider function's rejection carries into the script. */
function refusalMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return typeof error === "string" ? error : "The host refused this call.";
}

/** What a call is refused with when its function answers a value JSON cannot carry. */
const ANSWER_NOT_JSON =
  "The host answered this call with a value JSON cannot carry.";

/** A function's answer as the JSON text the guest parses, or the refusal when it is not JSON. */
function answerText(
  value: unknown
): { readonly text: string } | { readonly message: string } {
  try {
    return { text: JSON.stringify({ value }) };
  } catch {
    // A BigInt or a cycle.
    return { message: ANSWER_NOT_JSON };
  }
}

/** Starts one host call's function and records how it settles. */
function startCall(call: HostCall): Promise<void> {
  const { fn } = call;
  const started =
    fn === undefined
      ? Promise.reject(new Error("That function is not defined."))
      : Promise.resolve().then(() => fn(...readArguments(call.argsText)));
  return started.then(
    (value) => {
      call.settled = answerText(value);
    },
    (error: unknown) => {
      call.settled = { message: refusalMessage(error) };
    }
  );
}

/** A call's argument text as the array of values it holds. */
function readArguments(argsText: string): unknown[] {
  const parsed: unknown = JSON.parse(argsText);
  return Array.isArray(parsed) ? parsed : [];
}

/** Waits up to `ms` milliseconds for `work`, answering whether it finished first. */
async function within(work: Promise<unknown>, ms: number): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timedOut = new Promise<false>((resolve) => {
    timer = setTimeout(() => resolve(false), ms);
  });
  try {
    return await Promise.race([work.then(() => true), timedOut]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Runs the bootstrap, each provider's prelude and the code in `vm`, then
 * drives the job queue: after each drain it starts the host calls the code
 * made, waits for one to settle, and settles its promise in the interpreter,
 * until the code's promise settles. The interpreter failing inside the run,
 * such as running out of memory while it reads an answer, ends the run with
 * the interpreter's own outcome. So does running out of native stack, which
 * ends the run with `STACK_OVERFLOW` wherever it happens.
 */
async function run(input: {
  readonly vm: QuickJS;
  readonly code: string;
  readonly providers: readonly ScriptProvider[];
  readonly limits: QuickJsLimits;
  readonly runLimits: RunLimits;
}): Promise<ScriptExecuteResult> {
  const { vm, providers, limits } = input;
  const queued: HostCall[] = [];
  const started: { readonly call: HostCall; readonly done: Promise<void> }[] =
    [];

  // Set once V8 runs out of native stack inside the interpreter, in a host
  // call or out of an evaluation.
  let stackExhausted = false;
  // The trampoline that calls the host callback takes its own reference to
  // the handle the callback returns, and the callback keeps ownership of that
  // handle. Each one is disposed once the interpreter has returned to this
  // loop, so a script's host calls do not each keep a handle against its
  // memory.
  const returned: JSValueHandle[] = [];
  const answerWith = (handle: JSValueHandle): JSValueHandle => {
    returned.push(handle);
    return handle;
  };
  const releaseReturned = () => {
    for (const handle of returned.splice(0)) {
      handle.dispose();
    }
  };
  const callback = vm.newFunction(
    RAW_CALL,
    (indexHandle, nameHandle, argsHandle) => {
      try {
        if (input.runLimits.spend(limits.hostCallChecks)) {
          return vm.undefined;
        }
        const answer = vm.newPromise();
        const refuse = (message: string) => {
          const text = vm.newString(message);
          answer.reject(text);
          text.dispose();
          return answerWith(answer.handle);
        };
        if (argsHandle === undefined || !argsHandle.isString) {
          return refuse(
            "The arguments of this call could not be serialized as JSON."
          );
        }
        // The length is read without copying the text out of the interpreter.
        if (argsHandle.length > MAX_HOST_ARGUMENT_CHARS) {
          return refuse(
            `The arguments of this call are longer than ${MAX_HOST_ARGUMENT_CHARS} characters as JSON. Pass less in one call.`
          );
        }
        const argsText = argsHandle.toString();
        // The arguments arrive as one array, which is a level of its own.
        if (nestsDeeperThan(argsText, MAX_SCRIPT_JSON_DEPTH + 1)) {
          return refuse(
            `The arguments of this call nest more than ${MAX_SCRIPT_JSON_DEPTH} levels deep. Pass flatter values.`
          );
        }
        const provider = providers[indexHandle?.toNumber() ?? -1];
        const name = nameHandle?.toString() ?? "";
        queued.push({
          name,
          fn:
            provider !== undefined && Object.hasOwn(provider.fns, name)
              ? provider.fns[name]
              : undefined,
          argsText,
          answer,
        });
        return answerWith(answer.handle);
      } catch (error) {
        if (isNativeStackOverflow(error)) {
          // The interpreter's state is unknown now, and this callback still
          // has to return into it: it answers undefined, which allocates
          // nothing, and the namespace method then spins until the halted
          // limits stop it at the next interrupt check.
          stackExhausted = true;
          input.runLimits.halt();
          return vm.undefined;
        }
        throw error;
      }
    }
  );
  vm.setProp(vm.global, RAW_CALL, callback);
  callback.dispose();

  // The handles the run holds until it ends. After V8 runs out of native
  // stack inside the interpreter, the interpreter's own state is unknown, so
  // the host calls into it no further and disposing the VM releases them all.
  const held: JSValueHandle[] = [];
  const hold = (handle: JSValueHandle): JSValueHandle => {
    held.push(handle);
    return handle;
  };
  try {
    vm.evalCode(bootstrapSource(providers), "host.js").dispose();
    // Captured before any prelude or the code runs, so neither can replace
    // what the result and a failure are read with.
    const stringify = hold(vm.evalCode("JSON.stringify", "host.js"));
    const describe = hold(vm.evalCode(DESCRIBE_FAILURE, "host.js"));
    for (const provider of providers) {
      if (provider.prelude !== undefined) {
        vm.evalCode(provider.prelude, "prelude.js").dispose();
      }
    }
    // The opening of the call stays on the code's first line, so the line
    // numbers in a failure are the code's own. The trailing newline keeps a
    // final `//` comment from commenting out the closing `)`.
    const outcome = hold(vm.evalCode(`(${input.code}\n)()`, SCRIPT_FILE));

    for (;;) {
      vm.executePendingJobs();
      if (stackExhausted) {
        return failed(STACK_OVERFLOW);
      }
      releaseReturned();
      if (outcome.promiseState !== 0) {
        break;
      }
      for (const call of queued.splice(0)) {
        started.push({ call, done: startCall(call) });
      }
      if (started.length === 0) {
        return failed(NEVER_SETTLES);
      }
      // oxlint-disable-next-line eslint/no-await-in-loop -- the job queue runs again only once a host call has its answer
      const settledInTime = await within(
        Promise.race(started.map((each) => each.done)),
        input.runLimits.remainingMs()
      );
      if (!settledInTime) {
        input.runLimits.expire();
        return failed(limitSentence("time", limits));
      }
      for (const each of started.splice(0)) {
        const { call } = each;
        if (call.settled === undefined) {
          started.push(each);
        } else if ("text" in call.settled) {
          const text = vm.newString(call.settled.text);
          call.answer.resolve(text);
          text.dispose();
        } else {
          const message = vm.newString(call.settled.message);
          call.answer.reject(message);
          message.dispose();
        }
      }
    }

    const settled = await vm.resolvePromise(outcome);
    // Code that returns while a call it made is queued or running would lose
    // that call, so it fails instead. Code that threw keeps its own error.
    const open = [...queued, ...started.map((each) => each.call)].find(
      (call) => call.settled === undefined
    );
    if (open !== undefined && !("error" in settled)) {
      hold(settled.value);
      return failed(
        `The script returned while ${open.name}() was still running. Await every call before the script returns.`
      );
    }
    if ("error" in settled) {
      const error = hold(settled.error);
      const described = hold(vm.callFunction(describe, vm.undefined, error));
      if (!described.isString || described.length > MAX_RESULT_TEXT_CHARS) {
        return failed(
          "The script failed with an error that could not be read."
        );
      }
      return failed(errorSentence(readFailure(described.toString())));
    }
    const value = hold(settled.value);
    if (value.isUndefined) {
      return { result: undefined };
    }
    // Each length is read from the handle, so text past the limit is never
    // copied out of the interpreter.
    if (vm.typeof(value) === "string") {
      return value.length > MAX_RESULT_TEXT_CHARS
        ? failed(resultTooLong(value.length))
        : { result: value.toString() };
    }
    const text = hold(vm.callFunction(stringify, vm.undefined, value));
    const late = queued[0];
    if (late !== undefined) {
      return failed(
        `The script returned while ${late.name}() was still running. Await every call before the script returns.`
      );
    }
    if (!text.isUndefined && text.length > MAX_RESULT_TEXT_CHARS) {
      return failed(resultTooLong(text.length));
    }
    const json = text.isUndefined ? undefined : text.toString();
    if (json !== undefined && nestsDeeperThan(json, MAX_SCRIPT_JSON_DEPTH)) {
      return failed(
        `The script returned a value nested more than ${MAX_SCRIPT_JSON_DEPTH} levels deep. Return a flatter value.`
      );
    }
    return { result: json === undefined ? undefined : JSON.parse(json) };
  } catch (error) {
    if (stackExhausted || isNativeStackOverflow(error)) {
      stackExhausted = true;
      return failed(STACK_OVERFLOW);
    }
    if (error instanceof JSException) {
      const { name, message, stack } = error;
      error.dispose();
      if (name === "InternalError" && message === "out of memory") {
        return failed(limitSentence("memory", limits));
      }
      if (name === "InternalError" && message === "interrupted") {
        return failed(limitSentence(input.runLimits.stoppedBy(), limits));
      }
      return failed(errorSentence({ name, message, stack }));
    }
    throw error;
  } finally {
    if (!stackExhausted) {
      releaseReturned();
      for (const handle of held) {
        handle.dispose();
      }
    }
  }
}

/**
 * The executor on the interpreter `compiledInterpreter` answers, under
 * `limits`. `compiledInterpreter` is called once per run, so it should answer
 * the same compiled module each time: instantiating a VM from a compiled
 * module is cheap, and compiling is not.
 */
export function makeQuickJsExecutor(
  compiledInterpreter: () => Promise<WebAssembly.Module>,
  limits: QuickJsLimits = DEFAULT_QUICKJS_LIMITS
): ScriptExecutor {
  return {
    execute: async (code, providers) => {
      const names = new Set<string>();
      for (const provider of providers) {
        if (!VALID_IDENTIFIER.test(provider.name) || names.has(provider.name)) {
          return {
            result: undefined,
            error: `The provider name ${JSON.stringify(provider.name)} is not a distinct JavaScript identifier.`,
          };
        }
        names.add(provider.name);
      }
      const wasm = await compiledInterpreter();
      // The run stops on the clock or on the check budget, whichever comes
      // first; QuickJsLimits.maxInterruptChecks says why both are needed.
      const limitsOfRun = runLimits(limits);
      const vm = await QuickJS.create({
        wasm,
        memoryLimit: limits.memoryLimitBytes,
        interruptHandler: () => limitsOfRun.spend(1),
      });
      try {
        limitsOfRun.start();
        return await run({
          vm,
          code,
          providers,
          limits,
          runLimits: limitsOfRun,
        });
      } finally {
        vm.dispose();
      }
    },
  };
}
