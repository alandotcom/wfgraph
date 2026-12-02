/**
 * The build agent: its conversation, and the prompt line at the conversation's
 * foot. From `md` up both sit in a panel floating over a bottom corner of the
 * canvas, which the person opens and tucks into the status strip's Agent
 * button with that button or Cmd+J (Ctrl+J). On a phone the prompt line sits
 * below the main view and the conversation opens over the whole screen. The
 * agent works on the whole workflow, so it sits with the workflow rather than
 * in the Inspector, which is about one step. A step the person selected is
 * offered as a chip they may attach to the message; nothing is attached unless
 * they attach it.
 *
 * The runtime stays mounted while the panel is tucked, while a phone's
 * conversation is closed, and while the review sheet hides a phone's agent, so
 * a turn in progress keeps going. The thread is kept in this browser per
 * workflow until "New conversation" clears it.
 *
 * Absent entirely when the host configured no model, or for a person who may
 * not use the agent: a disabled control the user cannot enable is worse than
 * no control.
 */

import {
  AssistantRuntimeProvider,
  AuiIf,
  ComposerPrimitive,
  useAuiState,
} from "@assistant-ui/react";
import {
  ArrowLeft,
  ArrowUpIcon,
  Maximize2,
  Minimize2,
  Minus,
  Plus,
  SquareIcon,
  SquarePenIcon,
  X,
} from "lucide-react";
import { useAtom, useAtomValue, useSetAtom, useStore } from "jotai";
import { motion, type Transition, useReducedMotion } from "motion/react";
import { type KeyboardEvent, type RefObject, useRef, useState } from "react";
import { cn } from "@wfgraph/shared/utils";
import { omitUndefined } from "@wfgraph/shared/utils/omit-undefined";
import { isBlank } from "@wfgraph/shared/types/string";
import { AgentThread } from "#src/components/agent/agent-thread";
import {
  AGENT_PANEL_ID,
  AgentPanelFrame,
  agentButton,
  focusAgentButton,
} from "#src/components/agent/agent-panel";
import { AGENT_PANEL_HEADER_SLOT } from "#src/components/agent/agent-panel-move";
import { Dialog, DialogContent } from "#src/components/ui/dialog";
import { useSelectedStep } from "#src/components/workflow/use-selected-step";
import {
  ATTACHED_STEPS_KEY,
  type AttachedStep,
  attachedStepText,
} from "#src/components/agent/attached-steps";
import { forgetAgentThread } from "#src/components/agent/thread-storage";
import { useAgentRuntime } from "#src/components/agent/use-agent-runtime";
import { Button } from "#src/components/ui/button";
import {
  useAfterCommit,
  useAfterPaint,
  useDomEvent,
  useElementSize,
} from "#src/hooks/effects";
import { useIsMobile } from "#src/hooks/use-mobile";
import { agentPanelOpenAtom } from "#src/lib/agent-panel-store";
import { canUseBuildAgent } from "#src/lib/authorization";
import {
  editorChordAllowed,
  isAgentToggleChord,
} from "#src/lib/editor-shortcuts";
import { isAgentEnabled } from "#src/lib/extensions";
import {
  isReviewOpenAtom,
  isReviewSheetShownAtom,
} from "#src/lib/workflow-review-store";
import { currentWorkflowIdAtom } from "#src/lib/workflow-save-store";
import {
  agentComposerFocusRequestAtom,
  agentConversationOpenAtom,
  agentReplyUnseenAtom,
  isGeneratingAtom,
  toggleAgentPanelAtom,
  workflowWorkspaceViewAtom,
} from "#src/lib/workflow-ui-store";

type AgentRuntime = ReturnType<typeof useAgentRuntime>;

/** The words in the composer before anything is typed. */
export const AGENT_COMPOSER_PLACEHOLDER =
  "Ask about this workflow or describe a change";

/**
 * The words in the panel's composer while the review is open, when the draft
 * refuses edits and a message cannot be sent.
 */
