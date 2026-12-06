/**
 * The build agent's floating panel at `md` and wider, as this browser keeps it
 * across workflows and reloads: whether it is open or tucked into the status
 * strip's Agent button, its size, and its bottom corner. A phone keeps its own
 * open state, and `agentOpenAtom` reads whichever one the viewport uses.
 */

import { atom } from "jotai";
import { atomWithStorage } from "jotai/utils";
import { readJsonObject } from "@wfgraph/shared/types/json";
import { browserStorage } from "#src/lib/browser-storage";

/**
 * The panel's size in CSS pixels: as it first opens, and the least it draws.
 * The most it draws depends on the canvas, so the panel applies it as it draws.
 */
export const AGENT_PANEL_SIZE_PX = {
  initial: { width: 400, height: 560 },
  min: { width: 320, height: 320 },
} as const;

/** A size in CSS pixels. */
export type AgentPanelSize = { width: number; height: number };

/** What this browser remembers about the agent's panel. */
type AgentPanelLayout = {
  /** Whether the panel is open over the canvas; false while it is tucked. */
  open: boolean;
  /** The size the person chose, held to the panel's minimum. */
  size: AgentPanelSize;
  /** The bottom corner of the canvas the panel sits in. */
  corner: AgentPanelCorner;
};

/** A bottom corner of the canvas: the bottom-right or the bottom-left. */
export type AgentPanelCorner = "right" | "left";

/** The panel before this browser has stored anything: tucked, at its starting size. */
const INITIAL_LAYOUT: AgentPanelLayout = {
  open: false,
  size: AGENT_PANEL_SIZE_PX.initial,
  corner: "right",
};

/**
 * A stored length held to `min` in whole pixels, or `fallback` where it is
 * not a finite number.
 */
function storedLength(value: unknown, min: number, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.round(Math.max(min, value))
    : fallback;
}

/** The `localStorage` key holding the panel's layout as JSON. */
const AGENT_PANEL_STORAGE_KEY = "wfgraph:agent-panel";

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
  const { min } = AGENT_PANEL_SIZE_PX;
  return {
    open: typeof record.open === "boolean" ? record.open : INITIAL_LAYOUT.open,
    size: {
      width: storedLength(record.width, min.width, INITIAL_LAYOUT.size.width),
      height: storedLength(
        record.height,
        min.height,
        INITIAL_LAYOUT.size.height
      ),
    },
    corner:
      record.corner === "left" || record.corner === "right"
        ? record.corner
        : INITIAL_LAYOUT.corner,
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
      browserStorage()?.setItem(
        key,
        JSON.stringify({
          open: value.open,
          width: value.size.width,
          height: value.size.height,
          corner: value.corner,
        })
      );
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
      if (
        event.storageArea === browserStorage() &&
        (event.key === key || event.key === null)
      ) {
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
 * progress keeps going. The editor reads and writes it through `agentOpenAtom`.
 */
export const agentPanelOpenAtom = atom(
  (get) => get(agentPanelLayoutAtom).open,
  (get, set, open: boolean) => {
    set(agentPanelLayoutAtom, { ...get(agentPanelLayoutAtom), open });
  }
);

/**
 * The size the person gave the panel by dragging its edges or with the arrow
 * keys on them, held to its minimum. The panel draws it within the room the
 * canvas leaves.
 */
export const agentPanelSizeAtom = atom(
  (get) => get(agentPanelLayoutAtom).size,
  (get, set, size: AgentPanelSize) => {
    const { min } = AGENT_PANEL_SIZE_PX;
    set(agentPanelLayoutAtom, {
      ...get(agentPanelLayoutAtom),
      size: {
        width: storedLength(size.width, min.width, INITIAL_LAYOUT.size.width),
        height: storedLength(
          size.height,
          min.height,
          INITIAL_LAYOUT.size.height
        ),
      },
    });
  }
);

/**
 * The bottom corner the person moved the panel to by dragging its header. It
 * starts in the bottom-right corner.
 */
export const agentPanelCornerAtom = atom(
  (get) => get(agentPanelLayoutAtom).corner,
  (get, set, corner: AgentPanelCorner) => {
    set(agentPanelLayoutAtom, { ...get(agentPanelLayoutAtom), corner });
  }
);
