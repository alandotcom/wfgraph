import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { ReactFlowProvider } from "@xyflow/react";
import { createStore, Provider as JotaiProvider } from "jotai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AGENT_COMPOSER_PLACEHOLDER } from "#src/components/agent/agent-conversation";
import {
  type WorkflowAgentVariant,
  WorkflowAgentView,
} from "#src/components/agent/workflow-agent";
import { ExtensionCatalogProvider } from "#src/components/extension-catalog-provider";
import {
  installAuthorizationGrantsForTests,
  resetAuthorizationGrantsForTests,
} from "#src/lib/authorization-test-support";
import {
  loadWorkflowGraphAtom,
  selectOnlyNodeAtom,
} from "#src/lib/workflow-graph-store";
import {
  closeReviewPageAtom,
  openReviewPageAtom,
} from "#src/lib/workflow-review-store";
import {
  autosaveDelayAtom,
  currentWorkflowIdAtom,
  hasUnsavedChangesAtom,
  workflowApiAtom,
} from "#src/lib/workflow-save-store";
import {
  savedWorkflow,
  unreadableDraft,
} from "#src/lib/workflow-save-test-support";
import {
  activeAgentTurnIdAtom,
  agentOpenAtom,
  agentReplyUnseenAtom,
  focusAgentComposerAtom,
} from "#src/lib/workflow-ui-store";
import { setViewportWidth } from "#src/lib/viewport-test-support";
import { agentPanelOpenAtom } from "#src/lib/agent-panel-store";
import { AGENT_BUTTON_SLOT } from "#src/components/agent/agent-panel";
import { CANVAS_SLOTS } from "#src/components/workflow/usable-canvas";
import { showWorkspaceRoute } from "#src/lib/workflow-workspace-navigation.test-support";
import { WfGraphOperationIds } from "@wfgraph/shared/authorization/operations";
import { createSerializedWorkflowGraph } from "@wfgraph/shared/graph/graph";
import { appStore } from "#src/lib/app-store";
import { revealPlacementRequestAtom } from "#src/components/workflow/canvas-reveal/reveal-requests";
import { emptyExtensionCatalog } from "@wfgraph/shared/extensions/catalog";

/** The bodies of the chat requests sent, read as text. */
let sentBodies: string[] = [];

beforeEach(() => {
  installAuthorizationGrantsForTests(WfGraphOperationIds);
  sentBodies = [];
  // A chat request that never answers, so the agent stays at work.
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      sentBodies.push(String(init?.body ?? ""));
      return new Promise<Response>(() => {});
    })
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  resetAuthorizationGrantsForTests();
  localStorage.clear();
});

const SEND_NODE = {
  id: "send",
  type: "action",
  position: { x: 0, y: 0 },
  data: { label: "Send 24-hour reminder", type: "action" as const, config: {} },
};

/** A window wide enough for `variant`: a desktop's for the panel, a phone's. */
function sizeWindowFor(variant: WorkflowAgentVariant) {
  setViewportWidth(variant === "panel" ? 1440 : 500);
}

function renderAgent(
  variant: WorkflowAgentVariant = "panel",
  options?: { canvasWidth?: number }
) {
  sizeWindowFor(variant);
  const store = createStore();
  store.set(currentWorkflowIdAtom, "workflow_1");
  store.set(loadWorkflowGraphAtom, {
    nodes: [
      {
        id: "send",
        type: "action",
        position: { x: 0, y: 0 },
        data: {
          label: "Send 24-hour reminder",
          type: "action",
          config: {},
        },
      },
    ],
    edges: [],
  });
  showWorkspaceRoute(store, {});
  const { unmount } = render(
    <JotaiProvider store={store}>
      <ExtensionCatalogProvider value={emptyExtensionCatalog}>
        <ReactFlowProvider
          initialHeight={800}
          initialWidth={options?.canvasWidth ?? 1200}
        >
          <WorkflowAgentView variant={variant} workflowId="workflow_1" />
        </ReactFlowProvider>
      </ExtensionCatalogProvider>
    </JotaiProvider>
  );
  const field = () => screen.getByLabelText("Message the agent");
  const conversation = () =>
    screen.queryByRole("region", { name: "Agent conversation" });
  const type = (text: string) =>
    fireEvent.change(field(), { target: { value: text } });
  return { store, field, conversation, type, unmount };
}

