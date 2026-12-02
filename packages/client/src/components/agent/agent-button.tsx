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
} from "#src/components/agent/agent-panel";
import { useWorkflowAgentOffered } from "#src/components/agent/workflow-agent";
import { Button } from "#src/components/ui/button";
import { Kbd } from "#src/components/ui/kbd";
import { useIsMobile } from "#src/hooks/use-mobile";
import { agentPanelOpenAtom } from "#src/lib/agent-panel-store";
import {
  currentPlatform,
  editorShortcutLabels,
  isApplePlatform,
} from "#src/lib/shortcut-label";
import {
  agentReplyUnseenAtom,
  isGeneratingAtom,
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
  const open = useAtomValue(agentPanelOpenAtom);
  const generating = useAtomValue(isGeneratingAtom);
  const replyUnseen = useAtomValue(agentReplyUnseenAtom);
  const toggle = useSetAtom(toggleAgentPanelAtom);
  if (!offered || isMobile) {
    return null;
  }
  const chord = agentChord();
  // The open panel shows its own working state and its reply, so the button
  // carries them only while the panel is tucked.
  const working = !open && generating;
  const replied = !open && !generating && replyUnseen;
  return (
    <>
      <span className="sr-only" role="status">
        {working ? "Agent is working" : replied ? "The agent replied" : ""}
      </span>
      <Button
        aria-controls={AGENT_PANEL_ID}
        aria-expanded={open}
        aria-keyshortcuts={chord.aria}
        className="h-6 shrink-0 whitespace-nowrap"
        data-slot={AGENT_BUTTON_SLOT}
        onClick={toggle}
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
