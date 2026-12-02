/**
 * Where the agent's floating panel sits over the canvas box, in CSS pixels
 * from the box's top left: its place in each bottom corner, the most each
 * length may grow, and a stored size held to that room. The panel draws from
 * it, and its resize edges take their limits from it.
 */

import { DESKTOP_CONTROLS_REACH_PX } from "#src/components/flow-elements/controls";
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
   * Whether the room between the panel's corner inset and the width covered
   * at the right holds the panel at its minimum width. Where it does not, the
   * panel keeps its minimum and overlaps what covers the right edge.
   */
  fits: boolean;
};

/**
 * The panel in `corner` of a canvas box `canvas` in size, at the size `size`
 * the person chose, with `rightCovered` pixels covered at the box's right edge
 * by the open Inspector card or the review sheet, 0 when neither shows.
 *
 * The panel sits the gap above the box's bottom edge. In the bottom-right
 * corner it ends the gap left of the covered width, and in the bottom-left it
 * starts past the zoom controls. Its width is held to half the box and to the
 * room between its left inset and the covered width, and its height to the box
 * less the gap above and below; neither length is held below the minimum.
 * Where the room is less than the minimum width, the panel keeps that minimum
 * and starts at its left inset.
 */
export function agentPanelLayout(input: {
  canvas: AgentPanelSize;
  corner: AgentPanelCorner;
  rightCovered: number;
  size: AgentPanelSize;
}): AgentPanelLayout {
  const { min } = AGENT_PANEL_SIZE_PX;
  const { canvas } = input;
  const left = input.corner === "left" ? LEFT_CORNER_INSET_PX : PANEL_GAP_PX;
  const rightEdge = canvas.width - input.rightCovered - PANEL_GAP_PX;
  const room = rightEdge - left;
  const max = {
    width: Math.max(min.width, Math.min(canvas.width / 2, room)),
    height: Math.max(min.height, canvas.height - 2 * PANEL_GAP_PX),
  };
  const width = clampLength(input.size.width, min.width, max.width);
  const height = clampLength(input.size.height, min.height, max.height);
  return {
    bounds: {
      x: input.corner === "left" ? left : Math.max(left, rightEdge - width),
      y: canvas.height - PANEL_GAP_PX - height,
      width,
      height,
    },
    max,
    fits: room >= min.width,
  };
}

/**
 * `length` held between `min` and `max` in whole pixels. `max` below `min`
 * holds it at `min`.
 */
export function clampLength(length: number, min: number, max: number): number {
  return Math.round(Math.min(Math.max(min, max), Math.max(min, length)));
}
