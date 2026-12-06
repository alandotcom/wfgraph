/**
 * The build agent's conversation: its header, the thread, and the prompt line
 * at its foot, as both layouts of the agent show it. `AgentPanel` holds it in
 * the floating panel from `md` up, and `PhoneAgent` on a phone, where it opens
 * over the whole screen. Each passes what its layout decides.
 */

import { AuiIf, ComposerPrimitive, useAuiState } from "@assistant-ui/react";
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
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { motion, type Transition, useReducedMotion } from "motion/react";
import { type KeyboardEvent, type RefObject, useRef } from "react";
import { cn } from "@wfgraph/shared/utils";
import { omitUndefined } from "@wfgraph/shared/utils/omit-undefined";
import { isBlank } from "@wfgraph/shared/types/string";
import { AgentThread } from "#src/components/agent/agent-thread";
import { AGENT_PANEL_HEADER_SLOT } from "#src/components/agent/agent-panel-move";
import { Button } from "#src/components/ui/button";
import { useSelectedStep } from "#src/components/workflow/use-selected-step";
import {
  ATTACHED_STEPS_KEY,
  type AttachedStep,
  attachedStepText,
} from "#src/components/agent/attached-steps";
import { forgetAgentThread } from "#src/components/agent/thread-storage";
import type { useAgentRuntime } from "#src/components/agent/use-agent-runtime";
import {
  useAfterCommit,
  useAfterPaint,
  useElementSize,
} from "#src/hooks/effects";
import {
  agentComposerFocusRequestAtom,
  type AgentMark,
  agentMarkAtom,
  agentOpenAtom,
  agentReplyUnseenAtom,
  isGeneratingAtom,
} from "#src/lib/workflow-ui-store";

/** The runtime `useAgentRuntime` answers, which the conversation sends through. */
export type AgentRuntime = ReturnType<typeof useAgentRuntime>;

/**
 * The header control that puts the conversation out of sight: a phone's Back,
 * or the panel's Minimize, which tucks it into the status strip's Agent button.
 */
type AgentCloseControl = "back" | "minimize";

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
  closeControl: AgentCloseControl;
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
        movesPanel && "cursor-grab touch-none select-none"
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
  /** Runs as the field takes focus or a click, where a layout may open. */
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
                disabled={sendRefused}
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
              disabled={sendRefused}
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
 * The conversation and its prompt line, for `runtime` on `workflowId`.
 *
 * `showsConversation` says whether the thread and its header show above the
 * line, `onOpen` brings the conversation out, and `onClose` is what the
 * header's `close` control does. `onLineFocus` runs when the line takes focus
 * or a click, where a layout opens the conversation from it. `input` is the
 * line's text field, which the layout focuses. `attached` is the step the
 * person attached to the message being written, kept by the layout so it
 * survives the conversation moving between the panel and its dialog.
 * `sendRefused` disables the line while the review is open.
 */
export function AgentConversation({
  runtime,
  workflowId,
  input,
  showsConversation,
  onOpen,
  onClose,
  close,
  expansion,
  onLineFocus,
  attached,
  onAttachedChange,
  sendRefused = false,
}: {
  runtime: AgentRuntime;
  workflowId: string;
  input: RefObject<HTMLTextAreaElement | null>;
  showsConversation: boolean;
  onOpen: () => void;
  onClose: () => void;
  close: AgentCloseControl;
  /** The panel's Expand or Collapse control in the header. */
  expansion?: { expanded: boolean; onToggle: () => void } | undefined;
  onLineFocus?: (() => void) | undefined;
  attached: AttachedStep | null;
  onAttachedChange: (step: AttachedStep | null) => void;
  sendRefused?: boolean | undefined;
}) {
  const open = useAtomValue(agentOpenAtom);
  const [focusRequest, setFocusRequest] = useAtom(
    agentComposerFocusRequestAtom
  );
  const running = useAuiState((state) => state.thread.isRunning);
  const offered = useOfferedStep();
  const setUnseen = useSetAtom(agentReplyUnseenAtom);
  const generating = useAtomValue(isGeneratingAtom);
  const mark = useAtomValue(agentMarkAtom);
  const wasGenerating = useRef(generating);

  // A reply that finishes while the conversation is out of sight marks the
  // phone's line and the status strip's Agent button until it is opened.
  useAfterCommit(generating, () => {
    if (wasGenerating.current && !generating && !open) {
      setUnseen(true);
    }
    wasGenerating.current = generating;
  });
  useAfterCommit(open, () => {
    if (open) {
      setUnseen(false);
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
    onAttachedChange(null);
    onOpen();
  };

  // The stored copy goes first, so nothing the reset leaves behind can be
  // loaded back into the new thread.
  const newConversation = () => {
    forgetAgentThread(workflowId);
    runtime.thread.reset();
  };

  // Changes exactly when the line changes shape, which is when Motion
  // measures the line and the boxes around it and animates the change.
  const layoutKey = String(chipRow(attached, offered).shows);
  const conversationLayout = usePromptLayout("position", layoutKey);

  return (
    <>
      {showsConversation ? (
        // The conversation stands on the line, so it rides the line's top
        // edge when a chip row opens or closes under it.
        <motion.section
          aria-label="Agent conversation"
          className="flex min-h-0 flex-1 flex-col overflow-hidden bg-popover text-popover-foreground"
          data-slot="agent-conversation"
          {...conversationLayout}
        >
          <ConversationHeader
            closeControl={close}
            expansion={expansion}
            onClose={onClose}
            onNewConversation={newConversation}
          />
          <AgentThread sendRefused={sendRefused} />
        </motion.section>
      ) : null}
      <div className="w-full p-2" data-slot="agent-composer">
        <PromptLine
          attached={attached}
          input={input}
          layoutKey={layoutKey}
          mark={mark}
          offered={offered}
          // The pressed chip leaves the page with its row, so focus goes back
          // to the line, which lets the person keep typing.
          onAttach={(step) => {
            onAttachedChange(step);
            focusLine();
          }}
          onDetach={() => {
            onAttachedChange(null);
            focusLine();
          }}
          onActivate={() => onLineFocus?.()}
          onOpen={onOpen}
          onSend={send}
          sendRefused={sendRefused}
        />
      </div>
    </>
  );
}
