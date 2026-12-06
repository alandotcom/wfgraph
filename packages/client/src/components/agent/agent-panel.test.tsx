import { act, fireEvent, render, screen } from "@testing-library/react";
import { ReactFlowProvider } from "@xyflow/react";
import { Provider as JotaiProvider } from "jotai";
import { afterEach, describe, expect, it } from "vitest";
import {
  revealCameraTargetAtom,
  revealPlacementRequestAtom,
} from "#src/components/workflow/canvas-reveal/reveal-requests";
import { worldCameraFromViewport } from "#src/components/workflow/workflow-viewport";
import { CANVAS_SLOTS } from "#src/components/workflow/usable-canvas";
import { editorStore } from "#src/components/workflow/usable-canvas.test-support";
import { selectOnlyNodeAtom } from "#src/lib/workflow-graph-store";
import { dismissInspectorAtom } from "#src/components/workflow/canvas-reveal/canvas-reveal-state";
import {
  closeReviewPageAtom,
  openReviewPageAtom,
} from "#src/lib/workflow-review-store";
import { AgentPanelFrame } from "./agent-panel";
import { AGENT_PANEL_HEADER_SLOT } from "./agent-panel-move";

type Store = ReturnType<typeof editorStore>;

/** A viewport box `left` to `right` across and `top` to `bottom` down. */
function box(input: {
  left: number;
  top: number;
  right: number;
  bottom: number;
}): DOMRect {
  return new DOMRect(
    input.left,
    input.top,
    input.right - input.left,
    input.bottom - input.top
  );
}

/** The canvas box laid out at 1200 by 800 from the viewport's top left. */
const CANVAS_BOX = box({ left: 0, top: 0, right: 1200, bottom: 800 });

/**
 * The panel frame inside a canvas box holding one card, `a`, at `card`.
 * Answers the store, a way to show or tuck the panel, and the panel itself.
 * `show` takes whether the panel is open and, while it is, whether it shows
 * over the canvas, which it does not while grown into the expanded dialog.
 */
function renderPanel(input: {
  store: Store;
  shown: boolean;
  card: DOMRect;
  canvasWidth?: number;
  onEscape?: () => void;
}) {
  const view = (open: boolean, shown = open) => (
    <JotaiProvider store={input.store}>
      <ReactFlowProvider
        initialHeight={800}
        initialWidth={input.canvasWidth ?? 1200}
      >
        <div data-slot={CANVAS_SLOTS.canvasBox}>
          <div className="react-flow__node" data-id="a" />
          <AgentPanelFrame onEscape={input.onEscape} open={open} shown={shown}>
            <div data-slot={AGENT_PANEL_HEADER_SLOT}>
              <h2>Agent</h2>
              <button type="button">Minimize</button>
            </div>
            <span>Conversation</span>
          </AgentPanelFrame>
        </div>
      </ReactFlowProvider>
    </JotaiProvider>
  );
  const { container, rerender } = render(view(input.shown));
  const canvasBox = container.querySelector<HTMLElement>(
    `[data-slot="${CANVAS_SLOTS.canvasBox}"]`
  );
  const card = container.querySelector<HTMLElement>(".react-flow__node");
  const panel = container.querySelector<HTMLElement>(
    `[data-slot="${CANVAS_SLOTS.agentPanel}"]`
  );
  if (canvasBox === null || card === null || panel === null) {
    throw new Error("the panel did not render");
  }
  canvasBox.getBoundingClientRect = () => CANVAS_BOX;
  card.getBoundingClientRect = () => input.card;
  panel.setPointerCapture = () => {};
  return {
    panel,
    show: (open: boolean, shown = open) =>
      act(() => rerender(view(open, shown))),
  };
}

