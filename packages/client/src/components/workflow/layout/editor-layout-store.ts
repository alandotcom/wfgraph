/**
 * What the editor below the toolbar shows besides the canvas: whether the
 * outline is hidden, on a phone whether the map replaces the outline, and the
 * width of the agent's column. Only that width is kept across reloads. Whether
 * the Inspector card is open derives from its subject, in
 * `canvas-reveal-state.ts`.
 */

import { atom, type Getter } from "jotai";
import { atomWithStorage } from "jotai/utils";
import { currentWorkflowIdAtom } from "#src/lib/workflow-save-store";
import { workflowWorkspaceViewAtom } from "#src/lib/workflow-ui-store";

/**
 * Whether a phone shows the canvas, which the toolbar's Map control chooses,
 * in place of the outline.
 */
export const phoneShowsMapAtom = atom(false);

/** The open workflow and its view, such as `workflow_1|draft`. */
function outlineScope(get: Getter): string {
  return `${get(currentWorkflowIdAtom) ?? ""}|${get(workflowWorkspaceViewAtom)}`;
}

/** The `outlineScope` the outline was hidden in, or null while it shows. */
const outlineHiddenScopeAtom = atom<string | null>(null);

/**
 * Whether the person hid the outline with `[` or its
 * palette command. It holds only in the workflow and view it was hidden in:
 * another workflow, or Runs after hiding it in Draft, shows the outline, and
 * coming back to that workflow's Draft finds it hidden as it was left.
 * "Find a step" shows it again. The run list ignores it, because the list is
 * the only way to open a run. Leaving the editor shows it again.
 */
export const outlineHiddenAtom = atom(
  (get) => get(outlineHiddenScopeAtom) === outlineScope(get),
  (get, set, hidden: boolean) => {
    set(outlineHiddenScopeAtom, hidden ? outlineScope(get) : null);
  }
);

/**
 * Whether Cmd+F or "Find a step" has asked for the outline's filter field and
 * the outline has not answered yet. The outline shows the field, puts the
 * cursor in it, and clears the request.
 */
export const outlineFilterFocusRequestAtom = atom(false);

/**
 * The agent's column at the left of the canvas, in CSS pixels: the narrowest
 * and widest the person can make it, and its width before they resize it.
 */
export const AGENT_COLUMN_WIDTH_PX = { min: 288, max: 560, initial: 360 };

/** `width` held between the column's narrowest and widest, in whole pixels. */
export function clampAgentColumnWidth(width: number): number {
  return Math.round(
    Math.min(
      AGENT_COLUMN_WIDTH_PX.max,
      Math.max(AGENT_COLUMN_WIDTH_PX.min, width)
    )
  );
}

/** The `localStorage` key holding the agent's column width. */
const AGENT_COLUMN_WIDTH_STORAGE_KEY = "wfgraph:agent-column-width";

/**
 * This browser's `localStorage`, or undefined where reading it throws, as a
 * policy that blocks site data makes it do.
 */
function browserStorage(): Storage | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}

/** A stored width held to the column's bounds; anything not a number is unknown. */
function storedWidth(value: string | null | undefined): number | undefined {
  const width = Number(value ?? Number.NaN);
  return value === null || value === undefined || !Number.isFinite(width)
    ? undefined
    : clampAgentColumnWidth(width);
}

/**
 * Where the column width is kept. Storage can be absent or refuse a write (a
 * private window, a full quota), so every access is wrapped: the width then
 * holds for the life of the page and the editor renders as it would with
 * nothing stored. Another tab that resizes the column updates this one through
 * the `storage` event.
 */
const agentColumnWidthStorage = {
  getItem: (key: string, initialValue: number): number => {
    try {
      return storedWidth(browserStorage()?.getItem(key)) ?? initialValue;
    } catch {
      return initialValue;
    }
  },
  setItem: (key: string, value: number): void => {
    try {
      browserStorage()?.setItem(key, String(value));
    } catch {
      // The width stays in memory for this page.
    }
  },
  removeItem: (key: string): void => {
    try {
      browserStorage()?.removeItem(key);
    } catch {
      // Nothing was stored that could be read back.
    }
  },
  subscribe: (
    key: string,
    callback: (value: number) => void,
    initialValue: number
  ) => {
    if (typeof window === "undefined") {
      return undefined;
    }
    const onStorage = (event: StorageEvent) => {
      if (event.key === key) {
        callback(storedWidth(event.newValue) ?? initialValue);
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  },
};

/**
 * The width the person gave the agent's column by dragging or with the arrow
 * keys on its edge. It is this browser's preference: it holds across workflows
 * and survives a reload.
 */
export const agentColumnWidthAtom = atomWithStorage(
  AGENT_COLUMN_WIDTH_STORAGE_KEY,
  AGENT_COLUMN_WIDTH_PX.initial,
  agentColumnWidthStorage,
  { getOnInit: true }
);
