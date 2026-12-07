import { useReactFlow, useReactFlowStoreApi } from "@xyflow/react";
import { useStore } from "jotai";
import {
  measureUsableAboveSheet,
  measureUsableCanvas,
  mobileSheetElement,
} from "./usable-canvas";
import { fitViewport } from "./workflow-viewport";

/**
 * Fit view: the returned function moves the camera, over `duration`
 * milliseconds, so the whole graph fits inside the usable canvas with Fit
 * view's padding. The graph is every node React Flow holds that is not
 * hidden, as React Flow's own `fitView` counts it. On a phone showing a
 * summary sheet, the usable canvas is the part above the sheet, and it is the
 * whole usable canvas where the sheet leaves too little room above it. It
 * moves nothing while the canvas has no size or holds no node.
 */
export function useFitView(): (duration: number) => void {
  const store = useStore();
  const flowStore = useReactFlowStoreApi();
  const { getNodes, getNodesBounds, setViewport } = useReactFlow();
  return (duration) => {
    const { width, height } = flowStore.viewportStore.getState();
    const nodes = getNodes().filter((node) => node.hidden !== true);
    if (width <= 0 || height <= 0 || nodes.length === 0) {
      return;
    }
    const canvas = { width, height };
    const sheet = mobileSheetElement();
    const usable =
      (sheet && measureUsableAboveSheet({ canvas, sheet })) ??
      measureUsableCanvas({ store, canvas });
    void setViewport(
      fitViewport({ usable, graphBounds: getNodesBounds(nodes) }),
      { duration }
    );
  };
}