describe("AgentPanelFrame", () => {
  afterEach(() => {
    localStorage.clear();
  });

  it("sits 8px inside the canvas's right edge, and 8px left of the open Inspector card", () => {
    const store = editorStore({ inspectorOpen: false });
    const { panel } = renderPanel({
      store,
      shown: true,
      card: box({ left: 0, top: 0, right: 10, bottom: 10 }),
    });
    // 400 by 560, 8px inside the 1200 by 800 canvas box's right and bottom.
    expect(panel.style.left).toBe("792px");
    expect(panel.style.top).toBe("232px");
    expect(panel.style.width).toBe("400px");
    expect(panel.style.height).toBe("560px");

    // The card is 340px wide, 8px inside the canvas's right edge. Beside it
    // the panel keeps its 320px minimum, though that leaves the graph less
    // than 240px past the outline.
    act(() => store.set(selectOnlyNodeAtom, "a"));
    expect(panel.style.left).toBe("524px");
    expect(panel.style.width).toBe("320px");
  });

  it("narrows beside the opening Inspector card to keep room for the graph, and widens again as it closes", () => {
    localStorage.setItem(
      "wfgraph:agent-panel",
      JSON.stringify({ open: true, width: 599, height: 560 })
    );
    const store = editorStore({ inspectorOpen: false });
    // The canvas box of a 1440 by 900 window.
    const { panel } = renderPanel({
      store,
      shown: true,
      card: box({ left: 0, top: 0, right: 10, bottom: 10 }),
      canvasWidth: 1414,
    });
    expect(panel.style.width).toBe("599px");

    // 1414 less the 348px card, two 8px gaps, the 300px outline and 240px
    // for the graph leaves 510px.
    act(() => store.set(selectOnlyNodeAtom, "a"));
    expect(panel.style.left).toBe("548px");
    expect(panel.style.width).toBe("510px");
    // Only the drawn width narrows; the stored one stays the person's.
    expect(
      JSON.parse(localStorage.getItem("wfgraph:agent-panel") ?? "{}")
    ).toMatchObject({ width: 599 });

    act(() => store.set(dismissInspectorAtom));
    expect(panel.style.width).toBe("599px");
  });

  it("hides while the review sheet leaves it no room, and comes back as the sheet closes", () => {
    const store = editorStore({ inspectorOpen: false });
    // At a 1440 window, 1414 less the 648px review sheet, two 8px gaps, the
    // 300px outline and 240px for the graph leaves 210px, short of 320px.
    const narrow = renderPanel({
      store,
      shown: true,
      card: box({ left: 0, top: 0, right: 10, bottom: 10 }),
      canvasWidth: 1414,
    });
    act(() =>
      store.set(openReviewPageAtom, {
        workflowId: "wf_1",
        page: { kind: "history" },
      })
    );
    expect(narrow.panel.hidden).toBe(true);
    expect(narrow.panel.inert).toBe(true);

    act(() => store.set(closeReviewPageAtom, "wf_1"));
    expect(narrow.panel.hidden).toBe(false);
  });

  it("stays beside a review sheet that leaves it room", () => {
    const store = editorStore({ inspectorOpen: false });
    const { panel } = renderPanel({
      store,
      shown: true,
      card: box({ left: 0, top: 0, right: 10, bottom: 10 }),
      canvasWidth: 1600,
    });
    act(() =>
      store.set(openReviewPageAtom, {
        workflowId: "wf_1",
        page: { kind: "history" },
      })
    );
    expect(panel.hidden).toBe(false);
    // 1600 less the 648px sheet, two 8px gaps, the outline and 240px leaves
    // 396px.
    expect(panel.style.left).toBe("548px");
    expect(panel.style.width).toBe("396px");
  });

  it("stays mounted, hidden and inert, while tucked", () => {
    const { panel, show } = renderPanel({
      store: editorStore({ inspectorOpen: false }),
      shown: false,
      card: box({ left: 0, top: 0, right: 10, bottom: 10 }),
    });
    expect(panel.hidden).toBe(true);
    expect(panel.inert).toBe(true);
    expect(panel.textContent).toContain("Conversation");

    show(true);
    expect(panel.hidden).toBe(false);
    expect(panel.inert).toBe(false);
  });

  it("moves the camera once for the cards it covers as it opens", () => {
    const store = editorStore({ inspectorOpen: false });
    const { show } = renderPanel({
      store,
      shown: false,
      card: box({ left: 900, top: 300, right: 1100, bottom: 400 }),
    });
    const before = store.get(revealPlacementRequestAtom)?.sequence ?? 0;

    show(true);

    expect(store.get(revealPlacementRequestAtom)).toMatchObject({
      nodeIds: ["a"],
      sequence: before + 1,
    });
  });

  it("moves no camera as the expanded dialog collapses back into it", () => {
    const store = editorStore({ inspectorOpen: false });
    const { show } = renderPanel({
      store,
      shown: true,
      card: box({ left: 900, top: 300, right: 1100, bottom: 400 }),
    });
    const before = store.get(revealPlacementRequestAtom);

    show(true, false);
    show(true);

    expect(store.get(revealPlacementRequestAtom)).toBe(before);
  });

  it("moves no camera as it opens over no card, or when the workflow opens with it open", () => {
    const store = editorStore({ inspectorOpen: false });
    const clear = renderPanel({
      store,
      shown: false,
      card: box({ left: 100, top: 100, right: 300, bottom: 200 }),
    });
    const before = store.get(revealPlacementRequestAtom);
    clear.show(true);
    expect(store.get(revealPlacementRequestAtom)).toBe(before);

    // The opening camera keeps cards clear of a panel that is already open.
    const covered = renderPanel({
      store,
      shown: true,
      card: box({ left: 900, top: 300, right: 1100, bottom: 400 }),
    });
    covered.show(true);
    expect(store.get(revealPlacementRequestAtom)).toBe(before);
  });
});

