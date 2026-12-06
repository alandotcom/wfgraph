/**
 * Where the agent's floating panel sits over the canvas box, in CSS pixels
 * from the box's top left: its place in each bottom corner, the most each
 * length may grow, and a stored size held to that room. The panel draws from
 * it, and its resize edges take their limits from it.
 */

import { DESKTOP_CONTROLS_REACH_PX } from "#src/components/flow-elements/controls";
import { MIN_USABLE_SIZE } from "#src/components/workflow/usable-canvas";
import type { Rect } from "#src/components/workflow/workflow-viewport";
import {
  AGENT_PANEL_SIZE_PX,
  type AgentPanelCorner,
  type AgentPanelSize,
} from "#src/lib/agent-panel-store";

/**
 * The gap the panel keeps from the canvas box's edges and from a card beside
 * it, in pixels.
 */
const PANEL_GAP_PX = 8;

/**
 * How far from the canvas box's left edge the panel starts in the bottom-left
 * corner: past the zoom controls there, with the gap.
 */
const LEFT_CORNER_INSET_PX = DESKTOP_CONTROLS_REACH_PX + PANEL_GAP_PX;

/** The panel's place over a canvas box, and how far it may grow there. */
export type AgentPanelLayout = {
  /** Where the panel draws, from the canvas box's top left. */
  bounds: Rect;
  /** The most each length may be, never less than the panel's minimum. */
  max: AgentPanelSize;
  /**
   * Whether the canvas holds the panel at its minimum width and still keeps
   * `MIN_USABLE_SIZE` wide for the graph beside it. Where it does not, the
   * panel keeps its minimum and covers part of that room.
   */
  fits: boolean;
};

/**
 * The panel in `corner` of a canvas box `canvas` in size, at the size `size`
 * the person chose. `rightCovered` is the width the open Inspector card or the
 * review sheet covers at the box's right edge, and `outlineReach` how far the
 * floating outline reaches from its left edge, each 0 while it does not show.
 *
 * The panel sits the gap above the box's bottom edge. In the bottom-right
 * corner it ends the gap left of the covered width, and in the bottom-left it
 * starts past the zoom controls. Its width is held to half the box and to what
 * leaves the graph `MIN_USABLE_SIZE` wide beside it: in the bottom-right corner
 * between the panel and the zoom controls or the outline, whichever reaches
 * further, and in the bottom-left between the panel and the covered width.
 * Its height is held to the box less the gap above and below. Neither length
 * is held below the minimum; where the minimum width leaves the graph less
 * room, the panel keeps it and starts at its left inset at the latest.
 */
export function agentPanelLayout(input: {
  canvas: AgentPanelSize;
  corner: AgentPanelCorner;
  rightCovered: number;
  outlineReach: number;
  size: AgentPanelSize;
}): AgentPanelLayout {
  const { min } = AGENT_PANEL_SIZE_PX;
  const { canvas } = input;
  const left = input.corner === "left" ? LEFT_CORNER_INSET_PX : PANEL_GAP_PX;
  const rightEdge = canvas.width - input.rightCovered - PANEL_GAP_PX;
  // Where the room the panel and the graph share starts: past the panel's own
  // inset in the bottom-left corner, and in the bottom-right past whichever
  // of the zoom controls and the outline reaches further.
  const sharedStart =
    input.corner === "left"
      ? left
      : Math.max(DESKTOP_CONTROLS_REACH_PX, input.outlineReach);
  const widest = rightEdge - sharedStart - PANEL_GAP_PX - MIN_USABLE_SIZE.width;
  const availableHeight = Math.max(
    0,
    Math.floor(canvas.height - 2 * PANEL_GAP_PX)
  );
  const max = {
    width: Math.max(min.width, Math.floor(Math.min(canvas.width / 2, widest))),
    height: Math.max(min.height, availableHeight),
  };
  const width = clampLength(input.size.width, min.width, max.width);
  const height =
    availableHeight > 0 && availableHeight < min.height
      ? availableHeight
      : clampLength(input.size.height, min.height, max.height);
  return {
    bounds: {
      x: input.corner === "left" ? left : Math.max(left, rightEdge - width),
      y: Math.max(PANEL_GAP_PX, canvas.height - PANEL_GAP_PX - height),
      width,
      height,
    },
    max,
    fits: widest >= min.width,
  };
}

/**
 * `length` held between `min` and `max` in whole pixels. `max` below `min`
 * holds it at `min`.
 */
export function clampLength(length: number, min: number, max: number): number {
  return Math.round(Math.min(Math.max(min, max), Math.max(min, length)));
}
