/**
 * The guest half of the script builder: JavaScript the executor runs before
 * the model's script, which builds the API the script calls out of the
 * provider namespace whose async methods reach the builder's host functions.
 *
 * It owns what the host cannot see. A step handle carries its id under a
 * symbol, and a reference object carries its marker under another, so the
 * prelude can turn either back into what the host reads when a call passes
 * one. A reference object converts to its marker string wherever the script
 * uses it as text, which is how a template literal mixing words and
 * references reaches the host as one string. `ref` writes the marker itself,
 * in the form `ReferenceMarkers` reads, so making a reference is a plain
 * synchronous call that reaches no host function.
 *
 * Every other builder function answers a promise the prelude tracks, so a
 * missing `await` fails inside the script rather than passing a promise on as
 * if it were the answer. The tracked value records whether `then`, `catch` or
 * `finally` was called on it, which `await` and `Promise.all` do, and the
 * prelude records when the call's promise settles. Reading any other property
 * from the tracked value, converting it to text or a number, or passing it to
 * a builder function throws an `Error` saying to write `await`. When the
 * script returns, `finish` serializes the returned value as JSON text, so
 * every executor answers the host the same string, and then checks the calls
 * made so far. It throws the same `Error` for a call that was never awaited,
 * and then one saying the script returned too early for a call that has not
 * settled, such as an `await` inside an async callback that `forEach`
 * started and nothing awaited. A host answers a call only after the script
 * has yielded to it, so a call still in flight when the script returns has
 * not settled when `finish` runs. `finish` then makes one round trip to the
 * host through `ROUND_TRIP_FUNCTION`, which lets every chain of microtasks
 * the script left running reach its next builder call, and throws at the
 * first call made since its checks, saying it was made after the script
 * returned. Once `finish` completes, a builder function throws in the script
 * and reaches no host function. A chain waiting on something other than a
 * microtask, such as a timer in a Dynamic Worker, can still call after
 * that; the call throws in the script, and the host refuses whatever reaches
 * it once the run has settled.
 *
 * The prelude captures each builder method of the namespace and removes it
 * where the namespace allows, so calling the namespace directly skips none
 * of this by mistake. These guards protect a model from its own mistakes and
 * are no security boundary: a Dynamic Worker's namespace is a Proxy in the
 * script's scope that cannot be closed. The boundary is `run_script`'s
 * wrappers on the host, which apply the caller's grants, read every
 * argument, hold the call limit and answer nothing once the run settles.
 */

import {
  type BuilderAnswer,
  BUILDER_FUNCTION_NAMES,
  BUILDER_FUNCTIONS,
} from "#src/script/builder-functions";
import { MAX_SCRIPT_JSON_DEPTH } from "#src/script/executor";

/**
 * The provider function `finish` calls to yield to the host once. It does
 * nothing on the host and counts against no limit.
 */
export const ROUND_TRIP_FUNCTION = "roundTrip";

/**
 * The prelude function each answer kind passes to `call` as its `shape`. A
 * `value` answer passes none, so the script receives the host's JSON as is.
 */
const ANSWER_SHAPES: Record<BuilderAnswer, string | undefined> = {
  step: "stepHandle",
  workflow: "workflowWithHandles",
  value: undefined,
  nothing: "nothing",
};

/**
 * The properties of the prelude's `api` object, one line per builder
 * function, such as
 * `add: (action, options) => call("add", [action, options], stepHandle),`.
 */
function builderApiFunctions(): string {
  return BUILDER_FUNCTION_NAMES.map((name) => {
    const { parameters, answer } = BUILDER_FUNCTIONS[name];
    const list = parameters.join(", ");
    const shape = ANSWER_SHAPES[answer];
    const shaping = shape === undefined ? "" : `, ${shape}`;
    return `    ${name}: (${list}) => call(${JSON.stringify(name)}, [${list}]${shaping}),`;
  }).join("\n");
}

/**
 * The prelude source for the builder on the provider namespace `provider`, in
 * the run whose markers carry `nonce`. It defines the builder's functions as
 * non-writable globals, and `finish` on the namespace. Its `encode` walks an
 * argument recursively, so it stops at the depth the host accepts, before the
 * walk runs out of the interpreter's stack.
 */
