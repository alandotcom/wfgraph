import { useReactFlow, useStoreApi } from "@xyflow/react";
import { useStore } from "jotai";
import { measureUsableCanvas } from "./usable-canvas";
import { fitViewport } from "./workflow-viewport";

/**
 * Fit view: the returned function moves the camera, over `duration`
 * milliseconds, so the whole graph fits inside the usable canvas with Fit
 * view's padding. The graph is every node React Flow holds that is not
 * hidden, as React Flow's own `fitView` counts it. It moves nothing while the
 * canvas has no size or holds no node.
 */
export function useFitView(): (duration: number) => void {
  const store = useStore();
  const flowStore = useStoreApi();
  const { getNodes, getNodesBounds, setViewport } = useReactFlow();
  return (duration) => {
    const { width, height } = flowStore.getState();
    const nodes = getNodes().filter((node) => node.hidden !== true);
    if (width <= 0 || height <= 0 || nodes.length === 0) {
      return;
    }
    void setViewport(
      fitViewport({
        usable: measureUsableCanvas({ store, canvas: { width, height } }),
        graphBounds: getNodesBounds(nodes),
      }),
      { duration }
    );
  };
}
