import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { createStore, Provider as JotaiProvider } from "jotai";
import { afterEach, describe, expect, it } from "vitest";
import {
  clearSelectionAtom,
  endWorkflowEditorLifetimeAtom,
  loadWorkflowGraphAtom,
  selectOnlyNodeAtom,
} from "#src/lib/workflow-graph-store";
import { currentWorkflowIdAtom } from "#src/lib/workflow-save-store";
import { showWorkspaceRoute } from "#src/lib/workflow-workspace-navigation.test-support";
import {
  activeSelectionAtom,
  activeWorkspaceAddressAtom,
  openInspectorAtom,
} from "#src/lib/workflow-workspace-navigation";
import { revealPlacementRequestAtom } from "#src/components/workflow/canvas-reveal/reveal-requests";
import {
  dismissInspectorAtom,
  inspectorCoveredWidthAtom,
  inspectorOpenAtom,
} from "#src/components/workflow/canvas-reveal/canvas-reveal-state";
import { EditorLayout } from "./editor-layout";
import {
  outlineFilterFocusRequestAtom,
  outlineHiddenAtom,
  phoneShowsMapAtom,
} from "./editor-layout-store";
import { useOutlineControls } from "./use-outline-controls";
import { agentConversationOpenAtom } from "#src/lib/workflow-ui-store";
import {
  clearReviewPagesAtom,
  openReviewPageAtom,
} from "#src/lib/workflow-review-store";
import { CANVAS_SLOTS } from "#src/components/workflow/usable-canvas";

/**
 * The viewport itself, because the layout is read through media queries that
 * happy-dom answers from its own viewport.
 */
function setViewportWidth(width: number): void {
  (
    window as unknown as {
      happyDOM: { setViewport: (viewport: { width: number }) => void };
    }
  ).happyDOM.setViewport({ width });
}

/**
 * The layout over a two-step workflow, with an agent unless `withAgent` is
 * false, as for a host that offers none.
 */
function renderLayout(options?: { withAgent?: boolean }) {
  const store = createStore();
  store.set(currentWorkflowIdAtom, "wf_1");
  store.set(loadWorkflowGraphAtom, {
    nodes: [
      {
        id: "send",
        type: "action",
        position: { x: 0, y: 0 },
        data: { label: "Send", type: "action", config: {} },
      },
      {
        id: "wait",
        type: "action",
        position: { x: 0, y: 200 },
        data: { label: "Wait", type: "action", config: {} },
      },
    ],
    edges: [],
  });
  showWorkspaceRoute(store, {});
  render(
    <JotaiProvider store={store}>
      <EditorLayout
        canvas={<div data-testid="canvas" />}
        composer={
          options?.withAgent === false ? undefined : (
            <div data-testid="composer" />
          )
        }
        inspector={<span>Inspector body</span>}
        outline={
          <>
            <span>Outline body</span>
            <input aria-label="Filter steps" type="search" />
          </>
        }
        phone={<div data-testid="phone-sheets" />}
      />
    </JotaiProvider>
  );
  return store;
}

function inspector(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[data-slot="inspector-card"]');
}

/** The outline: in the agent's column, or floating where there is no agent. */
function outlineSection(): HTMLElement | null {
  return document.querySelector<HTMLElement>('section[aria-label="Outline"]');
}

/** Whether the outline is on screen; hidden, it stays mounted. */
function outlineShown(): boolean {
  const outline = outlineSection();
  return outline !== null && !outline.hidden && !outline.inert;
}

function agentColumn(): HTMLElement {
  const column = document.querySelector<HTMLElement>(
    `[data-slot="${CANVAS_SLOTS.agentColumn}"]`
  );
  if (column === null) {
    throw new Error("the agent's column did not render");
  }
  return column;
}

function resizeHandle(): HTMLElement {
  return screen.getByRole("separator", { name: "Resize the agent column" });
}