const AGENT_COMPOSER_REVIEW_PLACEHOLDER =
  "Close the review to message the agent";

/**
 * Where the agent shows: `panel` from `md` up, `phone` below it.
 * `VARIANT_LAYOUTS` holds what each one changes.
 */
export type WorkflowAgentVariant = "panel" | "phone";

/**
 * The line's grow and shrink as its chip row opens and closes, in the 150 to
 * 250ms band, on Tailwind's `ease-out` curve. Motion runs it as a layout
 * animation: each box takes its new size at once and a transform carries it
 * from where it was, so nothing animates width, height or padding.
 */
const PROMPT_TRANSITION: Transition = { duration: 0.2, ease: [0, 0, 0.2, 1] };

/**
 * The line's corner radius, `rounded-xl`, as a number in the style prop,
 * where Motion can correct a radius for the scale a layout animation applies.
 */
const PROMPT_RADIUS_PX = 14;

/**
 * The Motion props of a box that moves when the line changes shape: `size`
 * for the line itself, which scales as its chip row opens and closes, and
 * `position` for a box that keeps its own size and moves with the line's
 * edges. `key` changes exactly when the line changes shape. Under reduced
 * motion there are none, and the line changes at once.
 */
function usePromptLayout(
  kind: "size" | "position",
  key: string
): {
  layout?: true | "position";
  layoutDependency?: string;
  transition?: Transition;
} {
  if (useReducedMotion() === true) {
    return {};
  }
  return {
    layout: kind === "size" ? true : "position",
    layoutDependency: key,
    transition: PROMPT_TRANSITION,
  };
}

/** What the agent is doing that the person has not seen, if anything. */
type AgentMark = "working" | "replied" | null;

/** The rules and the layout one variant of the agent follows. */
interface VariantLayout {
  /**
   * Whether the conversation shows whenever the agent does. The panel holds it
   * above the prompt line while the panel is open, and a phone opens it from
   * the line.
   */
  conversationAlwaysShown: boolean;
  /**
   * Whether focusing or clicking a phone's line opens a conversation whose
   * thread holds no messages. Enter or Down in an empty line opens it either
   * way, and focus opens a thread that holds messages either way.
   */
  focusOpensEmptyThread: boolean;
  /** The header control that puts the conversation out of sight. */
  closeControl: "minimize" | "back";
  /** Classes on the agent's outer box, given whether the conversation is open. */
  surfaceClass: (open: boolean) => string;
  /** Classes on the conversation's box. */
  conversationClass: string;
  /** Classes on the box around the prompt line. */
  composerClass: string;
  /**
   * Whether the agent's first edit in a turn collapses the open conversation
   * to the line, so the person sees the edit land. It does where the
   * conversation covers the steps the edit changes.
   */
  collapsesOnEdit: boolean;
  /**
   * Whether the agent stays on screen while the review sheet is open. The
   * panel sits beside the sheet and refuses to send, since the draft refuses
   * edits then; a phone's sheet covers the screen and its agent hides.
   */
  showsDuringReview: boolean;
}

const VARIANT_LAYOUTS: Record<WorkflowAgentVariant, VariantLayout> = {
  // The panel floats over a bottom corner of the canvas beside the Inspector
  // card. It stays open while the agent's edits land; the person tucks it away
  // when it covers what they want to see.
  panel: {
    conversationAlwaysShown: true,
    focusOpensEmptyThread: false,
    closeControl: "minimize",
    surfaceClass: () => "flex-1",
    conversationClass: "flex-1",
    composerClass: "w-full p-2",
    collapsesOnEdit: false,
    showsDuringReview: true,
  },
  // The line sits at full height below the main view in the page's flow, and
  // the open conversation covers the whole screen under a Back control.
  phone: {
    conversationAlwaysShown: false,
    focusOpensEmptyThread: true,
    closeControl: "back",
    surfaceClass: (open) =>
      open
        ? "fixed inset-0 z-40 bg-sidebar pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]"
        : "",
    conversationClass: "flex-1",
    composerClass: "w-full p-2",
    collapsesOnEdit: true,
    showsDuringReview: false,
  },
};

