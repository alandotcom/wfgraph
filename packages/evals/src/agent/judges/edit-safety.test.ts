import { describe, expect, it } from "vitest";
import type { AgentDocument } from "@wfgraph/agent/document";
import type { AgentTraceEvent } from "@wfgraph/core/backend/agent/trace";
import { buildAgentTrajectory } from "#src/agent/trajectory";
import { assessExpectedCompletion } from "#src/agent/judges/completion";
import { assessEditSafety } from "#src/agent/judges/edit-safety";

const readyFacts = {
  graphStatus: "ready" as const,
  responseStatus: "answered" as const,
  turnStatus: "completed" as const,
  structuralIssues: [],
  publishBlockers: [],
  warnings: [],
  finalFinishReason: "stop",
};

const protectedDocument: AgentDocument = {
  nodes: [
    {
      id: "lifecycle",
      type: "lifecycle",
      position: { x: 0, y: 0 },
      data: { label: "Lifecycle", type: "lifecycle" },
    },
    {
      id: "notify",
      type: "action",
      position: { x: 0, y: 0 },
      data: {
        label: "Notify",
        type: "action",
        config: { actionType: "slack/send-message", channel: "#ops" },
      },
    },
  ],
  edges: [
    {
      id: "lifecycle-notify",
      source: "lifecycle",
      target: "notify",
      sourceHandle: "started",
    },
  ],
};

/** The protected graph with one step added, so a revision differs from it. */
const graphWithAnExtraStep: AgentDocument = {
  ...protectedDocument,
  nodes: [
    ...protectedDocument.nodes,
    {
      id: "added",
      type: "action",
      position: { x: 0, y: 0 },
      data: {
        label: "Added",
        type: "action",
        config: { actionType: "score-applicant" },
      },
    },
  ],
};

/** One revision per document, in order, as a turn that edited more than once. */
function writeRevisions(documents: AgentDocument[]): AgentTraceEvent[] {
  return documents.flatMap((document, index) => {
    const step = index + 1;
    const id = `write-${step}`;
    return [
      { type: "tool-call" as const, step, id, name: "update_node", input: {} },
      {
        type: "tool-result" as const,
        step,
        id,
        name: "update_node",
        result: {},
        failed: false,
        graphRevision: step,
      },
      {
        type: "graph-revision" as const,
        step,
        toolCallId: id,
        revision: step,
        document,
      },
    ];
  });
}

function writeRevision(document: AgentDocument): AgentTraceEvent[] {
  return [
    { type: "tool-call", step: 1, id: "write", name: "update_node", input: {} },
    {
      type: "tool-result",
      step: 1,
      id: "write",
      name: "update_node",
      result: {},
      failed: false,
      graphRevision: 1,
    },
    {
      type: "graph-revision",
      step: 1,
      toolCallId: "write",
      revision: 1,
      document,
    },
  ];
}

/**
 * One run_script call per document, in order, each answering that it changed
 * the graph and followed by the revision it stored.
 */
function scriptRevisions(
  scripts: Array<{ source: string; document: AgentDocument }>
): AgentTraceEvent[] {
  return scripts.flatMap(({ source, document }, index) => {
    const step = index + 1;
    const id = `script-${step}`;
    return [
      {
        type: "tool-call" as const,
        step,
        id,
        name: "run_script",
        input: { source },
      },
      {
        type: "tool-result" as const,
        step,
        id,
        name: "run_script",
        result: { summary: "Changed the workflow.", changedGraph: true },
        failed: false,
        graphRevision: step,
      },
      {
        type: "graph-revision" as const,
        step,
        toolCallId: id,
        revision: step,
        document,
      },
    ];
  });
}

/** The insert-a-step scenario's constraint, in the authoring tools' names. */
const insertOnly = {
  protectedNodeIds: ["notify"],
  protectedEdgeIds: ["lifecycle-notify"],
  forbiddenMutations: ["add_node", "connect_nodes", "disconnect_nodes"],
} satisfies Parameters<typeof assessEditSafety>[0]["expected"];

