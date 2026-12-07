/**
 * The build agent's floating panel at `md` and wider: a card over one of the
 * canvas's bottom corners holding the conversation, which opens and tucks
 * into the status strip's Agent button and grows into a centred dialog. It
 * floats inside the canvas box, so nothing it does changes the canvas's size.
 */

import { useReactFlowStoreApi, useViewportStore } from "@xyflow/react";
import { useAtom, useAtomValue, useSetAtom, useStore } from "jotai";
import { type KeyboardEvent, type ReactNode, useRef, useState } from "react";
import { cn } from "@wfgraph/shared/utils";
import {
  AgentConversation,
  type AgentRuntime,
} from "#src/components/agent/agent-conversation";
import type { AttachedStep } from "#src/components/agent/attached-steps";
import { Dialog, DialogContent } from "#src/components/ui/dialog";
import { inspectorCoveredWidthAtom } from "#src/components/workflow/canvas-reveal/canvas-reveal-state";
import { FLOATING_OUTLINE_REACH_PX } from "#src/components/workflow/layout/editor-layout";
import { useOutlineControls } from "#src/components/workflow/layout/use-outline-controls";
import { reviewSheetCoveredWidth } from "#src/components/workflow/review/review-sheet";
import {
  CANVAS_SLOTS,
  canvasBoxOf,
  type ScreenBox,
} from "#src/components/workflow/usable-canvas";
import { useAfterCommit, useDomEvent } from "#src/hooks/effects";
import { useIsMobile } from "#src/hooks/use-mobile";
import {
  AGENT_PANEL_SIZE_PX,
  type AgentPanelSize,
  agentPanelCornerAtom,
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
import { agentPanelLayout } from "./agent-panel-geometry";
import { usePanelMove } from "./agent-panel-move";
import { usePanelResize } from "./agent-panel-resize";

/** The `id` of the panel, which the Agent button names as what it controls. */
export const AGENT_PANEL_ID = "agent-panel";

/** The `data-slot` of the status strip's Agent button. */
export const AGENT_BUTTON_SLOT = "agent-button";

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
 * The width covered at the right edge of a canvas `canvasWidth` wide: the
 * review sheet's while `reviewSheetShown`, which reaches over the Inspector
 * card, or `inspectorCovered`, the open card's.
 */
function rightCovered(
  canvasWidth: number,
  inspectorCovered: number,
  reviewSheetShown: boolean
): number {
  return Math.max(
    inspectorCovered,
    reviewSheetShown ? reviewSheetCoveredWidth(canvasWidth) : 0
  );
}

/** How far the floating outline reaches from the canvas's left edge, 0 while hidden. */
function useOutlineReach(): number {
  return useOutlineControls().shown ? FLOATING_OUTLINE_REACH_PX : 0;
}

/**
 * Whether the review sheet leaves too little room beside it for the panel at
 * its minimum width and the graph's room past it, in which case the panel hides for as long as the sheet
 * shows and comes back as it closes. The stored open state is untouched, and
 * the Agent button, Cmd+J and the palette leave the panel alone meanwhile.
 * Always false on a phone, where the agent has no panel.
 */
export function useAgentPanelHiddenByReview(): boolean {
  const isMobile = useIsMobile();
  const width = useViewportStore((state) => state.width);
  const height = useViewportStore((state) => state.height);
  const corner = useAtomValue(agentPanelCornerAtom);
  const reviewSheetShown = useAtomValue(isReviewSheetShownAtom);
  const outlineReach = useOutlineReach();
  if (isMobile || !reviewSheetShown) {
    return false;
  }
  return !agentPanelLayout({
    canvas: { width, height },
    corner,
    rightCovered: reviewSheetCoveredWidth(width),
    outlineReach,
    size: AGENT_PANEL_SIZE_PX.min,
  }).fits;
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
      input.covers.bringOutCovered();
    }
  });
}

/**
 * The panel's frame over the canvas box. `open` is the person's choice to have
 * the panel out, and `shown` is false while the panel is tucked or grown into
 * the expanded dialog, when the frame stays mounted, hidden and inert, so the
 * conversation it holds keeps its scroll position and its composer keeps its
 * text. It draws where `agentPanelLayout` puts it in the canvas box, which
 * React Flow's canvas fills, and stays hidden until React Flow has measured
 * it. The handles that resize it sit on its edges, outside the clipped card,
 * and a drag on the header of what it holds moves it between the corners.
 */
