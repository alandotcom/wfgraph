/**
 * The port the `run_script` tool runs a model's JavaScript through.
 *
 * A run evaluates a trusted prelude and then the model's source inside an
 * isolated interpreter that has no I/O of its own: the only way out is the
 * host functions the caller passes. Each host function takes and answers JSON,
 * and answers a refusal as a value, which the sandbox raises inside the script
 * as an `Error` so the script's own line is the one a failure names. This
 * package holds the contract alone, and the QuickJS implementation lives in
 * `@wfgraph/core`, so `@wfgraph/agent` keeps depending on `effect` and
 * `@wfgraph/shared` and nothing else.
 */

import { Context, type Effect } from "effect";
import type { JsonValue } from "@wfgraph/shared/types/json";

/**
 * The deepest a value crossing the sandbox boundary from the script may nest,
 * counting each array and object as one level. A sandbox refuses a host call
 * whose arguments nest deeper, without calling the host function, and ends a
 * script whose returned value nests deeper as `threw`, so no host code walks
 * a value deep enough to overflow its stack.
 */
export const MAX_SCRIPT_JSON_DEPTH = 64;

/** What a host function answers: a JSON value, or a sentence the script throws. */
export type ScriptHostAnswer =
  | { readonly ok: true; readonly value: JsonValue }
  | { readonly ok: false; readonly message: string };

/**
 * A function the script can call by name. The arguments arrive as JSON, the
 * way `JSON.stringify` writes them inside the script, so a function, an
 * `undefined` or a symbol in a call is gone before the host sees it.
 */
export type ScriptHostFunction = (
  values: readonly JsonValue[]
) => ScriptHostAnswer;

export type ScriptRunInput = {
  /**
   * The model's source, run as the body of a function, so `return` hands back
   * the script's result. Line 1 of this text is line 1 in every failure.
   */
  readonly source: string;
  /**
   * Trusted JavaScript evaluated before `source`, after the host functions
   * are installed as globals. It builds the API the script reads.
   */
  readonly prelude: string;
  readonly hostFunctions: Readonly<Record<string, ScriptHostFunction>>;
  /** The most memory the interpreter may allocate, in bytes. */
  readonly memoryLimitBytes: number;
  /** How long the prelude and the script together may run, in milliseconds. */
  readonly timeoutMs: number;
  /**
   * How many times the interpreter may call its interrupt handler before the
   * run stops. quickjs-wasi 3.7.0 calls the handler while JavaScript runs, at
   * a rate that depends on what the code does. Measured on Node, the rate is
   * about 62,000 calls a second for `while (true) {}`, 13,000 for a loop that
   * increments a counter, and 2,500 for a loop that allocates an object on
   * each pass. The run stops on whichever of this budget and `timeoutMs` it
   * reaches first. Both exist because a deployed Cloudflare Worker does not
   * advance `Date.now()` while code runs, so there the deadline never passes
   * during a script and this budget is what stops a runaway loop.
   */
  readonly maxInterruptChecks: number;
};

export type ScriptOutcome =
  /** The script finished. `value` is absent when it returned nothing. */
  | { readonly status: "returned"; readonly value?: JsonValue | undefined }
  /**
   * The script threw, or did not parse. `line` is the script line the failure
   * came from, absent when the interpreter reported none.
   */
  | {
      readonly status: "threw";
      readonly name: string;
      readonly message: string;
      readonly line?: number | undefined;
    }
  /** The script ran out of memory, past its deadline, or past its check budget. */
  | {
      readonly status: "limit";
      readonly limit: "memory" | "time" | "steps";
    };

export type ScriptSandboxService = {
  /**
   * Runs one script in a fresh interpreter and disposes it afterwards. A host
   * function that throws rather than answering is a defect in the host, and
   * the run dies with it.
   */
  readonly run: (input: ScriptRunInput) => Effect.Effect<ScriptOutcome>;
};

export class ScriptSandbox extends Context.Service<
  ScriptSandbox,
  ScriptSandboxService
>()("@wfgraph/agent/ScriptSandbox") {}
