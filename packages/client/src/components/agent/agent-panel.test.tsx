import { act, render } from "@testing-library/react";
import { Provider as JotaiProvider } from "jotai";
import { afterEach, describe, expect, it } from "vitest";
import { revealPlacementRequestAtom } from "#src/components/workflow/canvas-reveal/reveal-requests";
import { CANVAS_SLOTS } from "#src/components/workflow/usable-canvas";
import { editorStore } from "#src/components/workflow/usable-canvas.test-support";
import { selectOnlyNodeAtom } from "#src/lib/workflow-graph-store";
import { openReviewPageAtom } from "#src/lib/workflow-review-store";
import { AgentPanelFrame } from "./agent-panel";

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

/** The panel at its starting size, 8px inside the bottom-right corner. */
const PANEL_BOX = box({ left: 792, top: 232, right: 1192, bottom: 792 });

/**
 * The panel frame inside a canvas box holding one card, `a`, at `card`.
 * Answers the store, a way to show or tuck the panel, and the panel itself.
 */
function renderPanel(input: { store: Store; shown: boolean; card: DOMRect }) {
  const view = (shown: boolean) => (
    <JotaiProvider store={input.store}>
      <div data-slot={CANVAS_SLOTS.canvasBox}>
        <div className="react-flow__node" data-id="a" />
        <AgentPanelFrame shown={shown}>
          <span>Conversation</span>
        </AgentPanelFrame>
      </div>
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
  panel.getBoundingClientRect = () => PANEL_BOX;
  return {
    panel,
    show: (shown: boolean) => act(() => rerender(view(shown))),
  };
}

describe("AgentPanelFrame", () => {
  afterEach(() => {
    localStorage.clear();
  });

  it("sits 8px inside the canvas's right edge, and 8px left of the open Inspector card or review sheet", () => {
    const store = editorStore({ inspectorOpen: false });
    const { panel } = renderPanel({
      store,
      shown: true,
      card: box({ left: 0, top: 0, right: 10, bottom: 10 }),
    });
    const inset = () => panel.style.getPropertyValue("--agent-panel-inset");
    expect(inset()).toBe("8px");
    expect(panel.style.getPropertyValue("--agent-panel-width")).toBe("400px");
    expect(panel.style.getPropertyValue("--agent-panel-height")).toBe("560px");

    // The card is 340px wide, 8px inside the canvas's right edge.
    act(() => store.set(selectOnlyNodeAtom, "a"));
    expect(inset()).toBe("356px");

    // The review sheet covers the card and reaches further.
    act(() =>
      store.set(openReviewPageAtom, {
        workflowId: "wf_1",
        page: { kind: "history" },
      })
    );
    expect(inset()).toBe("calc(min(40rem, 100% - 1rem) + 16px)");
  });

  it("stays mounted, hidden and inert, while tucked", () => {
    const { panel, show } = renderPanel({
      store: editorStore({ inspectorOpen: false }),
      shown: false,
      card: box({ left: 0, top: 0, right: 10, bottom: 10 }),
    });
    expect(panel.hidden).toBe(true);
    expect(panel.inert).toBe(true);
    expect(panel.textContent).toBe("Conversation");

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
