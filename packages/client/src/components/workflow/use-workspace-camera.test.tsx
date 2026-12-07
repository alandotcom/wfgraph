import { act, render } from "@testing-library/react";
import {
  getNodesBounds,
  ReactFlowProvider,
  type ReactFlowState,
  type ReactFlowStoreApi,
  useReactFlowStoreApi,
} from "@xyflow/react";
import { createStore, Provider as JotaiProvider, useAtomValue } from "jotai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  canvasGraphAtom,
  canvasNodesAtom,
  loadWorkflowGraphAtom,
  nodesAtom,
  selectOnlyNodeAtom,
} from "#src/lib/workflow-graph-store";
import type { WorkflowEdge, WorkflowNode } from "#src/lib/workflow-graph-types";
import type { WorkflowRouteSearch } from "#src/lib/workflow-navigation-state";
import { currentWorkflowIdAtom } from "#src/lib/workflow-save-store";
import { showWorkspaceRoute } from "#src/lib/workflow-workspace-navigation.test-support";
import { inspectorCoveredWidthAtom } from "./canvas-reveal/canvas-reveal-state";
import { setViewportWidth } from "#src/lib/viewport-test-support";
import { mountCanvasBox } from "./usable-canvas.test-support";
import { useWorkspaceCamera } from "./use-workspace-camera";

const CANVAS = { width: 1200, height: 800 };
const PHONE_CANVAS = { width: 393, height: 700 };

const NODES: WorkflowNode[] = [
  {
    id: "g",
    type: "group",
    position: { x: 0, y: 0 },
    data: { label: "Group", type: "group" },
  },
  {
    id: "a",
    type: "action",
    parentId: "g",
    position: { x: 12, y: 48 },
    data: { label: "a", type: "action" },
  },
  {
    id: "b",
    type: "action",
    parentId: "g",
    position: { x: 12, y: 144 },
    data: { label: "b", type: "action" },
  },
];

type Viewport = { x: number; y: number; zoom: number };
type CanvasSize = { width: number; height: number };

/**
 * The hook inside a real React Flow store whose `panZoom` records each
 * `setViewport` and applies it at once, with every workflow already placed. The
 * painted nodes are the ones the canvas paints for the active scope.
 */
function renderCamera(
  graph: { nodes: WorkflowNode[]; edges: WorkflowEdge[] } = {
    nodes: NODES,
    edges: [],
  }
) {
  const store = createStore();
  store.set(currentWorkflowIdAtom, "wf_1");
  store.set(loadWorkflowGraphAtom, graph);
  showWorkspaceRoute(store, {});

  const moves: Viewport[] = [];
  let flow: ReactFlowStoreApi | null = null;
  let camera: ReturnType<typeof useWorkspaceCamera> | null = null;

  function Harness() {
    flow = useReactFlowStoreApi();
    const painted = useAtomValue(canvasGraphAtom);
    camera = useWorkspaceCamera({
      isCanvasPlaced: () => true,
      paintedNodes: painted.nodes,
    });
    return null;
  }

  render(
    <JotaiProvider store={store}>
      <ReactFlowProvider
        initialHeight={CANVAS.height}
        initialWidth={CANVAS.width}
      >
        <Harness />
      </ReactFlowProvider>
    </JotaiProvider>
  );

  const flowState = () => {
    if (!flow) {
      throw new Error("the React Flow store did not mount");
    }
    return flow;
  };
  flowState().optionsStore.setState({
    panZoom: {
      setViewport: vi.fn(async (viewport: Viewport) => {
        moves.push(viewport);
        flowState().viewportStore.setState({
          transform: [viewport.x, viewport.y, viewport.zoom],
        });
        return { k: viewport.zoom, x: viewport.x, y: viewport.y };
      }),
    } as unknown as ReactFlowState["panZoom"],
  });

  return {
    store,
    moves,
    flow: flowState,
    show: async (search: WorkflowRouteSearch) => {
      await act(async () => {
        showWorkspaceRoute(store, search);
      });
    },
    /** A person panning to `viewport`, ending the move. */
    pan: async (viewport: Viewport) => {
      await act(async () => {
        flowState().viewportStore.setState({
          transform: [viewport.x, viewport.y, viewport.zoom],
        });
        camera?.onMoveEnd();
      });
    },
    /**
     * Happy-dom's media query listener starts out believing the query does not
     * match, so the first move below `md` from a wide viewport reports no
     * change. One narrow and wide round trip puts the listener in step.
     */
    settleViewportListener: async () => {
      await act(async () => {
        setViewportWidth(390);
        setViewportWidth(1440);
      });
    },
    /** The media query answering for a window `width` pixels wide. */
    resize: async (width: number) => {
      await act(async () => {
        setViewportWidth(width);
      });
    },
    /**
     * React Flow measuring the canvas at `size`, which a browser reports after
     * the media query.
     */
    measureCanvas: async (size: CanvasSize) => {
      await act(async () => {
        flowState().viewportStore.setState(size);
      });
    },
    /**
     * The media query and React Flow's canvas size changing in one commit, as
     * a browser delivers them when the window jumps between layouts.
     */
    resizeAndMeasure: async (width: number, size: CanvasSize) => {
      await act(async () => {
        setViewportWidth(width);
        flowState().viewportStore.setState(size);
      });
    },
    viewport: (): Viewport => {
      const [x, y, zoom] = flowState().viewportStore.getState().transform;
      return { x, y, zoom };
    },
  };
}

