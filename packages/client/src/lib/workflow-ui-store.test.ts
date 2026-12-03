import { afterEach, describe, expect, it } from "vitest";
import { createStore } from "jotai";
import { agentPanelOpenAtom } from "#src/lib/agent-panel-store";
import { setViewportWidth } from "#src/lib/viewport-test-support";
import { currentWorkflowIdAtom } from "#src/lib/workflow-save-store";
import {
  activeAgentTurnIdAtom,
  agentMarkAtom,
  agentOpenAtom,
  agentReplyUnseenAtom,
  focusAgentComposerAtom,
  selectedExecutionIdAtom,
  toggleAgentPanelAtom,
  workflowWorkspaceViewAtom,
} from "#src/lib/workflow-ui-store";
import { showWorkspaceRoute } from "#src/lib/workflow-workspace-navigation.test-support";

function workflowStore() {
  const store = createStore();
  store.set(currentWorkflowIdAtom, "workflow_1");
  return store;
}

describe("selectedExecutionIdAtom", () => {
  it("reports the run the route names while Runs is active", () => {
    const store = workflowStore();
    showWorkspaceRoute(store, { view: "runs", executionId: "exec_1" });

    expect(store.get(selectedExecutionIdAtom)).toBe("exec_1");
  });

  it("reads null outside Runs and for the run list", () => {
    const store = workflowStore();
    showWorkspaceRoute(store, { view: "runs" });
    expect(store.get(selectedExecutionIdAtom)).toBeNull();

    showWorkspaceRoute(store, {});
    expect(store.get(selectedExecutionIdAtom)).toBeNull();
  });
});

describe("workflowWorkspaceViewAtom", () => {
  it("defaults to Draft", () => {
    const store = createStore();

    expect(store.get(workflowWorkspaceViewAtom)).toBe("draft");
  });

  it("reads the view the route names", () => {
    const store = workflowStore();
    showWorkspaceRoute(store, { view: "runs" });

    expect(store.get(workflowWorkspaceViewAtom)).toBe("runs");
  });
});

describe("agentOpenAtom", () => {
  afterEach(() => {
    localStorage.clear();
    setViewportWidth(1440);
  });

  it("opens the conversation of the viewport it is asked in, and only that one", () => {
    const store = workflowStore();
    setViewportWidth(500);
    // Mounted, as the agent mounts it, so it reads the width it mounts at and
    // follows each change the media query reports after.
    const unsubscribe = store.sub(agentOpenAtom, () => {});
    store.set(focusAgentComposerAtom);
    expect(store.get(agentOpenAtom)).toBe(true);
    expect(store.get(agentPanelOpenAtom)).toBe(false);

    // The desktop panel keeps its own state, which the phone left alone.
    setViewportWidth(1440);
    expect(store.get(agentOpenAtom)).toBe(false);
    store.set(toggleAgentPanelAtom);
    expect(store.get(agentPanelOpenAtom)).toBe(true);
    store.set(toggleAgentPanelAtom);
    expect(store.get(agentPanelOpenAtom)).toBe(false);
    unsubscribe();
  });
});

describe("agentMarkAtom", () => {
  it("marks a turn in progress, then its reply, only while the conversation is out of sight", () => {
    const store = workflowStore();
    setViewportWidth(1440);
    store.set(activeAgentTurnIdAtom, Symbol("turn"));
    expect(store.get(agentMarkAtom)).toBe("working");

    store.set(activeAgentTurnIdAtom, null);
    store.set(agentReplyUnseenAtom, true);
    expect(store.get(agentMarkAtom)).toBe("replied");

    store.set(agentOpenAtom, true);
    expect(store.get(agentMarkAtom)).toBeNull();
    localStorage.clear();
  });
});
