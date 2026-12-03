/**
 * Fixtures for tests that measure the usable canvas: the editor's canvas box
 * in the document, each element `usable-canvas.ts` reads answering a fixed
 * box, and a Jotai store on a Draft whose one step can hold the Inspector open.
 */

import { createStore } from "jotai";
import {
  loadWorkflowGraphAtom,
  selectOnlyNodeAtom,
} from "#src/lib/workflow-graph-store";
import { currentWorkflowIdAtom } from "#src/lib/workflow-save-store";
import { showWorkspaceRoute } from "#src/lib/workflow-workspace-navigation.test-support";
import { CANVAS_SLOTS } from "./usable-canvas";
import type { Rect } from "./workflow-viewport";

/** Where the canvas element's top left sits in the viewport in every fixture. */
export const CANVAS_ORIGIN = { left: 100, top: 50 } as const;

/** The viewport-pixel `DOMRect` of `box`, a box measured from the canvas's top left. */
export function canvasDomRect(box: Rect): DOMRect {
  return new DOMRect(
    CANVAS_ORIGIN.left + box.x,
    CANVAS_ORIGIN.top + box.y,
    box.width,
    box.height
  );
}

/** A new element carrying `slot` as its `data-slot` and answering `box`. */
function slotElement(input: {
  tag: string;
  slot: string;
  box: Rect;
}): HTMLElement {
  const element = document.createElement(input.tag);
  element.dataset.slot = input.slot;
  element.getBoundingClientRect = () => canvasDomRect(input.box);
  return element;
}

/**
 * Mounts the editor's canvas box, holding the canvas element `canvas` in size
 * at `CANVAS_ORIGIN` and each overlay given, every box measured from the
 * canvas's top left. `outlineHidden` hides the floating outline the way `[`
 * does, and `agentPanelHidden` hides the agent's panel the way tucking it
 * does. The review sheet floats in the document outside the canvas box, where
 * the editor draws it. Answers a function that removes all of it.
 */
export function mountCanvasBox(input: {
  canvas: { width: number; height: number };
  agentPanel?: Rect | undefined;
  agentPanelHidden?: boolean | undefined;
  controls?: Rect | undefined;
  outline?: Rect | undefined;
  outlineHidden?: boolean | undefined;
  minimap?: Rect | undefined;
  reviewSheet?: Rect | undefined;
}): () => void {
  const whole = { x: 0, y: 0, ...input.canvas };
  const box = slotElement({
    tag: "div",
    slot: CANVAS_SLOTS.canvasBox,
    box: whole,
  });
  box.append(
    slotElement({ tag: "div", slot: CANVAS_SLOTS.canvas, box: whole })
  );
  if (input.agentPanel) {
    const panel = slotElement({
      tag: "section",
      slot: CANVAS_SLOTS.agentPanel,
      box: input.agentPanel,
    });
    panel.hidden = input.agentPanelHidden ?? false;
    box.append(panel);
  }
  if (input.outline) {
    const outline = slotElement({
      tag: "section",
      slot: CANVAS_SLOTS.floatingOutline,
      box: input.outline,
    });
    outline.hidden = input.outlineHidden ?? false;
    box.append(outline);
  }
  if (input.controls) {
    box.append(
      slotElement({
        tag: "div",
        slot: CANVAS_SLOTS.controls,
        box: input.controls,
      })
    );
  }
  if (input.minimap) {
    const minimap = document.createElement("div");
    minimap.className = "react-flow__minimap";
    const minimapBox = input.minimap;
    minimap.getBoundingClientRect = () => canvasDomRect(minimapBox);
    box.append(minimap);
  }
  document.body.append(box);
  const sheet = input.reviewSheet
    ? slotElement({
        tag: "aside",
        slot: CANVAS_SLOTS.reviewSheet,
        box: input.reviewSheet,
      })
    : null;
  if (sheet) {
    document.body.append(sheet);
  }
  return () => {
    box.remove();
    sheet?.remove();
  };
}

/**
 * A store on a Draft with one step, `a`, selected so the Inspector card opens
 * when `inspectorOpen` is true.
 */
export function editorStore(input: { inspectorOpen: boolean }) {
  const store = createStore();
  store.set(currentWorkflowIdAtom, "wf_1");
  store.set(loadWorkflowGraphAtom, {
    nodes: [
      {
        id: "a",
        type: "action",
        position: { x: 0, y: 0 },
        data: { label: "a", type: "action" },
      },
    ],
    edges: [],
  });
  showWorkspaceRoute(store, {});
  if (input.inspectorOpen) {
    store.set(selectOnlyNodeAtom, "a");
  }
  return store;
}
