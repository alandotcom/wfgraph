import { describe, expect, it } from "vitest";
import { reviewSheetCoveredWidth } from "#src/components/workflow/review/review-sheet";
import { agentPanelLayout } from "./agent-panel-geometry";

const CANVAS = { width: 1200, height: 800 };
const SIZE = { width: 400, height: 560 };

/** The canvas box at a 1440 by 900 window. */
const WIDE_CANVAS = { width: 1414, height: 798 };

/** How far the floating outline reaches while it shows. */
const OUTLINE_REACH = 300;

describe("agentPanelLayout", () => {
  it("sits 8px inside the canvas's bottom-right corner at the chosen size", () => {
    expect(
      agentPanelLayout({
        canvas: CANVAS,
        corner: "right",
        rightCovered: 0,
        outlineReach: OUTLINE_REACH,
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
      outlineReach: OUTLINE_REACH,
      size: SIZE,
    });
    // React Flow's 15px margin, the 28px controls, and the 8px gap.
    expect(bounds.x).toBe(51);
  });

  it("narrows beside the open Inspector card to keep 240px for the graph past the outline", () => {
    // A 599px panel beside the 340px card, 8px inside the canvas's right edge.
    const layout = agentPanelLayout({
      canvas: WIDE_CANVAS,
      corner: "right",
      rightCovered: 348,
      outlineReach: OUTLINE_REACH,
      size: { width: 599, height: 560 },
    });
    // 1414 less the 348px card, two 8px gaps, the 300px outline and 240px.
    expect(layout).toMatchObject({
      bounds: { x: 548, width: 510 },
      max: { width: 510 },
      fits: true,
    });
    expect(layout.bounds.x - 8 - OUTLINE_REACH).toBe(240);

    // With the outline hidden the room starts past the zoom controls.
    expect(
      agentPanelLayout({
        canvas: WIDE_CANVAS,
        corner: "right",
        rightCovered: 348,
        outlineReach: 0,
        size: { width: 599, height: 560 },
      }).bounds
    ).toMatchObject({ x: 459, width: 599 });
  });

  it("keeps its minimum over the graph's room where even that leaves less, and says it does not fit", () => {
    // 1200 less the 348px card, two 8px gaps, the outline and 240px is 296.
    expect(
      agentPanelLayout({
        canvas: CANVAS,
        corner: "right",
        rightCovered: 348,
        outlineReach: OUTLINE_REACH,
        size: SIZE,
      })
    ).toMatchObject({
      bounds: { x: 524, width: 320 },
      max: { width: 320 },
      fits: false,
    });
  });

  it("does not fit beside the review sheet at 1440 with the outline shown, and fits with it hidden", () => {
    const besideSheet = (outlineReach: number) =>
      agentPanelLayout({
        canvas: WIDE_CANVAS,
        corner: "right",
        rightCovered: reviewSheetCoveredWidth(WIDE_CANVAS.width),
        outlineReach,
        size: { width: 599, height: 560 },
      });
    // 1414 less the 648px sheet, two 8px gaps, the outline and 240px is 210.
    expect(besideSheet(OUTLINE_REACH).fits).toBe(false);
    // Past the 43px zoom controls alone it is 467.
    expect(besideSheet(0)).toMatchObject({
      bounds: { x: 291, width: 467 },
      fits: true,
    });
  });

  it("keeps the graph's room on its right in the bottom-left corner", () => {
    const { bounds } = agentPanelLayout({
      canvas: WIDE_CANVAS,
      corner: "left",
      rightCovered: reviewSheetCoveredWidth(WIDE_CANVAS.width),
      outlineReach: OUTLINE_REACH,
      size: { width: 700, height: 560 },
    });
    // 1414 less the 648px sheet, the 51px inset, two 8px gaps and 240px. The
    // outline sits on the panel's side, so it takes none of the graph's room.
    expect(bounds).toMatchObject({ x: 51, width: 459 });
  });

  it("holds a stored size to half the canvas and to the canvas's height", () => {
    const { bounds } = agentPanelLayout({
      canvas: { width: 1200, height: 500 },
      corner: "right",
      rightCovered: 0,
      outlineReach: 0,
      size: { width: 900, height: 700 },
    });
    expect(bounds).toEqual({ x: 592, y: 8, width: 600, height: 484 });
  });

  it("never draws below its minimum", () => {
    const { bounds } = agentPanelLayout({
      canvas: CANVAS,
      corner: "right",
      rightCovered: 0,
      outlineReach: OUTLINE_REACH,
      size: { width: 100, height: 100 },
    });
    expect(bounds).toMatchObject({ width: 320, height: 320 });
  });

  it("floors max.width on odd canvas widths so bounds never exceed max", () => {
    const layout = agentPanelLayout({
      canvas: { width: 1415, height: 800 },
      corner: "right",
      rightCovered: 0,
      outlineReach: 0,
      size: { width: 900, height: 560 },
    });
    expect(layout.max.width).toBe(707);
    expect(layout.bounds.width).toBe(707);
    expect(layout.bounds.width).toBeLessThanOrEqual(layout.max.width);
  });

  it("keeps the header inside a short desktop canvas instead of placing y negative", () => {
    const { bounds } = agentPanelLayout({
      canvas: { width: 1200, height: 240 },
      corner: "right",
      rightCovered: 0,
      outlineReach: 0,
      size: SIZE,
    });
    expect(bounds.y).toBe(8);
    expect(bounds.height).toBe(224);
  });

  it("never returns a negative covered width for narrow editors in reviewSheetCoveredWidth", () => {
    expect(reviewSheetCoveredWidth(0)).toBe(0);
    expect(reviewSheetCoveredWidth(10)).toBe(0);
    expect(reviewSheetCoveredWidth(16)).toBe(0);
    expect(reviewSheetCoveredWidth(20)).toBe(12);
  });
});
