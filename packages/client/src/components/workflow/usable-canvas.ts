/**
 * The usable canvas: the part of the workflow canvas a camera placement may put
 * cards in. It is the canvas less the overlays floating over it and less the
 * width the Inspector card or the review sheet covers at its right edge. Every
 * rectangle is in CSS pixels measured from the canvas's top left.
 */

import { maxBy } from "es-toolkit/array";
import type { useStore } from "jotai";
import { isMobileViewport } from "#src/hooks/use-mobile";
import { inspectorCoveredWidthAtom } from "./canvas-reveal/canvas-reveal-state";
import {
  type Rect,
  WORKFLOW_CANVAS_MIN_ZOOM,
  WORKFLOW_FIT_VIEW_MAX_ZOOM,
  WORKFLOW_FIT_VIEW_PADDING,
} from "./workflow-viewport";

/**
 * Each `data-slot` value this module reads. The components that draw those
 * elements set `data-slot` from this record, and tests mark their fixtures
 * from it, so each slot name is written once, in this record.
 */
export const CANVAS_SLOTS = {
  /** The element React Flow fills, which every rectangle is measured from. */
  canvas: "workflow-canvas",
  /** The editor's box holding the canvas and everything floating over it. */
  canvasBox: "canvas-box",
  /** The review sheet, which covers the canvas from the editor's right edge. */
  reviewSheet: "review-sheet",
  /** The outline floating at the canvas's top left where the editor has no agent. */
  floatingOutline: "floating-outline",
  /** The zoom controls. */
  controls: "workflow-canvas-controls",
  /** The agent's column at the canvas's left edge. */
  agentColumn: "agent-column",
} as const;

/** The CSS selector of the element carrying `slot` as its `data-slot`. */
function slotSelector(slot: keyof typeof CANVAS_SLOTS): string {
  return `[data-slot="${CANVAS_SLOTS[slot]}"]`;
}

/**
 * Every element over the canvas that a placed card must not sit under, in the
 * order the usable rectangle is trimmed by them: the agent's column at the
 * canvas's left edge, or the outline floating at its top left where the editor
 * has no agent, then the zoom controls and the minimap.
 */
const CANVAS_OVERLAYS = {
  agentColumn: slotSelector("agentColumn"),
  floatingOutline: slotSelector("floatingOutline"),
  controls: slotSelector("controls"),
  minimap: ".react-flow__minimap",
} as const;

/** The smallest rectangle worth placing a card in. */
export const MIN_USABLE_SIZE = { width: 240, height: 160 } as const;

/** The smallest rectangle above a mobile summary sheet worth placing a step in. */
const MOBILE_MIN_USABLE_SIZE = { width: 200, height: 120 } as const;

type Size = { width: number; height: number };

type JotaiStore = ReturnType<typeof useStore>;

/** A box in viewport pixels, as `getBoundingClientRect` answers. */
export type ScreenBox = {
  left: number;
  right: number;
  top: number;
  bottom: number;
};

function area(rect: Rect): number {
  return rect.width * rect.height;
}

function intersects(left: Rect, right: Rect): boolean {
  return (
    left.x < right.x + right.width &&
    right.x < left.x + left.width &&
    left.y < right.y + right.height &&
    right.y < left.y + left.height
  );
}

function fits(rect: Rect, minSize: Size): boolean {
  return rect.width >= minSize.width && rect.height >= minSize.height;
}

/** The four rectangles left after trimming `rect` past one side of `obstacle`. */
function trims(rect: Rect, obstacle: Rect): Rect[] {
  const right = rect.x + rect.width;
  const bottom = rect.y + rect.height;
  const obstacleRight = obstacle.x + obstacle.width;
  const obstacleBottom = obstacle.y + obstacle.height;
  return [
    { ...rect, x: obstacleRight, width: right - obstacleRight },
    { ...rect, width: obstacle.x - rect.x },
    { ...rect, y: obstacleBottom, height: bottom - obstacleBottom },
    { ...rect, height: obstacle.y - rect.y },
  ];
}

/**
 * The canvas less `rightOccupiedWidth`, the width covered at its right edge,
 * less each obstacle that overlaps it. An obstacle trims the side that keeps
 * the most area, and is ignored when every trim would leave less than
 * `minSize`. Null when the covered right edge leaves less than `minSize`.
 */
function usableCanvasRect(input: {
  canvas: Size;
  rightOccupiedWidth: number;
  obstacles: readonly Rect[];
  minSize: Size;
}): Rect | null {
  const { minSize } = input;
  let usable: Rect = {
    x: 0,
    y: 0,
    width: input.canvas.width - input.rightOccupiedWidth,
    height: input.canvas.height,
  };
  if (!fits(usable, minSize)) {
    return null;
  }
  for (const obstacle of input.obstacles) {
    if (!intersects(usable, obstacle)) {
      continue;
    }
    const best = maxBy(
      trims(usable, obstacle).filter((trimmed) => fits(trimmed, minSize)),
      area
    );
    if (best) {
      usable = best;
    }
  }
  return usable;
}

/** The workflow canvas element, or null while none is mounted. */
function canvasElement(): HTMLElement | null {
  return document.querySelector<HTMLElement>(slotSelector("canvas"));
}

/**
 * The box holding the canvas and everything floating over it: the canvas box
 * the editor layout draws, or the canvas's parent where none encloses it.
 */
function overlayArea(canvas: HTMLElement): Element {
  return (
    canvas.closest(slotSelector("canvasBox")) ?? canvas.parentElement ?? canvas
  );
}

/**
 * The shown elements inside `canvasArea` that `selectors` match. A hidden
 * element, such as the outline `[` hid, measures no box.
 */