/**
 * What the line's chip row holds: the selected step offered as a chip
 * (`offer`) when it is not the one attached already, and whether the row
 * shows at all, which it does for an attached step or an offer.
 */
function chipRow(
  attached: AttachedStep | null,
  offered: AttachedStep | null
): { offer: AttachedStep | null; shows: boolean } {
  const offer =
    offered !== null && offered.id !== attached?.id ? offered : null;
  return { offer, shows: attached !== null || offer !== null };
}

/**
 * The one step the selection holds, as the chip that offers it: its number in
 * the outline, when it has one, and its label.
 */
function useOfferedStep(): AttachedStep | null {
  const step = useSelectedStep();
  return step === null
    ? null
    : omitUndefined({
        id: step.node.id,
        label: step.label,
        number: step.number,
      });
}

/**
 * The conversation's header: what it is, whether the agent is working, a new
 * conversation, and the control that puts it out of sight: a phone's Back at
 * the start, or the panel's Minimize at the end, which tucks the panel into
 * the status strip's Agent button and keeps the conversation.
 */
function ConversationHeader({
  closeControl,
  onClose,
  onNewConversation,
  expansion,
}: {
  closeControl: VariantLayout["closeControl"];
  onClose: () => void;
  onNewConversation: () => void;
  /**
   * The panel's Expand control, which grows it into a centred dialog, or its
   * Collapse control once it is expanded. Absent on a phone.
   */
  expansion?: { expanded: boolean; onToggle: () => void } | undefined;
}) {
  const isGenerating = useAtomValue(isGeneratingAtom);
  // The floating panel's header is what a drag moves it by.
  const movesPanel = expansion !== undefined && !expansion.expanded;
  return (
    <div
      className={cn(
        "flex h-10 shrink-0 items-center gap-2 border-b px-2",
        movesPanel && "cursor-grab touch-none"
      )}
      data-slot={movesPanel ? AGENT_PANEL_HEADER_SLOT : undefined}
    >
      {closeControl === "back" ? (
        <Button
          aria-label="Back"
          onClick={onClose}
          size="icon"
          type="button"
          variant="ghost"
        >
          <ArrowLeft />
        </Button>
      ) : null}
      <h2 className="pl-1 font-medium text-sm">Agent</h2>
      {isGenerating ? (
        <span
          className="shimmer text-muted-foreground text-xs motion-reduce:animate-none"
          role="status"
        >
          Working
        </span>
      ) : null}
      <span className="flex-1" />
      <Button
        disabled={isGenerating}
        onClick={onNewConversation}
        size="sm"
        type="button"
        variant="ghost"
      >
        <SquarePenIcon />
        New conversation
      </Button>
      {expansion ? (
        <Button
          aria-label={expansion.expanded ? "Collapse" : "Expand"}
          onClick={expansion.onToggle}
          size="icon-sm"
          type="button"
          variant="ghost"
        >
          {expansion.expanded ? <Minimize2 /> : <Maximize2 />}
        </Button>
      ) : null}
      {closeControl === "minimize" ? (
        <Button
          aria-label="Minimize"
          onClick={onClose}
          size="icon-sm"
          type="button"
          variant="ghost"
        >
          <Minus />
        </Button>
      ) : null}
    </div>
  );
}

/**
 * The prompt line: the attached step's chip or the selected step offered as
 * one, the text field, and Send, or Stop while the agent works. `mark` draws a
 * quiet dot, named for what it means, while the agent is working or has
 * replied since the conversation was collapsed. `layoutKey` changes whenever
 * the line changes shape, which is when Motion measures it and animates the
 * change. `sendRefused` disables the field and Send while the review is open,
 * and says why in the field's placeholder.
 */
