/**
 * The build agent's floating panel at `md` and wider: a card over the canvas in
 * its bottom-right corner, holding the conversation with the prompt line at its
 * foot. It floats inside the canvas box, so opening or moving it never changes
 * the canvas's size. Tucked, it stays mounted, hidden and inert, and the
 * status strip's Agent button stands for it. The usable canvas measures it as
 * an obstacle while it shows.
 */

import { useAtomValue, useSetAtom, useStore } from "jotai";
import { type CSSProperties, type ReactNode, useRef } from "react";
import {
  canvasRevealAtom,
  INSPECTOR_INSET_PX,
  INSPECTOR_WIDTH_PX,
  inspectorOpenAtom,
} from "#src/components/workflow/canvas-reveal/canvas-reveal-state";
import { coveredNodeIds } from "#src/components/workflow/canvas-reveal/reveal-geometry";
import { requestRevealPlacementAtom } from "#src/components/workflow/canvas-reveal/reveal-requests";
import { REVIEW_SHEET_DESKTOP_WIDTH } from "#src/components/workflow/review/review-sheet";
import { CANVAS_SLOTS } from "#src/components/workflow/usable-canvas";
import { useAfterCommit } from "#src/hooks/effects";
import { isReviewSheetShownAtom } from "#src/lib/workflow-review-store";

/** The `id` of the panel, which the Agent button names as what it controls. */
export const AGENT_PANEL_ID = "agent-panel";

/** The `data-slot` of the status strip's Agent button. */
export const AGENT_BUTTON_SLOT = "agent-button";

/** The panel's size in CSS pixels: as it first opens, and the least it draws. */
const AGENT_PANEL_SIZE_PX = {
  initial: { width: 400, height: 560 },
  min: { width: 320, height: 320 },
} as const;

/**
 * The gap the panel keeps from the canvas box's edges and from a card beside
 * it, in pixels.
 */
const PANEL_GAP_PX = 8;

/**
 * How far from the canvas box's right edge the panel ends, as CSS: past the
 * review sheet while it shows, or past the open Inspector card, with the gap,
 * and otherwise the gap alone. The review sheet is the wider of the two and
 * covers the card, so it decides while both are open. A percentage resolves
 * against the canvas box, which is as wide as the editor layout the sheet's
 * width is written for.
 */
function rightInset(input: {
  inspectorOpen: boolean;
  reviewSheetShown: boolean;
}): string {
  if (input.reviewSheetShown) {
    return `calc(${REVIEW_SHEET_DESKTOP_WIDTH} + ${2 * PANEL_GAP_PX}px)`;
  }
  if (input.inspectorOpen) {
    return `${INSPECTOR_WIDTH_PX + INSPECTOR_INSET_PX + PANEL_GAP_PX}px`;
  }
  return `${PANEL_GAP_PX}px`;
}

/**
 * The panel's position and size, as CSS. It sits `PANEL_GAP_PX` above the
 * canvas box's bottom edge and `inset` from its right edge, as wide as `size`
 * allows within half the canvas and the room left of `inset`, and never
 * narrower than its minimum. Where that room is less than the minimum, the
 * panel keeps its minimum width and its left edge stays `PANEL_GAP_PX` inside
 * the canvas box, so it overlaps the card beside it. Its height is held to the
 * canvas box less the gap above and below.
 *
 * The inset and the chosen size are published as custom properties on the
 * panel, `--agent-panel-inset`, `--agent-panel-width` and
 * `--agent-panel-height`, which the position and size read.
 */
function panelStyle(input: {
  inset: string;
  size: { width: number; height: number };
}): CSSProperties &
  Record<
    "--agent-panel-inset" | "--agent-panel-width" | "--agent-panel-height",
    string
  > {
  const { min } = AGENT_PANEL_SIZE_PX;
  return {
    "--agent-panel-inset": input.inset,
    "--agent-panel-width": `${input.size.width}px`,
    "--agent-panel-height": `${input.size.height}px`,
    bottom: PANEL_GAP_PX,
    right: `min(var(--agent-panel-inset), 100% - ${min.width + PANEL_GAP_PX}px)`,
    width: `max(${min.width}px, min(var(--agent-panel-width), 50%, 100% - ${PANEL_GAP_PX}px - var(--agent-panel-inset)))`,
    height: `min(var(--agent-panel-height), 100% - ${2 * PANEL_GAP_PX}px)`,
  };
}

/** Moves focus to the status strip's Agent button, where tucking leaves it. */
export function focusAgentButton(): void {
  document
    .querySelector<HTMLElement>(`[data-slot="${AGENT_BUTTON_SLOT}"]`)
    ?.focus({ preventScroll: true });
}

/**
 * The cards on the canvas the panel covers, at the workspace address
 * `addressId` that was showing when they were measured.
 */
type CoveredCards = { addressId: string; nodeIds: ReadonlySet<string> };

/**
 * Brings out the cards the panel covers once it shows over the canvas: each
 * time it opens from tucked, the camera moves once, the least it must, to
 * show the cards it now covers, and does not move when it covers none. A
 * workflow that opens with the panel already open asks nothing, since the
 * opening camera keeps cards clear of the panel itself.
 */
function useRevealWhenShown(input: {
  shown: boolean;
  panel: () => HTMLElement | null;
}): void {
  const store = useStore();
  const requestPlacement = useSetAtom(requestRevealPlacementAtom);
  const wasShown = useRef(input.shown);

  const coveredNow = (): string[] => {
    const panel = input.panel();
    const canvasBox = panel?.closest(`[data-slot="${CANVAS_SLOTS.canvasBox}"]`);
    return panel === null || panel.hidden || !canvasBox
      ? []
      : coveredNodeIds({
          canvasArea: canvasBox,
          covers: [panel.getBoundingClientRect()],
        });
  };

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

  useAfterCommit(input.shown, () => {
    const was = wasShown.current;
    wasShown.current = input.shown;
    if (input.shown && !was) {
      bringOutNewlyCovered({
        addressId: store.get(canvasRevealAtom).addressId,
        nodeIds: new Set(),
      });
    }
  });
}

/**
 * The panel's frame over the canvas box. `shown` is false while the panel is
 * tucked, when the frame stays mounted, hidden and inert, so the conversation
 * it holds keeps its scroll position and its composer keeps its text.
 */
export function AgentPanelFrame({
  shown,
  children,
}: {
  shown: boolean;
  children: ReactNode;
}) {
  const inspectorOpen = useAtomValue(inspectorOpenAtom);
  const reviewSheetShown = useAtomValue(isReviewSheetShownAtom);
  const panel = useRef<HTMLElement | null>(null);
  useRevealWhenShown({ shown, panel: () => panel.current });
  return (
    <section
      aria-label="Agent"
      className="absolute z-20 flex flex-col overflow-clip rounded-xl border bg-popover text-popover-foreground shadow-lg"
      data-slot={CANVAS_SLOTS.agentPanel}
      hidden={!shown}
      id={AGENT_PANEL_ID}
      inert={!shown}
      ref={panel}
      style={panelStyle({
        inset: rightInset({ inspectorOpen, reviewSheetShown }),
        size: AGENT_PANEL_SIZE_PX.initial,
      })}
    >
      {children}
    </section>
  );
}
