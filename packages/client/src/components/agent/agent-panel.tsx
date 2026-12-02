/**
 * The build agent's floating panel at `md` and wider: a card over the canvas in
 * one of its bottom corners, holding the conversation with the prompt line at
 * its foot. It floats inside the canvas box, so opening, resizing or moving it
 * never changes the canvas's size. Tucked, it stays mounted, hidden and inert,
 * and the status strip's Agent button stands for it. The usable canvas
 * measures it as an obstacle while it shows.
 */

import { useAtom, useAtomValue, useSetAtom, useStore } from "jotai";
import {
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
  useRef,
  useState,
} from "react";
import { cn } from "@wfgraph/shared/utils";
import {
  AgentConversation,
  type AgentRuntime,
} from "#src/components/agent/agent-conversation";
import type { AttachedStep } from "#src/components/agent/attached-steps";
import { Dialog, DialogContent } from "#src/components/ui/dialog";
import {
  INSPECTOR_INSET_PX,
  INSPECTOR_WIDTH_PX,
  inspectorOpenAtom,
} from "#src/components/workflow/canvas-reveal/canvas-reveal-state";
import { REVIEW_SHEET_DESKTOP_WIDTH } from "#src/components/workflow/review/review-sheet";
import {
  CANVAS_SLOTS,
  measureRightCoveredWidth,
} from "#src/components/workflow/usable-canvas";
import { useAfterCommit, useDomEvent } from "#src/hooks/effects";
import { DESKTOP_CONTROLS_REACH_PX } from "#src/components/flow-elements/controls";
import {
  AGENT_PANEL_SIZE_PX,
  type AgentPanelCorner,
  type AgentPanelSize,
} from "#src/lib/agent-panel-store";
import {
  editorChordAllowed,
  isAgentToggleChord,
} from "#src/lib/editor-shortcuts";
import {
  isReviewOpenAtom,
  isReviewSheetShownAtom,
} from "#src/lib/workflow-review-store";
import {
  agentOpenAtom,
  toggleAgentPanelAtom,
  workflowWorkspaceViewAtom,
} from "#src/lib/workflow-ui-store";
import { type PanelCovers, usePanelCovers } from "./agent-panel-covers";
import { usePanelMove } from "./agent-panel-move";
import { type PanelLimits, usePanelResize } from "./agent-panel-resize";

/** The `id` of the panel, which the Agent button names as what it controls. */
export const AGENT_PANEL_ID = "agent-panel";

/** The `data-slot` of the status strip's Agent button. */
export const AGENT_BUTTON_SLOT = "agent-button";

/**
 * The gap the panel keeps from the canvas box's edges and from a card beside
 * it, in pixels.
 */
const PANEL_GAP_PX = 8;

/**
 * How far from the canvas box's left edge the panel starts in the bottom-left
 * corner: past the zoom controls there, with the gap.
 */
const LEFT_CORNER_INSET_PX = DESKTOP_CONTROLS_REACH_PX + PANEL_GAP_PX;

/** How far from the canvas box's left edge the panel may start in `corner`. */
function leftInset(corner: AgentPanelCorner): number {
  return corner === "left" ? LEFT_CORNER_INSET_PX : PANEL_GAP_PX;
}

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
 * canvas box's bottom edge, in the bottom-right corner `inset` from the right
 * edge, or in the bottom-left corner past the zoom controls. It is as wide as
 * `size` allows within half the canvas and the room between its left inset
 * and `inset`, and never narrower than its minimum. Where that room is less
 * than the minimum, the panel keeps its minimum width and its left edge stays
 * at its left inset, so it overlaps the card at its right. Its height is held
 * to the canvas box less the gap above and below. `offset` carries it with the
 * pointer while its header is dragged.
 *
 * The right inset and the chosen size are published as custom properties on
 * the panel, `--agent-panel-inset`, `--agent-panel-width` and
 * `--agent-panel-height`, which the position and size read.
 */
function panelStyle(input: {
  corner: AgentPanelCorner;
  inset: string;
  size: AgentPanelSize;
  offset: { x: number; y: number } | null;
}): CSSProperties &
  Record<
    "--agent-panel-inset" | "--agent-panel-width" | "--agent-panel-height",
    string
  > {
  const { min } = AGENT_PANEL_SIZE_PX;
  const left = leftInset(input.corner);
  return {
    "--agent-panel-inset": input.inset,
    "--agent-panel-width": `${input.size.width}px`,
    "--agent-panel-height": `${input.size.height}px`,
    bottom: PANEL_GAP_PX,
    right:
      input.corner === "right"
        ? `min(var(--agent-panel-inset), 100% - ${min.width + left}px)`
        : undefined,
    left: input.corner === "left" ? left : undefined,
    width: `max(${min.width}px, min(var(--agent-panel-width), 50%, 100% - ${left}px - var(--agent-panel-inset)))`,
    height: `min(var(--agent-panel-height), 100% - ${2 * PANEL_GAP_PX}px)`,
    transform:
      input.offset === null
        ? undefined
        : `translate(${input.offset.x}px, ${input.offset.y}px)`,
  };
}