function PromptLine({
  input,
  layoutKey,
  attached,
  offered,
  mark,
  sendRefused,
  onAttach,
  onDetach,
  onSend,
  onActivate,
  onOpen,
}: {
  input: RefObject<HTMLTextAreaElement | null>;
  layoutKey: string;
  attached: AttachedStep | null;
  offered: AttachedStep | null;
  mark: AgentMark;
  sendRefused: boolean;
  onAttach: (step: AttachedStep) => void;
  onDetach: () => void;
  onSend: () => void;
  /** Opens the conversation when the thread holds messages. */
  onActivate: () => void;
  /** Opens the conversation, empty or not. */
  onOpen: () => void;
}) {
  const chips = chipRow(attached, offered);
  const offer = chips.offer;
  const box = usePromptLayout("size", layoutKey);
  // Each part of the line keeps its own size while the line's box scales, and
  // moves from where it was to where the new shape puts it.
  const part = usePromptLayout("position", layoutKey);
  // The text field sizes its rows to its text, or to its placeholder while it
  // is empty, whenever it renders. Resizing the agent's panel changes the
  // line's width without rendering the field, so the field takes the line's
  // measured width as a prop and renders again, wrapping at the new width.
  const { ref: lineRef, size: lineSize } = useElementSize(true);
  return (
    // The line grows upward from a bottom edge that stays put: the box takes
    // its new size at once, and a scale from its bottom centre carries it there.
    <motion.div
      className="relative flex flex-col border bg-card px-2 py-1.5 shadow-sm focus-within:border-ring focus-within:ring-2 focus-within:ring-ring"
      data-slot="agent-prompt-line"
      ref={lineRef}
      {...box}
      style={{ borderRadius: PROMPT_RADIUS_PX }}
    >
      {chips.shows ? (
        // The chip row fades in as it rises with the line's top edge. The gap
        // to the text row is this row's own bottom padding.
        <motion.div
          {...part}
          animate={{ opacity: 1 }}
          className="flex flex-wrap items-center gap-1 px-1 pb-1"
          data-slot="agent-chip-row"
          initial={part.layout === undefined ? false : { opacity: 0 }}
        >
          {attached ? (
            <span
              className="flex items-center gap-1 rounded-md border bg-muted py-0.5 pr-0.5 pl-1.5 text-xs"
              data-slot="agent-attached-step"
            >
              {attachedStepText(attached)}
              <Button
                aria-label={`Remove ${attachedStepText(attached)}`}
                onClick={onDetach}
                size="icon-xs"
                type="button"
                variant="ghost"
              >
                <X />
              </Button>
            </span>
          ) : null}
          {offer ? (
            <Button
              aria-label={`Attach ${attachedStepText(offer)}`}
              className="text-muted-foreground"
              onClick={() => onAttach(offer)}
              size="xs"
              type="button"
              variant="ghost"
            >
              <Plus />
              {attachedStepText(offer)}
            </Button>
          ) : null}
        </motion.div>
      ) : null}
      <ComposerPrimitive.Root
        className="flex items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          onSend();
        }}
      >
        {mark ? (
          // The dot is the one visible sign of a reply, so it is also the
          // control that shows it. The hit area reaches past the 8px dot.
          <motion.button
            {...part}
            aria-label={
              mark === "working"
                ? "The agent is working. Show the conversation"
                : "The agent replied. Show the conversation"
            }
            className="mb-1.5 flex size-6 shrink-0 items-center justify-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring"
            data-slot="agent-mark"
            onClick={onOpen}
            type="button"
          >
            <span className="size-2 rounded-full bg-primary" />
          </motion.button>
        ) : null}
        <motion.div {...part} className="flex min-w-0 flex-1">
          <ComposerPrimitive.Input
            aria-label="Message the agent"
            cancelOnEscape={false}
            className="max-h-32 min-h-8 w-full resize-none bg-transparent px-1 py-1.5 text-base outline-none placeholder:text-muted-foreground md:text-sm"
            // Focus and a click may open the conversation (`onActivate` decides),
            // and Enter or Down in an empty line always opens it.
            onClick={onActivate}
            onFocus={onActivate}
            onKeyDown={(event: KeyboardEvent<HTMLTextAreaElement>) => {
              const empty = isBlank(event.currentTarget.value);
              if (event.key === "ArrowDown" && empty) {
                event.preventDefault();
                onOpen();
                return;
              }
              if (
                event.key === "Enter" &&
                !event.shiftKey &&
                !event.nativeEvent.isComposing
              ) {
                event.preventDefault();
                if (empty) {
                  onOpen();
                  return;
                }
                onSend();
              }
            }}
            placeholder={
              sendRefused
                ? AGENT_COMPOSER_REVIEW_PLACEHOLDER
                : AGENT_COMPOSER_PLACEHOLDER
            }
            data-line-width={lineSize?.width}
            disabled={sendRefused}
            ref={input}
            rows={1}
            submitMode="none"
          />
        </motion.div>
        <motion.div {...part} className="mb-1 flex shrink-0">
          <AuiIf condition={(state) => !state.thread.isRunning}>
            <Button
              aria-label="Send"
              disabled={sendRefused}
              size="icon-sm"
              type="submit"
            >
              <ArrowUpIcon />
            </Button>
          </AuiIf>
          <AuiIf condition={(state) => state.thread.isRunning}>
            <ComposerPrimitive.Cancel asChild>
              <Button aria-label="Stop" size="icon-sm" variant="outline">
                <SquareIcon />
              </Button>
            </ComposerPrimitive.Cancel>
          </AuiIf>
        </motion.div>
      </ComposerPrimitive.Root>
    </motion.div>
  );
}