beforeEach(() => {
  setViewportWidth(1440);
});

// The viewport is shared by every test file in this worker, and a later file
// that renders the Reveal navigation reads a phone width as the mobile layout.
afterEach(() => {
  setViewportWidth(1440);
});

/** Whether any part of `node`'s card is inside `canvas` at `viewport`. */
function onScreen(
  node: WorkflowNode,
  viewport: Viewport,
  canvas: CanvasSize = CANVAS
): boolean {
  const left = node.position.x * viewport.zoom + viewport.x;
  const top = node.position.y * viewport.zoom + viewport.y;
  const width = (node.width ?? 0) * viewport.zoom;
  const height = (node.height ?? 0) * viewport.zoom;
  return (
    left < canvas.width &&
    left + width > 0 &&
    top < canvas.height &&
    top + height > 0
  );
}

describe("useWorkspaceCamera with Groups drawn in place", () => {
  it("keeps separate desktop and mobile cameras over the same stored Group positions", async () => {
    const camera = renderCamera({
      nodes: NODES,
      edges: [{ id: "a-b", source: "a", target: "b" }],
    });
    await camera.settleViewportListener();
    const stored = camera.store.get(nodesAtom);
    const desktop = { x: 300, y: 200, zoom: 1.2 };
    await camera.pan(desktop);

    await camera.resize(390);
    const mobileNodes = camera.store.get(canvasGraphAtom).nodes;
    for (const member of stored.filter((node) => node.parentId === "g")) {
      expect(
        mobileNodes.find((node) => node.id === member.id)?.position
      ).toEqual(member.position);
    }
    expect(camera.viewport()).not.toEqual(desktop);
    expect(mobileNodes.every((node) => onScreen(node, camera.viewport()))).toBe(
      true
    );
    const mobile = { x: -40, y: 10, zoom: 0.7 };
    await camera.pan(mobile);

    const expectViewport = (expected: Viewport) => {
      expect(camera.viewport().x).toBeCloseTo(expected.x);
      expect(camera.viewport().y).toBeCloseTo(expected.y);
      expect(camera.viewport().zoom).toBeCloseTo(expected.zoom);
    };
    await camera.resize(1440);
    expectViewport(desktop);
    await camera.resize(390);
    expectViewport(mobile);
    expect(camera.store.get(nodesAtom)).toBe(stored);
  });

  it("leaves a workspace switch with no saved camera to the canvas", async () => {
    const camera = renderCamera();
    await camera.show({ view: "runs" });
    expect(camera.moves).toEqual([]);
  });
});

