/**
 * The boxes a placement measures: the cards an overlay covers on screen, in
 * viewport pixels, and the flow-space boxes a Reveal subject names.
 * `usable-canvas.ts` measures the part of the canvas a placement may use.
 */

import type { ReactFlowInstance } from "@xyflow/react";
import type { WorkflowEdge, WorkflowNode } from "#src/lib/workflow-graph-types";
import type { ScreenBox } from "#src/components/workflow/usable-canvas";
import type { Rect } from "#src/components/workflow/workflow-viewport";
import type { Viewport } from "@xyflow/react";
import { outletPlacement } from "./reveal-outlets";
import type { RevealPlacement } from "./reveal-subject";

/**
 * Where a box drawn on screen at `box` through the viewport `drawn` sits once
 * the camera rests at `settled`. Both viewports place the flow from `origin`,
 * the top left of the element React Flow draws in. Every box is in viewport
 * pixels.
 */
export function boxAtViewport(
  box: ScreenBox,
  input: {
    origin: { left: number; top: number };
    drawn: Viewport;
    settled: Viewport;
  }
): ScreenBox {
  const { origin, drawn, settled } = input;
  const scale = settled.zoom / drawn.zoom;
  const x = (screenX: number) =>
    origin.left + settled.x + (screenX - origin.left - drawn.x) * scale;
  const y = (screenY: number) =>
    origin.top + settled.y + (screenY - origin.top - drawn.y) * scale;
  return {
    left: x(box.left),
    right: x(box.right),
    top: y(box.top),
    bottom: y(box.bottom),
  };
}

/**
 * The ids of the canvas cards wholly inside `canvasArea` on screen that
 * overlap any of `covers`, in the order the canvas draws them. A card's id is
 * React Flow's `data-id` on its element. `place` answers where a card drawn at
 * a box will sit, which is where it is drawn unless the camera is moving: then
 * it is where the camera's move will leave it.
 */
export function coveredNodeIds(input: {
  canvasArea: Element;
  covers: readonly ScreenBox[];
  place?: ((box: ScreenBox) => ScreenBox) | undefined;
}): string[] {
  const screen = input.canvasArea.getBoundingClientRect();
  const place = input.place ?? ((box: ScreenBox) => box);
  return [
    ...input.canvasArea.querySelectorAll<HTMLElement>(".react-flow__node"),
  ]
    .filter((element) => {
      const drawn = element.getBoundingClientRect();
      const rect = place(drawn);
      return (
        drawn.width > 0 &&
        rect.left >= screen.left &&
        rect.right <= screen.right &&
        rect.top >= screen.top &&
        rect.bottom <= screen.bottom &&
        input.covers.some(
          (cover) =>
            rect.left < cover.right &&
            cover.left < rect.right &&
            rect.top < cover.bottom &&
            cover.top < rect.bottom
        )
      );
    })
    .flatMap((element) => (element.dataset.id ? [element.dataset.id] : []));
}

/** The box a placement must show, and the boxes it shows when they also fit. */
export type SubjectBounds = { bounds: Rect; optionalBounds: readonly Rect[] };

/**
 * The node ids a subject's placement is measured from. A placement of the
 * whole graph, or no placement, names none.
 */
export function placementNodeIds(
  placement: RevealPlacement | undefined
): readonly string[] {
  if (placement?.kind === "nodes") {
    return placement.nodeIds;
  }
  return placement?.kind === "node-outlets" ? [placement.nodeId] : [];
}

/**
 * The flow-space boxes a Reveal subject's placement names: its nodes, a node
 * with its outlet labels as optional boxes, or the whole graph.
 */
export function subjectBounds(
  placement: RevealPlacement,
  flow: Pick<
    ReactFlowInstance<WorkflowNode, WorkflowEdge>,
    "getEdges" | "getInternalNode" | "getNodes" | "getNodesBounds"
  >
): SubjectBounds {
  if (placement.kind === "nodes") {
    return {
      bounds: flow.getNodesBounds([...placement.nodeIds]),
      optionalBounds: [],
    };
  }
  if (placement.kind === "node-outlets") {
    const { bounds, labels } = outletPlacement({
      nodeId: placement.nodeId,
      nodeBounds: flow.getNodesBounds([placement.nodeId]),
      edges: flow.getEdges(),
      getInternalNode: flow.getInternalNode,
    });
    return { bounds, optionalBounds: labels };
  }
  return { bounds: flow.getNodesBounds(flow.getNodes()), optionalBounds: [] };
}
