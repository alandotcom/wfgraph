/**
 * The Agent button at the right end of the status strip, which opens the build
 * agent's floating panel and tucks it again, as Cmd+J (Ctrl+J) does. While the
 * panel is tucked it says the agent is working, or marks a reply that landed.
 * It shows from `md` up wherever the editor offers the agent.
 */

import { useAtomValue, useSetAtom } from "jotai";
import { Loader2, Sparkles } from "lucide-react";
import {
  AGENT_BUTTON_SLOT,
  AGENT_PANEL_ID,
  useAgentPanelHiddenByReview,
} from "#src/components/agent/agent-panel";
import { useWorkflowAgentOffered } from "#src/components/agent/workflow-agent";
import { Button } from "#src/components/ui/button";
import { Kbd } from "#src/components/ui/kbd";
import { useIsMobile } from "#src/hooks/use-mobile";
import {
  currentPlatform,
  editorShortcutLabels,
  isApplePlatform,
} from "#src/lib/shortcut-label";
import {
  agentMarkAtom,
  agentOpenAtom,
  toggleAgentPanelAtom,
} from "#src/lib/workflow-ui-store";

/** The agent chord for this keyboard: its keycap and its `aria-keyshortcuts`. */
function agentChord(): { label: string; aria: string } {
  const onApple = isApplePlatform(currentPlatform());
  return {
    label: editorShortcutLabels(onApple).agent,
    aria: onApple ? "Meta+J" : "Control+J",
  };
}

/**
 * The Agent button where the editor offers the agent, which
 * `useWorkflowAgentOffered` decides as it does for the agent itself, from `md`
 * up. Beside it, a polite status says when the agent starts working or replies
 * while the panel is tucked. It sits outside the strip's live region, so a
 * change to the button's label is announced once, in these words.
 */
export function AgentButton() {
  const offered = useWorkflowAgentOffered();
  const isMobile = useIsMobile();
  return offered && !isMobile ? <AgentButtonControl /> : null;
}

/** The id of the words that say why the button does nothing for now. */
const HIDDEN_BY_REVIEW_DESCRIPTION_ID = "agent-button-hidden-by-review";

/**
 * The button itself, and its status. While the review sheet leaves the panel
 * no room the panel hides, and the button stays focusable but does nothing,
 * saying why: the panel comes back as the sheet closes.
 */
function AgentButtonControl() {
  const open = useAtomValue(agentOpenAtom);
  const mark = useAtomValue(agentMarkAtom);
  const toggle = useSetAtom(toggleAgentPanelAtom);
  const hiddenByReview = useAgentPanelHiddenByReview();
  const chord = agentChord();
  // The open panel shows its own working state and its reply, so the mark is
  // empty while it is open.
  const working = mark === "working";
  const replied = mark === "replied";
  return (
    <>
      <span className="sr-only" role="status">
        {working ? "Agent is working" : replied ? "The agent replied" : ""}
      </span>
      {hiddenByReview ? (
        <span className="sr-only" id={HIDDEN_BY_REVIEW_DESCRIPTION_ID}>
          Close the review to show the agent
        </span>
      ) : null}
      <Button
        aria-controls={AGENT_PANEL_ID}
        aria-describedby={
          hiddenByReview ? HIDDEN_BY_REVIEW_DESCRIPTION_ID : undefined
        }
        aria-disabled={hiddenByReview || undefined}
        aria-expanded={open && !hiddenByReview}
        aria-keyshortcuts={chord.aria}
        className="h-6 shrink-0 whitespace-nowrap aria-disabled:opacity-50"
        data-slot={AGENT_BUTTON_SLOT}
        onClick={hiddenByReview ? undefined : toggle}
        size="sm"
        type="button"
        variant="ghost"
      >
        {working ? (
          <Loader2
            aria-hidden
            className="size-3 animate-spin motion-reduce:animate-none"
          />
        ) : (
          <Sparkles aria-hidden className="size-3" />
        )}
        {working ? "Agent is working" : "Agent"}
        {replied ? (
          <>
            <span
              aria-hidden
              className="size-1.5 rounded-full bg-primary"
              data-slot="agent-reply-mark"
            />
            <span className="sr-only">. The agent replied</span>
          </>
        ) : null}
        <Kbd aria-hidden>{chord.label}</Kbd>
      </Button>
    </>
  );
}
