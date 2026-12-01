import { afterEach, describe, expect, it } from "vitest";
import { setViewportWidth } from "#src/lib/viewport-test-support";
import { inspectorCoveredWidthAtom } from "./canvas-reveal/canvas-reveal-state";
import { measureUsableAboveSheet, measureUsableCanvas } from "./usable-canvas";
import {
  canvasDomRect,
  editorStore,
  mountCanvasBox,
} from "./usable-canvas.test-support";
import type { Rect } from "./workflow-viewport";

const DESKTOP = { width: 1200, height: 800 };
const PHONE = { width: 393, height: 700 };

/** The agent's column at the canvas's left edge, at its starting width. */
const COLUMN: Rect = { x: 0, y: 0, width: 360, height: 800 };

/** The zoom controls 16px past the column, at the bottom of the canvas. */
const CONTROLS_PAST_COLUMN: Rect = { x: 376, y: 650, width: 28, height: 140 };

/** A review sheet 388px wide at the canvas's right edge. */
const NARROW_REVIEW_SHEET: Rect = { x: 812, y: 8, width: 388, height: 784 };

/** The agent's column at its widest, 560px. */
const WIDE_COLUMN: Rect = { x: 0, y: 0, width: 560, height: 800 };

/** The zoom controls past the widest column, whose right edge is at 604. */
const CONTROLS_PAST_WIDE_COLUMN: Rect = {
  x: 576,
  y: 650,
  width: 28,
  height: 140,
};

/** A review sheet 640px wide at the canvas's right edge. */
const WIDE_REVIEW_SHEET: Rect = { x: 560, y: 8, width: 640, height: 784 };

// The viewport is shared by every test file in this worker, and the Inspector
// card counts only at desktop widths.
afterEach(() => {
  setViewportWidth(1440);
});