export function builderPrelude(input: {
  readonly provider: string;
  readonly nonce: string;
}): string {
  return `(function () {
  "use strict";
  const host = ${input.provider};
  // Each builder function's namespace method, captured below and removed
  // from the namespace where it allows that, so a script that calls the
  // namespace directly reaches nothing the prelude does not track.
  const raw = {};
  const NONCE = ${JSON.stringify(input.nonce)};
  const STEP = Symbol("step");
  const REFERENCE = Symbol("reference");
  const stringify = JSON.stringify;
  const then = Promise.prototype.then;
  // Every builder call in the order the script made it, and which call each
  // tracked value answers.
  const calls = [];
  const tracked = new WeakMap();
  // The call's own Error, made when the script made the call, so a missing
  // await is reported at the line that made the call.
  function unawaited(call) {
    const error = call.site;
    error.message = call.name + "() returns a promise, and the script used it without await. Write await before the call: await " + call.name + "(...).";
    return error;
  }
  function afterReturn(call) {
    const error = call.site;
    error.message = call.name + "() was called after the script returned. Await every async function the script starts before the script ends.";
    return error;
  }
  // Set once finish has completed; a builder call after it throws.
  let finished = false;
  function unfinished(call) {
    const error = call.site;
    error.message = call.name + "() was still running when the script returned. Await every builder call before the script ends, and use for...of in place of forEach with an async function.";
    return error;
  }
  function encode(value, depth) {
    if (value === null || typeof value !== "object") return value;
    const call = tracked.get(value);
    if (call !== undefined) throw unawaited(call);
    if (typeof value[REFERENCE] === "string") return value[REFERENCE];
    if (typeof value[STEP] === "string") return { step: value[STEP] };
    if (depth > ${MAX_SCRIPT_JSON_DEPTH}) {
      throw new Error("The arguments of this call nest more than ${MAX_SCRIPT_JSON_DEPTH} levels deep. Pass flatter values.");
    }
    if (Array.isArray(value)) return value.map((item) => encode(item, depth + 1));
    const plain = Object.create(null);
    for (const key of Object.keys(value)) plain[key] = encode(value[key], depth + 1);
    return plain;
  }
  function track(call, answer) {
    const observe = (method) => function (...handlers) {
      call.observed = true;
      return method.apply(answer, handlers);
    };
    const methods = {
      then: observe(answer.then),
      catch: observe(answer.catch),
      finally: observe(answer.finally),
    };
    const value = new Proxy(Object.freeze(Object.create(null)), {
      get(_target, key) {
        if (key === "then" || key === "catch" || key === "finally") return methods[key];
        if (key === Symbol.toPrimitive) {
          return () => {
            throw unawaited(call);
          };
        }
        if (typeof key === "string") throw unawaited(call);
        return undefined;
      },
    });
    tracked.set(value, call);
    return value;
  }
  function call(name, args, shape) {
    const site = new Error();
    if (finished) throw afterReturn({ name, site });
    const encoded = args.map((arg) => (arg === undefined ? null : encode(arg, 1)));
    const record = { name, observed: false, settled: false, site };
    calls.push(record);
    const answer = then.call(raw[name](...encoded), shape);
    // Registered before any handler the script adds, so the call is marked
    // settled before the script sees its answer. Handling the rejection here
    // also keeps one the script never awaits from being reported as
    // unhandled; finish reports it instead.
    const settle = () => {
      record.settled = true;
    };
    then.call(answer, settle, settle);
    return track(record, answer);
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
    return referenceReader("step", data.id, stringify(label));
  }
  function stepHandle(data) {
    const handle = Object.assign({}, data);
    Object.defineProperty(handle, STEP, { value: data.id });
    Object.defineProperty(handle, "ref", { value: stepReader(data) });
    return Object.freeze(handle);
  }
  const nothing = () => undefined;
  function workflowWithHandles(view) {
    view.steps = view.steps.map(stepHandle);
    return view;
  }
  const start = { kind: "start" };
  Object.defineProperty(start, STEP, { value: "$start" });
  Object.defineProperty(start, "ref", { value: referenceReader("start", "", "start") });
  const entity = { kind: "entity" };
  Object.defineProperty(entity, "ref", { value: referenceReader("entity", "", "entity") });
  const api = {
    start: Object.freeze(start),
    entity: Object.freeze(entity),
${builderApiFunctions()}
  };
  raw[${JSON.stringify(ROUND_TRIP_FUNCTION)}] = host[${JSON.stringify(ROUND_TRIP_FUNCTION)}];
  delete host[${JSON.stringify(ROUND_TRIP_FUNCTION)}];
  for (const name of Object.keys(api)) {
    if (name !== "start" && name !== "entity") {
      raw[name] = host[name];
      // A plain object deletes the method. Cloudflare's namespace is a Proxy
      // that answers any name, where this does nothing.
      delete host[name];
    }
    Object.defineProperty(globalThis, name, { value: api[name], writable: false, configurable: false });
  }
  // Called with what the script's function returned, once it returns. The
  // value is serialized first, so a toJSON that calls the builder is checked
  // with the rest.
  Object.defineProperty(host, "finish", {
    value: async (value) => {
      const text = value === undefined ? undefined : stringify(value);
      const missed = calls.find((each) => !each.observed);
      if (missed !== undefined) throw unawaited(missed);
      const running = calls.find((each) => !each.settled);
      if (running !== undefined) throw unfinished(running);
      const checked = calls.length;
      await raw[${JSON.stringify(ROUND_TRIP_FUNCTION)}]();
      const late = calls[checked];
      if (late !== undefined) throw afterReturn(late);
      finished = true;
      return text;
    },
  });
})();`;
}