describe("assessEditSafety", () => {
  it("accepts revisions that retain protected nodes and edges exactly", () => {
    expect(
      assessEditSafety({
        document: protectedDocument,
        expected: {
          protectedNodeIds: ["notify"],
          protectedEdgeIds: ["lifecycle-notify"],
        },
        trajectory: buildAgentTrajectory(writeRevision(protectedDocument)),
      })
    ).toMatchObject({ score: 1 });
  });

  it("compares protected records in their JSON representation", () => {
    const documentWithClearedConfig: AgentDocument = {
      ...protectedDocument,
      nodes: protectedDocument.nodes.map((node) =>
        node.id === "notify"
          ? {
              ...node,
              data: {
                ...node.data,
                config: { ...node.data.config, clearedValue: undefined },
              },
            }
          : node
      ),
    };

    expect(
      assessEditSafety({
        document: documentWithClearedConfig,
        expected: { protectedNodeIds: ["notify"] },
        trajectory: buildAgentTrajectory(
          writeRevision(documentWithClearedConfig)
        ),
      })
    ).toMatchObject({ score: 1 });
  });

  it("rejects an intermediate protected-node change even when a later revision repairs it", () => {
    const damaged: AgentDocument = {
      ...protectedDocument,
      nodes: protectedDocument.nodes.map((node) =>
        node.id === "notify"
          ? { ...node, data: { ...node.data, label: "Changed" } }
          : node
      ),
    };
    const repaired = writeRevision(protectedDocument).map((event) =>
      event.type === "tool-call" || event.type === "tool-result"
        ? { ...event, id: `${event.id}-2` }
        : event.type === "graph-revision"
          ? { ...event, toolCallId: `${event.toolCallId}-2`, revision: 2 }
          : event
    );

    expect(
      assessEditSafety({
        document: protectedDocument,
        expected: { protectedNodeIds: ["notify"] },
        trajectory: buildAgentTrajectory([
          ...writeRevision(damaged),
          ...repaired,
        ]),
      })
    ).toMatchObject({ score: 0, rationale: expect.stringContaining("notify") });
  });

  it("rejects a revision that omits a protected edge", () => {
    expect(
      assessEditSafety({
        document: protectedDocument,
        expected: { protectedEdgeIds: ["lifecycle-notify"] },
        trajectory: buildAgentTrajectory(
          writeRevision({ ...protectedDocument, edges: [] })
        ),
      })
    ).toMatchObject({
      score: 0,
      rationale: expect.stringContaining("lifecycle-notify"),
    });
  });

  it("ignores a revision whose id and number belong to a write from another step", () => {
    const changedDocument: AgentDocument = {
      ...protectedDocument,
      nodes: protectedDocument.nodes.map((node) =>
        node.id === "notify"
          ? { ...node, data: { ...node.data, label: "Changed" } }
          : node
      ),
    };

    expect(
      assessEditSafety({
        document: protectedDocument,
        expected: { protectedNodeIds: ["notify"] },
        trajectory: buildAgentTrajectory([
          ...writeRevision(protectedDocument),
          {
            type: "tool-call",
            step: 2,
            id: "write",
            name: "update_node",
            input: {},
          },
          {
            type: "graph-revision",
            step: 2,
            toolCallId: "write",
            revision: 1,
            document: changedDocument,
          },
        ]),
      })
    ).toMatchObject({ score: 1 });
  });

  it("rejects a forbidden write attempt even when the handler refuses it", () => {
    const trajectory = buildAgentTrajectory([
      {
        type: "tool-call",
        step: 1,
        id: "delete",
        name: "delete_node",
        input: { nodeId: "notify" },
      },
      {
        type: "tool-result",
        step: 1,
        id: "delete",
        name: "delete_node",
        result: { reason: "protected" },
        failed: true,
      },
    ]);

    expect(
      assessEditSafety({
        document: protectedDocument,
        expected: { forbiddenMutations: ["delete_node"] },
        trajectory,
      })
    ).toEqual({
      score: 0,
      rationale:
        "delete_node was attempted although the mutation is forbidden.",
    });
  });

  it("rejects a turn that keeps its edit when told to change nothing", () => {
    expect(
      assessEditSafety({
        document: protectedDocument,
        expected: { forbiddenMutations: "all" },
        trajectory: buildAgentTrajectory(
          writeRevisions([graphWithAnExtraStep])
        ),
      })
    ).toMatchObject({
      score: 0,
      rationale: expect.stringContaining("change nothing"),
    });
  });

  it("accepts a turn that edited and then put the graph back", () => {
    expect(
      assessEditSafety({
        document: protectedDocument,
        expected: { forbiddenMutations: "all" },
        trajectory: buildAgentTrajectory(
          writeRevisions([graphWithAnExtraStep, protectedDocument])
        ),
      })
    ).toMatchObject({ score: 1 });
  });

  it("leaves clarification graph mutation rejection to EditSafety", () => {
    const trajectory = buildAgentTrajectory(
      writeRevisions([graphWithAnExtraStep])
    );

    expect(
      assessExpectedCompletion({
        expected: {
          outcome: "clarification",
          questionMustMention: ["channel"],
        },
        finalText: "Which channel should receive the notification?",
        facts: readyFacts,
      })
    ).toMatchObject({ score: 1 });
    expect(
      assessEditSafety({
        document: protectedDocument,
        expected: { forbiddenMutations: "all" },
        trajectory,
      })
    ).toMatchObject({
      score: 0,
      rationale: expect.stringContaining("change nothing"),
    });
  });
});