describe("resizing the agent's panel", () => {
  afterEach(() => {
    localStorage.clear();
  });

  /** The record the panel stores in this browser, read back. */
  function storedLayout(): Record<string, unknown> {
    return JSON.parse(localStorage.getItem("wfgraph:agent-panel") ?? "{}");
  }

  /** The focusable edge that resizes `axis`, ready to capture the pointer. */
  function edge(axis: "width" | "height"): HTMLElement {
    const handle = screen.getByRole("separator", {
      name: `Resize the agent panel's ${axis}`,
    });
    handle.setPointerCapture = () => {};
    return handle;
  }

  function renderOpenPanel(
    card = box({ left: 0, top: 0, right: 10, bottom: 10 })
  ) {
    const store = editorStore({ inspectorOpen: false });
    const view = renderPanel({ store, shown: true, card });
    const width = () => view.panel.style.width;
    const height = () => view.panel.style.height;
    return { store, width, height, ...view };
  }

  it("moves an edge by 16px per arrow key, 64px with Shift, and to its least and most with Home and End", () => {
    const { width, height } = renderOpenPanel();
    const widthEdge = edge("width");
    act(() => widthEdge.focus());
    expect(widthEdge.getAttribute("aria-orientation")).toBe("vertical");
    expect(widthEdge.getAttribute("aria-valuemin")).toBe("320");
    expect(widthEdge.getAttribute("aria-valuenow")).toBe("400");
    // Half the 1200px canvas box.
    expect(widthEdge.getAttribute("aria-valuemax")).toBe("600");

    // The inner edge is the left one, so Left widens the panel.
    fireEvent.keyDown(widthEdge, { key: "ArrowLeft" });
    fireEvent.keyUp(widthEdge, { key: "ArrowLeft" });
    expect(width()).toBe("416px");
    fireEvent.keyDown(widthEdge, { key: "ArrowRight", shiftKey: true });
    fireEvent.keyUp(widthEdge, { key: "ArrowRight" });
    expect(width()).toBe("352px");
    fireEvent.keyDown(widthEdge, { key: "Home" });
    fireEvent.keyUp(widthEdge, { key: "Home" });
    expect(width()).toBe("320px");
    fireEvent.keyDown(widthEdge, { key: "End" });
    fireEvent.keyUp(widthEdge, { key: "End" });
    expect(width()).toBe("600px");

    const heightEdge = edge("height");
    expect(heightEdge.getAttribute("aria-orientation")).toBe("horizontal");
    fireEvent.keyDown(heightEdge, { key: "ArrowUp" });
    fireEvent.keyUp(heightEdge, { key: "ArrowUp" });
    expect(height()).toBe("576px");
    // The 800px canvas box less 8px above and below.
    fireEvent.keyDown(heightEdge, { key: "End" });
    fireEvent.keyUp(heightEdge, { key: "End" });
    expect(height()).toBe("784px");

    expect(storedLayout()).toMatchObject({ width: 600, height: 784 });
  });

  it("stores a key resize when focus leaves the edge before the key comes up", () => {
    const { width } = renderOpenPanel();
    const widthEdge = edge("width");
    act(() => widthEdge.focus());

    fireEvent.keyDown(widthEdge, { key: "ArrowLeft" });
    act(() => widthEdge.blur());

    expect(width()).toBe("416px");
    expect(storedLayout()).toMatchObject({ width: 416 });
  });

  it("stores a drag once the pointer lets go, and moves the camera once for the cards it grew over", () => {
    const { store, width } = renderOpenPanel(
      box({ left: 700, top: 300, right: 760, bottom: 380 })
    );
    const widthEdge = edge("width");
    const before = store.get(revealPlacementRequestAtom);

    fireEvent.pointerDown(widthEdge, { button: 0, clientX: 792, pointerId: 1 });
    fireEvent.pointerMove(widthEdge, { clientX: 742, pointerId: 1 });
    fireEvent.pointerMove(widthEdge, { clientX: 692, pointerId: 1 });
    // Nothing is stored and the camera holds still while the drag goes on.
    expect(width()).toBe("500px");
    expect(localStorage.getItem("wfgraph:agent-panel")).toBeNull();
    expect(store.get(revealPlacementRequestAtom)).toBe(before);

    fireEvent.lostPointerCapture(widthEdge, { pointerId: 1 });

    expect(storedLayout()).toMatchObject({ width: 500, height: 560 });
    expect(store.get(revealPlacementRequestAtom)?.nodeIds).toEqual(["a"]);
  });

  it("stores a drag released before the panel draws its first move", () => {
    const { width } = renderOpenPanel();
    const widthEdge = edge("width");

    fireEvent.pointerDown(widthEdge, { button: 0, clientX: 792, pointerId: 1 });
    // One batch: the release reads what the move set, with no render between.
    act(() => {
      fireEvent.pointerMove(widthEdge, { clientX: 742, pointerId: 1 });
      fireEvent.lostPointerCapture(widthEdge, { pointerId: 1 });
    });

    expect(width()).toBe("450px");
    expect(storedLayout()).toMatchObject({ width: 450 });
  });

  it("measures the cards it grew over where the camera's move will leave them", () => {
    // A card above the panel, which the camera is moving 400px to the left,
    // clear of where the taller panel will reach.
    const { store } = renderOpenPanel(
      box({ left: 900, top: 100, right: 1100, bottom: 200 })
    );
    act(() =>
      store.set(
        revealCameraTargetAtom,
        worldCameraFromViewport(
          { x: -400, y: 0, zoom: 1 },
          { width: 1200, height: 800 }
        )
      )
    );
    const heightEdge = edge("height");
    const before = store.get(revealPlacementRequestAtom);

    fireEvent.pointerDown(heightEdge, {
      button: 0,
      clientY: 232,
      pointerId: 1,
    });
    fireEvent.pointerMove(heightEdge, { clientY: 100, pointerId: 1 });
    fireEvent.lostPointerCapture(heightEdge, { pointerId: 1 });

    expect(storedLayout()).toMatchObject({ height: 692 });
    expect(store.get(revealPlacementRequestAtom)).toBe(before);
  });

  it("moves no camera when the panel shrinks", () => {
    const { store } = renderOpenPanel(
      box({ left: 900, top: 300, right: 960, bottom: 380 })
    );
    const heightEdge = edge("height");
    const before = store.get(revealPlacementRequestAtom);

    fireEvent.pointerDown(heightEdge, {
      button: 0,
      clientY: 232,
      pointerId: 1,
    });
    fireEvent.pointerMove(heightEdge, { clientY: 332, pointerId: 1 });
    fireEvent.lostPointerCapture(heightEdge, { pointerId: 1 });

    expect(storedLayout()).toMatchObject({ height: 460 });
    expect(store.get(revealPlacementRequestAtom)).toBe(before);
  });

  it("changes both lengths from the inner top corner, each held to its bounds", () => {
    const { width, height } = renderOpenPanel();
    const corner = document.querySelector<HTMLElement>(
      '[data-slot="agent-panel-resize-corner"]'
    );
    if (corner === null) {
      throw new Error("the panel has no corner handle");
    }
    corner.setPointerCapture = () => {};

    fireEvent.pointerDown(corner, {
      button: 0,
      clientX: 792,
      clientY: 232,
      pointerId: 1,
    });
    fireEvent.pointerMove(corner, { clientX: 0, clientY: 600, pointerId: 1 });
    fireEvent.lostPointerCapture(corner, { pointerId: 1 });

    expect(width()).toBe("600px");
    expect(height()).toBe("320px");
  });

  it("reads a stored size back held to the panel's minimum", () => {
    localStorage.setItem(
      "wfgraph:agent-panel",
      JSON.stringify({ open: true, width: 100, height: "tall" })
    );
    const { width, height } = renderOpenPanel();
    expect(width()).toBe("320px");
    expect(height()).toBe("560px");
  });
});

