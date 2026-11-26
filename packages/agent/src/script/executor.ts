/**
 * The port the `run_script` tool runs a model's JavaScript through. It is the
 * shape of Cloudflare Code Mode's `Executor` interface, declared here rather
 * than imported, so a host can hand over any executor of that shape, such as
 * `DynamicWorkerExecutor` from `@cloudflare/codemode`, and this package keeps
 * depending on `effect` and `@wfgraph/shared` alone. `@wfgraph/core` holds the
 * QuickJS implementation the provider entries use when the host passes none.
 */

import { Context } from "effect";

/**
 * The deepest a value crossing the executor boundary may nest, counting each
 * array and object as one level. `run_script` refuses a builder call whose
 * arguments nest deeper, and fails a script whose returned value nests
 * deeper, so no host code walks a value deep enough to overflow its stack.
 */
export const MAX_SCRIPT_JSON_DEPTH = 64;

/**
 * The longest a builder call's arguments may be, as JSON text. `run_script`
 * refuses a longer call without calling the builder.
 */
export const MAX_HOST_ARGUMENT_CHARS = 50_000;

/** One namespace of host functions, as the executor installs it where the code runs. */
export type ScriptProvider = {
  /** The name the namespace object has where the code runs, a JavaScript identifier. */
  readonly name: string;
  /**
   * The namespace's functions, each an async method of the namespace object
   * where the code runs. A rejection is thrown inside the script as an
   * `Error` carrying the rejection's message.
   */
  readonly fns: Record<string, (...args: unknown[]) => Promise<unknown>>;
  /**
   * Trusted source the executor runs after every namespace exists and before
   * `code`, where `code` can read what it defines.
   */
  readonly prelude?: string;
};

/** What one `execute` call answers. */
export type ScriptExecuteResult = {
  /** What the code's function returned, absent when it failed. */
  readonly result: unknown;
  /** Why the code failed, written for the model that wrote it. */
  readonly error?: string | undefined;
  /** Console output the executor captured, if it captures any. */
  readonly logs?: readonly string[] | undefined;
};

/**
 * Runs one piece of code in an isolated interpreter. `code` is an async arrow
 * function as text, which the executor calls once; each provider becomes an
 * object named `name` whose methods call `fns` on the host. An executor
 * reports a failure in `error` rather than rejecting, though one that rejects
 * is read as a failure with the rejection's message. The executor owns the
 * run's time and memory limits, since this interface passes none.
 */
export type ScriptExecutor = {
  readonly execute: (
    code: string,
    providers: ScriptProvider[]
  ) => Promise<ScriptExecuteResult>;
};

/** The executor `run_script` runs each script on. */
export const ScriptExecutor = Context.Service<ScriptExecutor>(
  "@wfgraph/agent/ScriptExecutor"
);
