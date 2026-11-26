/**
 * Bounded reads of the values that cross the executor boundary: JSON text an
 * executor answers, and the arguments a builder call arrives with. Both read
 * values a model's script chose, so neither recurses or serializes without a
 * bound: a value nested deep enough to overflow a recursive walk, or long
 * enough to cost real memory as text, is refused part way through.
 */

import { type JsonValue, readJsonValue } from "@wfgraph/shared/types/json";
import {
  MAX_HOST_ARGUMENT_CHARS,
  MAX_SCRIPT_JSON_DEPTH,
} from "#src/script/executor";

/**
 * Whether JSON text nests arrays and objects more than `limit` levels deep.
 * It reads the text rather than a parsed value, so a value deep enough to
 * overflow a recursive walk is refused before anything parses or walks it.
 */
export function nestsDeeperThan(text: string, limit: number): boolean {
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

/** The arguments of one builder call, or the sentence the call is refused with. */
type HostArguments =
  | { readonly ok: true; readonly values: readonly JsonValue[] }
  | { readonly ok: false; readonly message: string };

const TOO_DEEP = `The arguments of this call nest more than ${MAX_SCRIPT_JSON_DEPTH} levels deep. Pass flatter values.`;
const TOO_LONG = `The arguments of this call are longer than ${MAX_HOST_ARGUMENT_CHARS} characters as JSON. Pass less in one call.`;
const NOT_JSON =
  "The arguments of this call hold a value JSON cannot carry. Pass text, numbers, true or false, null, arrays and plain objects.";

/** Whether a value is an array or an object whose prototype is Object's or none. */
function isPlainContainer(value: object): boolean {
  if (Array.isArray(value)) {
    return true;
  }
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/**
 * The arguments a builder call arrived with, checked in one iterative walk
 * that stops at the first problem: every value is a JSON value, none nests
 * more than `MAX_SCRIPT_JSON_DEPTH` levels, and together they are at most
 * `MAX_HOST_ARGUMENT_CHARS` characters as the JSON text an array of them
 * would be. An executor passes arguments it has already decoded from JSON,
 * so a valid call is answered with the same values.
 */
export function readHostArguments(values: readonly unknown[]): HostArguments {
  // The arguments array is the outer level, so each argument starts at 1.
  const pending: { readonly value: unknown; readonly depth: number }[] =
    values.map((value) => ({ value, depth: 1 }));
  // Two characters for the array's brackets and one for each comma.
  let chars = 2 + Math.max(values.length - 1, 0);
  while (pending.length > 0) {
    const next = pending.pop();
    if (next === undefined) {
      break;
    }
    const { value, depth } = next;
    if (value === null) {
      chars += 4;
    } else if (typeof value === "boolean") {
      chars += value ? 4 : 5;
    } else if (typeof value === "number") {
      if (!Number.isFinite(value)) {
        return { ok: false, message: NOT_JSON };
      }
      chars += String(value).length;
    } else if (typeof value === "string") {
      // The text's own length first, so an enormous string is refused
      // before it is escaped.
      chars +=
        value.length + 2 > MAX_HOST_ARGUMENT_CHARS
          ? value.length + 2
          : JSON.stringify(value).length;
    } else if (typeof value === "object") {
      if (depth > MAX_SCRIPT_JSON_DEPTH) {
        return { ok: false, message: TOO_DEEP };
      }
      if (!isPlainContainer(value)) {
        return { ok: false, message: NOT_JSON };
      }
      const items: readonly unknown[] = Array.isArray(value)
        ? value
        : Object.values(value);
      chars += 2 + Math.max(items.length - 1, 0);
      if (!Array.isArray(value)) {
        for (const key of Object.keys(value)) {
          // The key as JSON text and its colon, the text's own length first.
          chars +=
            key.length + 3 > MAX_HOST_ARGUMENT_CHARS
              ? key.length + 3
              : JSON.stringify(key).length + 1;
          if (chars > MAX_HOST_ARGUMENT_CHARS) {
            return { ok: false, message: TOO_LONG };
          }
        }
      }
      for (const item of items) {
        pending.push({ value: item, depth: depth + 1 });
      }
    } else {
      return { ok: false, message: NOT_JSON };
    }
    if (chars > MAX_HOST_ARGUMENT_CHARS) {
      return { ok: false, message: TOO_LONG };
    }
  }
  // The walk above bounds the depth, so this recursive read cannot overflow,
  // and it answers each value unchanged.
  return { ok: true, values: values.map((value) => readJsonValue(value)) };
}
