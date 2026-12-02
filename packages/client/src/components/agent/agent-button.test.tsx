import { act, fireEvent, render, screen } from "@testing-library/react";
import { ReactFlowProvider } from "@xyflow/react";
import { createStore, Provider as JotaiProvider } from "jotai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WfGraphOperationIds } from "@wfgraph/shared/authorization/operations";
import { emptyExtensionCatalog } from "@wfgraph/shared/extensions/catalog";
import { agentPanelOpenAtom } from "#src/lib/agent-panel-store";
import { hydrateExtensionsFromApi } from "#src/lib/extensions";
import { setViewportWidth } from "#src/lib/viewport-test-support";
import { currentWorkflowIdAtom } from "#src/lib/workflow-save-store";
import { openReviewPageAtom } from "#src/lib/workflow-review-store";
import { showWorkspaceRoute } from "#src/lib/workflow-workspace-navigation.test-support";
import {
  activeAgentTurnIdAtom,
  agentComposerFocusRequestAtom,
  agentReplyUnseenAtom,
} from "#src/lib/workflow-ui-store";
import { AgentButton } from "./agent-button";

/**
 * Loads the server's answer the editor reads at boot: an empty catalog, with
 * a build agent when `agent` is true and every operation granted then.
 */
async function serveExtensions(agent: boolean) {
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            catalog: emptyExtensionCatalog,
            authorization: { operationIds: agent ? WfGraphOperationIds : [] },
            agent: { enabled: agent },
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        )
    )
  );
  await hydrateExtensionsFromApi();
  vi.unstubAllGlobals();
}

/** The button in an editor whose canvas is `canvasWidth` pixels wide. */
function renderButton(canvasWidth = 1200) {
  const store = createStore();
  store.set(currentWorkflowIdAtom, "wf_1");
  showWorkspaceRoute(store, {});
  render(
    <JotaiProvider store={store}>
      <ReactFlowProvider initialHeight={800} initialWidth={canvasWidth}>
        <AgentButton />
      </ReactFlowProvider>
    </JotaiProvider>
  );
  const button = () => screen.queryByRole("button", { name: /^Agent/ });
  return { store, button };
}

describe("AgentButton", () => {
  beforeEach(async () => {
    await serveExtensions(true);
  });

  afterEach(async () => {
    localStorage.clear();
    setViewportWidth(1440);
    await serveExtensions(false);
  });

  it("opens the panel with the cursor asked for, and tucks it again", () => {
    setViewportWidth(1440);
    const { store, button } = renderButton();
    expect(button()?.getAttribute("aria-expanded")).toBe("false");
    expect(button()?.getAttribute("aria-controls")).toBe("agent-panel");

    fireEvent.click(button() as HTMLElement);
    expect(store.get(agentPanelOpenAtom)).toBe(true);
    expect(store.get(agentComposerFocusRequestAtom)).not.toBeNull();
    expect(button()?.getAttribute("aria-expanded")).toBe("true");

    fireEvent.click(button() as HTMLElement);
    expect(store.get(agentPanelOpenAtom)).toBe(false);
  });

  it("says the agent is working while a turn runs with the panel tucked", () => {
    setViewportWidth(1440);
    const { store, button } = renderButton();
    expect(button()?.textContent).toContain("Agent");

    act(() => store.set(activeAgentTurnIdAtom, Symbol("turn")));
    expect(button()?.textContent).toContain("Agent is working");
    // Announced on its own, outside the strip's live region.
    expect(screen.getByRole("status").textContent).toBe("Agent is working");

    // The open panel shows its own working state.
    act(() => store.set(agentPanelOpenAtom, true));
    expect(button()?.textContent).not.toContain("working");
  });

  it("marks a reply that landed while the panel was tucked", () => {
    setViewportWidth(1440);
    const { store } = renderButton();

    act(() => store.set(agentReplyUnseenAtom, true));
    expect(
      screen.getByRole("button", { name: /The agent replied/ })
    ).toBeTruthy();
    expect(
      document.querySelector('[data-slot="agent-reply-mark"]')
    ).not.toBeNull();
    expect(screen.getByRole("status").textContent).toBe("The agent replied");

    // The mark holds for the workflow it was set in.
    act(() => store.set(currentWorkflowIdAtom, "wf_2"));
    expect(document.querySelector('[data-slot="agent-reply-mark"]')).toBeNull();
  });

  it("does nothing, and says why, while the review sheet leaves the panel no room", () => {
    setViewportWidth(1440);
    // 950 less the 648px review sheet and two 8px gaps leaves 286px, short of
    // the panel's 320px.
    const { store, button } = renderButton(950);
    act(() => store.set(agentPanelOpenAtom, true));
    act(() =>
      store.set(openReviewPageAtom, {
        workflowId: "wf_1",
        page: { kind: "history" },
      })
    );

    expect(button()?.getAttribute("aria-disabled")).toBe("true");
    expect(button()?.getAttribute("aria-expanded")).toBe("false");
    expect(
      screen.getByRole("button", {
        description: "Close the review to show the agent",
      })
    ).toBe(button());
    fireEvent.click(button() as HTMLElement);
    expect(store.get(agentPanelOpenAtom)).toBe(true);
  });

  it("shows nothing on a phone", () => {
    setViewportWidth(500);
    expect(renderButton().button()).toBeNull();
  });

  it("shows nothing where the server offers no agent", async () => {
    await serveExtensions(false);
    setViewportWidth(1440);
    expect(renderButton().button()).toBeNull();
  });
});
