import { describe, expect, it } from "vitest";
import { reviewSheetCoveredWidth } from "#src/components/workflow/review/review-sheet";
import { agentPanelLayout } from "./agent-panel-geometry";

const CANVAS = { width: 1200, height: 800 };
const SIZE = { width: 400, height: 560 };

describe("agentPanelLayout", () => {
  it("sits 8px inside the canvas's bottom-right corner at the chosen size", () => {
    expect(
      agentPanelLayout({
        canvas: CANVAS,
        corner: "right",
        rightCovered: 0,
        size: SIZE,
      })
    ).toEqual({
      bounds: { x: 792, y: 232, width: 400, height: 560 },
      // Half the canvas wide, and the canvas less 8px above and below.
      max: { width: 600, height: 784 },
      fits: true,
    });
  });

  it("starts past the zoom controls in the bottom-left corner", () => {
    const { bounds } = agentPanelLayout({
      canvas: CANVAS,
      corner: "left",
      rightCovered: 0,
      size: SIZE,
    });
    // React Flow's 15px margin, the 28px controls, and the 8px gap.
    expect(bounds.x).toBe(51);
  });

  it("ends 8px left of the width covered at the right edge", () => {
    // The 340px Inspector card, 8px inside the canvas's right edge.
    const { bounds } = agentPanelLayout({
      canvas: CANVAS,
      corner: "right",
      rightCovered: 348,
      size: SIZE,
    });
    expect(bounds.x + bounds.width).toBe(844);
  });

  it("narrows to the room beside the review sheet, down to its minimum, and says when even that does not fit", () => {
    const beside = (width: number) =>
      agentPanelLayout({
        canvas: { width, height: 800 },
        corner: "right",
        rightCovered: reviewSheetCoveredWidth(width),
        size: SIZE,
      });
    // 1000 less the 648px sheet and two 8px gaps leaves 336px.
    expect(beside(1000)).toMatchObject({
      bounds: { x: 8, width: 336 },
      max: { width: 336 },
      fits: true,
    });
    // 950 leaves 286px: the panel keeps 320px over the sheet's near edge.
    expect(beside(950)).toMatchObject({
      bounds: { x: 8, width: 320 },
      max: { width: 320 },
      fits: false,
    });
  });

  it("holds a stored size to half the canvas and to the canvas's height", () => {
    const { bounds } = agentPanelLayout({
      canvas: { width: 1200, height: 500 },
      corner: "right",
      rightCovered: 0,
      size: { width: 900, height: 700 },
    });
    expect(bounds).toEqual({ x: 592, y: 8, width: 600, height: 484 });
  });

  it("never draws below its minimum", () => {
    const { bounds } = agentPanelLayout({
      canvas: CANVAS,
      corner: "right",
      rightCovered: 0,
      size: { width: 100, height: 100 },
    });
    expect(bounds).toMatchObject({ width: 320, height: 320 });
  });
});
