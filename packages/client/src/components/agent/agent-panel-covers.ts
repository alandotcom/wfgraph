/**
 * The cards on the canvas that the agent's floating panel covers, and the one
 * camera move that brings out the ones a change to the panel newly covers.
 * Opening, resizing and moving the panel each ask for that move at most once,
 * after the panel is laid out in its new place. A card is measured where the
 * camera will rest, so a change made while the camera moves reads the same.
 */

import { useStoreApi } from "@xyflow/react";
import { useSetAtom, useStore } from "jotai";
import { canvasRevealAtom } from "#src/components/workflow/canvas-reveal/canvas-reveal-state";
import {
  boxAtViewport,
  coveredNodeIds,
} from "#src/components/workflow/canvas-reveal/reveal-geometry";
import {
  requestRevealPlacementAtom,
  revealCameraTargetAtom,
} from "#src/components/workflow/canvas-reveal/reveal-requests";
import {
  CANVAS_SLOTS,
  type ScreenBox,
} from "#src/components/workflow/usable-canvas";
import { viewportFromWorldCamera } from "#src/components/workflow/workflow-viewport";

/**
 * The cards the panel covers, at the workspace address `addressId` that was
 * showing when they were measured.
 */
export type CoveredCards = { addressId: string; nodeIds: ReadonlySet<string> };

export type PanelCovers = {
  /** The cards the panel covers now; none while it is hidden. */
  measure: () => CoveredCards;
  /**
   * Asks the camera to move once, the least it must, to show the cards the
   * panel covers now that it did not cover in `before`. Asks nothing when no
   * card is newly covered, or when the workspace address changed since
   * `before` was measured.
   */
  bringOutNewlyCovered: (before: CoveredCards) => void;
};

/** Measures what `panel()`, the panel's frame, covers inside the canvas box. */
export function usePanelCovers(panel: () => HTMLElement | null): PanelCovers {
  const store = useStore();
  const flowStore = useStoreApi();
  const requestPlacement = useSetAtom(requestRevealPlacementAtom);

  // Where a card drawn at a box will sit once the camera's move toward a
  // placement ends, or undefined while the camera rests. React Flow draws in
  // an element that fills the canvas box `canvasBox`.
  const placeAtTarget = (
    canvasBox: Element
  ): ((box: ScreenBox) => ScreenBox) | undefined => {
    const target = store.get(revealCameraTargetAtom);
    if (target === null) {
      return undefined;
    }
    const { transform, width, height } = flowStore.getState();
    const [x, y, zoom] = transform;
    const settled = viewportFromWorldCamera(target, { width, height });
    const origin = canvasBox.getBoundingClientRect();
    return (box) =>
      boxAtViewport(box, { origin, drawn: { x, y, zoom }, settled });
  };

  const coveredNow = (): string[] => {
    const frame = panel();
    const canvasBox = frame?.closest(`[data-slot="${CANVAS_SLOTS.canvasBox}"]`);
    return frame === null || frame.hidden || !canvasBox
      ? []
      : coveredNodeIds({
          canvasArea: canvasBox,
          covers: [frame.getBoundingClientRect()],
          place: placeAtTarget(canvasBox),
        });
  };

  const measure = () => ({
    addressId: store.get(canvasRevealAtom).addressId,
    nodeIds: new Set(coveredNow()),
  });

  const bringOutNewlyCovered = (before: CoveredCards) => {
    const { addressId } = store.get(canvasRevealAtom);
    if (addressId !== before.addressId) {
      return;
    }
    const nodeIds = coveredNow().filter((id) => !before.nodeIds.has(id));
    if (nodeIds.length > 0) {
      requestPlacement({ addressId, nodeIds });
    }
  };

  return { measure, bringOutNewlyCovered };
}
