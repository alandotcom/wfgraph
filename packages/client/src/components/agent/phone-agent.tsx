/**
 * The agent on a phone: the prompt line below the main view, and the
 * conversation, which opens from the line over the whole screen under a Back
 * control. The agent's first edit in a turn collapses it to the line so the
 * person sees the edit land, and the review sheet, which covers the screen,
 * hides the agent while it is open.
 */

import { useAtom, useAtomValue } from "jotai";
import { type KeyboardEvent, useRef, useState } from "react";
import { cn } from "@wfgraph/shared/utils";
import {
  AgentConversation,
  type AgentRuntime,
} from "#src/components/agent/agent-conversation";
import type { AttachedStep } from "#src/components/agent/attached-steps";
import { useAfterCommit } from "#src/hooks/effects";
import { isReviewSheetShownAtom } from "#src/lib/workflow-review-store";
import { agentOpenAtom } from "#src/lib/workflow-ui-store";

/** A phone's agent for `workflowId`, sending through `runtime`. */
export function PhoneAgent({
  runtime,
  workflowId,
}: {
  runtime: AgentRuntime;
  workflowId: string;
}) {
  // Kept in memory: the conversation opens from the line.
  const [open, setOpen] = useAtom(agentOpenAtom);
  const reviewShown = useAtomValue(isReviewSheetShownAtom);
  const [attached, setAttached] = useState<AttachedStep | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);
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

  // The conversation also collapses when the agent's edit lands, and focus
  // inside it would fall to the page: it goes to the line instead.
  useAfterCommit(open, () => {
    const wasOpen = wasOpenRef.current;
    wasOpenRef.current = open;
    if (!open && wasOpen && document.activeElement === document.body) {
      focusLineKeepingClosed();
    }
  });

  const close = () => {
    setOpen(false);
    focusLineKeepingClosed();
  };

  // Escape collapses the conversation to its line and keeps it.
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== "Escape" || event.defaultPrevented || !open) {
      return;
    }
    event.preventDefault();
    close();
  };

  return (
    <div
      className={cn(
        "flex min-h-0 flex-col",
        open &&
          "fixed inset-0 z-40 bg-sidebar pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]",
        // The review sheet covers the screen, so the agent hides and keeps
        // its conversation.
        reviewShown && "hidden"
      )}
      data-slot="workflow-agent"
      onKeyDown={onKeyDown}
    >
      <AgentConversation
        attached={attached}
        close="back"
        input={input}
        onAttachedChange={setAttached}
        onClose={close}
        onLineFocus={() => {
          if (!keepClosedOnFocus.current) {
            setOpen(true);
          }
        }}
        onOpen={() => setOpen(true)}
        runtime={runtime}
        showsConversation={open}
        workflowId={workflowId}
      />
    </div>
  );
}