function shownOverlays(
  canvasArea: Element,
  selectors: readonly string[]
): Element[] {
  return selectors.flatMap((selector) =>
    [...canvasArea.querySelectorAll(selector)].filter(
      (element) => element.closest("[hidden]") === null
    )
  );
}

/** Where each overlay sits, relative to the canvas element's top left. */
function measureObstacles(canvas: HTMLElement): Rect[] {
  const origin = canvas.getBoundingClientRect();
  return shownOverlays(overlayArea(canvas), Object.values(CANVAS_OVERLAYS)).map(
    (element) => {
      const rect = element.getBoundingClientRect();
      return {
        x: rect.left - origin.left,
        y: rect.top - origin.top,
        width: rect.width,
        height: rect.height,
      };
    }
  );
}

/**
 * Where the agent's column and the zoom controls, which sit past its right
 * edge, cover the canvas box, in viewport pixels.
 */
export function measureAgentColumnCovers(canvasArea: Element): ScreenBox[] {
  return shownOverlays(canvasArea, [
    CANVAS_OVERLAYS.agentColumn,
    CANVAS_OVERLAYS.controls,
  ]).map((element) => element.getBoundingClientRect());
}

/** Screen pixels a fit keeps between the graph and the agent's column. */
const AGENT_COLUMN_FIT_GAP_PX = 24;

/**
 * The screen pixels the agent's column and the zoom controls past its right
 * edge cover at the left of the canvas box, measured, or 0 where the editor
 * has no agent column.
 */
export function agentColumnCoveredWidth(): number {
  const column = document.querySelector<HTMLElement>(
    CANVAS_OVERLAYS.agentColumn
  );
  const box = column?.closest(slotSelector("canvasBox"));
  if (!column || !box || column.getClientRects().length === 0) {
    return 0;
  }
  const right = Math.max(
    ...measureAgentColumnCovers(box).map((cover) => cover.right)
  );
  return Math.max(0, right - box.getBoundingClientRect().left);
}

/**
 * The limits Fit view uses, so the control cannot strand a large workflow.
 * Where the agent's column covers the left of the canvas, the fit keeps the
 * graph to the right of the column and of the zoom controls past it.
 */
export function workflowFitViewOptions(duration: number): {
  padding:
    | number
    | { top: number; left: `${number}px`; right: number; bottom: number };
  minZoom: number;
  maxZoom: number;
  duration: number;
} {
  const covered = agentColumnCoveredWidth();
  return {
    padding:
      covered > 0
        ? {
            top: WORKFLOW_FIT_VIEW_PADDING,
            left: `${Math.round(covered + AGENT_COLUMN_FIT_GAP_PX)}px`,
            right: WORKFLOW_FIT_VIEW_PADDING,
            bottom: WORKFLOW_FIT_VIEW_PADDING,
          }
        : WORKFLOW_FIT_VIEW_PADDING,
    minZoom: WORKFLOW_CANVAS_MIN_ZOOM,
    maxZoom: WORKFLOW_FIT_VIEW_MAX_ZOOM,
    duration,
  };
}

/**
 * The pixels the review sheet covers at the right of the canvas element. The
 * sheet overlays the canvas from the editor's right edge.
 */
function reviewSheetOverlap(canvas: HTMLElement): number {
  const sheet = document.querySelector(slotSelector("reviewSheet"));
  return sheet === null
    ? 0
    : Math.max(
        0,
        canvas.getBoundingClientRect().right -
          sheet.getBoundingClientRect().left
      );
}

/**
 * The usable canvas of the desktop and phone placements, measured from the DOM
 * when a placement runs. `canvas` is React Flow's canvas size. `store` holds
 * the Inspector card's covered width, which is read from state because the
 * card may still be sliding in, and which counts as 0 on a phone, where no
 * card shows. The review sheet is measured where it overlaps the canvas, and
 * the wider of the two is taken off the right edge. The answer is the whole
 * canvas when the overlays leave less than `MIN_USABLE_SIZE`.
 */
export function measureUsableCanvas(input: {
  store: JotaiStore;
  canvas: Size;
}): Rect {
  const element = canvasElement();
  const inspectorWidth = isMobileViewport()
    ? 0
    : input.store.get(inspectorCoveredWidthAtom);
  return (
    usableCanvasRect({
      canvas: input.canvas,
      rightOccupiedWidth: Math.max(
        inspectorWidth,
        element ? reviewSheetOverlap(element) : 0
      ),
      obstacles: element ? measureObstacles(element) : [],
      minSize: MIN_USABLE_SIZE,
    }) ?? { x: 0, y: 0, ...input.canvas }
  );
}

/**
 * The part of a phone's canvas above `sheet`, a summary sheet floating over
 * its bottom, less the overlays as `measureUsableCanvas` trims them.
 * `canvas` is React Flow's canvas size. Null when no canvas element is
 * mounted or the sheet leaves less than `MOBILE_MIN_USABLE_SIZE`, which means
 * the camera stays where it is.
 */
export function measureUsableAboveSheet(input: {
  canvas: Size;
  sheet: Element;
}): Rect | null {
  const element = canvasElement();
  if (!element) {
    return null;
  }
  const sheetTop =
    input.sheet.getBoundingClientRect().top -
    element.getBoundingClientRect().top;
  if (sheetTop < MOBILE_MIN_USABLE_SIZE.height) {
    return null;
  }
  const covered: Rect = {
    x: 0,
    y: sheetTop,
    width: input.canvas.width,
    height: Math.max(0, input.canvas.height - sheetTop),
  };
  return usableCanvasRect({
    canvas: input.canvas,
    rightOccupiedWidth: 0,
    obstacles: [covered, ...measureObstacles(element)],
    minSize: MOBILE_MIN_USABLE_SIZE,
  });
}