/** The status strip's Agent button, or null where none shows. */
export function agentButton(): HTMLElement | null {
  return document.querySelector<HTMLElement>(
    `[data-slot="${AGENT_BUTTON_SLOT}"]`
  );
}

/** Moves focus to the status strip's Agent button, where tucking leaves it. */
export function focusAgentButton(): void {
  agentButton()?.focus({ preventScroll: true });
}

/**
 * Brings out the cards the panel covers once it opens: each time it opens from
 * tucked, the camera moves once, the least it must, to show the cards it now
 * covers, and does not move when it covers none. Only opening asks: the panel
 * showing again as the expanded dialog collapses asks nothing. A workflow
 * that opens with the panel already open asks nothing either, since the
 * opening camera keeps cards clear of the panel itself.
 */
function useRevealWhenOpened(input: {
  open: boolean;
  covers: PanelCovers;
}): void {
  const wasOpen = useRef(input.open);
  useAfterCommit(input.open, () => {
    const was = wasOpen.current;
    wasOpen.current = input.open;
    if (input.open && !was) {
      // Nothing was covered while the panel was tucked.
      input.covers.bringOutNewlyCovered({
        addressId: input.covers.measure().addressId,
        nodeIds: new Set(),
      });
    }
  });
}

/**
 * The panel's laid-out size, and the most each length may be: the canvas box
 * less the gap above and below, and the smaller of half the canvas box and the
 * room between the panel's left inset in `corner` and the cover at the
 * canvas's right with its gap, never less than the panel's minimum.
 */
function measureLimits(input: {
  panel: HTMLElement | null;
  corner: AgentPanelCorner;
  store: ReturnType<typeof useStore>;
}): PanelLimits {
  const { min, initial } = AGENT_PANEL_SIZE_PX;
  const canvasBox = input.panel?.closest(
    `[data-slot="${CANVAS_SLOTS.canvasBox}"]`
  );
  const drawn = input.panel?.getBoundingClientRect();
  const box = canvasBox?.getBoundingClientRect();
  if (!(canvasBox && drawn && box)) {
    return { drawn: initial, max: initial };
  }
  const rightCover =
    measureRightCoveredWidth({ store: input.store, canvas: canvasBox }) +
    PANEL_GAP_PX;
  return {
    drawn: { width: drawn.width, height: drawn.height },
    max: {
      width: Math.max(
        min.width,
        Math.min(
          box.width / 2,
          box.width - leftInset(input.corner) - rightCover
        )
      ),
      height: Math.max(min.height, box.height - 2 * PANEL_GAP_PX),
    },
  };
}

/**
 * The panel's frame over the canvas box. `open` is the person's choice to have
 * the panel out, and `shown` is false while the panel is tucked or grown into
 * the expanded dialog, when the frame stays mounted, hidden and inert, so the
 * conversation it holds keeps its scroll position and its composer keeps its
 * text. The handles that resize it sit on its edges, outside the clipped card,
 * and a drag on the header of what it holds moves it between the bottom
 * corners.
 */
export function AgentPanelFrame({
  open,
  shown,
  children,
}: {
  open: boolean;
  shown: boolean;
  children: ReactNode;
}) {
  const store = useStore();
  const inspectorOpen = useAtomValue(inspectorOpenAtom);
  const reviewSheetShown = useAtomValue(isReviewSheetShownAtom);
  const panel = useRef<HTMLElement | null>(null);
  const covers = usePanelCovers(() => panel.current);
  useRevealWhenOpened({ open, covers });
  const move = usePanelMove({ panel: () => panel.current, covers });
  const resize = usePanelResize({
    panelId: AGENT_PANEL_ID,
    // The width edge is the one facing the canvas.
    inner: move.corner === "right" ? "left" : "right",
    covers,
    limits: () =>
      measureLimits({ panel: panel.current, corner: move.corner, store }),
  });
  return (
    <section
      aria-label="Agent"
      className={cn(
        "absolute z-20 flex",
        (resize.resizing || move.offset !== null) && "select-none",
        move.offset !== null && "cursor-grabbing"
      )}
      data-corner={move.corner}
      data-slot={CANVAS_SLOTS.agentPanel}
      hidden={!shown}
      id={AGENT_PANEL_ID}
      inert={!shown}
      ref={panel}
      style={panelStyle({
        corner: move.corner,
        inset: rightInset({ inspectorOpen, reviewSheetShown }),
        size: resize.size,
        offset: move.offset,
      })}
      {...move.handlers}
    >
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-clip rounded-xl border bg-popover text-popover-foreground shadow-lg">
        {children}
      </div>
      {resize.handles}
    </section>
  );
}

/**
 * Whether `element` sits inside the panel's frame, its resize edges included,
 * which lie outside the conversation.
 */
function panelFrameHolds(element: Element | null): boolean {
  return document.getElementById(AGENT_PANEL_ID)?.contains(element) ?? false;
}

