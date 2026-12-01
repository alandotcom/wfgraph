/**
 * The build agent: a prompt line, and the conversation, which opens directly
 * above it. From `md` up it sits in the column at the left of the canvas,
 * below the outline, with the prompt line at the column's foot. The agent
 * works on the whole workflow, so it sits with the workflow rather than in the
 * Inspector, which is about one step. A step the person selected is offered
 * as a chip they may attach to the message; nothing is attached unless they
 * attach it.
 *
 * The runtime stays mounted while the conversation is closed and while the
 * review sheet hides the agent, so a turn in progress keeps going. The thread
 * is kept in this browser per workflow until "New conversation" clears it.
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
  Plus,
  SquareIcon,
  SquarePenIcon,
  X,
} from "lucide-react";
import { useAtom, useAtomValue } from "jotai";
import { motion, type Transition, useReducedMotion } from "motion/react";
import { type KeyboardEvent, type RefObject, useRef, useState } from "react";
import { cn } from "@wfgraph/shared/utils";
import { omitUndefined } from "@wfgraph/shared/utils/omit-undefined";
import { isBlank } from "@wfgraph/shared/types/string";
import { AgentThread } from "#src/components/agent/agent-thread";
import { focusStepWhenFocusIsLost } from "#src/components/workflow/step-focus-landing";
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
  useElementSize,
} from "#src/hooks/effects";
import { useIsMobile } from "#src/hooks/use-mobile";
import { canUseBuildAgent } from "#src/lib/authorization";
import { isAgentEnabled } from "#src/lib/extensions";
import { isReviewSheetShownAtom } from "#src/lib/workflow-review-store";
import { currentWorkflowIdAtom } from "#src/lib/workflow-save-store";
import {
  agentComposerFocusRequestAtom,
  agentConversationOpenAtom,
  isGeneratingAtom,
} from "#src/lib/workflow-ui-store";

type AgentRuntime = ReturnType<typeof useAgentRuntime>;

/** The words in the composer before anything is typed. */
export const AGENT_COMPOSER_PLACEHOLDER =
  "Ask about this workflow or describe a change";

/**
 * Where the agent shows: `column` from `md` up, `phone` below it.
 * `VARIANT_LAYOUTS` holds what each one changes.
 */
export type WorkflowAgentVariant = "column" | "phone";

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
   * Whether focusing or clicking the line opens a conversation whose thread
   * holds no messages. Enter or Down in an empty line opens it in every
   * variant, and focus opens a thread that holds messages in every variant.
   */
  focusOpensEmptyThread: boolean;
  /**
   * Whether Escape in an empty line, with the conversation closed, hands focus
   * to the selected step's outline row or card, or to the page when nothing is
   * selected.
   */
  escapeReturnsToCanvas: boolean;
  /** The header control that collapses the conversation back to the line. */
  closeControl: "close" | "back";
  /** Classes on the agent's outer box, given whether the conversation is open. */
  surfaceClass: (open: boolean) => string;
  /** Classes on the open conversation's panel. */
  conversationClass: string;
  /** Classes on the box around the prompt line. */
  composerClass: string;
  /**
   * Whether the agent's first edit in a turn collapses the open conversation
   * to the line, so the person sees the edit land. It does where the
   * conversation covers the steps the edit changes.
   */
  collapsesOnEdit: boolean;
}

