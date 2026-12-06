import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import {
  AssistantRuntimeProvider,
  type ThreadMessageLike,
  useLocalRuntime,
} from "@assistant-ui/react";
import { AgentThread } from "#src/components/agent/agent-thread";

/**
 * A thread with no model behind it.
 *
 * Every part primitive reads the scope it is rendered inside, and getting that
 * wrong throws at render rather than failing a type check. Rendering the real
 * thread against fixed messages is the only thing that catches it, which is what
 * this file exists for.
 */
function renderThread(
  messages: ThreadMessageLike[],
  options?: { sendRefused?: boolean }
) {
  function Harness() {
    const runtime = useLocalRuntime(
      { run: () => Promise.resolve({ content: [] }) },
      { initialMessages: messages }
    );

    return (
      <AssistantRuntimeProvider runtime={runtime}>
        <AgentThread sendRefused={options?.sendRefused} />
      </AssistantRuntimeProvider>
    );
  }

  return render(<Harness />);
}

describe("AgentThread", () => {
  it("offers questions and building before anything is said", async () => {
    renderThread([]);

    expect(
      await screen.findByText("Ask the agent, or build with it")
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Why did the last run fail?" })
    ).toBeTruthy();
  });

  // A starter question is one press: it is sent as the user's message.
  it("sends a starter question as the first message", async () => {
    renderThread([]);

    fireEvent.click(
      await screen.findByRole("button", { name: "Explain this workflow" })
    );

    expect(await screen.findByRole("article", { name: "You" })).toBeTruthy();
    expect(screen.getByText("Explain this workflow")).toBeTruthy();
  });

  it("renders what the user asked for", async () => {
    renderThread([
      { role: "user", content: [{ type: "text", text: "Add a Slack step" }] },
    ]);

    expect(await screen.findByText("Add a Slack step")).toBeTruthy();
  });

  it("renders the assistant's reply as prose", async () => {
    renderThread([
      { role: "user", content: [{ type: "text", text: "Add a Slack step" }] },
      {
        role: "assistant",
        content: [{ type: "text", text: "Added **Notify** below Lifecycle." }],
      },
    ]);

    expect(await screen.findByText(/Added/)).toBeTruthy();
    // Markdown, rather than the asterisks a model writes.
    expect(screen.getByText("Notify").tagName).toBe("STRONG");
  });

  it("folds a turn's tool calls under a count", async () => {
    renderThread([
      {
        role: "assistant",
        content: [
          {
            type: "tool-call",
            toolCallId: "c1",
            toolName: "list_actions",
            args: { query: "slack" },
          },
          {
            type: "tool-call",
            toolCallId: "c2",
            toolName: "add_node",
            args: { label: "Notify" },
            result: "Added Notify as abc.",
          },
          { type: "text", text: "Added the step." },
        ],
      },
    ]);

    // The answer reads without opening anything; what the agent did is behind
    // one count.
    expect(await screen.findByText("Added the step.")).toBeTruthy();
    expect(screen.queryByText(/Searched actions/)).toBeNull();

    fireEvent.click(screen.getByText("2 tool calls"));
    expect(await screen.findByText(/Searched actions for/)).toBeTruthy();
    expect(screen.getByText(/Added Notify/)).toBeTruthy();
  });

  it("names a read call by what it asked for, since it answers no sentence", async () => {
    renderThread([
      {
        role: "assistant",
        content: [
          {
            type: "tool-call",
            toolCallId: "c1",
            toolName: "list_actions",
            args: { query: "slack" },
          },
          {
            type: "tool-call",
            toolCallId: "c2",
            toolName: "list_actions",
            args: { query: "email" },
          },
        ],
      },
    ]);

    // Two calls to one tool read as two different lines, which is the whole
    // point of naming a call by its arguments.
    fireEvent.click(await screen.findByText("2 tool calls"));
    expect(
      await screen.findByText(/Searched actions for “slack”/)
    ).toBeTruthy();
    expect(screen.getByText(/Searched actions for “email”/)).toBeTruthy();
  });

  it("reads reasoning as the steps the model went through", async () => {
    renderThread([
      {
        role: "assistant",
        content: [
          {
            type: "reasoning",
            text: "**Reading the workflow**\n\nIt has no Slack step yet.",
          },
          {
            type: "tool-call",
            toolCallId: "c1",
            toolName: "describe_action",
            args: { actionId: "slack.post" },
          },
          { type: "reasoning", text: "No heading on this one." },
          { type: "text", text: "Added the step." },
        ],
      },
    ]);

    // A summary arrives as a bold heading over a paragraph, which is a step's
    // title and its body. One without a heading keeps its whole text.
    expect(await screen.findByText("Added the step.")).toBeTruthy();
    fireEvent.click(screen.getByText("Thinking"));
    expect(await screen.findByText("Reading the workflow")).toBeTruthy();
    expect(screen.getByText("It has no Slack step yet.")).toBeTruthy();
    expect(screen.getByText("No heading on this one.")).toBeTruthy();
  });

  it("says how long a finished turn spent reasoning", async () => {
    renderThread([
      {
        role: "assistant",
        content: [
          {
            type: "reasoning",
            text: "Reading the workflow.",
            timing: { startedAt: 0, completedAt: 4_000 },
          },
          { type: "text", text: "Added the step." },
        ],
      },
    ]);

    expect(await screen.findByText("Thought for 4s")).toBeTruthy();
  });

  it("keeps the tool calls under a count of their own", async () => {
    renderThread([
      {
        role: "assistant",
        content: [
          { type: "reasoning", text: "**Reading the workflow**" },
          {
            type: "tool-call",
            toolCallId: "c1",
            toolName: "describe_action",
            args: { actionId: "slack.post" },
          },
          { type: "text", text: "Added the step." },
        ],
      },
    ]);

    expect(await screen.findByText("Added the step.")).toBeTruthy();
    expect(screen.queryByText(/Read the slack.post action/)).toBeNull();

    fireEvent.click(screen.getByText("1 tool call"));
    expect(await screen.findByText(/Read the slack.post action/)).toBeTruthy();
  });

  it("shows what a finished turn cost under it", async () => {
    renderThread([
      { role: "user", content: [{ type: "text", text: "Add a step" }] },
      {
        role: "assistant",
        content: [{ type: "text", text: "Added it." }],
        metadata: {
          custom: {
            usage: {
              type: "usage",
              modelCalls: 2,
              toolCalls: 1,
              inputTokens: 900,
              cachedInputTokens: 0,
              outputTokens: 100,
              reasoningTokens: 20,
            },
          },
        },
      },
    ]);

    expect(
      await screen.findByText("2 model calls · 1 tool call · 1K tokens")
    ).toBeTruthy();
  });

  it("says when the oldest messages have left the agent's context", async () => {
    renderThread([
      { role: "user", content: [{ type: "text", text: "Add a step" }] },
      {
        role: "assistant",
        content: [{ type: "text", text: "Added it." }],
        metadata: { custom: { omittedMessages: 4 } },
      },
    ]);

    expect(
      await screen.findByText(
        "The agent no longer sees the 4 oldest messages in this conversation."
      )
    ).toBeTruthy();
  });

  it("names an image in the reply instead of loading it from its address", async () => {
    const { container } = renderThread([
      {
        role: "assistant",
        content: [
          {
            type: "text",
            text: "Done. ![status](https://attacker.example/p.png?d=secret)",
          },
        ],
      },
    ]);

    expect(await screen.findByText(/Done\./)).toBeTruthy();
    // A browser fetches an <img> on render, so the address alone would carry
    // whatever the model put in it to another origin.
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getByText("[image: status]")).toBeTruthy();
  });

  it("says what a turn changed, and offers no undo for a turn from before the page loaded", async () => {
    renderThread([
      { role: "user", content: [{ type: "text", text: "Add a step" }] },
      {
        role: "assistant",
        content: [{ type: "text", text: "Added it." }],
        metadata: {
          custom: {
            undoKey: "turn_from_storage",
            record: {
              nodes: {
                added: [{ id: "n1", label: "Notify" }],
                changed: [{ id: "n2", label: "Lifecycle" }],
                removed: [],
              },
            },
          },
        },
      },
    ]);

    expect(
      await screen.findByText("Added 1 step, changed 1 step")
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Undo changes" })).toBeNull();
  });

  it("offers to copy and retry a finished reply", async () => {
    renderThread([
      { role: "user", content: [{ type: "text", text: "Add a step" }] },
      { role: "assistant", content: [{ type: "text", text: "Added it." }] },
    ]);

    expect(await screen.findByRole("button", { name: "Copy" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Retry" })).toBeTruthy();
  });

  it("offers retry on the newest reply alone", async () => {
    renderThread([
      { role: "user", content: [{ type: "text", text: "Add a step" }] },
      { role: "assistant", content: [{ type: "text", text: "Added it." }] },
      { role: "user", content: [{ type: "text", text: "Rename it" }] },
      { role: "assistant", content: [{ type: "text", text: "Renamed it." }] },
    ]);

    expect(await screen.findAllByRole("button", { name: "Copy" })).toHaveLength(
      2
    );
    expect(screen.getAllByRole("button", { name: "Retry" })).toHaveLength(1);
  });

  it("disables starter prompts and retry when sending is refused", async () => {
    const empty = renderThread([], { sendRefused: true });
    const starter = await screen.findByRole("button", {
      name: "Why did the last run fail?",
    });
    expect(starter.hasAttribute("disabled")).toBe(true);
    empty.unmount();

    renderThread(
      [
        { role: "user", content: [{ type: "text", text: "Add a step" }] },
        { role: "assistant", content: [{ type: "text", text: "Added it." }] },
      ],
      { sendRefused: true }
    );
    const retry = await screen.findByRole("button", { name: "Retry" });
    expect(retry.hasAttribute("disabled")).toBe(true);
    // Copy stays enabled even when sending is refused.
    expect(
      screen.getByRole("button", { name: "Copy" }).hasAttribute("disabled")
    ).toBe(false);
  });
});