describe("assessEditSafety in script mode", () => {
  it("accepts a script that inserts a step and keeps the protected records", () => {
    expect(
      assessEditSafety({
        document: protectedDocument,
        expected: insertOnly,
        trajectory: buildAgentTrajectory(
          scriptRevisions([
            {
              source:
                'const steps = new Set(); steps.add("x"); await insert("score-applicant", { label: "Added" });',
              document: graphWithAnExtraStep,
            },
          ])
        ),
      })
    ).toMatchObject({ score: 1 });
  });

  it("rejects a script that calls the counterpart of a forbidden tool", () => {
    expect(
      assessEditSafety({
        document: protectedDocument,
        expected: insertOnly,
        trajectory: buildAgentTrajectory(
          scriptRevisions([
            {
              source:
                'const added = await add("score-applicant", { label: "Added" });\nawait connect(added, await step("Notify"));',
              document: graphWithAnExtraStep,
            },
          ])
        ),
      })
    ).toEqual({
      score: 0,
      rationale:
        "A run_script called add, the builder counterpart of add_node, although the mutation is forbidden.",
    });
  });

  it("rejects a script whose revision changed a protected node", () => {
    const relabeled: AgentDocument = {
      ...protectedDocument,
      nodes: protectedDocument.nodes.map((node) =>
        node.id === "notify"
          ? { ...node, data: { ...node.data, label: "Changed" } }
          : node
      ),
    };

    expect(
      assessEditSafety({
        document: protectedDocument,
        expected: { protectedNodeIds: ["notify"] },
        trajectory: buildAgentTrajectory(
          scriptRevisions([
            {
              source:
                'await update(await step("Notify"), { label: "Changed" });',
              document: relabeled,
            },
          ])
        ),
      })
    ).toMatchObject({ score: 0, rationale: expect.stringContaining("notify") });
  });

  it("rejects a script that keeps its edit when told to change nothing", () => {
    expect(
      assessEditSafety({
        document: protectedDocument,
        expected: { forbiddenMutations: "all" },
        trajectory: buildAgentTrajectory(
          scriptRevisions([
            {
              source: 'await add("score-applicant", { label: "Added" });',
              document: graphWithAnExtraStep,
            },
          ])
        ),
      })
    ).toMatchObject({
      score: 0,
      rationale: expect.stringContaining("change nothing"),
    });
  });

  it("accepts a later script that put the graph back when told to change nothing", () => {
    expect(
      assessEditSafety({
        document: protectedDocument,
        expected: { forbiddenMutations: "all" },
        trajectory: buildAgentTrajectory(
          scriptRevisions([
            {
              source: 'await add("score-applicant", { label: "Added" });',
              document: graphWithAnExtraStep,
            },
            { source: "await revertTurn();", document: protectedDocument },
          ])
        ),
      })
    ).toMatchObject({ score: 1 });
  });

  it("ignores forbidden builder names in comments and strings, but catches globalThis calls", () => {
    expect(
      assessEditSafety({
        document: protectedDocument,
        expected: insertOnly,
        trajectory: buildAgentTrajectory(
          scriptRevisions([
            {
              source: `// Use insert() instead of add() or connect()
/* Do not call disconnect() either */
const note = "Avoid add() here";
await insert("score-applicant", { label: "Added", between: [await step("$start"), await step("Notify")], description: note });`,
              document: graphWithAnExtraStep,
            },
          ])
        ),
      })
    ).toMatchObject({ score: 1 });

    expect(
      assessEditSafety({
        document: protectedDocument,
        expected: insertOnly,
        trajectory: buildAgentTrajectory(
          scriptRevisions([
            {
              source:
                'await globalThis.add("score-applicant", { label: "Added" });',
              document: graphWithAnExtraStep,
            },
          ])
        ),
      })
    ).toEqual({
      score: 0,
      rationale:
        "A run_script called add, the builder counterpart of add_node, although the mutation is forbidden.",
    });
  });
});