/**
 * Lets the runtime load the stored thread, which it reads after mounting.
 * Focus opens the conversation only once the thread holds messages.
 */
async function threadLoaded() {
  await act(async () => {});
}

function storeThread(text: string) {
  localStorage.setItem(
    "wfgraph:agent-thread:workflow_1",
    JSON.stringify({
      version: 1,
      messages: [
        {
          parentId: null,
          message: {
            id: "m1",
            role: "user",
            createdAt: "2026-11-11T10:00:00.000Z",
            content: [{ type: "text", text }],
            attachments: [],
            metadata: { custom: {} },
          },
        },
      ],
    })
  );
}

/** The panel's frame, which stays mounted while it is tucked. */
function panel(): HTMLElement {
  const frame = document.querySelector<HTMLElement>(
    `[data-slot="${CANVAS_SLOTS.agentPanel}"]`
  );
  if (frame === null) {
    throw new Error("the agent's panel did not render");
  }
  return frame;
}

/** Whether the panel shows over the canvas; false while it is tucked. */
function panelShown(): boolean {
  return !panel().hidden && !panel().inert;
}

/** Cmd+J, pressed on `target`. */
function pressAgentChord(target: Element = document.body) {
  act(() => {
    fireEvent.keyDown(target, { key: "j", metaKey: true });
  });
}

/**
 * A stand-in for the status strip's Agent button, which the panel hands focus
 * to as it tucks away. Removed after each case.
 */
function mountAgentButton(): HTMLButtonElement {
  const button = document.createElement("button");
  button.dataset.slot = AGENT_BUTTON_SLOT;
  document.body.append(button);
  return button;
}

/**
 * A chat request whose answer streams until the test closes it, so a case can
 * end a turn when it chooses. Every other request is refused.
 */
function stubStreamingChat(): {
  send: (data: unknown, name?: string) => Promise<void>;
  opened: () => boolean;
} {
  const encoder = new TextEncoder();
  let stream: ReadableStreamDefaultController<Uint8Array> | undefined;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      if (
        !String(input instanceof Request ? input.url : input).includes("agent")
      ) {
        return new Response("{}", { status: 404 });
      }
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          stream = controller;
        },
      });
      return new Response(body, {
        headers: { "content-type": "text/event-stream" },
      });
    })
  );
  return {
    opened: () => stream !== undefined,
    send: async (data, name = "message") => {
      await act(async () => {
        stream?.enqueue(
          encoder.encode(
            `event: ${name}\ndata: ${JSON.stringify({ json: data })}\n\n`
          )
        );
      });
    },
  };
}