function editorLayout(): HTMLElement {
  const layout = document.querySelector<HTMLElement>(
    '[data-slot="editor-layout"]'
  );
  if (layout === null) {
    throw new Error("the editor layout did not render");
  }
  return layout;
}

function canvasBox(): HTMLElement {
  const box = document.querySelector<HTMLElement>(
    `[data-slot="${CANVAS_SLOTS.canvasBox}"]`
  );
  if (box === null) {
    throw new Error("the canvas box did not render");
  }
  return box;
}

function pressKey(key: string, target: Element = document.body) {
  act(() => {
    fireEvent.keyDown(target, { key });
  });
}

describe("EditorLayout", () => {
  afterEach(() => {
    setViewportWidth(1024);
  });

  it("fills the editor with the canvas, with the agent's column at its left and the Inspector over it", () => {
    setViewportWidth(1440);
    renderLayout();

    const box = canvasBox();
    // The canvas box is the layout's only child; the rest sits inside it.
    expect(
      [
        ...document.querySelectorAll<HTMLElement>(
          '[data-slot="editor-layout"] > *'
        ),
      ].map((element) => element.dataset.slot)
    ).toEqual([CANVAS_SLOTS.canvasBox]);
    expect(box.contains(screen.getByTestId("canvas"))).toBe(true);
    expect(box.contains(inspector())).toBe(true);
    // The column holds the outline above the agent, and both come before the
    // canvas in Tab order.
    const column = agentColumn();
    expect(column.contains(outlineSection())).toBe(true);
    expect(column.contains(screen.getByTestId("composer"))).toBe(true);
    expect(
      outlineSection()?.compareDocumentPosition(screen.getByTestId("composer"))
    ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(column.compareDocumentPosition(screen.getByTestId("canvas"))).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING
    );
    expect(
      document.querySelector(`[data-slot="${CANVAS_SLOTS.floatingOutline}"]`)
    ).toBeNull();
  });

  it("floats the outline over the canvas where the editor has no agent", () => {
    setViewportWidth(1440);
    renderLayout({ withAgent: false });

    expect(
      document.querySelector(`[data-slot="${CANVAS_SLOTS.agentColumn}"]`)
    ).toBeNull();
    expect(outlineSection()?.dataset.slot).toBe(CANVAS_SLOTS.floatingOutline);
    expect(editorLayout().style.getPropertyValue("--agent-column-width")).toBe(
      ""
    );
    expect(
      editorLayout().style.getPropertyValue("--agent-column-covered-width")
    ).toBe("");
  });

  it("publishes the width the agent's column and the zoom controls past it cover, which the review sheet keeps clear of", () => {
    setViewportWidth(1440);
    renderLayout();

    expect(
      editorLayout().style.getPropertyValue("--agent-column-covered-width")
    ).toBe("calc(var(--agent-column-width) + 43px)");
  });

  it("leaves the review sheet's footprint and the graph's room free while the sheet is open, and the chosen width returns when it closes", () => {
    setViewportWidth(1440);
    const store = renderLayout();
    const property = (name: string) =>
      editorLayout().style.getPropertyValue(name);
    // The Inspector card's 360px clearance and the 240px a placement needs.
    expect(property("--agent-column-kept-free")).toBe("600px");
    expect(property("--agent-column-width")).toBe(
      "min(360px, max(240px, calc(100% - var(--agent-column-kept-free))))"
    );

    act(() =>
      store.set(openReviewPageAtom, {
        workflowId: "wf_1",
        page: { kind: "history" },
      })
    );
    // The sheet's 40rem and its two 8px gaps, the 240px a placement needs,
    // and the 43px the zoom controls reach past the column.
    expect(property("--agent-column-kept-free")).toBe(
      "calc(calc(40rem + 1rem) + 283px)"
    );
    expect(property("--agent-column-width")).toBe(
      "min(360px, max(240px, calc(100% - var(--agent-column-kept-free))))"
    );
    expect(resizeHandle().getAttribute("aria-valuenow")).toBe("360");

    act(() => store.set(clearReviewPagesAtom, "wf_1"));
    expect(property("--agent-column-kept-free")).toBe("600px");
  });

  it("opens the Inspector while a step is selected and closes it when the selection clears", () => {
    setViewportWidth(1280);
    const store = renderLayout();
    expect(inspector()?.dataset.open).toBe("false");
    expect(inspector()?.hasAttribute("inert")).toBe(true);
    expect(store.get(inspectorCoveredWidthAtom)).toBe(0);

    act(() => store.set(selectOnlyNodeAtom, "send"));

    expect(inspector()?.dataset.open).toBe("true");
    expect(inspector()?.hasAttribute("inert")).toBe(false);
    // The camera keeps the selected step clear of the card.
    expect(store.get(revealPlacementRequestAtom)?.nodeIds).toEqual(["send"]);

    act(() => store.set(clearSelectionAtom));
    expect(inspector()?.dataset.open).toBe("false");
  });

  it("caps the outline while the conversation is open and lifts the cap once it closes", () => {
    setViewportWidth(1440);
    const store = renderLayout();
    expect(outlineSection()?.className).not.toContain("max-h-[40%]");

    act(() => store.set(agentConversationOpenAtom, true));
    expect(outlineSection()?.className).toContain("max-h-[40%]");
    act(() => store.set(agentConversationOpenAtom, false));
    expect(outlineSection()?.className).not.toContain("max-h-[40%]");
  });

  it("keeps the agent's column in place as the Inspector opens and closes", () => {
    setViewportWidth(1440);
    const store = renderLayout();
    const width = editorLayout().style.getPropertyValue("--agent-column-width");
    const column = agentColumn();

    act(() => store.set(selectOnlyNodeAtom, "send"));
    expect(inspector()?.dataset.open).toBe("true");
    expect(agentColumn()).toBe(column);
    expect(editorLayout().style.getPropertyValue("--agent-column-width")).toBe(
      width
    );
  });

  describe("resizing the agent's column", () => {
    afterEach(() => {
      localStorage.clear();
    });

    /** The chosen width the editor layout publishes for the column. */
    function publishedWidth(): string {
      return editorLayout().style.getPropertyValue("--agent-column-width");
    }

    /** Gives the column and the canvas box a laid-out width, which happy-dom lacks. */
    function layOut(input: { column: number; box: number }) {
      const rect = (width: number) =>
        ({
          left: 0,
          right: width,
          width,
          top: 0,
          bottom: 800,
          height: 800,
          x: 0,
          y: 0,
          toJSON: () => ({}),
        }) as DOMRect;
      agentColumn().getBoundingClientRect = () => rect(input.column);
      canvasBox().getBoundingClientRect = () => rect(input.box);
    }

    it("starts at 360px and moves by 16px per arrow key, 64px with Shift, between 288px and 560px", () => {
      setViewportWidth(1440);
      renderLayout();
      const handle = resizeHandle();
      expect(handle.getAttribute("aria-valuenow")).toBe("360");
      expect(handle.getAttribute("aria-valuemin")).toBe("288");
      expect(handle.getAttribute("aria-valuemax")).toBe("560");
      expect(handle.getAttribute("aria-orientation")).toBe("vertical");
      expect(publishedWidth()).toContain("360px");
      layOut({ column: 360, box: 1440 });

      fireEvent.keyDown(handle, { key: "ArrowRight" });
      fireEvent.keyUp(handle, { key: "ArrowRight" });
      expect(handle.getAttribute("aria-valuenow")).toBe("376");
      layOut({ column: 376, box: 1440 });
      fireEvent.keyDown(handle, { key: "ArrowLeft", shiftKey: true });
      fireEvent.keyUp(handle, { key: "ArrowLeft" });
      expect(handle.getAttribute("aria-valuenow")).toBe("312");

      fireEvent.keyDown(handle, { key: "Home" });
      fireEvent.keyUp(handle, { key: "Home" });
      expect(handle.getAttribute("aria-valuenow")).toBe("288");
      fireEvent.keyDown(handle, { key: "End" });
      fireEvent.keyUp(handle, { key: "End" });
      expect(handle.getAttribute("aria-valuenow")).toBe("560");
      expect(publishedWidth()).toContain("560px");
    });

    it("keeps the width this browser chose across a remount", () => {
      setViewportWidth(1440);
      renderLayout();
      layOut({ column: 360, box: 1440 });
      fireEvent.keyDown(resizeHandle(), { key: "End" });
      fireEvent.keyUp(resizeHandle(), { key: "End" });
      expect(localStorage.getItem("wfgraph:agent-column-width")).toBe("560");

      cleanup();
      renderLayout();
      expect(resizeHandle().getAttribute("aria-valuenow")).toBe("560");
    });

    it("reads a stored width held to the column's bounds", () => {
      localStorage.setItem("wfgraph:agent-column-width", "9000");
      setViewportWidth(1440);
      renderLayout();
      expect(resizeHandle().getAttribute("aria-valuenow")).toBe("560");
    });

    it("stores a drag once the pointer lets go, and moves the camera once for the cards it grew over", () => {
      setViewportWidth(1440);
      const store = renderLayout();
      const card = document.createElement("div");
      card.className = "react-flow__node";
      card.dataset.id = "wait";
      card.getBoundingClientRect = () =>
        ({
          left: 380,
          right: 440,
          width: 60,
          top: 100,
          bottom: 180,
          height: 80,
          x: 380,
          y: 100,
          toJSON: () => ({}),
        }) as DOMRect;
      canvasBox().append(card);
      layOut({ column: 360, box: 1440 });
      const handle = resizeHandle();
      handle.setPointerCapture = () => {};
      const before = store.get(revealPlacementRequestAtom);

      fireEvent.pointerDown(handle, { button: 0, clientX: 360, pointerId: 1 });
      fireEvent.pointerMove(handle, { clientX: 400, pointerId: 1 });
      layOut({ column: 400, box: 1440 });
      fireEvent.pointerMove(handle, { clientX: 460, pointerId: 1 });
      layOut({ column: 460, box: 1440 });
      // Nothing is stored and the camera holds still while the drag goes on.
      expect(handle.getAttribute("aria-valuenow")).toBe("460");
      expect(localStorage.getItem("wfgraph:agent-column-width")).toBeNull();
      expect(store.get(revealPlacementRequestAtom)).toBe(before);

      fireEvent.lostPointerCapture(handle, { pointerId: 1 });
      expect(localStorage.getItem("wfgraph:agent-column-width")).toBe("460");
      expect(store.get(revealPlacementRequestAtom)?.nodeIds).toEqual(["wait"]);
    });

    it("moves no camera when the column narrows", () => {
      setViewportWidth(1440);
      const store = renderLayout();
      layOut({ column: 360, box: 1440 });
      const handle = resizeHandle();
      handle.setPointerCapture = () => {};
      const before = store.get(revealPlacementRequestAtom);

      fireEvent.pointerDown(handle, { button: 0, clientX: 360, pointerId: 1 });
      fireEvent.pointerMove(handle, { clientX: 300, pointerId: 1 });
      layOut({ column: 300, box: 1440 });
      fireEvent.lostPointerCapture(handle, { pointerId: 1 });

      expect(localStorage.getItem("wfgraph:agent-column-width")).toBe("300");
      expect(store.get(revealPlacementRequestAtom)).toBe(before);
    });

    describe("when the review sheet closes", () => {
      /** A card on the canvas whose left edge sits `left` pixels into the box. */
      function placeCard(id: string, left: number) {
        const card = document.createElement("div");
        card.className = "react-flow__node";
        card.dataset.id = id;
        card.getBoundingClientRect = () =>
          ({
            left,
            right: left + 60,
            width: 60,
            top: 100,
            bottom: 180,
            height: 80,
            x: left,
            y: 100,
            toJSON: () => ({}),
          }) as DOMRect;
        canvasBox().append(card);
      }

      /**
       * Lays the column out at `besideSheet` while the layout keeps the
       * review sheet's room free and at `chosen` once it does not, read from
       * the style the layout publishes at the moment the column is measured.
       */
      function layOutFollowingTheSheet(input: {
        box: number;
        chosen: number;
        besideSheet: number;
      }) {
        layOut({ column: input.chosen, box: input.box });
        agentColumn().getBoundingClientRect = () => {
          const width =
            editorLayout().style.getPropertyValue(
              "--agent-column-kept-free"
            ) === "600px"
              ? input.chosen
              : input.besideSheet;
          return {
            left: 0,
            right: width,
            width,
            top: 0,
            bottom: 800,
            height: 800,
            x: 0,
            y: 0,
            toJSON: () => ({}),
          } as DOMRect;
        };
      }

      function openSheet(store: ReturnType<typeof renderLayout>) {
        act(() =>
          store.set(openReviewPageAtom, {
            workflowId: "wf_1",
            page: { kind: "history" },
          })
        );
      }

      it("moves the camera once for the cards the widened column newly covers", () => {
        localStorage.setItem("wfgraph:agent-column-width", "560");
        setViewportWidth(1200);
        const store = renderLayout();
        // At a 1200px box the sheet's room leaves the column 261px.
        layOutFollowingTheSheet({ box: 1200, chosen: 560, besideSheet: 261 });
        placeCard("send", 100);
        placeCard("wait", 380);
        openSheet(store);
        const before = store.get(revealPlacementRequestAtom)?.sequence ?? 0;

        act(() => store.set(clearReviewPagesAtom, "wf_1"));

        // "send" was already under the narrow column, so only "wait" is new.
        expect(store.get(revealPlacementRequestAtom)).toMatchObject({
          nodeIds: ["wait"],
          sequence: before + 1,
        });
      });

      it("moves no camera when the column kept its width and nothing new is covered", () => {
        setViewportWidth(1440);
        const store = renderLayout();
        // At a 1440px box the column keeps its 360px beside the sheet.
        layOutFollowingTheSheet({ box: 1440, chosen: 360, besideSheet: 360 });
        placeCard("send", 100);
        placeCard("wait", 380);
        openSheet(store);
        const before = store.get(revealPlacementRequestAtom);

        act(() => store.set(clearReviewPagesAtom, "wf_1"));

        expect(store.get(revealPlacementRequestAtom)).toBe(before);
      });
    });

    it("holds a drag to the width the canvas can give beside the open Inspector", () => {
      setViewportWidth(1024);
      renderLayout();
      layOut({ column: 360, box: 1024 });
      const handle = resizeHandle();
      handle.setPointerCapture = () => {};

      fireEvent.pointerDown(handle, { button: 0, clientX: 360, pointerId: 1 });
      fireEvent.pointerMove(handle, { clientX: 900, pointerId: 1 });
      // 1024px less the Inspector's 360px clearance and the 240px a placement
      // needs.
      expect(handle.getAttribute("aria-valuenow")).toBe("424");
    });
  });

  it("closes the Inspector while several steps are selected", () => {
    setViewportWidth(1440);
    const store = renderLayout();
    act(() => store.set(selectOnlyNodeAtom, "send"));
    expect(inspector()?.dataset.open).toBe("true");

    act(() =>
      store.set(activeSelectionAtom, {
        nodeIds: ["send", "wait"],
        edgeIds: [],
      })
    );
    expect(inspector()?.dataset.open).toBe("false");
  });

  it("closes the Inspector without clearing the selection until a press or the next subject opens it", () => {
    setViewportWidth(1440);
    const store = renderLayout();
    act(() => store.set(selectOnlyNodeAtom, "send"));
    expect(inspector()?.dataset.open).toBe("true");

    act(() => store.set(dismissInspectorAtom));
    expect(inspector()?.dataset.open).toBe("false");
    expect(store.get(activeSelectionAtom).nodeIds).toEqual(["send"]);

    // A press on the same step opens the card again and places the step.
    const before = store.get(revealPlacementRequestAtom)?.sequence ?? 0;
    act(() =>
      store.set(openInspectorAtom, store.get(activeWorkspaceAddressAtom))
    );
    expect(inspector()?.dataset.open).toBe("true");
    expect(store.get(revealPlacementRequestAtom)?.sequence).toBe(before + 1);

    // Another subject opens it whatever the card was.
    act(() => store.set(dismissInspectorAtom));
    act(() => store.set(selectOnlyNodeAtom, "wait"));
    expect(inspector()?.dataset.open).toBe("true");

    // The same subject selected again after a change opens it too.
    act(() => store.set(dismissInspectorAtom));
    act(() => store.set(clearSelectionAtom));
    act(() => store.set(selectOnlyNodeAtom, "wait"));
    expect(inspector()?.dataset.open).toBe("true");
  });

  it("opens the card and places its step when a phone widens with a step selected", () => {
    setViewportWidth(500);
    const store = renderLayout();
    act(() => store.set(selectOnlyNodeAtom, "send"));
    expect(inspector()).toBeNull();
    const before = store.get(revealPlacementRequestAtom)?.sequence ?? 0;

    act(() => setViewportWidth(1280));

    expect(inspector()?.dataset.open).toBe("true");
    expect(store.get(inspectorOpenAtom)).toBe(true);
    expect(store.get(revealPlacementRequestAtom)).toMatchObject({
      nodeIds: ["send"],
      sequence: before + 1,
    });
  });

  it("hides and shows the outline with [ outside text fields", () => {
    setViewportWidth(1440);
    const store = renderLayout();
    expect(outlineShown()).toBe(true);

    pressKey("[");
    expect(outlineShown()).toBe(false);
    expect(store.get(outlineHiddenAtom)).toBe(true);
    pressKey("]");
    expect(outlineShown()).toBe(false);
    pressKey("[");
    expect(outlineShown()).toBe(true);

    // A text field keeps its keys.
    const field = screen.getByRole("searchbox", { name: "Filter steps" });
    pressKey("[", field);
    expect(outlineShown()).toBe(true);
  });

  it("keeps the hidden outline mounted, out of sight and inert", () => {
    setViewportWidth(1440);
    renderLayout();
    const field = screen.getByRole("searchbox", { name: "Filter steps" });
    fireEvent.change(field, { target: { value: "Send" } });

    pressKey("[");

    expect(outlineSection()?.hidden).toBe(true);
    expect(outlineSection()?.inert).toBe(true);
    // The same field, with its text, is still there to come back to.
    expect(outlineSection()?.contains(field)).toBe(true);
    pressKey("[");
    expect(
      screen.getByRole<HTMLInputElement>("searchbox", { name: "Filter steps" })
        .value
    ).toBe("Send");
  });

  it("shows the outline in another workflow after [ hid it in one", () => {
    setViewportWidth(1440);
    const store = renderLayout();
    pressKey("[");
    expect(outlineShown()).toBe(false);

    act(() => store.set(currentWorkflowIdAtom, "wf_2"));
    expect(outlineShown()).toBe(true);
    // Back in the first workflow it is as it was left.
    act(() => store.set(currentWorkflowIdAtom, "wf_1"));
    expect(outlineShown()).toBe(false);
  });

  it("shows the outline in Runs after [ hid it in Draft", () => {
    setViewportWidth(1440);
    const store = renderLayout();
    pressKey("[");

    act(() =>
      showWorkspaceRoute(store, { view: "runs", executionId: "run_1" })
    );

    expect(store.get(outlineHiddenAtom)).toBe(false);
    expect(outlineShown()).toBe(true);
  });

  it("shows the outline again once the editor leaves the page", () => {
    setViewportWidth(1440);
    const store = renderLayout();
    pressKey("[");

    act(() => store.set(endWorkflowEditorLifetimeAtom));

    expect(store.get(outlineHiddenAtom)).toBe(false);
  });

  it("always shows the run list and opens no Inspector for it", () => {
    setViewportWidth(1440);
    const store = renderLayout();
    act(() => store.set(outlineHiddenAtom, true));
    expect(outlineShown()).toBe(false);

    act(() => showWorkspaceRoute(store, { view: "runs" }));

    expect(outlineShown()).toBe(true);
    pressKey("[");
    expect(outlineShown()).toBe(true);
    expect(inspector()?.dataset.open).toBe("false");
  });

  it("shows the outline as a phone's main view, and the canvas once Map is pressed", () => {
    setViewportWidth(500);
    const store = renderLayout();

    expect(screen.getByText("Outline body")).toBeTruthy();
    expect(screen.queryByText("Inspector body")).toBeNull();
    expect(screen.getByTestId("phone-sheets")).toBeTruthy();
    expect(screen.getByTestId("canvas").closest("[inert]")).not.toBeNull();

    act(() => {
      store.set(phoneShowsMapAtom, true);
    });
    expect(screen.queryByText("Outline body")).toBeNull();
    expect(screen.getByTestId("canvas").closest("[inert]")).toBeNull();
    expect(screen.getByTestId("phone-sheets")).toBeTruthy();
  });

  it("puts a phone's prompt line below the outline and the map, never over them", () => {
    setViewportWidth(500);
    const store = renderLayout();
    const box = canvasBox();
    const composer = screen.getByTestId("composer");

    // The line follows the main view rather than sitting inside it, so the
    // outline's scroll and the map end above it.
    expect(box.contains(composer)).toBe(false);
    expect(
      box.compareDocumentPosition(composer) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    act(() => {
      store.set(phoneShowsMapAtom, true);
    });
    expect(box.contains(screen.getByTestId("composer"))).toBe(false);
  });

  describe("Find a step", () => {
    const pressFind = () => {
      act(() => {
        fireEvent.keyDown(document.body, { key: "f", metaKey: true });
      });
    };

    it("shows a hidden outline on Cmd+F and asks it for its filter", () => {
      setViewportWidth(1440);
      const store = renderLayout();
      pressKey("[");
      expect(outlineShown()).toBe(false);

      pressFind();

      expect(outlineShown()).toBe(true);
      expect(store.get(outlineHiddenAtom)).toBe(false);
      expect(store.get(outlineFilterFocusRequestAtom)).toBe(true);
    });

    it("leaves a phone's map for the outline", () => {
      setViewportWidth(500);
      const store = renderLayout();
      act(() => {
        store.set(phoneShowsMapAtom, true);
      });

      pressFind();

      expect(store.get(phoneShowsMapAtom)).toBe(false);
      expect(store.get(outlineFilterFocusRequestAtom)).toBe(true);
    });

    it("leaves no request waiting while the run list is the outline", () => {
      setViewportWidth(1440);
      const store = renderLayout();
      act(() => showWorkspaceRoute(store, { view: "runs" }));
      let controls: ReturnType<typeof useOutlineControls> | null = null;
      function Probe() {
        controls = useOutlineControls();
        return null;
      }
      render(
        <JotaiProvider store={store}>
          <Probe />
        </JotaiProvider>
      );

      act(() => controls?.findStep());

      expect(store.get(outlineFilterFocusRequestAtom)).toBe(false);
    });

    it("leaves Cmd+F to the browser on the run list", () => {
      setViewportWidth(1440);
      const store = renderLayout();
      act(() => showWorkspaceRoute(store, { view: "runs" }));
      const event = new KeyboardEvent("keydown", {
        key: "f",
        metaKey: true,
        bubbles: true,
        cancelable: true,
      });

      act(() => {
        document.body.dispatchEvent(event);
      });

      expect(event.defaultPrevented).toBe(false);
      expect(store.get(outlineFilterFocusRequestAtom)).toBe(false);
    });
  });
});