describe("moving the agent's panel between corners", () => {
  afterEach(() => {
    localStorage.clear();
  });

  function renderOpenPanel(
    card = box({ left: 0, top: 0, right: 10, bottom: 10 })
  ) {
    const store = editorStore({ inspectorOpen: false });
    const view = renderPanel({ store, shown: true, card });
    const title = screen.getByRole("heading", { name: "Agent" });
    return { store, title, ...view };
  }

  function storedCorner(): unknown {
    return JSON.parse(localStorage.getItem("wfgraph:agent-panel") ?? "{}")
      .corner;
  }

  it("follows a drag on its header and snaps to the nearer bottom-left corner, past the zoom controls", () => {
    const { store, panel, title } = renderOpenPanel();
    expect(panel.dataset.corner).toBe("right");
    const before = store.get(revealPlacementRequestAtom);

    fireEvent.pointerDown(title, {
      button: 0,
      clientX: 1000,
      clientY: 250,
      pointerId: 1,
    });
    fireEvent.pointerMove(title, { clientX: 700, clientY: 240, pointerId: 1 });
    fireEvent.pointerMove(title, { clientX: 400, clientY: 230, pointerId: 1 });
    // The panel rides a transform while the drag goes on; nothing is stored
    // and the camera holds still.
    expect(panel.style.transform).toBe("translate(-600px, -20px)");
    expect(localStorage.getItem("wfgraph:agent-panel")).toBeNull();
    expect(store.get(revealPlacementRequestAtom)).toBe(before);

    fireEvent.lostPointerCapture(title, { pointerId: 1 });

    expect(panel.dataset.corner).toBe("left");
    expect(panel.style.transform).toBe("");
    // React Flow's 15px margin, the 28px zoom controls, and the gap.
    expect(panel.style.left).toBe("51px");
    expect(storedCorner()).toBe("left");
    // The width edge is now the right one, so Right widens the panel.
    const widthEdge = screen.getByRole("separator", {
      name: "Resize the agent panel's width",
    });
    act(() => widthEdge.focus());
    fireEvent.keyDown(widthEdge, { key: "ArrowRight" });
    fireEvent.keyUp(widthEdge, { key: "ArrowRight" });
    expect(panel.style.width).toBe("416px");
  });

  it("stays in its corner when dropped nearer it, and a press that does not travel moves nothing", () => {
    const { panel, title } = renderOpenPanel();

    fireEvent.pointerDown(title, {
      button: 0,
      clientX: 1000,
      clientY: 250,
      pointerId: 1,
    });
    fireEvent.pointerMove(title, { clientX: 1002, clientY: 251, pointerId: 1 });
    expect(panel.style.transform).toBe("");
    fireEvent.lostPointerCapture(title, { pointerId: 1 });

    fireEvent.pointerDown(title, {
      button: 0,
      clientX: 1000,
      clientY: 250,
      pointerId: 1,
    });
    fireEvent.pointerMove(title, { clientX: 850, clientY: 250, pointerId: 1 });
    fireEvent.lostPointerCapture(title, { pointerId: 1 });

    expect(panel.dataset.corner).toBe("right");
    expect(panel.style.transform).toBe("");
    expect(storedCorner()).toBeUndefined();
  });

  it("snaps a move released before the panel draws it", () => {
    const { panel, title } = renderOpenPanel();

    fireEvent.pointerDown(title, {
      button: 0,
      clientX: 1000,
      clientY: 250,
      pointerId: 1,
    });
    // One batch: the release reads what the move set, with no render between.
    act(() => {
      fireEvent.pointerMove(title, {
        clientX: 300,
        clientY: 250,
        pointerId: 1,
      });
      fireEvent.lostPointerCapture(title, { pointerId: 1 });
    });

    expect(panel.dataset.corner).toBe("left");
    expect(storedCorner()).toBe("left");
  });

  it("leaves a press on a header control to the control", () => {
    const { panel } = renderOpenPanel();
    const minimize = screen.getByRole("button", { name: "Minimize" });

    fireEvent.pointerDown(minimize, {
      button: 0,
      clientX: 1180,
      clientY: 250,
      pointerId: 1,
    });
    fireEvent.pointerMove(minimize, {
      clientX: 300,
      clientY: 250,
      pointerId: 1,
    });

    expect(panel.style.transform).toBe("");
  });

  it("moves the camera once, after the move, for the cards it covers in its new corner", () => {
    const { store, title } = renderOpenPanel(
      box({ left: 100, top: 300, right: 200, bottom: 380 })
    );
    const before = store.get(revealPlacementRequestAtom)?.sequence ?? 0;

    fireEvent.pointerDown(title, {
      button: 0,
      clientX: 1000,
      clientY: 250,
      pointerId: 1,
    });
    fireEvent.pointerMove(title, { clientX: 300, clientY: 250, pointerId: 1 });
    expect(store.get(revealPlacementRequestAtom)?.sequence ?? 0).toBe(before);
    fireEvent.lostPointerCapture(title, { pointerId: 1 });

    expect(store.get(revealPlacementRequestAtom)).toMatchObject({
      nodeIds: ["a"],
      sequence: before + 1,
    });
  });

  it("opens in the corner this browser stored", () => {
    localStorage.setItem(
      "wfgraph:agent-panel",
      JSON.stringify({ open: true, corner: "left" })
    );
    const { panel } = renderOpenPanel();
    expect(panel.dataset.corner).toBe("left");
  });

  it("invokes onEscape when Escape is pressed while focused on a resize separator", () => {
    const store = editorStore({ inspectorOpen: false });
    let escaped = 0;
    renderPanel({
      store,
      shown: true,
      card: box({ left: 100, top: 100, right: 200, bottom: 180 }),
      onEscape: () => {
        escaped += 1;
      },
    });
    const widthHandle = screen.getByRole("separator", {
      name: "Resize the agent panel's width",
    });

    widthHandle.focus();
    fireEvent.keyDown(widthHandle, { key: "Escape" });

    expect(escaped).toBe(1);
  });

  it("reports live aria-valuemax and aria-valuenow on resize separators before focus", () => {
    renderOpenPanel();
    const widthHandle = screen.getByRole("separator", {
      name: "Resize the agent panel's width",
    });
    const heightHandle = screen.getByRole("separator", {
      name: "Resize the agent panel's height",
    });

    expect(widthHandle.getAttribute("aria-valuemax")).toBe("600");
    expect(widthHandle.getAttribute("aria-valuenow")).toBe("400");
    expect(heightHandle.getAttribute("aria-valuemax")).toBe("784");
    expect(heightHandle.getAttribute("aria-valuenow")).toBe("560");
  });

  it("preserves a larger stored width when dragging the corner vertically while narrowed by the Inspector", () => {
    localStorage.setItem(
      "wfgraph:agent-panel",
      JSON.stringify({ open: true, width: 580, height: 500 })
    );
    const { store, panel } = renderOpenPanel();
    act(() => {
      store.set(selectOnlyNodeAtom, "a");
    });
    const corner = panel.querySelector<HTMLElement>(
      '[data-slot="agent-panel-resize-corner"]'
    );
    expect(corner).not.toBeNull();
    if (corner === null) return;

    // Drag purely vertically (clientX unchanged) to grow height by 40px.
    fireEvent.pointerDown(corner, {
      button: 0,
      clientX: 400,
      clientY: 300,
      pointerId: 1,
    });
    fireEvent.pointerMove(corner, {
      clientX: 400,
      clientY: 260,
      pointerId: 1,
    });
    fireEvent.lostPointerCapture(corner, { pointerId: 1 });

    const saved = JSON.parse(
      localStorage.getItem("wfgraph:agent-panel") ?? "{}"
    ) as { width?: number; height?: number };
    expect(saved.width).toBe(580);
    expect(saved.height).toBe(540);
  });
});
