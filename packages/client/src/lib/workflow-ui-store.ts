import { atom } from "jotai";
import { isMobileViewport, isMobileViewportAtom } from "#src/hooks/use-mobile";
import { agentPanelOpenAtom } from "#src/lib/agent-panel-store";
import type { WorkspaceView } from "#src/lib/workflow-navigation-state";
import { currentWorkflowIdAtom } from "#src/lib/workflow-save-store";
import { activeWorkspaceAddressAtom } from "#src/lib/workflow-workspace-navigation";

/**
 * Editor chrome: which view is active, whether the agent's conversation is
 * open, which run is on screen.
 *
 * None of this belongs to the graph, so this module does not import
 * `workflow-graph-store`. Authorization is server state and each UI surface
 * reads it through its own bounded authorization query.
 */

export type WorkflowWorkspaceView = WorkspaceView;

/**
 * The editor-wide surface that owns the canvas and inspector, as the route
 * names it.
 */
export const workflowWorkspaceViewAtom = atom(
  (get) => get(activeWorkspaceAddressAtom).key.workspace
);

export const showMinimapAtom = atom(false);

/**
 * The Rename dialog the workflow menu owns, which the command palette opens
 * too. `session` goes up on every open so the dialog remounts and re-reads the
 * current name; the dialog stays mounted while closing for its exit animation.
 */
export const renameWorkflowDialogAtom = atom({ open: false, session: 0 });

/** Open the Rename dialog on a fresh session. */
export const openRenameWorkflowDialogAtom = atom(null, (get, set) => {
  set(renameWorkflowDialogAtom, {
    open: true,
    session: get(renameWorkflowDialogAtom).session + 1,
  });
});

/**
 * Whether a run start this editor requested is still being created: from the
 * confirm until the started run's first status read, or until the server
 * starts nothing. Whether the open run is in progress is the projection's.
 */
export const runStartInFlightAtom = atom(false);
/** Identifies the only agent turn allowed to change the open workflow. */
export const activeAgentTurnIdAtom = atom<symbol | null>(null);
/** Whether an agent turn is running, which locks the canvas to its writes. */
export const isGeneratingAtom = atom(
  (get) => get(activeAgentTurnIdAtom) !== null
);
export type WorkflowGraphUpdate = {
  workflowId: string;
  revision: number;
};
/**
 * The latest change that moved the whole graph: an agent's edit, a draft saved
 * elsewhere, or Tidy layout. The canvas places its camera after each, the way
 * it places a workflow it opens.
 */
export const workflowGraphUpdateAtom = atom<WorkflowGraphUpdate | null>(null);

/**
 * Whether a phone's build agent covers the screen with its conversation.
 * Closed, the agent is the prompt line below the main view and the
 * conversation is kept. Read and write it through `agentOpenAtom`.
 */
const agentConversationOpenAtom = atom(false);

/**
 * Whether the build agent's conversation is out: at `md` and wider, the
 * floating panel this browser keeps open or tucked (`agentPanelOpenAtom`), and
 * on a phone the full-screen conversation, kept in memory. Each viewport has
 * its own, so opening one never opens the other.
 */
export const agentOpenAtom = atom(
  (get) =>
    get(isMobileViewportAtom)
      ? get(agentConversationOpenAtom)
      : get(agentPanelOpenAtom),
  (_get, set, open: boolean) => {
    set(
      isMobileViewport() ? agentConversationOpenAtom : agentPanelOpenAtom,
      open
    );
  }
);

/** The workflow whose agent replied while its conversation was out of sight. */
const agentReplyUnseenWorkflowAtom = atom<string | null>(null);

/**
 * Whether the agent finished a turn in the open workflow while its
 * conversation was out of sight: the panel tucked, or a phone's conversation
 * closed. The status strip's Agent button and a phone's prompt line show a dot
 * until the conversation is opened. It holds only for the workflow it was set
 * in, so another workflow's agent shows no dot.
 */
export const agentReplyUnseenAtom = atom(
  (get) =>
    get(agentReplyUnseenWorkflowAtom) !== null &&
    get(agentReplyUnseenWorkflowAtom) === get(currentWorkflowIdAtom),
  (get, set, unseen: boolean) => {
    set(
      agentReplyUnseenWorkflowAtom,
      unseen ? get(currentWorkflowIdAtom) : null
    );
  }
);

/**
 * A request to put the cursor in the agent's composer, with text to place in
 * it when `text` is set. `sequence` tells two requests apart. The composer
 * answers it once and opens the conversation.
 */
export type AgentComposerFocusRequest = {
  sequence: number;
  text: string | undefined;
};

export const agentComposerFocusRequestAtom =
  atom<AgentComposerFocusRequest | null>(null);

/** The next request for the composer's cursor, carrying `text`. */
function nextFocusRequest(
  previous: AgentComposerFocusRequest | null,
  text: string | undefined
): AgentComposerFocusRequest {
  return { sequence: (previous?.sequence ?? 0) + 1, text };
}

/**
 * Focus the agent's composer and open its conversation, as the palette's
 * Agent command does: the floating panel at `md` and wider, and a phone's
 * full-screen conversation below it.
 */
export const focusAgentComposerAtom = atom(null, (get, set, text?: string) => {
  set(agentOpenAtom, true);
  set(
    agentComposerFocusRequestAtom,
    nextFocusRequest(get(agentComposerFocusRequestAtom), text)
  );
});

/**
 * Open the agent's conversation with the cursor in its composer, or put it out
 * of sight, as Cmd+J, the status strip's Agent button and the palette do. Out
 * of sight it keeps the conversation, and a turn in progress keeps going.
 */
export const toggleAgentPanelAtom = atom(null, (get, set) => {
  if (get(agentOpenAtom)) {
    set(agentOpenAtom, false);
    return;
  }
  set(focusAgentComposerAtom);
});

/** What the agent did that the person has not seen: working, or replied. */
export type AgentMark = "working" | "replied" | null;

/**
 * What the agent is doing that the person cannot see, which the status
 * strip's Agent button and a phone's prompt line mark: `working` while a turn
 * runs with the conversation out of sight, `replied` once a turn finished
 * there, and null while the conversation is out or nothing happened.
 */
export const agentMarkAtom = atom((get): AgentMark => {
  if (get(agentOpenAtom)) {
    return null;
  }
  if (get(isGeneratingAtom)) {
    return "working";
  }
  return get(agentReplyUnseenAtom) ? "replied" : null;
});

/**
 * The run the canvas is painting, as the route names it. It reports a run only
 * while the Runs workspace is active, so leaving it takes the chips, borders,
 * and countdown off the graph and stops both polls.
 */
export const selectedExecutionIdAtom = atom((get) => {
  const { key } = get(activeWorkspaceAddressAtom);
  return key.workspace === "runs" ? key.executionId : null;
});
