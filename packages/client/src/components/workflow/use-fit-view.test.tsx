import { render } from "@testing-library/react";
import {
  getNodesBounds,
  type Node,
  ReactFlowProvider,
  type ReactFlowState,
  useStoreApi,
} from "@xyflow/react";
import { createStore, Provider as JotaiProvider } from "jotai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setViewportWidth } from "#src/lib/viewport-test-support";
import { CANVAS_SLOTS } from "./usable-canvas";
import {
  canvasDomRect,
  editorStore,
  mountCanvasBox,
} from "./usable-canvas.test-support";
import { useFitView } from "./use-fit-view";
import { fitViewport } from "./workflow-viewport";

const CANVAS = { width: 1200, height: 800 };

type Viewport = { x: number; y: number; zoom: number };

function card(id: string, x: number, hidden = false): Node {
  return {
    id,
    position: { x, y: 0 },
    width: 192,
    height: 112,
    hidden,
    data: {},
  };
}

/**
 * The hook inside a real React Flow store `canvas` in size holding `nodes`
 * and the editor's Jotai `store`. Answers the fit function and each `setViewport` the React
 * Flow pan and zoom received, with its duration.
 */
function renderFitView(
  nodes: Node[],
  store: ReturnType<typeof createStore> = createStore(),
  canvas: { width: number; height: number } = CANVAS
) {
  const mounted: {
    fit?: (duration: number) => void;
    flow?: { setState: (state: Partial<ReactFlowState>) => void };
  } = {};

  function Harness() {
    mounted.flow = useStoreApi();
    mounted.fit = useFitView();
    return null;
  }

  render(
    <JotaiProvider store={store}>
      <ReactFlowProvider
        initialHeight={canvas.height}
        initialNodes={nodes}
        initialWidth={canvas.width}
      >
        <Harness />
      </ReactFlowProvider>
    </JotaiProvider>
  );

  const { fit, flow } = mounted;
  if (!fit || !flow) {
    throw new Error("the hook did not mount");
  }
  const moves: { viewport: Viewport; duration: number | undefined }[] = [];
  flow.setState({
    panZoom: {
      setViewport: vi.fn(
        async (viewport: Viewport, options?: { duration?: number }) => {
          moves.push({ viewport, duration: options?.duration });
          return { k: viewport.zoom, x: viewport.x, y: viewport.y };
        }
      ),
    } as unknown as ReactFlowState["panZoom"],
  });
  return { fit, moves };
}

// The viewport is shared by every test file in this worker, and the Inspector
// card counts only at desktop widths.
beforeEach(() => {
  setViewportWidth(1440);
});

afterEach(() => {
  setViewportWidth(1440);
});

describe("useFitView", () => {
  it("fits the nodes React Flow shows inside the usable canvas, over the duration it is given", () => {
    const shown = [card("a", 0), card("b", 400)];
    const camera = renderFitView([...shown, card("hidden", 5000, true)]);

    camera.fit(240);

    expect(camera.moves).toEqual([
      {
        viewport: fitViewport({
          usable: { x: 0, y: 0, ...CANVAS },
          graphBounds: getNodesBounds(shown),
        }),
        duration: 240,
      },
    ]);
  });

  it("fits the nodes right of the agent's column and the zoom controls past it, and left of the open Inspector card", () => {
    const shown = [card("a", 0), card("b", 400)];
    const unmount = mountCanvasBox({
      canvas: CANVAS,
      agentColumn: { x: 0, y: 0, width: 360, height: CANVAS.height },
      controls: { x: 376, y: 650, width: 28, height: 140 },
    });
    try {
      const camera = renderFitView(shown, editorStore({ inspectorOpen: true }));

      camera.fit(0);

      // The column ends at 360 and the controls past it at 404; the Inspector
      // card covers the right 348 of the 1200.
      expect(camera.moves).toEqual([
        {
          viewport: fitViewport({
            usable: { x: 404, y: 0, width: 1200 - 348 - 404, height: 800 },
            graphBounds: getNodesBounds(shown),
          }),
          duration: 0,
        },
      ]);
    } finally {
      unmount();
    }
  });

  it("fits the nodes above a phone's summary sheet", () => {
    setViewportWidth(390);
    const phone = { width: 390, height: 800 };
    const shown = [card("a", 0), card("b", 400)];
    const unmount = mountCanvasBox({ canvas: phone });
    const sheet = document.createElement("section");
    sheet.dataset.slot = CANVAS_SLOTS.mobileSheet;
    sheet.getBoundingClientRect = () =>
      canvasDomRect({ x: 0, y: 420, width: phone.width, height: 380 });
    document.body.append(sheet);
    try {
      const camera = renderFitView(shown, createStore(), phone);

      camera.fit(0);

      expect(camera.moves).toEqual([
        {
          viewport: fitViewport({
            usable: { x: 0, y: 0, width: 390, height: 420 },
            graphBounds: getNodesBounds(shown),
          }),
          duration: 0,
        },
      ]);
    } finally {
      sheet.remove();
      unmount();
    }
  });

  it("fits the nodes in the whole canvas when a phone's sheet leaves too little room above it", () => {
    setViewportWidth(390);
    const phone = { width: 390, height: 800 };
    const shown = [card("a", 0), card("b", 400)];
    const unmount = mountCanvasBox({ canvas: phone });
    const sheet = document.createElement("section");
    sheet.dataset.slot = CANVAS_SLOTS.mobileSheet;
    sheet.getBoundingClientRect = () => canvasDomRect({ x: 0, y: 0, ...phone });
    document.body.append(sheet);
    try {
      const camera = renderFitView(shown, createStore(), phone);

      camera.fit(0);

      expect(camera.moves).toEqual([
        {
          viewport: fitViewport({
            usable: { x: 0, y: 0, ...phone },
            graphBounds: getNodesBounds(shown),
          }),
          duration: 0,
        },
      ]);
    } finally {
      sheet.remove();
      unmount();
    }
  });

  it("moves nothing when the canvas holds no node", () => {
    const camera = renderFitView([]);

    camera.fit(240);

    expect(camera.moves).toEqual([]);
  });
});