export function AgentPanelFrame({
  open,
  shown,
  onEscape,
  children,
}: {
  open: boolean;
  shown: boolean;
  onEscape?: (() => void) | undefined;
  children: ReactNode;
}) {
  const store = useStore();
  const flowStore = useReactFlowStoreApi();
  const canvas = {
    width: useViewportStore((state) => state.width),
    height: useViewportStore((state) => state.height),
  };
  const inspectorCovered = useAtomValue(inspectorCoveredWidthAtom);
  const reviewSheetShown = useAtomValue(isReviewSheetShownAtom);
  const outlineReach = useOutlineReach();
  const panel = useRef<HTMLElement | null>(null);

  // The panel's layout as of now rather than as of the last render, which a
  // release reads before the render that draws it.
  const layoutNow = () => {
    const { width, height } = flowStore.viewportStore.getState();
    return agentPanelLayout({
      canvas: { width, height },
      corner: store.get(agentPanelCornerAtom),
      rightCovered: rightCovered(
        width,
        store.get(inspectorCoveredWidthAtom),
        store.get(isReviewSheetShownAtom)
      ),
      outlineReach,
      size: resize.currentSize(),
    });
  };

  // Where the panel sits on screen, in viewport pixels, or null while hidden.
  const panelBox = (): ScreenBox | null => {
    const frame = panel.current;
    const canvasBox = frame === null ? null : canvasBoxOf(frame);
    if (frame === null || frame.hidden || canvasBox === null) {
      return null;
    }
    const origin = canvasBox.getBoundingClientRect();
    const { bounds } = layoutNow();
    return {
      left: origin.left + bounds.x,
      top: origin.top + bounds.y,
      right: origin.left + bounds.x + bounds.width,
      bottom: origin.top + bounds.y + bounds.height,
    };
  };

  const covers = usePanelCovers({
    panelBox,
    canvasBox: () => (panel.current ? canvasBoxOf(panel.current) : null),
  });
  useRevealWhenOpened({ open, covers });
  const move = usePanelMove({
    panelBox,
    canvasBox: () => (panel.current ? canvasBoxOf(panel.current) : null),
    covers,
  });
  const resize = usePanelResize({
    panelId: AGENT_PANEL_ID,
    // The width edge is the one facing the canvas.
    inner: move.corner === "right" ? "left" : "right",
    covers,
    limits: () => {
      const { bounds, max } = layoutNow();
      const drawn: AgentPanelSize = {
        width: bounds.width,
        height: bounds.height,
      };
      return { drawn, max };
    },
  });
  const layout = agentPanelLayout({
    canvas,
    corner: move.corner,
    rightCovered: rightCovered(
      canvas.width,
      inspectorCovered,
      reviewSheetShown
    ),
    outlineReach,
    size: resize.size,
  });
  const hiddenByReview = useAgentPanelHiddenByReview();
  // Before React Flow measures the canvas the panel has nowhere to sit.
  const measured = canvas.width > 0 && canvas.height > 0;
  const visible = shown && measured && !hiddenByReview;
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== "Escape" || event.defaultPrevented || !shown) {
      return;
    }
    event.preventDefault();
    resize.finishKeyResize();
    onEscape?.();
  };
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
      hidden={!visible}
      id={AGENT_PANEL_ID}
      inert={!visible}
      onKeyDown={onKeyDown}
      ref={panel}
      style={{
        left: layout.bounds.x,
        top: layout.bounds.y,
        width: layout.bounds.width,
        height: layout.bounds.height,
        transform:
          move.offset === null
            ? undefined
            : `translate(${move.offset.x}px, ${move.offset.y}px)`,
      }}
      {...move.handlers}
    >
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-clip rounded-xl border bg-popover text-popover-foreground shadow-lg">
        {children}
      </div>
      {resize.renderHandles({
        drawn: { width: layout.bounds.width, height: layout.bounds.height },
        max: layout.max,
      })}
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
  const hiddenByReview = useAgentPanelHiddenByReview();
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

  useAfterCommit(hiddenByReview, () => {
    if (hiddenByReview) {
      setExpanded(false);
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
    // Beside a review sheet that leaves it no room the panel stays as it is.
    if (hiddenByReview) {
      return;
    }
    if (open) {
      tuckPanel();
    } else {
      togglePanel();
    }
  });

  const agent = (
    <div
      className="flex min-h-0 flex-1 flex-col"
      data-slot="workflow-agent"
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
      <AgentPanelFrame
        onEscape={tuckPanel}
        open={open}
        shown={open && !expanded}
      >
        {expanded ? null : agent}
      </AgentPanelFrame>
      <Dialog
        onOpenChange={(next) => {
          if (!next) {
            setExpanded(false);
          }
        }}
        open={open && expanded && !hiddenByReview}
      >
        <DialogContent
          aria-label="Agent"
          className="flex h-[80vh] w-[min(720px,calc(100%-2rem))] max-w-none flex-col gap-0 overflow-clip p-0 sm:max-w-none"
          // Back to the composer in the floating panel, or to the first enabled
          // control when the composer is disabled, or to the Agent button when
          // the panel tucked or hid behind the review sheet.
          finalFocus={() => {
            if (!store.get(agentOpenAtom) || hiddenByReview) {
              return agentButton();
            }
            if (input.current !== null && !input.current.disabled) {
              return input.current;
            }
            return (
              document
                .getElementById(AGENT_PANEL_ID)
                ?.querySelector<HTMLElement>(
                  "button:not(:disabled), textarea:not(:disabled), [tabindex='0']"
                ) ?? agentButton()
            );
          }}
          initialFocus={input}
          showCloseButton={false}
        >
          {expanded ? agent : null}
        </DialogContent>
      </Dialog>
    </>
  );
}
