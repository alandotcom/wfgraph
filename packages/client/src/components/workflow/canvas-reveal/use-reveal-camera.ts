import {
  useNodesStore,
  useReactFlow,
  useReactFlowStoreApi,
  useViewportStore,
} from "@xyflow/react";
import { useAtomValue, useStore } from "jotai";
import { useRef } from "react";
import { useAfterPaint, useUnmountCleanup } from "#src/hooks/effects";
import { useIsMobile } from "#src/hooks/use-mobile";
import { viewportAnimationDuration } from "#src/lib/motion";
import type { WorkflowEdge, WorkflowNode } from "#src/lib/workflow-graph-types";
import { workspaceAddressId } from "#src/lib/workflow-navigation-state";
import { activeWorkspaceAddressAtom } from "#src/lib/workflow-workspace-navigation";
import {
  revealViewport,
  sameWorldCamera,
  viewportFromWorldCamera,
  worldCameraFromViewport,
} from "#src/components/workflow/workflow-viewport";
import { measureUsableCanvas } from "#src/components/workflow/usable-canvas";
import {
  revealCameraTargetAtom,
  revealPlacementRequestAtom,
} from "./reveal-requests";

/**
 * Answers each placement request once: the command palette, an issue, an
 * outline row, a jump between scopes, the review sheet, and a selection that
 * opens the Inspector ask for nodes to be shown. The camera moves the least it
 * must to bring those nodes fully into the usable canvas `measureUsableCanvas`
 * answers, so a node already in view moves nothing. It only calls
 * `setViewport`: no layout runs and no node moves. A request waits until its
 * address shows, the canvas can be placed, and React Flow holds every node it
 * names.
 */
export function useRevealCamera(input: {
  isCanvasPlaced: (workflowId: string) => boolean;
  /** Changes when the canvas shows its first placement, so the hook looks again. */
  isCanvasReady: boolean;
}): {
  /** React Flow `onMoveEnd`: clears the camera's target once it rests there. */
  onMoveEnd: () => void;
} {
  const store = useStore();
  const flowStore = useReactFlowStoreApi();
  const { getNodesBounds, getViewport, setViewport } = useReactFlow<
    WorkflowNode,
    WorkflowEdge
  >();
  const isMobile = useIsMobile();
  const isSized = useViewportStore(
    (state) => state.width > 0 && state.height > 0
  );
  const request = useAtomValue(revealPlacementRequestAtom);
  const address = useAtomValue(activeWorkspaceAddressAtom);
  const isRequestHeld = useNodesStore((state) =>
    (request?.nodeIds ?? []).every((id) => state.nodeLookup.has(id))
  );
  const answeredSequenceRef = useRef(0);
  // How many animations this hook started over one still running. d3 ends
  // each interrupted animation with a move end of its own, which arrives
  // while the newer animation still runs and must not clear its target.
  const interruptedRef = useRef(0);
  // The target belongs to this canvas's camera, so it goes with the canvas.
  useUnmountCleanup(() => store.set(revealCameraTargetAtom, null));

  useAfterPaint(
    [
      request?.sequence ?? 0,
      workspaceAddressId(address),
      isMobile,
      isSized,
      input.isCanvasReady,
      isRequestHeld,
    ].join("|"),
    () => {
      const placement = store.get(revealPlacementRequestAtom);
      const { width, height } = flowStore.viewportStore.getState();
      const active = store.get(activeWorkspaceAddressAtom);
      if (
        placement === null ||
        placement.sequence === answeredSequenceRef.current ||
        placement.addressId !== workspaceAddressId(active) ||
        !isRequestHeld ||
        isMobile ||
        width <= 0 ||
        height <= 0 ||
        !input.isCanvasPlaced(active.workflowId)
      ) {
        return;
      }
      answeredSequenceRef.current = placement.sequence;
      const bounds = getNodesBounds([...placement.nodeIds]);
      if (bounds.width <= 0 || bounds.height <= 0) {
        return;
      }
      const size = { width, height };
      const inFlight = store.get(revealCameraTargetAtom);
      const current = inFlight ?? worldCameraFromViewport(getViewport(), size);
      const usable = measureUsableCanvas({ store, canvas: size });
      const target = worldCameraFromViewport(
        revealViewport({
          viewport: viewportFromWorldCamera(current, size),
          usable,
          bounds,
        }),
        size
      );
      if (!sameWorldCamera(target, current)) {
        if (inFlight !== null) {
          interruptedRef.current += 1;
        }
        store.set(revealCameraTargetAtom, target);
        // React Flow's default `smooth` interpolation zooms out and back in on
        // the way, so the canvas would bounce while keeping its zoom.
        void setViewport(viewportFromWorldCamera(target, size), {
          duration: viewportAnimationDuration(),
          interpolate: "linear",
        });
      }
    }
  );

  return {
    onMoveEnd: () => {
      const target = store.get(revealCameraTargetAtom);
      if (target === null) {
        return;
      }
      const { width, height } = flowStore.viewportStore.getState();
      const rests = sameWorldCamera(
        worldCameraFromViewport(getViewport(), { width, height }),
        target
      );
      // An end away from the target belongs to an animation this hook
      // interrupted, or else to a move something else made, which replaced it.
      if (!rests && interruptedRef.current > 0) {
        interruptedRef.current -= 1;
        return;
      }
      interruptedRef.current = 0;
      store.set(revealCameraTargetAtom, null);
    },
  };
}
