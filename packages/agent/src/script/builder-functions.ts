/**
 * The contract of each script builder function, in one table: what it touches
 * (the catalog alone, the workflow it reads, or the workflow it changes), its
 * parameters in order, and what its answer becomes in the script. A caller's
 * grants are checked against the access, the prelude is generated from the
 * parameters and answer, and the prompt test holds the declaration to both.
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

/**
 * What the prelude makes of a builder function's answer before the script
 * sees it. `step` makes a step handle of it, `workflow` makes a step handle
 * of each of its `steps`, `value` passes the JSON through, and `nothing`
 * resolves to `undefined`.
 */
export type BuilderAnswer = "step" | "workflow" | "value" | "nothing";

type BuilderFunction = {
  /**
   * `catalog` reads the host's catalog and never the workflow, the
   * counterpart of `CATALOG_TOOL_NAMES`; `read` reads the workflow and
   * changes nothing; `write` changes the workflow, the counterpart of
   * `WRITE_TOOL_NAMES`.
   */
  readonly access: "catalog" | "read" | "write";
  /**
   * The script's arguments in order, by the names the prompt declares them
   * with. The prelude writes each name into its JavaScript source as an arrow
   * function's parameter, so a name must be a valid identifier that shadows
   * none of the prelude's own names, such as `call` or `raw`.
   */
  readonly parameters: readonly string[];
  readonly answer: BuilderAnswer;
};

/**
 * Every function `makeBuilderHost` answers, by the name the script calls it.
 * `integrations` is a catalog function because it reads the operator's
 * Connections, which belong to no workflow. `action` and `event` answer an
 * integration's Connection ids only when `integrations` is not refused, so
 * they reveal nothing `integrations` would not.
 */
export const BUILDER_FUNCTIONS = {
  workflow: { access: "read", parameters: [], answer: "workflow" },
  step: { access: "read", parameters: ["which"], answer: "step" },
  readable: { access: "read", parameters: ["step"], answer: "value" },
  actions: { access: "catalog", parameters: ["query"], answer: "value" },
  action: { access: "catalog", parameters: ["id"], answer: "value" },
  events: { access: "catalog", parameters: ["query"], answer: "value" },
  event: { access: "catalog", parameters: ["name"], answer: "value" },
  integrations: { access: "catalog", parameters: [], answer: "value" },
  validate: { access: "read", parameters: [], answer: "value" },
  setStart: { access: "write", parameters: ["rules"], answer: "value" },
  add: { access: "write", parameters: ["action", "options"], answer: "step" },
  insert: {
    access: "write",
    parameters: ["action", "options"],
    answer: "step",
  },
  update: {
    access: "write",
    parameters: ["step", "changes"],
    answer: "nothing",
  },
  remove: { access: "write", parameters: ["step"], answer: "nothing" },
  connect: {
    access: "write",
    parameters: ["from", "to", "outlet"],
    answer: "nothing",
  },
  disconnect: {
    access: "write",
    parameters: ["from", "to", "outlet"],
    answer: "nothing",
  },
  revertTurn: { access: "write", parameters: [], answer: "nothing" },
} as const satisfies Record<string, BuilderFunction>;

export type BuilderFunctionName = keyof typeof BUILDER_FUNCTIONS;

const isBuilderFunctionName = (name: string): name is BuilderFunctionName =>
  Object.hasOwn(BUILDER_FUNCTIONS, name);

/** The keys of `BUILDER_FUNCTIONS`, in the order the table lists them. */
export const BUILDER_FUNCTION_NAMES: readonly BuilderFunctionName[] =
  Object.keys(BUILDER_FUNCTIONS).filter(isBuilderFunctionName);

const namesWithAccess = (
  access: BuilderFunction["access"]
): ReadonlySet<BuilderFunctionName> =>
  new Set(
    BUILDER_FUNCTION_NAMES.filter(
      (name) => BUILDER_FUNCTIONS[name].access === access
    )
  );

export const CATALOG_BUILDER_FUNCTIONS = namesWithAccess("catalog");
export const READ_BUILDER_FUNCTIONS = namesWithAccess("read");
export const WRITE_BUILDER_FUNCTIONS = namesWithAccess("write");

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
