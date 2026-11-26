/**
 * The script builder's host functions by name, each classified by what it
 * touches: the catalog alone, the workflow it reads, or the workflow it
 * changes. A caller's grants are checked against this classification, so a
 * new host function takes a name here and a place in exactly one set, which
 * the builder test holds every function to.
 */

import type { JsonValue } from "@wfgraph/shared/types/json";

/** What a host function answers: a JSON value, or a sentence the script throws. */
export type ScriptHostAnswer =
  | { readonly ok: true; readonly value: JsonValue }
  | { readonly ok: false; readonly message: string };

/**
 * One builder operation on the host. It runs synchronously, on arguments
 * `run_script` has already read as JSON, and answers a refusal as a value.
 */
export type ScriptHostFunction = (
  values: readonly JsonValue[]
) => ScriptHostAnswer;

/** Every function `makeBuilderHost` answers, by the name the prelude calls it. */
export const BUILDER_FUNCTION_NAMES = [
  "workflow",
  "step",
  "readable",
  "actions",
  "action",
  "events",
  "event",
  "integrations",
  "validate",
  "setStart",
  "add",
  "insert",
  "update",
  "remove",
  "connect",
  "disconnect",
  "revertTurn",
] as const;

export type BuilderFunctionName = (typeof BUILDER_FUNCTION_NAMES)[number];

/**
 * The functions that read the host's catalog and never the workflow, the
 * counterpart of `CATALOG_TOOL_NAMES`. `integrations` is among them because
 * it reads the operator's Connections, which belong to no workflow. `action`
 * and `event` answer an integration's Connection ids only when `integrations`
 * is not refused, so they reveal nothing `integrations` would not.
 */
export const CATALOG_BUILDER_FUNCTIONS: ReadonlySet<BuilderFunctionName> =
  new Set(["actions", "action", "events", "event", "integrations"]);

/** The functions that read the workflow and change nothing. */
export const READ_BUILDER_FUNCTIONS: ReadonlySet<BuilderFunctionName> = new Set(
  ["workflow", "step", "readable", "validate"]
);

/** The functions that change the workflow, the counterpart of `WRITE_TOOL_NAMES`. */
export const WRITE_BUILDER_FUNCTIONS: ReadonlySet<BuilderFunctionName> =
  new Set([
    "setStart",
    "add",
    "insert",
    "update",
    "remove",
    "connect",
    "disconnect",
    "revertTurn",
  ]);

/**
 * The host functions a caller may not use, and the sentence a refused one
 * answers. A refused function changes nothing and throws that sentence inside
 * the script.
 */
export type BuilderRefusals = {
  readonly functions: ReadonlySet<BuilderFunctionName>;
  readonly reason: string;
};

/**
 * The refusals of a caller that may call every builder function. A call site
 * names this value to say that nothing is refused, because no layer that
 * takes refusals has a default.
 */
export const ALL_BUILDER_FUNCTIONS_ALLOWED: BuilderRefusals = {
  functions: new Set(),
  reason: "",
};