/**
 * Whether `element` sits inside the panel's frame, its resize edges included,
 * which lie outside the conversation.
 */
function panelFrameHolds(element: Element | null): boolean {
  return document.getElementById(AGENT_PANEL_ID)?.contains(element) ?? false;
}

function AgentSurface({
  variant,
  runtime,
  workflowId,
}: {
  variant: WorkflowAgentVariant;
  runtime: AgentRuntime;
  workflowId: string;
}) {
  const layout = VARIANT_LAYOUTS[variant];
  const [conversationOpen, setConversationOpen] = useAtom(
    agentConversationOpenAtom
  );
  const [panelOpen, setPanelOpen] = useAtom(agentPanelOpenAtom);
  // The panel's open state is the person's, kept in this browser; a phone's
  // full-screen conversation opens from its line and is kept in memory.
  const open = variant === "panel" ? panelOpen : conversationOpen;
  const setOpen = variant === "panel" ? setPanelOpen : setConversationOpen;
  const togglePanel = useSetAtom(toggleAgentPanelAtom);
  // Whether the panel is grown into a dialog centred over the editor. It is
  // this page's alone: the panel opens floating after a reload or a tuck.
  const [expanded, setExpanded] = useState(false);
  const store = useStore();
  const [focusRequest, setFocusRequest] = useAtom(
    agentComposerFocusRequestAtom
  );
  const reviewShown = useAtomValue(isReviewSheetShownAtom);
  const reviewOpen = useAtomValue(isReviewOpenAtom);
  const workspace = useAtomValue(workflowWorkspaceViewAtom);
  // The review belongs to Draft, so Runs leaves the composer as it is even
  // while a review waits in Draft.
  const sendRefused =
    layout.showsDuringReview && reviewOpen && workspace === "draft";
  const running = useAuiState((state) => state.thread.isRunning);
  const threadEmpty = useAuiState(
    (state) => state.thread.messages.length === 0
  );
  const offered = useOfferedStep();
  const [attached, setAttached] = useState<AttachedStep | null>(null);
  const [unseen, setUnseen] = useAtom(agentReplyUnseenAtom);
  const input = useRef<HTMLTextAreaElement>(null);
  const surface = useRef<HTMLDivElement>(null);
  const wasRunning = useRef(running);
  const wasOpenRef = useRef(open);
  // True only inside `focusLineKeepingClosed`. The browser runs the line's
  // focus handler synchronously inside `focus()`, so the handler reads it.
  const keepClosedOnFocus = useRef(false);

  // Moves focus to the line as the conversation collapses, without the line's
  // focus handler opening the conversation again.
  const focusLineKeepingClosed = () => {
    keepClosedOnFocus.current = true;
    input.current?.focus({ preventScroll: true });
    keepClosedOnFocus.current = false;
  };

  // A reply that finishes while the conversation is out of sight marks the
  // phone's line and the status strip's Agent button until it is opened.
  useAfterCommit(running, () => {
    if (wasRunning.current && !running && !open) {
      setUnseen(true);
    }
    wasRunning.current = running;
  });
  useAfterCommit(open, () => {
    const wasOpen = wasOpenRef.current;
    wasOpenRef.current = open;
    if (open) {
      setUnseen(false);
      return;
    }
    // The panel opens floating, however it was tucked: from here, from the
    // Agent button, or from another tab.
    setExpanded(false);
    // Tucked from elsewhere, such as the palette's Minimize agent, the panel
    // turns inert under focus, which falls to the page: it goes to the Agent
    // button, which brings the panel back.
    if (
      variant === "panel" &&
      wasOpen &&
      (document.activeElement === document.body ||
        panelFrameHolds(document.activeElement))
    ) {
      focusAgentButton();
    }
    // On a phone the conversation also collapses when the agent's edit lands,
    // and focus inside it would fall to the page: it goes to the line instead.
    if (
      variant === "phone" &&
      wasOpen &&
      document.activeElement === document.body
    ) {
      focusLineKeepingClosed();
    }
  });

  // The palette's Agent command and opening the panel ask for the line with
  // the cursor in it.
  useAfterPaint(focusRequest?.sequence ?? 0, () => {
    if (focusRequest === null) {
      return;
    }
    setFocusRequest(null);
    if (focusRequest.text !== undefined) {
      runtime.thread.composer.setText(focusRequest.text);
    }
    input.current?.focus({ preventScroll: true });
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
    setPanelOpen(false);
  };

  // Cmd+J or Ctrl+J opens and tucks the panel from anywhere in the editor,
  // the agent's own field included, but not past an open dialog or menu
  // other than the panel's own expanded dialog.
  useDomEvent(
    document,
    "keydown",
    (event) => {
      if (
        !isAgentToggleChord(event) ||
        event.defaultPrevented ||
        !(expanded || editorChordAllowed(event, { inTextFields: true }))
      ) {
        return;
      }
      event.preventDefault();
      if (panelOpen) {
        tuckPanel();
      } else {
        togglePanel();
      }
    },
    { enabled: variant === "panel" }
  );

  const close = () => {
    if (variant === "panel") {
      tuckPanel();
      return;
    }
    setOpen(false);
    focusLineKeepingClosed();
  };

  const focusLine = () => {
    input.current?.focus({ preventScroll: true });
  };

  const send = () => {
    const { text } = runtime.thread.composer.getState();
    if (isBlank(text) || running || sendRefused) {
      return;
    }
    runtime.thread.append(
      omitUndefined({
        role: "user" as const,
        content: [{ type: "text" as const, text }],
        metadata:
          attached === null
            ? undefined
            : { custom: { [ATTACHED_STEPS_KEY]: [attached] } },
      })
    );
    runtime.thread.composer.setText("");
    setAttached(null);
    setOpen(true);
  };

  // The stored copy goes first, so nothing the reset leaves behind can be
  // loaded back into the new thread.
  const newConversation = () => {
    forgetAgentThread(workflowId);
    runtime.thread.reset();
  };

  // Escape puts the conversation out of sight and keeps it: the panel tucks,
  // and a phone's conversation collapses to its line. The expanded dialog
  // answers its own Escape, which returns it to the floating panel.
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== "Escape" || event.defaultPrevented || !open || expanded) {
      return;
    }
    event.preventDefault();
    close();
  };

  const mark: AgentMark = running ? "working" : unseen ? "replied" : null;
  // Changes exactly when the line changes shape, which is when Motion
  // measures the line and the boxes around it and animates the change.
  const layoutKey = String(chipRow(attached, offered).shows);
  const conversationLayout = usePromptLayout("position", layoutKey);

  const line = (
    <PromptLine
      attached={attached}
      input={input}
      layoutKey={layoutKey}
      mark={open ? null : mark}
      offered={offered}
      // The pressed chip leaves the page with its row, so focus goes back to
      // the line, which lets the person keep typing.
      onAttach={(step) => {
        setAttached(step);
        focusLine();
      }}
      onDetach={() => {
        setAttached(null);
        focusLine();
      }}
      onActivate={() => {
        if (
          !keepClosedOnFocus.current &&
          (layout.focusOpensEmptyThread || !threadEmpty)
        ) {
          setOpen(true);
        }
      }}
      onOpen={() => setOpen(true)}
      onSend={send}
      sendRefused={sendRefused}
    />
  );
  const conversation =
    open || layout.conversationAlwaysShown ? (
      // The conversation stands on the line, so it rides the line's top edge
      // when a chip row opens or closes under it.
      <motion.section
        aria-label="Agent conversation"
        className={cn(
          "flex min-h-0 flex-col overflow-hidden bg-popover text-popover-foreground",
          layout.conversationClass
        )}
        data-slot="agent-conversation"
        {...conversationLayout}
      >
        <ConversationHeader
          closeControl={layout.closeControl}
          expansion={
            variant === "panel"
              ? { expanded, onToggle: () => setExpanded(!expanded) }
              : undefined
          }
          onClose={close}
          onNewConversation={newConversation}
        />
        <AgentThread />
      </motion.section>
    ) : null;

  const agent = (
    <div
      className={cn(
        "flex min-h-0 flex-col",
        layout.surfaceClass(open),
        // A phone's review sheet covers the screen, so its agent hides and
        // keeps its conversation.
        !layout.showsDuringReview && reviewShown && "hidden"
      )}
      data-slot="workflow-agent"
      onKeyDown={onKeyDown}
      ref={surface}
    >
      {conversation}
      <div className={layout.composerClass} data-slot="agent-composer">
        {line}
      </div>
    </div>
  );
  if (variant === "phone") {
    return agent;
  }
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
            store.get(agentPanelOpenAtom) ? input.current : agentButton()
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