describe("measureUsableCanvas", () => {
  it.each<{
    name: string;
    canvas?: { width: number; height: number };
    agentColumn?: Rect;
    controls?: Rect;
    outline?: Rect;
    outlineHidden?: boolean;
    minimap?: Rect;
    reviewSheet?: Rect;
    inspectorOpen?: boolean;
    phone?: boolean;
    expected: Rect;
  }>([
    {
      name: "the whole canvas when nothing floats over it",
      expected: { x: 0, y: 0, ...DESKTOP },
    },
    {
      name: "the canvas right of the agent's column and the zoom controls past it",
      agentColumn: COLUMN,
      controls: CONTROLS_PAST_COLUMN,
      expected: { x: 404, y: 0, width: 796, height: 800 },
    },
    {
      name: "the canvas left of the open Inspector card",
      agentColumn: COLUMN,
      inspectorOpen: true,
      expected: { x: 360, y: 0, width: 1200 - 348 - 360, height: 800 },
    },
    {
      name: "the canvas left of the review sheet, which covers more than the Inspector card",
      reviewSheet: { x: 560, y: 8, width: 640, height: 784 },
      inspectorOpen: true,
      expected: { x: 0, y: 0, width: 560, height: 800 },
    },
    {
      name: "the side of an overlapping overlay that keeps the most area",
      reviewSheet: NARROW_REVIEW_SHEET,
      controls: { x: 16, y: 600, width: 40, height: 180 },
      expected: { x: 56, y: 0, width: 812 - 56, height: 800 },
    },
    {
      name: "the canvas left of the review sheet past an overlay under the sheet",
      reviewSheet: NARROW_REVIEW_SHEET,
      minimap: { x: 1000, y: 100, width: 100, height: 100 },
      expected: { x: 0, y: 0, width: 812, height: 800 },
    },
    {
      name: "the canvas above the minimap",
      minimap: { x: 640, y: 635, width: 200, height: 150 },
      expected: { x: 0, y: 0, width: 1200, height: 635 },
    },
    {
      name: "the canvas right of the outline floating at the top left",
      outline: { x: 12, y: 12, width: 288, height: 720 },
      expected: { x: 300, y: 0, width: 900, height: 800 },
    },
    {
      name: "the whole canvas past an outline the person hid",
      outline: { x: 12, y: 12, width: 288, height: 720 },
      outlineHidden: true,
      expected: { x: 0, y: 0, ...DESKTOP },
    },
    {
      name: "the whole canvas past an overlay every trim of which leaves less than the minimum",
      outline: { x: 10, y: 10, width: 1180, height: 780 },
      expected: { x: 0, y: 0, ...DESKTOP },
    },
    {
      name: "the phone's canvas above its zoom controls, with no Inspector card",
      canvas: PHONE,
      phone: true,
      inspectorOpen: true,
      controls: { x: 15, y: 585, width: 240, height: 44 },
      expected: { x: 0, y: 0, width: 393, height: 585 },
    },
    {
      name: "the whole canvas when the review sheet leaves less than the minimum and no agent's column shows",
      reviewSheet: { x: 0, y: 8, width: 1200, height: 784 },
      expected: { x: 0, y: 0, ...DESKTOP },
    },
    {
      name: "the canvas between the agent's column and a review sheet that leaves more than the minimum beside it",
      agentColumn: COLUMN,
      controls: CONTROLS_PAST_COLUMN,
      reviewSheet: NARROW_REVIEW_SHEET,
      expected: { x: 404, y: 0, width: 812 - 404, height: 800 },
    },
    {
      name: "the minimum width right of the agent's column, under the near edge of a review sheet that leaves less beside it",
      agentColumn: WIDE_COLUMN,
      controls: CONTROLS_PAST_WIDE_COLUMN,
      reviewSheet: WIDE_REVIEW_SHEET,
      expected: { x: 604, y: 0, width: 240, height: 800 },
    },
    {
      name: "the minimum width right of the agent's column under a review sheet wider than everything right of it",
      agentColumn: COLUMN,
      controls: CONTROLS_PAST_COLUMN,
      reviewSheet: { x: 0, y: 8, width: 1200, height: 784 },
      expected: { x: 404, y: 0, width: 240, height: 800 },
    },
    {
      name: "the minimum width right of a narrowed agent's column, under the near edge of the open Inspector card",
      canvas: { width: 1100, height: 800 },
      agentColumn: { x: 0, y: 0, width: 512, height: 800 },
      controls: { x: 527, y: 650, width: 28, height: 140 },
      inspectorOpen: true,
      expected: { x: 555, y: 0, width: 240, height: 800 },
    },
  ])("answers $name", (row) => {
    const canvas = row.canvas ?? DESKTOP;
    setViewportWidth(row.phone ? 390 : 1440);
    const store = editorStore({ inspectorOpen: row.inspectorOpen ?? false });
    if (row.inspectorOpen) {
      expect(store.get(inspectorCoveredWidthAtom)).toBe(348);
    }
    const unmount = mountCanvasBox({
      canvas,
      agentColumn: row.agentColumn,
      controls: row.controls,
      outline: row.outline,
      outlineHidden: row.outlineHidden,
      minimap: row.minimap,
      reviewSheet: row.reviewSheet,
    });
    try {
      expect(measureUsableCanvas({ store, canvas })).toEqual(row.expected);
    } finally {
      unmount();
    }
  });
});

describe("measureUsableAboveSheet", () => {
  /** A summary sheet whose top edge is `top` pixels below the canvas's top. */
  function summarySheet(top: number): Element {
    const sheet = document.createElement("div");
    sheet.getBoundingClientRect = () =>
      canvasDomRect({ x: 0, y: top, width: PHONE.width, height: 280 });
    return sheet;
  }

  it.each<{
    name: string;
    sheetTop: number;
    controls?: Rect;
    expected: Rect | null;
  }>([
    {
      name: "the canvas above the sheet's top edge",
      sheetTop: 420,
      expected: { x: 0, y: 0, width: 393, height: 420 },
    },
    {
      name: "the canvas above the zoom controls over the canvas above the sheet",
      sheetTop: 420,
      controls: { x: 15, y: 300, width: 240, height: 44 },
      expected: { x: 0, y: 0, width: 393, height: 300 },
    },
    {
      name: "null when the sheet leaves too little canvas above it",
      sheetTop: 60,
      expected: null,
    },
  ])("answers $name", (row) => {
    const unmount = mountCanvasBox({ canvas: PHONE, controls: row.controls });
    try {
      expect(
        measureUsableAboveSheet({
          canvas: PHONE,
          sheet: summarySheet(row.sheetTop),
        })
      ).toEqual(row.expected);
    } finally {
      unmount();
    }
  });

  it("answers null while no canvas element is mounted", () => {
    expect(
      measureUsableAboveSheet({ canvas: PHONE, sheet: summarySheet(420) })
    ).toBeNull();
  });
});
