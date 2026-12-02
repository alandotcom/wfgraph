/**
 * The build agent for the open workflow: `AgentPanel` from `md` up and
 * `PhoneAgent` on a phone, around one runtime that stays mounted while the
 * conversation is out of sight, so a turn in progress keeps going. Absent where
 * the host configured no model or the viewer may not use the agent.
 */

import { AssistantRuntimeProvider } from "@assistant-ui/react";
import { useAtomValue } from "jotai";
import { AgentPanel } from "#src/components/agent/agent-panel";
import { PhoneAgent } from "#src/components/agent/phone-agent";
import { useAgentRuntime } from "#src/components/agent/use-agent-runtime";
import { useIsMobile } from "#src/hooks/use-mobile";
import { canUseBuildAgent } from "#src/lib/authorization";
import { isAgentEnabled } from "#src/lib/extensions";
import { currentWorkflowIdAtom } from "#src/lib/workflow-save-store";

/** Where the agent shows: `panel` from `md` up, `phone` below it. */
export type WorkflowAgentVariant = "panel" | "phone";

/**
 * The agent for `workflowId`, laid out for `variant`, with no check of whether
 * the server offers an agent: `WorkflowAgent` makes that check. On a phone the
 * agent's first edit in a turn collapses the conversation, which covers the
 * steps the edit changes; the panel stays open while edits land.
 */
export function WorkflowAgentView({
  variant,
  workflowId,
}: {
  variant: WorkflowAgentVariant;
  workflowId: string;
}) {
  const runtime = useAgentRuntime(workflowId, {
    collapsesOnEdit: variant === "phone",
  });
  return (
    <AssistantRuntimeProvider runtime={runtime}>
      {variant === "panel" ? (
        <AgentPanel runtime={runtime} workflowId={workflowId} />
      ) : (
        <PhoneAgent runtime={runtime} workflowId={workflowId} />
      )}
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