/**
 * The agent for `workflowId`, laid out for `variant`, with no check of whether
 * the server offers an agent: `WorkflowAgent` makes that check.
 */
export function WorkflowAgentView({
  variant,
  workflowId,
}: {
  variant: WorkflowAgentVariant;
  workflowId: string;
}) {
  const runtime = useAgentRuntime(workflowId, {
    collapsesOnEdit: VARIANT_LAYOUTS[variant].collapsesOnEdit,
  });
  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <AgentSurface
        runtime={runtime}
        variant={variant}
        workflowId={workflowId}
      />
    </AssistantRuntimeProvider>
  );
}

/**
 * Whether the editor offers the agent: a workflow is open, the server offers
 * an agent, and the viewer may use it. `WorkflowAgent` renders nothing
 * otherwise, and the status strip shows no Agent button.
 */
export function useWorkflowAgentOffered(): boolean {
  const workflowId = useAtomValue(currentWorkflowIdAtom);
  return workflowId !== null && isAgentEnabled() && canUseBuildAgent();
}

/**
 * The agent for the open workflow, where `useWorkflowAgentOffered` answers
 * true: its floating panel over the canvas box from `md` up, and on a phone
 * the prompt line that fills the box its parent gives it.
 */
export function WorkflowAgent() {
  const workflowId = useAtomValue(currentWorkflowIdAtom);
  const offered = useWorkflowAgentOffered();
  const variant: WorkflowAgentVariant = useIsMobile() ? "phone" : "panel";
  if (workflowId === null || !offered) {
    return null;
  }
  return (
    <WorkflowAgentView
      key={workflowId}
      variant={variant}
      workflowId={workflowId}
    />
  );
}
