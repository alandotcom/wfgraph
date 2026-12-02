/**
 * The build agent's floating panel at `md` and wider: whether it is open over
 * the canvas or tucked into the status strip's Agent button. It is this
 * browser's preference, kept across workflows and reloads. A phone ignores it:
 * its conversation opens full screen from the prompt line under
 * `agentConversationOpenAtom`.
 */

import { atom } from "jotai";
import { atomWithStorage } from "jotai/utils";
import { readJsonObject } from "@wfgraph/shared/types/json";

/** What this browser remembers about the agent's panel. */
export type AgentPanelLayout = {
  /** Whether the panel is open over the canvas; false while it is tucked. */
  open: boolean;
};

/** The panel before this browser has stored anything: tucked. */
const INITIAL_LAYOUT: AgentPanelLayout = { open: false };

/** The `localStorage` key holding the panel's layout as JSON. */
const AGENT_PANEL_STORAGE_KEY = "wfgraph:agent-panel";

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

/**
 * A stored layout read back field by field. A field that is missing or of the
 * wrong type takes its initial value, so a layout stored by another version of
 * the editor never breaks this one.
 */
function storedLayout(value: string | null | undefined): AgentPanelLayout {
  if (value === null || value === undefined) {
    return INITIAL_LAYOUT;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    return INITIAL_LAYOUT;
  }
  const record = readJsonObject(parsed) ?? {};
  return {
    open: typeof record.open === "boolean" ? record.open : INITIAL_LAYOUT.open,
  };
}

/**
 * Where the layout is kept. Storage can be absent or refuse a write (a private
 * window, a full quota), so every access is wrapped: the layout then holds for
 * the life of the page and the editor renders as it would with nothing stored.
 * Another tab that changes the layout updates this one through the `storage`
 * event.
 */
const agentPanelStorage = {
  getItem: (key: string): AgentPanelLayout => {
    try {
      return storedLayout(browserStorage()?.getItem(key));
    } catch {
      return INITIAL_LAYOUT;
    }
  },
  setItem: (key: string, value: AgentPanelLayout): void => {
    try {
      browserStorage()?.setItem(key, JSON.stringify(value));
    } catch {
      // The layout stays in memory for this page.
    }
  },
  removeItem: (key: string): void => {
    try {
      browserStorage()?.removeItem(key);
    } catch {
      // Nothing was stored that could be read back.
    }
  },
  subscribe: (key: string, callback: (value: AgentPanelLayout) => void) => {
    if (typeof window === "undefined") {
      return undefined;
    }
    const onStorage = (event: StorageEvent) => {
      if (event.key === key) {
        callback(storedLayout(event.newValue));
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  },
};

/** The panel's stored layout, as one record under one storage key. */
const agentPanelLayoutAtom = atomWithStorage(
  AGENT_PANEL_STORAGE_KEY,
  INITIAL_LAYOUT,
  agentPanelStorage,
  { getOnInit: true }
);

/**
 * Whether the agent's panel is open over the canvas. Closed, it is tucked into
 * the status strip's Agent button and keeps its conversation, and a turn in
 * progress keeps going.
 */
export const agentPanelOpenAtom = atom(
  (get) => get(agentPanelLayoutAtom).open,
  (get, set, open: boolean) => {
    set(agentPanelLayoutAtom, { ...get(agentPanelLayoutAtom), open });
  }
);