describe("useWorkspaceCamera across a form factor change", () => {
  const expectViewport = (actual: Viewport, expected: Viewport) => {
    expect(actual.x).toBeCloseTo(expected.x);
    expect(actual.y).toBeCloseTo(expected.y);
    expect(actual.zoom).toBeCloseTo(expected.zoom);
  };

  it("fits the overview on a first phone visit once the phone canvas is measured", async () => {
    const camera = renderCamera();
    await camera.settleViewportListener();
    await camera.pan({ x: 5000, y: 3000, zoom: 1 });

    await camera.resize(393);
    await camera.measureCanvas(PHONE_CANVAS);

    expect(
      camera.store
        .get(canvasNodesAtom)
        .every((node) => onScreen(node, camera.viewport(), PHONE_CANVAS))
    ).toBe(true);
  });

  it("restores each form factor's camera when the new canvas size arrives after the form factor", async () => {
    const camera = renderCamera();
    await camera.settleViewportListener();
    const desktop = { x: 500, y: 300, zoom: 1 };
    await camera.pan(desktop);
    await camera.resize(393);
    await camera.measureCanvas(PHONE_CANVAS);
    const phone = { x: 40, y: 120, zoom: 0.6 };
    await camera.pan(phone);

    await camera.resize(1440);
    await camera.measureCanvas(CANVAS);
    expectViewport(camera.viewport(), desktop);

    await camera.resize(393);
    await camera.measureCanvas(PHONE_CANVAS);
    expectViewport(camera.viewport(), phone);
  });

  it("fits the graph clear of the agent's panel and the Inspector card when a phone widens with a step selected", async () => {
    // Two cards side by side, wide enough that a fit over the whole canvas
    // reaches under the panel and the Inspector card.
    const cards: WorkflowNode[] = [
      {
        id: "left",
        type: "action",
        position: { x: 0, y: 0 },
        width: 192,
        height: 112,
        data: { label: "left", type: "action" },
      },
      {
        id: "right",
        type: "action",
        position: { x: 300, y: 0 },
        width: 192,
        height: 112,
        data: { label: "right", type: "action" },
      },
    ];
    setViewportWidth(390);
    const camera = renderCamera({ nodes: cards, edges: [] });
    await camera.measureCanvas(PHONE_CANVAS);
    await act(async () => {
      camera.store.set(selectOnlyNodeAtom, "right");
    });
    const inspectorWidth = camera.store.get(inspectorCoveredWidthAtom);
    expect(inspectorWidth).toBeGreaterThan(0);
    // The panel sits 8px left of the card, 400px wide.
    const panelLeft = CANVAS.width - inspectorWidth - 8 - 400;
    const unmount = mountCanvasBox({
      canvas: CANVAS,
      agentPanel: { x: panelLeft, y: 232, width: 400, height: 560 },
    });
    try {
      const movesBefore = camera.moves.length;
      await camera.resizeAndMeasure(1440, CANVAS);

      expect(camera.moves).toHaveLength(movesBefore + 1);
      const viewport = camera.viewport();
      const bounds = getNodesBounds(cards);
      const left = viewport.x + bounds.x * viewport.zoom;
      const right = viewport.x + (bounds.x + bounds.width) * viewport.zoom;
      expect(left).toBeGreaterThanOrEqual(0);
      expect(right).toBeLessThanOrEqual(panelLeft);
    } finally {
      unmount();
    }
  });

  it("restores each form factor's camera when the new canvas size arrives with the form factor", async () => {
    const camera = renderCamera();
    await camera.settleViewportListener();
    const desktop = { x: 500, y: 300, zoom: 1 };
    await camera.pan(desktop);
    await camera.resizeAndMeasure(393, PHONE_CANVAS);
    const phone = { x: 40, y: 120, zoom: 0.6 };
    await camera.pan(phone);

    await camera.resizeAndMeasure(1440, CANVAS);
    expectViewport(camera.viewport(), desktop);

    await camera.resizeAndMeasure(393, PHONE_CANVAS);
    expectViewport(camera.viewport(), phone);
  });
});
