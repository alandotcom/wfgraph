/**
 * This browser's `localStorage`, for state the editor keeps across reloads.
 * Reading it throws where a policy blocks site data, so callers wrap each
 * access as well and keep their state in memory when storage refuses.
 */

/** This browser's `localStorage`, or undefined where reading it throws. */
export function browserStorage(): Storage | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}
