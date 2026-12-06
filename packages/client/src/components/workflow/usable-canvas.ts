/**
 * The usable canvas: the part of the workflow canvas a camera placement may put
 * cards in. It is the canvas less the overlays floating over it, the agent's
 * open panel among them, and less the width the Inspector card or the review
 * sheet covers at its right edge. Every rectangle is in CSS pixels measured
 * from the canvas's top left.
 */

import { maxBy } from "es-toolkit/array";
import type { useStore } from "jotai";
import { isMobileViewport } from "#src/hooks/use-mobile";
import { inspectorCoveredWidthAtom } from "./canvas-reveal/canvas-reveal-state";
import type { Rect } from "./workflow-viewport";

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
  /** The outline floating at the canvas's top left. */
  floatingOutline: "floating-outline",
  /** The zoom controls. */
  controls: "workflow-canvas-controls",
  /** The build agent's floating panel, in a bottom corner of the canvas. */
  agentPanel: "agent-panel",
  /** A phone's sheet showing a step, a summary over the canvas's bottom or full screen. */
  mobileSheet: "mobile-reveal",
} as const;

/** The CSS selector of the element carrying `slot` as its `data-slot`. */
function slotSelector(slot: keyof typeof CANVAS_SLOTS): string {
  return `[data-slot="${CANVAS_SLOTS[slot]}"]`;
}

/**
 * Every element over the canvas that a placed card must not sit under, in the
 * order the usable rectangle is trimmed by them: the agent's open panel, the
 * largest of them, then the outline floating at the top left, the zoom
 * controls and the minimap.
 */
const CANVAS_OVERLAYS = {
  agentPanel: slotSelector("agentPanel"),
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
    left.width > 0 &&
    left.height > 0 &&
    right.width > 0 &&
    right.height > 0 &&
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
  return canvasBoxOf(canvas) ?? canvas.parentElement ?? canvas;
}

/** The editor's canvas box holding `element`, or null outside one. */
export function canvasBoxOf(element: Element): Element | null {
  return element.closest(slotSelector("canvasBox"));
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

/** `box`, a viewport box, relative to the canvas element's top left. */
function relativeToCanvas(box: DOMRect, origin: DOMRect): Rect {
  return {
    x: box.left - origin.left,
    y: box.top - origin.top,
    width: box.width,
    height: box.height,
  };
}

/** Where each shown overlay sits, relative to the canvas element's top left. */
function measureObstacles(canvas: HTMLElement): Rect[] {
  const origin = canvas.getBoundingClientRect();
  return shownOverlays(overlayArea(canvas), Object.values(CANVAS_OVERLAYS))
    .map((element) => relativeToCanvas(element.getBoundingClientRect(), origin))
    .filter((rect) => rect.width > 0 && rect.height > 0);
}

/**
 * The pixels the review sheet covers at the right of the canvas element. The
 * sheet overlays the canvas from the editor's right edge.
 */
function reviewSheetOverlap(canvas: HTMLElement): number {
  const sheet = document.querySelector(slotSelector("reviewSheet"));
  if (sheet === null) {
    return 0;
  }
  const sheetBox = sheet.getBoundingClientRect();
  if (sheetBox.width <= 0 || sheetBox.height <= 0) {
    return 0;
  }
  return Math.max(0, canvas.getBoundingClientRect().right - sheetBox.left);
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
  return (
    usableCanvasRect({
      canvas: input.canvas,
      rightOccupiedWidth: measureRightCoveredWidth({
        store: input.store,
        canvas: element,
      }),
      obstacles: element ? measureObstacles(element) : [],
      minSize: MIN_USABLE_SIZE,
    }) ?? { x: 0, y: 0, ...input.canvas }
  );
}

/**
 * The width covered at the right edge of the canvas element `canvas`, in CSS
 * pixels: the open Inspector card's or the review sheet's, whichever reaches
 * further, and 0 when neither shows. With no canvas mounted the review sheet
 * is not measured. The Inspector card's width is read from `store`, because
 * the card may still be sliding in, and counts as 0 on a phone, where no card
 * shows.
 */
function measureRightCoveredWidth(input: {
  store: JotaiStore;
  canvas: HTMLElement | null;
}): number {
  const inspectorWidth = isMobileViewport()
    ? 0
    : input.store.get(inspectorCoveredWidthAtom);
  return Math.max(
    inspectorWidth,
    input.canvas ? reviewSheetOverlap(input.canvas) : 0
  );
}

/** The phone's sheet showing a step, or null while none shows. */
export function mobileSheetElement(): Element | null {
  return document.querySelector(slotSelector("mobileSheet"));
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
