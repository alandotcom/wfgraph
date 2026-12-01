import { describe, expect, it } from "vitest";
import {
  coveredNodeIds,
  MIN_USABLE_SIZE,
  measureObstacles,
  usableAboveSheet,
  usableCanvasRect,
} from "./reveal-geometry";
import { revealViewport } from "#src/components/workflow/workflow-viewport";

describe("usableCanvasRect", () => {
  const canvas = { width: 1200, height: 800 };

  it("excludes the width the review sheet covers at the right", () => {
    expect(
      usableCanvasRect({ canvas, rightOccupiedWidth: 388, obstacles: [] })
    ).toEqual({ x: 0, y: 0, width: 1200 - 388, height: 800 });
    expect(
      usableCanvasRect({ canvas, rightOccupiedWidth: 0, obstacles: [] })
    ).toEqual({ x: 0, y: 0, ...canvas });
  });

  it("trims the side of an overlapping obstacle that keeps the most area", () => {
    const controls = { x: 16, y: 600, width: 40, height: 180 };
    expect(
      usableCanvasRect({
        canvas,
        rightOccupiedWidth: 388,
        obstacles: [controls],
      })
    ).toEqual({ x: 56, y: 0, width: 812 - 56, height: 800 });
  });

  it("ignores an obstacle outside the usable part or one every trim ruins", () => {
    const underReveal = { x: 1000, y: 100, width: 100, height: 100 };
    const covering = { x: 10, y: 10, width: 790, height: 780 };
    expect(
      usableCanvasRect({
        canvas,
        rightOccupiedWidth: 388,
        obstacles: [underReveal, covering],
      })
    ).toEqual({ x: 0, y: 0, width: 812, height: 800 });
  });

  it("answers null when the sheet leaves less than the minimum", () => {
    expect(
      usableCanvasRect({
        canvas: { width: 900, height: 700 },
        rightOccupiedWidth: 892,
        obstacles: [],
      })
    ).toBeNull();
    expect(MIN_USABLE_SIZE.width).toBeGreaterThan(0);
  });
});

describe("usableAboveSheet", () => {
  const canvas = { width: 390, height: 700 };

  it("places a node near the bottom above the summary sheet's top edge", () => {
    const sheetTop = 420;
    const usable = usableAboveSheet({ canvas, sheetTop, obstacles: [] });
    expect(usable).toEqual({ x: 0, y: 0, width: 390, height: sheetTop });

    const bounds = { x: 100, y: 600, width: 200, height: 80 };
    const viewport = revealViewport({
      viewport: { x: 0, y: 0, zoom: 1 },
      usable: usable ?? { x: 0, y: 0, ...canvas },
      bounds,
    });
    const top = viewport.y + bounds.y * viewport.zoom;
    const bottom = viewport.y + (bounds.y + bounds.height) * viewport.zoom;
    expect(viewport.zoom).toBe(1);
    expect(top).toBeGreaterThanOrEqual(0);
    expect(bottom).toBeLessThanOrEqual(sheetTop);
  });

  it("answers null when the sheet leaves too little canvas above it", () => {
    expect(
      usableAboveSheet({ canvas, sheetTop: 60, obstacles: [] })
    ).toBeNull();
  });
});

describe("measureObstacles", () => {
  function box(input: {
    top: number;
    height: number;
    left?: number;
    width?: number;
  }): DOMRect {
    const { left = 300, width = 560 } = input;
    return {
      top: input.top,
      bottom: input.top + input.height,
      left,
      right: left + width,
      width,
      height: input.height,
      x: left,
      y: input.top,
      toJSON: () => ({}),
    };
  }

  it("counts the agent's column at the canvas's left edge as covered", () => {
    const area = document.createElement("div");
    area.dataset.slot = "canvas-box";
    const canvas = document.createElement("div");
    const column = document.createElement("section");
    column.dataset.slot = "agent-column";
    area.append(column, canvas);
    document.body.append(area);
    canvas.getBoundingClientRect = () => box({ top: 0, height: 800 });
    column.getBoundingClientRect = () =>
      box({ top: 0, height: 800, left: 300, width: 360 });
    try {
      expect(measureObstacles(canvas)).toEqual([
        { x: 0, y: 0, width: 360, height: 800 },
      ]);
    } finally {
      area.remove();
    }
  });

  it("counts the outline floating at the canvas's top left as covered", () => {
    const area = document.createElement("div");
    area.dataset.slot = "canvas-box";
    const canvas = document.createElement("div");
    const outline = document.createElement("section");
    outline.dataset.slot = "floating-outline";
    area.append(outline, canvas);
    document.body.append(area);
    canvas.getBoundingClientRect = () => box({ top: 0, height: 800 });
    outline.getBoundingClientRect = () =>
      box({ top: 12, height: 320, left: 312, width: 288 });
    try {
      expect(measureObstacles(canvas)).toEqual([
        { x: 12, y: 12, width: 288, height: 320 },
      ]);
    } finally {
      area.remove();
    }
  });
});

describe("coveredNodeIds", () => {
  function card(input: { id: string; left: number; top: number }) {
    const element = document.createElement("div");
    element.className = "react-flow__node";
    element.dataset.id = input.id;
    element.getBoundingClientRect = () => ({
      top: input.top,
      bottom: input.top + 80,
      left: input.left,
      right: input.left + 60,
      width: 60,
      height: 80,
      x: input.left,
      y: input.top,
      toJSON: () => ({}),
    });
    return element;
  }

  it("names the cards wholly on screen that overlap any cover", () => {
    const area = document.createElement("div");
    area.getBoundingClientRect = () => ({
      top: 0,
      bottom: 800,
      left: 0,
      right: 1200,
      width: 1200,
      height: 800,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
    area.append(
      card({ id: "under", left: 300, top: 100 }),
      card({ id: "straddling", left: 330, top: 300 }),
      card({ id: "clear", left: 400, top: 100 }),
      card({ id: "by-the-controls", left: 370, top: 650 }),
      card({ id: "past-the-bottom", left: 300, top: 760 })
    );
    expect(
      coveredNodeIds({
        canvasArea: area,
        covers: [
          { left: 0, right: 360, top: 0, bottom: 800 },
          { left: 376, right: 404, top: 600, bottom: 740 },
        ],
      })
    ).toEqual(["under", "straddling", "by-the-controls"]);
  });
});
