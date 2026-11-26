/**
 * The guest half of the script builder: JavaScript the sandbox evaluates
 * before the model's script, which builds the API the script calls out of the
 * raw host functions.
 *
 * It owns four things the host cannot. A step handle carries its id under a
 * symbol, and a reference object carries its marker under another, so the
 * prelude can turn either back into what the host reads when a call passes
 * one. A reference object converts to its marker string wherever the script
 * uses it as text, which is how a template literal mixing words and
 * references reaches the host as one string. `ref` writes the marker itself,
 * in the form `ReferenceMarkers` reads, so making a reference is a plain
 * synchronous call that reaches no host function. And the raw host functions,
 * which the sandbox installs under the builder's own names, are captured and
 * removed, then replaced by the builder's functions as non-writable globals.
 */

import { MAX_SCRIPT_JSON_DEPTH } from "#src/script/sandbox";

/**
 * The prelude source for a builder whose host functions carry `names`, in the
 * run whose markers carry `nonce`. Its `encode` walks an argument
 * recursively, so it stops at the depth the sandbox accepts, before the walk
 * runs out of the interpreter's stack.
 */
export function builderPrelude(input: {
  readonly names: readonly string[];
  readonly nonce: string;
}): string {
  return `(function () {
  "use strict";
  const host = {};
  for (const name of ${JSON.stringify(input.names)}) {
    host[name] = globalThis[name];
    delete globalThis[name];
  }
  const NONCE = ${JSON.stringify(input.nonce)};
  const STEP = Symbol("step");
  const REFERENCE = Symbol("reference");
  function encode(value, depth) {
    if (value === null || typeof value !== "object") return value;
    if (typeof value[REFERENCE] === "string") return value[REFERENCE];
    if (typeof value[STEP] === "string") return { step: value[STEP] };
    if (depth > ${MAX_SCRIPT_JSON_DEPTH}) {
      throw new Error("The arguments of this call nest more than ${MAX_SCRIPT_JSON_DEPTH} levels deep. Pass flatter values.");
    }
    if (Array.isArray(value)) return value.map((item) => encode(item, depth + 1));
    const plain = {};
    for (const key of Object.keys(value)) plain[key] = encode(value[key], depth + 1);
    return plain;
  }
  function call(name, args) {
    return host[name](...args.map((arg) => (arg === undefined ? null : encode(arg, 1))));
  }
  function reference(marker, describes) {
    const value = { reference: describes };
    Object.defineProperty(value, REFERENCE, { value: marker });
    Object.defineProperty(value, "toString", { value: () => marker });
    Object.defineProperty(value, Symbol.toPrimitive, { value: () => marker });
    return Object.freeze(value);
  }
  function fieldPath(path) {
    const text = typeof path === "string" ? path : typeof path === "number" || typeof path === "boolean" ? String(path) : "";
    if (text.trim() === "") throw new Error('ref needs a field path, such as ref("email").');
    return text;
  }
  function referenceReader(kind, id, name) {
    return (path) => {
      const text = fieldPath(path);
      const marker = "⟦wfref:" + NONCE + ":" + kind + ":" + encodeURIComponent(id) + ":" + encodeURIComponent(text) + "⟧";
      return reference(marker, name + "." + text);
    };
  }
  function stepReader(data) {
    if (data.kind === "lifecycle") return referenceReader("start", "", "start");
    if (data.kind === "group") {
      return () => {
        throw new Error("A Group has no output to read.");
      };
    }
    const label = typeof data.label === "string" && data.label !== "" ? data.label : (data.action ?? "Action");
    return referenceReader("step", data.id, JSON.stringify(label));
  }
  function stepHandle(data) {
    const handle = Object.assign({}, data);
    Object.defineProperty(handle, STEP, { value: data.id });
    Object.defineProperty(handle, "ref", { value: stepReader(data) });
    return Object.freeze(handle);
  }
  const start = { kind: "start" };
  Object.defineProperty(start, STEP, { value: "$start" });
  Object.defineProperty(start, "ref", { value: referenceReader("start", "", "start") });
  const entity = { kind: "entity" };
  Object.defineProperty(entity, "ref", { value: referenceReader("entity", "", "entity") });
  const api = {
    start: Object.freeze(start),
    entity: Object.freeze(entity),
    workflow() {
      const view = call("workflow", []);
      view.steps = view.steps.map(stepHandle);
      return view;
    },
    step: (which) => stepHandle(call("step", [which])),
    readable: (which) => call("readable", [which]),
    actions: (query) => call("actions", [query]),
    action: (id) => call("action", [id]),
    events: (query) => call("events", [query]),
    event: (name) => call("event", [name]),
    integrations: () => call("integrations", []),
    validate: () => call("validate", []),
    setStart: (rules) => call("setStart", [rules]),
    add: (action, options) => stepHandle(call("add", [action, options])),
    insert: (action, options) => stepHandle(call("insert", [action, options])),
    update(which, changes) {
      call("update", [which, changes]);
    },
    remove(which) {
      call("remove", [which]);
    },
    connect(from, to, outlet) {
      call("connect", [from, to, outlet]);
    },
    disconnect(from, to, outlet) {
      call("disconnect", [from, to, outlet]);
    },
    revertTurn() {
      call("revertTurn", []);
    },
  };
  for (const name of Object.keys(api)) {
    Object.defineProperty(globalThis, name, { value: api[name], writable: false, configurable: false });
  }
})();`;
}