const VARIANT_LAYOUTS: Record<WorkflowAgentVariant, VariantLayout> = {
  // The line sits at the foot of the column beside the canvas, and the open
  // conversation fills the column above it, so neither covers a step. An
  // empty thread has nothing to show, so focus alone leaves it closed.
  column: {
    focusOpensEmptyThread: false,
    escapeReturnsToCanvas: true,
    closeControl: "close",
    surfaceClass: (open) => (open ? "flex-1" : ""),
    conversationClass: "flex-1 border-t",
    composerClass: "w-full p-2",
    collapsesOnEdit: false,
  },
  // The line sits at full height below the main view in the page's flow, and
  // the open conversation covers the whole screen under a Back control.
  phone: {
    focusOpensEmptyThread: true,
    escapeReturnsToCanvas: false,
    closeControl: "back",
    surfaceClass: (open) =>
      open
        ? "fixed inset-0 z-40 bg-sidebar pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]"
        : "",
    conversationClass: "flex-1",
    composerClass: "w-full p-2",
    collapsesOnEdit: true,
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
 * conversation, and the control that collapses it back to the line: Back at
 * the start, or Close conversation at the end.
 */
function ConversationHeader({
  closeControl,
  onClose,
  onNewConversation,
}: {
  closeControl: VariantLayout["closeControl"];
  onClose: () => void;
  onNewConversation: () => void;
}) {
  const isGenerating = useAtomValue(isGeneratingAtom);
  return (
    <div className="flex h-10 shrink-0 items-center gap-2 border-b px-2">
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
      {closeControl === "close" ? (
        <Button
          aria-label="Close conversation"
          onClick={onClose}
          size="icon-sm"
          type="button"
          variant="ghost"
        >
          <X />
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
 * change.
 */
function PromptLine({
  input,
  layoutKey,
  attached,
  offered,
  mark,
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
  // is empty, whenever it renders. Resizing the agent's column changes the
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
            placeholder={AGENT_COMPOSER_PLACEHOLDER}
            data-line-width={lineSize?.width}
            ref={input}
            rows={1}
            submitMode="none"
          />
        </motion.div>
        <motion.div {...part} className="mb-1 flex shrink-0">
          <AuiIf condition={(state) => !state.thread.isRunning}>
            <Button aria-label="Send" size="icon-sm" type="submit">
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

function AgentSurface({
  variant,
  runtime,
  workflowId,
}: {
  variant: WorkflowAgentVariant;
  runtime: AgentRuntime;
  workflowId: string;
}) {
  const [open, setOpen] = useAtom(agentConversationOpenAtom);
  const [focusRequest, setFocusRequest] = useAtom(
    agentComposerFocusRequestAtom
  );
  const reviewShown = useAtomValue(isReviewSheetShownAtom);
  const running = useAuiState((state) => state.thread.isRunning);
  const threadEmpty = useAuiState(
    (state) => state.thread.messages.length === 0
  );
  const promptBlank = useAuiState((state) =>
    isBlank(state.thread.composer.text)
  );
  const layout = VARIANT_LAYOUTS[variant];
  const offered = useOfferedStep();
  const [attached, setAttached] = useState<AttachedStep | null>(null);
  const [unseen, setUnseen] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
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

  // A reply that finishes while the conversation is collapsed leaves the mark
  // on the line until the conversation is opened.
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
    // On a phone the conversation also collapses when the agent's edit lands,
    // and focus inside it would fall to the page: it goes to the line instead.
    if (wasOpen && document.activeElement === document.body) {
      focusLineKeepingClosed();
    }
  });

  // The palette's Agent command asks for the line with the cursor in it.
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

  const close = () => {
    setOpen(false);
    focusLineKeepingClosed();
  };

  const focusLine = () => {
    input.current?.focus({ preventScroll: true });
  };

  // Escape's hand-off from an empty line: focus goes to the selected step's
  // outline row or card, or to the page when nothing is selected.
  const returnFocusToCanvas = () => {
    input.current?.blur();
    if (offered !== null) {
      focusStepWhenFocusIsLost(offered.id);
    }
  };

  const send = () => {
    const { text } = runtime.thread.composer.getState();
    if (isBlank(text) || running) {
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

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== "Escape" || event.defaultPrevented) {
      return;
    }
    if (open) {
      event.preventDefault();
      close();
      return;
    }
    if (
      layout.escapeReturnsToCanvas &&
      event.target === input.current &&
      promptBlank
    ) {
      event.preventDefault();
      returnFocusToCanvas();
    }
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
    />
  );
  const conversation = open ? (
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
        onClose={close}
        onNewConversation={newConversation}
      />
      <AgentThread />
    </motion.section>
  ) : null;

  return (
    <div
      className={cn(
        "flex min-h-0 flex-col",
        layout.surfaceClass(open),
        // The canvas is read-only under the review sheet, so the agent hides
        // and keeps its conversation.
        reviewShown && "hidden"
      )}
      data-slot="workflow-agent"
      onKeyDown={onKeyDown}
    >
      {conversation}
      <div className={layout.composerClass} data-slot="agent-composer">
        {line}
      </div>
    </div>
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
 * otherwise, and the editor then keeps no room for it.
 */
export function useWorkflowAgentOffered(): boolean {
  const workflowId = useAtomValue(currentWorkflowIdAtom);
  return workflowId !== null && isAgentEnabled() && canUseBuildAgent();
}

/**
 * The agent for the open workflow, where `useWorkflowAgentOffered` answers
 * true. The element it renders fills the box its parent gives it, laid out for
 * the column beside the canvas from `md` up and for a phone below it.
 */
export function WorkflowAgent() {
  const workflowId = useAtomValue(currentWorkflowIdAtom);
  const offered = useWorkflowAgentOffered();
  const variant: WorkflowAgentVariant = useIsMobile() ? "phone" : "column";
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