/**
 * The agent from `md` up: its conversation in the floating panel, which the
 * person opens and tucks into the status strip's Agent button with that button
 * or Cmd+J (Ctrl+J), and which Expand grows into a dialog centred over the
 * dimmed editor. The panel stays open while the agent's edits land.
 */
export function AgentPanel({
  runtime,
  workflowId,
}: {
  runtime: AgentRuntime;
  workflowId: string;
}) {
  // The person's choice, kept in this browser across workflows and reloads.
  const [open, setOpen] = useAtom(agentOpenAtom);
  const togglePanel = useSetAtom(toggleAgentPanelAtom);
  // Whether the panel is grown into a dialog centred over the editor. It is
  // this page's alone: the panel opens floating after a reload or a tuck.
  const [expanded, setExpanded] = useState(false);
  const [attached, setAttached] = useState<AttachedStep | null>(null);
  const store = useStore();
  const reviewOpen = useAtomValue(isReviewOpenAtom);
  const workspace = useAtomValue(workflowWorkspaceViewAtom);
  // The draft refuses edits while the review is open. The review belongs to
  // Draft, so Runs leaves the composer as it is even while a review waits.
  const sendRefused = reviewOpen && workspace === "draft";
  const input = useRef<HTMLTextAreaElement>(null);
  const surface = useRef<HTMLDivElement>(null);
  const wasOpenRef = useRef(open);

  useAfterCommit(open, () => {
    const wasOpen = wasOpenRef.current;
    wasOpenRef.current = open;
    if (open) {
      return;
    }
    // The panel opens floating, however it was tucked: from here, from the
    // Agent button, or from another tab.
    setExpanded(false);
    // Tucked from elsewhere, such as the palette's Minimize agent, the panel
    // turns inert under focus, which falls to the page: it goes to the Agent
    // button, which brings the panel back.
    if (
      wasOpen &&
      (document.activeElement === document.body ||
        panelFrameHolds(document.activeElement))
    ) {
      focusAgentButton();
    }
  });

  // Tucks the panel into the status strip's Agent button. Focus inside the
  // panel would fall to the page as the panel hides, so it moves to the
  // button, which brings the panel back. The expanded dialog closes with the
  // panel and gives focus back to the same button.
  const tuckPanel = () => {
    if (
      surface.current?.contains(document.activeElement) ||
      panelFrameHolds(document.activeElement)
    ) {
      focusAgentButton();
    }
    setExpanded(false);
    setOpen(false);
  };

  // Cmd+J or Ctrl+J opens and tucks the panel from anywhere in the editor,
  // the agent's own field included, but not past an open dialog or menu
  // other than the panel's own expanded dialog.
  useDomEvent(document, "keydown", (event) => {
    if (
      !isAgentToggleChord(event) ||
      event.defaultPrevented ||
      !(expanded || editorChordAllowed(event, { inTextFields: true }))
    ) {
      return;
    }
    event.preventDefault();
    if (open) {
      tuckPanel();
    } else {
      togglePanel();
    }
  });

  // Escape tucks the panel and keeps the conversation. The expanded dialog
  // answers its own Escape, which returns it to the floating panel.
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== "Escape" || event.defaultPrevented || !open || expanded) {
      return;
    }
    event.preventDefault();
    tuckPanel();
  };

  const agent = (
    <div
      className="flex min-h-0 flex-1 flex-col"
      data-slot="workflow-agent"
      onKeyDown={onKeyDown}
      ref={surface}
    >
      <AgentConversation
        attached={attached}
        close="minimize"
        expansion={{ expanded, onToggle: () => setExpanded(!expanded) }}
        input={input}
        onAttachedChange={setAttached}
        onClose={tuckPanel}
        onOpen={() => setOpen(true)}
        runtime={runtime}
        sendRefused={sendRefused}
        showsConversation
        workflowId={workflowId}
      />
    </div>
  );
  // Expanded, the same conversation and composer move into a dialog centred
  // over the dimmed editor, and the floating frame hides. Their state lives
  // in the runtime and in this component, so both survive the move.
  return (
    <>
      <AgentPanelFrame open={open} shown={open && !expanded}>
        {expanded ? null : agent}
      </AgentPanelFrame>
      <Dialog
        onOpenChange={(next) => {
          if (!next) {
            setExpanded(false);
          }
        }}
        open={open && expanded}
      >
        <DialogContent
          aria-label="Agent"
          className="flex h-[80vh] w-[min(720px,calc(100%-2rem))] max-w-none flex-col gap-0 overflow-clip p-0 sm:max-w-none"
          // Back to the composer in the floating panel, or to the Agent
          // button when the panel tucked from the dialog.
          finalFocus={() =>
            store.get(agentOpenAtom) ? input.current : agentButton()
          }
          initialFocus={input}
          showCloseButton={false}
        >
          {expanded ? agent : null}
        </DialogContent>
      </Dialog>
    </>
  );
}