describe("WorkflowAgentView", () => {
  afterEach(() => {
    for (const button of document.querySelectorAll(
      `[data-slot="${AGENT_BUTTON_SLOT}"]`
    )) {
      button.remove();
    }
  });

  describe("the panel", () => {
    it("starts tucked, and once open holds the conversation above the prompt line", async () => {
      const { store, conversation, field } = renderAgent();
      expect(panelShown()).toBe(false);
      expect(store.get(agentPanelOpenAtom)).toBe(false);

      act(() => store.set(agentPanelOpenAtom, true));

      expect(panelShown()).toBe(true);
      const shown = conversation() as HTMLElement;
      expect(panel().contains(shown)).toBe(true);
      expect(shown.compareDocumentPosition(field())).toBe(
        Node.DOCUMENT_POSITION_FOLLOWING
      );
      // An empty thread shows its suggestions at once.
      expect(
        await within(shown).findByText("Explain this workflow")
      ).toBeTruthy();
    });

    it("opens on Cmd+J with the cursor in the composer, and tucks on Cmd+J with focus on the Agent button", async () => {
      const button = mountAgentButton();
      const { store, field } = renderAgent();

      pressAgentChord();
      expect(panelShown()).toBe(true);
      await waitFor(() => expect(document.activeElement).toBe(field()));

      // The chord works from the agent's own field.
      pressAgentChord(field());
      expect(panelShown()).toBe(false);
      expect(store.get(agentPanelOpenAtom)).toBe(false);
      expect(document.activeElement).toBe(button);
    });

    it("hands focus to the Agent button as it tucks from a resize edge, or from outside the panel", async () => {
      const button = mountAgentButton();
      const { store, field } = renderAgent();
      act(() => store.set(agentPanelOpenAtom, true));

      const edge = screen.getByRole("separator", {
        name: "Resize the agent panel's width",
      });
      act(() => edge.focus());
      pressAgentChord(edge);
      expect(panelShown()).toBe(false);
      expect(document.activeElement).toBe(button);

      // The palette's Minimize agent tucks the panel from outside it.
      pressAgentChord();
      await waitFor(() => expect(document.activeElement).toBe(field()));
      act(() => store.set(agentPanelOpenAtom, false));
      expect(document.activeElement).toBe(button);
    });

    it("keeps this browser's choice to leave it open across a remount", () => {
      const first = renderAgent();
      act(() => first.store.set(agentPanelOpenAtom, true));
      first.unmount();

      renderAgent();
      expect(panelShown()).toBe(true);
    });

    it("tucks on Minimize and on Escape, keeping the conversation and the unsent text", async () => {
      storeThread("Add a Slack step");
      const button = mountAgentButton();
      const { store, field, type } = renderAgent();
      await threadLoaded();
      act(() => store.set(agentPanelOpenAtom, true));
      expect(await screen.findByText("Add a Slack step")).toBeTruthy();
      type("Then a Wait");

      act(() => field().focus());
      fireEvent.click(screen.getByRole("button", { name: "Minimize" }));
      expect(panelShown()).toBe(false);

      act(() => store.set(agentPanelOpenAtom, true));
      expect(screen.getByText("Add a Slack step")).toBeTruthy();
      expect((field() as HTMLTextAreaElement).value).toBe("Then a Wait");

      act(() => field().focus());
      fireEvent.keyDown(field(), { key: "Escape" });
      expect(panelShown()).toBe(false);
      expect(document.activeElement).toBe(button);
    });

    it("expands into a dialog and collapses on Escape and on Collapse, keeping the unsent text", async () => {
      storeThread("Add a Slack step");
      const { store, field, type } = renderAgent();
      await threadLoaded();
      act(() => store.set(agentPanelOpenAtom, true));
      await screen.findByText("Add a Slack step");
      type("Then a Wait");

      fireEvent.click(screen.getByRole("button", { name: "Expand" }));

      const dialog = await screen.findByRole("dialog", { name: "Agent" });
      expect(dialog.contains(field())).toBe(true);
      expect(within(dialog).getByText("Add a Slack step")).toBeTruthy();
      expect((field() as HTMLTextAreaElement).value).toBe("Then a Wait");
      // The floating frame hides while the dialog holds the conversation.
      expect(panel().hidden).toBe(true);
      // The dialog and its scrim sit at the page's top level, over the whole
      // editor, the Inspector card and the review sheet included.
      expect(panel().contains(dialog)).toBe(false);
      expect(
        document.querySelector('body > * [data-slot="dialog-overlay"]')
      ).not.toBeNull();
      await waitFor(() => expect(document.activeElement).toBe(field()));

      fireEvent.keyDown(field(), { key: "Escape" });
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      // Escape in the dialog collapses it and leaves the panel open.
      expect(store.get(agentPanelOpenAtom)).toBe(true);
      expect(panelShown()).toBe(true);
      expect(panel().contains(field())).toBe(true);
      expect((field() as HTMLTextAreaElement).value).toBe("Then a Wait");

      fireEvent.click(screen.getByRole("button", { name: "Expand" }));
      await screen.findByRole("dialog", { name: "Agent" });
      fireEvent.click(screen.getByRole("button", { name: "Collapse" }));
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      expect(panelShown()).toBe(true);
    });

    it("tucks from the expanded dialog on Cmd+J, and opens floating again", async () => {
      const button = mountAgentButton();
      const { store, field } = renderAgent();
      act(() => store.set(agentPanelOpenAtom, true));
      fireEvent.click(screen.getByRole("button", { name: "Expand" }));
      await screen.findByRole("dialog", { name: "Agent" });

      pressAgentChord(field());

      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      expect(store.get(agentPanelOpenAtom)).toBe(false);
      await waitFor(() => expect(document.activeElement).toBe(button));

      pressAgentChord();
      expect(panelShown()).toBe(true);
    });

    it("opens floating after another surface tucked it while expanded", async () => {
      const { store } = renderAgent();
      act(() => store.set(agentPanelOpenAtom, true));
      fireEvent.click(screen.getByRole("button", { name: "Expand" }));
      await screen.findByRole("dialog", { name: "Agent" });

      // Another tab, or the Agent button, tucks the panel.
      act(() => store.set(agentPanelOpenAtom, false));
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      act(() => store.set(agentPanelOpenAtom, true));

      expect(panelShown()).toBe(true);
      expect(screen.queryByRole("dialog")).toBeNull();
    });

    it("marks a reply that lands while it is tucked until it opens", async () => {
      const chat = stubStreamingChat();
      const { store, field, type } = renderAgent();
      act(() => store.set(agentPanelOpenAtom, true));
      type("What does this workflow do?");
      fireEvent.keyDown(field(), { key: "Enter" });
      await waitFor(() => expect(chat.opened()).toBe(true));

      act(() => store.set(agentPanelOpenAtom, false));
      expect(store.get(agentReplyUnseenAtom)).toBe(false);
      await chat.send(null, "close");

      await waitFor(() => expect(store.get(agentReplyUnseenAtom)).toBe(true));
      act(() => store.set(agentPanelOpenAtom, true));
      await waitFor(() => expect(store.get(agentReplyUnseenAtom)).toBe(false));
    });

    it("stays on screen while the review sheet is open and refuses to send", async () => {
      // A canvas wide enough to hold the panel beside the sheet.
      const { store, field, type } = renderAgent("panel", {
        canvasWidth: 1600,
      });
      act(() => store.set(agentPanelOpenAtom, true));
      type("Add a Wait");

      act(() => {
        store.set(openReviewPageAtom, {
          workflowId: "workflow_1",
          page: { kind: "history" },
        });
      });

      expect(panelShown()).toBe(true);
      expect((field() as HTMLTextAreaElement).disabled).toBe(true);
      expect(field().getAttribute("placeholder")).toBe(
        "Close the review to message the agent"
      );
      expect(
        (screen.getByRole("button", { name: "Send" }) as HTMLButtonElement)
          .disabled
      ).toBe(true);
      fireEvent.keyDown(field(), { key: "Enter" });
      await act(async () => {});
      expect(sentBodies).toHaveLength(0);

      // The review belongs to Draft, so Runs takes messages again.
      act(() => showWorkspaceRoute(store, { view: "runs" }));
      expect((field() as HTMLTextAreaElement).disabled).toBe(false);
    });

    it("hides beside a review sheet that leaves it no room, where Cmd+J leaves it as it is", () => {
      // 950 leaves no room beside the 648px review sheet.
      const { store } = renderAgent("panel", { canvasWidth: 950 });
      act(() => store.set(agentPanelOpenAtom, true));
      act(() => {
        store.set(openReviewPageAtom, {
          workflowId: "workflow_1",
          page: { kind: "history" },
        });
      });
      expect(panelShown()).toBe(false);

      pressAgentChord();
      expect(store.get(agentPanelOpenAtom)).toBe(true);

      act(() => store.set(closeReviewPageAtom, "workflow_1"));
      expect(panelShown()).toBe(true);
    });
  });

  it("offers the selected step as a chip without focus in the line", () => {
    const { store } = renderAgent();
    act(() => {
      store.set(agentPanelOpenAtom, true);
      store.set(selectOnlyNodeAtom, "send");
    });
    expect(
      screen.getByRole("button", { name: /^Attach .*Send 24-hour reminder$/ })
    ).toBeTruthy();
  });

  it("collapses a phone's conversation on Escape and on Back, keeping it", async () => {
    storeThread("Add a Slack step");
    const { field, conversation } = renderAgent("phone");
    await threadLoaded();
    act(() => {
      field().focus();
    });
    expect(await screen.findByText("Add a Slack step")).toBeTruthy();

    fireEvent.keyDown(field(), { key: "Escape" });
    expect(conversation()).toBeNull();
    expect(document.activeElement).toBe(field());

    fireEvent.click(field());
    expect(conversation()).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(conversation()).toBeNull();

    act(() => {
      field().blur();
      field().focus();
    });
    expect(screen.getByText("Add a Slack step")).toBeTruthy();
  });

  it("reopens a phone's collapsed conversation from the line that kept focus", async () => {
    storeThread("Add a Slack step");
    const { field, conversation, type } = renderAgent("phone");
    await threadLoaded();
    act(() => {
      field().focus();
    });
    const collapse = () => {
      fireEvent.keyDown(field(), { key: "Escape" });
      expect(conversation()).toBeNull();
      expect(document.activeElement).toBe(field());
    };

    collapse();
    fireEvent.click(field());
    expect(conversation()).not.toBeNull();

    collapse();
    fireEvent.keyDown(field(), { key: "Enter" });
    expect(conversation()).not.toBeNull();

    collapse();
    fireEvent.keyDown(field(), { key: "ArrowDown" });
    expect(conversation()).not.toBeNull();

    // With text in the line, Down moves the caret and leaves it closed.
    collapse();
    type("Add a Wait");
    fireEvent.keyDown(field(), { key: "ArrowDown" });
    expect(conversation()).toBeNull();
  });

  it("marks a phone's line while the agent works with the conversation collapsed, and shows it from the dot", async () => {
    const { field, conversation, type } = renderAgent("phone");
    expect(screen.getByRole("button", { name: "Send" })).toBeTruthy();
    type("What does this workflow do?");
    fireEvent.keyDown(field(), { key: "Enter" });

    await waitFor(() => expect(sentBodies).toHaveLength(1));
    expect(conversation()).not.toBeNull();
    expect(await screen.findByRole("button", { name: "Stop" })).toBeTruthy();
    expect(
      screen.queryByRole("button", {
        name: "The agent is working. Show the conversation",
      })
    ).toBeNull();

    fireEvent.keyDown(field(), { key: "Escape" });
    fireEvent.click(
      await screen.findByRole("button", {
        name: "The agent is working. Show the conversation",
      })
    );
    expect(conversation()).not.toBeNull();
  });

  it("offers the selected step as a chip, sends it only once attached, and lets it be removed", async () => {
    const { store, field, type } = renderAgent();
    act(() => {
      store.set(agentPanelOpenAtom, true);
      store.set(selectOnlyNodeAtom, "send");
      field().focus();
    });
    const offer = await screen.findByRole("button", {
      name: /^Attach .*Send 24-hour reminder$/,
    });

    fireEvent.click(offer);
    const chip = screen.getByText(/Send 24-hour reminder/, {
      selector: '[data-slot="agent-attached-step"]',
    });
    expect(chip).toBeTruthy();
    // The pressed chip leaves with its row, and focus returns to the line.
    expect(document.activeElement).toBe(field());
    fireEvent.click(
      screen.getByRole("button", { name: /^Remove .*Send 24-hour reminder$/ })
    );
    expect(
      document.querySelector('[data-slot="agent-attached-step"]')
    ).toBeNull();

    // Sent with nothing attached, the request names no step.
    type("Explain this step");
    fireEvent.keyDown(field(), { key: "Enter" });
    await waitFor(() => expect(sentBodies).toHaveLength(1));
    expect(sentBodies[0]).toContain('"selectedNodeIds":[]');
  });

  it("sends an attached step with the message and shows it in the thread", async () => {
    const { store, field, type, conversation } = renderAgent();
    act(() => {
      store.set(agentPanelOpenAtom, true);
      store.set(selectOnlyNodeAtom, "send");
      field().focus();
    });
    fireEvent.click(
      await screen.findByRole("button", {
        name: /^Attach .*Send 24-hour reminder$/,
      })
    );
    type("Shorten this message");
    fireEvent.click(screen.getByRole("button", { name: "Send" }));

    await waitFor(() => expect(sentBodies).toHaveLength(1));
    expect(sentBodies[0]).toContain('"selectedNodeIds":["send"]');
    const sent = within(conversation() as HTMLElement).getByRole("list", {
      name: "Attached steps",
    });
    expect(sent.textContent).toContain("Send 24-hour reminder");
    expect(
      document.querySelector('[data-slot="agent-attached-step"]')
    ).toBeNull();
  });

  it("opens the panel and takes the cursor, and the text an entry point brings, when asked", async () => {
    const { store, field } = renderAgent();
    act(() => {
      store.set(focusAgentComposerAtom, "Add a reminder the day before");
    });

    await waitFor(() => expect(document.activeElement).toBe(field()));
    expect((field() as HTMLTextAreaElement).value).toBe(
      "Add a reminder the day before"
    );
    expect(store.get(agentPanelOpenAtom)).toBe(true);
    expect(panelShown()).toBe(true);
  });

  it("hides a phone's agent while the review sheet is open", () => {
    const { store } = renderAgent("phone");
    const agent = document.querySelector<HTMLElement>(
      '[data-slot="workflow-agent"]'
    );
    expect(agent?.className).not.toContain("hidden");

    act(() => {
      store.set(openReviewPageAtom, {
        workflowId: "workflow_1",
        page: { kind: "history" },
      });
    });
    expect(agent?.className).toContain("hidden");
  });

  it("clears the thread and its stored copy on New conversation", async () => {
    storeThread("Add a Slack step");
    const { store } = renderAgent();
    await threadLoaded();
    act(() => store.set(agentPanelOpenAtom, true));
    await screen.findByText("Add a Slack step");

    fireEvent.click(screen.getByRole("button", { name: "New conversation" }));

    await waitFor(() => {
      expect(screen.queryByText("Add a Slack step")).toBeNull();
    });
    expect(localStorage.getItem("wfgraph:agent-thread:workflow_1")).toBeNull();
  });

  it("covers the whole screen with a phone's open conversation, with Back", async () => {
    const { field, conversation } = renderAgent("phone");
    const agent = () =>
      document.querySelector<HTMLElement>('[data-slot="workflow-agent"]');
    expect(agent()?.className).not.toContain("fixed");

    act(() => {
      field().focus();
    });
    expect(conversation()).not.toBeNull();
    expect(agent()?.className).toContain("fixed inset-0");
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(conversation()).toBeNull();
    expect(agent()?.className).not.toContain("fixed");
    expect(document.activeElement).toBe(field());

    // Escape in a phone's empty line keeps focus there and leaves the
    // conversation closed.
    fireEvent.keyDown(field(), { key: "Escape" });
    expect(document.activeElement).toBe(field());
    expect(conversation()).toBeNull();
  });

  it.each([
    { variant: "phone" as const, collapses: true },
    { variant: "panel" as const, collapses: false },
  ])(
    "lands the agent's edit with the $variant conversation collapsed: $collapses, and shows the changed step",
    async ({ variant, collapses }) => {
      // The panel's open state is the person's; a phone's conversation opens
      // as the message is sent.
      sizeWindowFor(variant);
      const openAtom = agentOpenAtom;
      const encoder = new TextEncoder();
      const event = (data: unknown, name = "message") =>
        encoder.encode(
          `event: ${name}\ndata: ${JSON.stringify({ json: data })}\n\n`
        );
      let stream: ReadableStreamDefaultController<Uint8Array> | undefined;
      vi.stubGlobal(
        "fetch",
        vi.fn(async (input: RequestInfo | URL) => {
          // Only the chat streams. The draft save the agent's edit asks for is
          // answered as refused, which this test does not read.
          if (
            !String(input instanceof Request ? input.url : input).includes(
              "agent"
            )
          ) {
            return new Response("{}", { status: 404 });
          }
          const body = new ReadableStream<Uint8Array>({
            start(controller) {
              stream = controller;
            },
          });
          return new Response(body, {
            headers: { "content-type": "text/event-stream" },
          });
        })
      );
      // The agent's runtime writes to the application's store, which every test
      // file in this worker shares. The agent's edit queues a draft save there,
      // so this case saves through its own API under its own workflow id, and
      // gives the store back empty once that save has answered.
      const store = appStore;
      const workflowId = "workflow_agent_edit";
      const sharedApi = store.get(workflowApiAtom);
      const sharedAutosaveDelay = store.get(autosaveDelayAtom);
      store.set(workflowApiAtom, {
        update: vi.fn(() =>
          Promise.resolve(savedWorkflow(workflowId))
        ) as never,
        read: unreadableDraft,
      });
      store.set(autosaveDelayAtom, 0);
      store.set(currentWorkflowIdAtom, workflowId);
      store.set(loadWorkflowGraphAtom, { nodes: [SEND_NODE], edges: [] });
      showWorkspaceRoute(store, {});
      render(
        <JotaiProvider store={store}>
          <ExtensionCatalogProvider value={emptyExtensionCatalog}>
            <ReactFlowProvider initialHeight={800} initialWidth={1200}>
              <WorkflowAgentView variant={variant} workflowId={workflowId} />
            </ReactFlowProvider>
          </ExtensionCatalogProvider>
        </JotaiProvider>
      );
      try {
        if (variant === "panel") {
          act(() => store.set(agentPanelOpenAtom, true));
        }
        const field = screen.getByPlaceholderText(AGENT_COMPOSER_PLACEHOLDER);
        fireEvent.change(field, { target: { value: "Add a wait" } });
        fireEvent.keyDown(field, { key: "Enter" });
        await waitFor(() => expect(stream).toBeDefined());
        expect(store.get(openAtom)).toBe(true);

        await act(async () => {
          stream?.enqueue(
            event({
              type: "graph",
              graph: createSerializedWorkflowGraph({
                nodes: [
                  SEND_NODE,
                  {
                    id: "wait_new",
                    type: "action",
                    position: { x: 0, y: 200 },
                    data: { label: "Wait a day", type: "action", config: {} },
                  },
                ],
                edges: [],
              }),
            })
          );
        });

        // A phone's conversation covers the map, so the edit collapses it to
        // the working line. The panel is the person's to tuck away and stays.
        await waitFor(() => expect(store.get(openAtom)).toBe(!collapses));
        expect(
          screen.queryByRole("region", { name: "Agent conversation" }) !== null
        ).toBe(!collapses);
        expect(
          screen.queryByRole("button", {
            name: "The agent is working. Show the conversation",
          }) !== null
        ).toBe(collapses);

        await act(async () => {
          stream?.enqueue(event(null, "close"));
        });
        await waitFor(() =>
          expect(store.get(revealPlacementRequestAtom)?.nodeIds).toEqual([
            "wait_new",
          ])
        );
        expect(store.get(openAtom)).toBe(!collapses);
      } finally {
        store.set(agentOpenAtom, false);
        store.set(agentPanelOpenAtom, false);
        store.set(activeAgentTurnIdAtom, null);
        await waitFor(() =>
          expect(store.get(hasUnsavedChangesAtom)).toBe(false)
        );
        store.set(currentWorkflowIdAtom, null);
        store.set(loadWorkflowGraphAtom, { nodes: [], edges: [] });
        store.set(workflowApiAtom, sharedApi);
        store.set(autosaveDelayAtom, sharedAutosaveDelay);
      }
    }
  );
});
