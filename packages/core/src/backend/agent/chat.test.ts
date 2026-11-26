import { Effect, Layer, Stream } from "effect";
import { describe, expect, it } from "@effect/vitest";
import { AiError, Chat, LanguageModel, type Prompt, Response } from "effect/ai";
import type {
  AgentDocument,
  WorkflowDraftService,
} from "@wfgraph/agent/document";
import { layerFromDraft } from "@wfgraph/agent/document";
import { agentToolkit, agentToolkitLayer } from "@wfgraph/agent/toolkit";
import { createSerializedWorkflowGraph } from "@wfgraph/shared/graph/graph";
import type { AgentStreamPart } from "@wfgraph/shared/rpc/agent-stream";
import { buildScriptSystemPrompt } from "@wfgraph/agent/script/script-prompt";
import {
  heroGraph,
  outlineTestCatalog,
} from "@wfgraph/shared/graph/workflow-outline-test-support";
import {
  agentPrompt,
  agenticSteps,
  hostAgentRunner,
  makeBuiltInAgentRunner,
  streamAgentTurn,
  withGraphParts,
  withTurnRecord,
} from "#src/backend/agent/chat";
import { nodeScriptExecutor } from "#src/backend/agent/quickjs-executor-node";
import {
  runAgentRunner,
  type WfGraphAgentTurn,
} from "#src/backend/agent/runner";
import { ALL_AGENT_TOOLS_ALLOWED } from "#src/backend/agent/tool-permissions";
import { makeAgentToolSession } from "#src/backend/agent/tool-session";
import {
  finishReasonFailure,
  type AgentTraceEvent,
} from "#src/backend/agent/trace";
import { observeAgentStream } from "#src/backend/services/agent/chat";

const document: AgentDocument = {
  nodes: [
    {
      id: "entry",
      type: "lifecycle",
      position: { x: 0, y: 0 },
      data: { label: "Lifecycle", type: "lifecycle", config: {} },
    },
  ],
  edges: [],
};

const draft: WorkflowDraftService = {
  current: Effect.succeed({
    nodes: [
      ...document.nodes,
      {
        id: "later-write",
        type: "action",
        position: { x: 0, y: 0 },
        data: { label: "Later", type: "action", config: {} },
      },
    ],
    edges: [],
  }),
  update: () => Effect.die("unused"),
  transaction: () => Effect.die("unused"),
  revision: () => Effect.succeed(document),
  latest: Effect.succeed({ revision: 1, document }),
  catalog: { actions: [], entities: [], events: [], integrations: [] },
  integrations: [],
  validateDraft: () => ({
    draftValid: true,
    structuralIssues: [],
    publishBlockers: [],
    warnings: [],
  }),
};

const part = Response.makePart;

/** The failure a provider raises for a tool call whose arguments are not JSON. */
function unparsableArguments(toolName: string, module = "TestLanguageModel") {
  return AiError.make({
    module,
    method: "streamText",
    reason: new AiError.ToolParameterValidationError({
      toolName,
      description:
        "Failed securely JSON parse tool parameters: SyntaxError: Expected double-quoted property name in JSON at position 31579",
    }),
  });
}

describe("withGraphParts", () => {
  it.effect(
    "captures raw write results and the graph revision they produced",
    () =>
      Effect.gen(function* () {
        const trace: AgentTraceEvent[] = [];
        const result = { nodeId: "entry", summary: "Updated Lifecycle." };
        const parts = yield* Stream.runCollect(
          withGraphParts(
            Stream.succeed({
              step: 2,
              part: part("tool-result", {
                id: "call-1",
                name: "update_node",
                result,
                encodedResult: result,
                isFailure: false,
                providerExecuted: false,
                preliminary: false,
              }),
            }),
            { draft },
            (event) => trace.push(event)
          )
        );

        expect(parts).toEqual([
          {
            type: "tool-result",
            id: "call-1",
            name: "update_node",
            summary: "Updated Lifecycle.",
            failed: false,
          },
          {
            type: "graph",
            graph: createSerializedWorkflowGraph({
              nodes: [...document.nodes],
              edges: [...document.edges],
            }),
          },
        ]);
        expect(trace).toEqual([
          {
            type: "tool-result",
            step: 2,
            id: "call-1",
            name: "update_node",
            result,
            failed: false,
            graphRevision: 1,
          },
          {
            type: "graph-revision",
            step: 2,
            toolCallId: "call-1",
            revision: 1,
            document,
          },
        ]);
      })
  );

  it.effect("records a token-limit finish before failing the stream", () =>
    Effect.gen(function* () {
      const trace: AgentTraceEvent[] = [];
      yield* Stream.runDrain(
        withGraphParts(
          Stream.succeed({
            step: 1,
            part: part("finish", {
              reason: "length",
              usage: new Response.Usage({
                inputTokens: { total: 10 },
                outputTokens: { total: 5 },
              }),
            }),
          }),
          { draft },
          (event) => trace.push(event)
        )
      );
      expect(trace).toEqual([
        {
          type: "model-step-finish",
          step: 1,
          reason: "length",
          usage: {
            inputTokens: { total: 10 },
            outputTokens: { total: 5 },
          },
        },
      ]);
    })
  );

  it.effect(
    "turns a standalone provider error into one browser error and trace event",
    () =>
      Effect.gen(function* () {
        const trace: AgentTraceEvent[] = [];
        const toolkit = yield* Effect.provide(
          agentToolkit,
          agentToolkitLayer.pipe(Layer.provide(layerFromDraft(draft)))
        );
        const session = yield* Chat.fromPrompt([]);
        const modelLayer = Layer.effect(
          LanguageModel.LanguageModel,
          LanguageModel.make({
            generateText: () => Effect.succeed([]),
            streamText: () =>
              Stream.succeed(
                part("error", { error: new Error("provider failed") })
              ),
          })
        );

        const parts = yield* Stream.runCollect(
          observeAgentStream(
            withGraphParts(
              agenticSteps({
                session,
                toolkit,
                observeTrace: (event) => trace.push(event),
              }).pipe(Stream.provide(modelLayer)),
              { draft },
              (event) => trace.push(event)
            ),
            () => Effect.void
          )
        );

        expect(parts).toEqual([
          {
            type: "error",
            message: "The model provider stopped with an error.",
          },
        ]);
        expect(trace).toEqual([
          {
            type: "model-step-start",
            step: 1,
          },
          {
            type: "provider-error",
            step: 1,
            error: "provider failed",
          },
        ]);
      })
  );

  it.effect(
    "tells the model a tool call's arguments were not valid JSON and runs the step once more",
    () =>
      Effect.gen(function* () {
        const toolkit = yield* Effect.provide(
          agentToolkit,
          agentToolkitLayer.pipe(Layer.provide(layerFromDraft(draft)))
        );
        const session = yield* Chat.fromPrompt([]);
        const prompts: Prompt.Prompt[] = [];
        const modelLayer = Layer.effect(
          LanguageModel.LanguageModel,
          LanguageModel.make({
            generateText: () => Effect.succeed([]),
            streamText: (options) => {
              prompts.push(options.prompt);
              return prompts.length === 1
                ? Stream.fail(unparsableArguments("set_lifecycle_rules"))
                : Stream.fromIterable([
                    part("text-delta", { id: "reply", delta: "Done." }),
                    part("finish", {
                      reason: "stop",
                      usage: new Response.Usage({
                        inputTokens: { total: 10 },
                        outputTokens: { total: 2 },
                      }),
                    }),
                  ]);
            },
          })
        );

        const parts = yield* Stream.runCollect(
          agenticSteps({
            session,
            toolkit,
            observeTrace: () => undefined,
          }).pipe(Stream.provide(modelLayer))
        );

        expect(
          parts.map((stepped) => [stepped.step, stepped.part.type])
        ).toEqual([
          [2, "text-delta"],
          [2, "finish"],
        ]);
        const note = prompts[1]?.content.at(-1);
        expect(note?.role).toBe("user");
        expect(JSON.stringify(note?.content)).toContain(
          "Your call to set_lifecycle_rules did not run because its arguments were not valid JSON"
        );
      })
  );

  it.effect(
    "fails the turn when the retried step's arguments are not valid JSON either",
    () =>
      Effect.gen(function* () {
        const toolkit = yield* Effect.provide(
          agentToolkit,
          agentToolkitLayer.pipe(Layer.provide(layerFromDraft(draft)))
        );
        const session = yield* Chat.fromPrompt([]);
        let modelCalls = 0;
        const modelLayer = Layer.effect(
          LanguageModel.LanguageModel,
          LanguageModel.make({
            generateText: () => Effect.succeed([]),
            streamText: () => {
              modelCalls += 1;
              return Stream.fail(unparsableArguments("set_lifecycle_rules"));
            },
          })
        );

        const exit = yield* Stream.runDrain(
          agenticSteps({
            session,
            toolkit,
            observeTrace: () => undefined,
          }).pipe(Stream.provide(modelLayer))
        ).pipe(Effect.exit);

        expect(modelCalls).toBe(2);
        expect(exit._tag).toBe("Failure");
      })
  );

  it.effect("ends the turn on the toolkit's own parameter failure", () =>
    Effect.gen(function* () {
      const toolkit = yield* Effect.provide(
        agentToolkit,
        agentToolkitLayer.pipe(Layer.provide(layerFromDraft(draft)))
      );
      const session = yield* Chat.fromPrompt([]);
      let modelCalls = 0;
      const modelLayer = Layer.effect(
        LanguageModel.LanguageModel,
        LanguageModel.make({
          generateText: () => Effect.succeed([]),
          streamText: () => {
            modelCalls += 1;
            return Stream.fail(unparsableArguments("read_workflow", "Toolkit"));
          },
        })
      );

      const exit = yield* Stream.runDrain(
        agenticSteps({ session, toolkit, observeTrace: () => undefined }).pipe(
          Stream.provide(modelLayer)
        )
      ).pipe(Effect.exit);

      expect(modelCalls).toBe(1);
      expect(exit._tag).toBe("Failure");
    })
  );

  it.effect("turns a provider error and finish into one browser error", () =>
    Effect.gen(function* () {
      const failure =
        finishReasonFailure("error") ??
        new Error("The error finish reason must fail.");

      const providerParts = Stream.fromIterable([
        {
          step: 1,
          part: part("error", { error: new Error("provider failed") }),
        },
        {
          step: 1,
          part: part("finish", {
            reason: "error",
            usage: new Response.Usage({
              inputTokens: { total: 10 },
              outputTokens: { total: 0 },
            }),
          }),
        },
      ]).pipe(Stream.concat(Stream.fail(failure)));

      const parts = yield* Stream.runCollect(
        observeAgentStream(
          withGraphParts(providerParts, { draft }, () => undefined),
          () => Effect.void
        )
      );

      expect(parts).toEqual([
        {
          type: "error",
          message: "The model provider stopped with an error.",
        },
      ]);
    })
  );

  it.effect(
    "runs delayed write handlers one at a time and links each result to its revision",
    () =>
      Effect.gen(function* () {
        let current = document;
        const revisions = [document];
        let activeHandlers = 0;
        let maximumActiveHandlers = 0;
        let modelCalls = 0;
        const trace: AgentTraceEvent[] = [];

        const delayedDraft: WorkflowDraftService = {
          current: Effect.sync(() => current),
          transaction: () => Effect.die("unused"),
          update: (edit) =>
            Effect.gen(function* () {
              activeHandlers += 1;
              maximumActiveHandlers = Math.max(
                maximumActiveHandlers,
                activeHandlers
              );
              yield* Effect.promise(
                () => new Promise<void>((resolve) => setTimeout(resolve, 10))
              );
              const next = edit(current);
              current = next;
              revisions.push(next);
              activeHandlers -= 1;
              return { document: next, dissolvedGroups: [] };
            }),
          revision: (revision) => Effect.succeed(revisions[revision]!),
          latest: Effect.sync(() => ({
            revision: revisions.length - 1,
            document: current,
          })),
          catalog: { actions: [], entities: [], events: [], integrations: [] },
          integrations: [],
          validateDraft: () => ({
            draftValid: true,
            structuralIssues: [],
            publishBlockers: [],
            warnings: [],
          }),
        };

        const toolkit = yield* Effect.provide(
          agentToolkit,
          agentToolkitLayer.pipe(Layer.provide(layerFromDraft(delayedDraft)))
        );
        const session = yield* Chat.fromPrompt([]);
        const modelLayer = Layer.effect(
          LanguageModel.LanguageModel,
          LanguageModel.make({
            generateText: () => Effect.succeed([]),
            streamText: () => {
              const parts =
                modelCalls++ === 0
                  ? [
                      part("tool-call", {
                        id: "call-1",
                        name: "update_node",
                        params: { nodeId: "entry", label: "First" },
                        providerExecuted: false,
                      }),
                      part("tool-call", {
                        id: "call-2",
                        name: "update_node",
                        params: { nodeId: "entry", label: "Second" },
                        providerExecuted: false,
                      }),
                      part("finish", {
                        reason: "tool-calls",
                        usage: new Response.Usage({
                          inputTokens: { total: 10 },
                          outputTokens: { total: 5 },
                        }),
                      }),
                    ]
                  : [
                      part("finish", {
                        reason: "stop",
                        usage: new Response.Usage({
                          inputTokens: { total: 10 },
                          outputTokens: { total: 2 },
                        }),
                      }),
                    ];
              return Stream.fromIterable(parts);
            },
          })
        );

        const responseParts = yield* Stream.runCollect(
          withGraphParts(
            agenticSteps({
              session,
              toolkit,
              observeTrace: (event) => trace.push(event),
            }).pipe(Stream.provide(modelLayer)),
            { draft: delayedDraft },
            (event) => trace.push(event)
          )
        );

        const successfulResults = trace.filter(
          (event): event is Extract<AgentTraceEvent, { type: "tool-result" }> =>
            event.type === "tool-result" && !event.failed
        );
        const graphRevisions = trace.filter(
          (
            event
          ): event is Extract<AgentTraceEvent, { type: "graph-revision" }> =>
            event.type === "graph-revision"
        );

        expect(maximumActiveHandlers).toBe(1);
        expect(
          responseParts.filter((response) => response.type === "graph")
        ).toHaveLength(2);
        expect(successfulResults.map((result) => result.graphRevision)).toEqual(
          [1, 2]
        );
        expect(graphRevisions.map((revision) => revision.document)).toEqual([
          revisions[1],
          revisions[2],
        ]);
        expect(graphRevisions.map((revision) => revision.toolCallId)).toEqual([
          "call-1",
          "call-2",
        ]);
        for (const result of successfulResults) {
          expect(result.graphRevision).toBeDefined();
          const revision = graphRevisions.find(
            (candidate) =>
              candidate.toolCallId === result.id &&
              candidate.revision === result.graphRevision
          );
          expect(revision).toBeDefined();
          expect(revision?.document).toBe(revisions[result.graphRevision!]);
        }
      })
  );

  it.effect(
    "draws no revision for a refused write and the draft's own revision for an accepted one",
    () =>
      Effect.gen(function* () {
        const trace: AgentTraceEvent[] = [];
        const toolSession = yield* makeAgentToolSession({
          denied: ALL_AGENT_TOOLS_ALLOWED,
          document,
          catalog: { actions: [], entities: [], events: [], integrations: [] },
          integrations: [],
          validateDraft: () => ({
            draftValid: true,
            structuralIssues: [],
            publishBlockers: [],
            warnings: [],
          }),
        });
        let modelCalls = 0;
        const modelLayer = Layer.effect(
          LanguageModel.LanguageModel,
          LanguageModel.make({
            generateText: () => Effect.succeed([]),
            streamText: () =>
              Stream.fromIterable(
                modelCalls++ === 0
                  ? [
                      part("tool-call", {
                        id: "refused",
                        name: "update_node",
                        params: { nodeId: "missing", label: "Nowhere" },
                        providerExecuted: false,
                      }),
                      part("tool-call", {
                        id: "accepted",
                        name: "update_node",
                        params: { nodeId: "entry", label: "Renamed" },
                        providerExecuted: false,
                      }),
                      part("finish", {
                        reason: "tool-calls",
                        usage: new Response.Usage({
                          inputTokens: { total: 10 },
                          outputTokens: { total: 5 },
                        }),
                      }),
                    ]
                  : [
                      part("finish", {
                        reason: "stop",
                        usage: new Response.Usage({
                          inputTokens: { total: 10 },
                          outputTokens: { total: 2 },
                        }),
                      }),
                    ]
              ),
          })
        );

        const responseParts = yield* Stream.runCollect(
          withGraphParts(
            agenticSteps({
              session: yield* Chat.fromPrompt([]),
              toolkit: toolSession.toolkit,
              observeTrace: (event) => trace.push(event),
            }).pipe(Stream.provide(modelLayer)),
            toolSession,
            (event) => trace.push(event)
          )
        );
        const renamed = yield* toolSession.draft.current;

        expect(renamed.nodes[0]?.data.label).toBe("Renamed");
        expect(
          trace.flatMap((event) =>
            event.type === "tool-result"
              ? [{ id: event.id, graphRevision: event.graphRevision }]
              : []
          )
        ).toEqual([
          { id: "refused", graphRevision: undefined },
          { id: "accepted", graphRevision: 1 },
        ]);
        expect(
          trace.filter((event) => event.type === "graph-revision")
        ).toEqual([
          {
            type: "graph-revision",
            step: 1,
            toolCallId: "accepted",
            revision: 1,
            document: renamed,
          },
        ]);
        expect(
          responseParts.filter((response) => response.type === "graph")
        ).toEqual([
          {
            type: "graph",
            graph: createSerializedWorkflowGraph({
              nodes: [...renamed.nodes],
              edges: [...renamed.edges],
            }),
          },
        ]);
      })
  );
});

describe("makeBuiltInAgentRunner", () => {
  it.effect(
    "offers run_script under the script prompt and draws the draft after a script edits it",
    () =>
      Effect.gen(function* () {
        const session = yield* makeAgentToolSession({
          denied: ALL_AGENT_TOOLS_ALLOWED,
          document: heroGraph(),
          catalog: outlineTestCatalog,
          integrations: [],
          validateDraft: () => ({
            draftValid: true,
            structuralIssues: [],
            publishBlockers: [],
            warnings: [],
          }),
        });
        const offered: { system: string; tools: string[] }[] = [];
        let modelCalls = 0;
        const usage = new Response.Usage({
          inputTokens: { total: 10 },
          outputTokens: { total: 5 },
        });
        const runner = makeBuiltInAgentRunner({
          enabled: true,
          provider: "test",
          model: "scripted",
          maxConcurrentTurns: 1,
          executor: nodeScriptExecutor,
          modelLayer: () =>
            Layer.effect(
              LanguageModel.LanguageModel,
              LanguageModel.make({
                generateText: () => Effect.succeed([]),
                streamText: (options) => {
                  const system = options.prompt.content[0];
                  offered.push({
                    system:
                      system?.role === "system" ? system.content : "no system",
                    tools: options.tools.map((tool) => tool.name),
                  });
                  return Stream.fromIterable(
                    modelCalls++ === 0
                      ? [
                          part("tool-call", {
                            id: "edit",
                            name: "run_script",
                            params: { source: "await remove(1);" },
                            providerExecuted: false,
                          }),
                          part("finish", { reason: "tool-calls", usage }),
                        ]
                      : [part("finish", { reason: "stop", usage })]
                  );
                },
              })
            ),
        });

        const parts = yield* Stream.runCollect(
          runAgentRunner(runner, {
            workflowId: "workflow-1",
            selectedNodes: [],
            messages: [{ role: "user", content: "Remove the first step" }],
            session,
            observeTrace: () => undefined,
          })
        );
        const edited = yield* session.draft.current;

        expect(offered[0]?.system).toBe(buildScriptSystemPrompt());
        expect(offered[0]?.tools.toSorted()).toEqual(
          [
            "run_script",
            "list_runs",
            "read_run",
            "start_test_run",
            "list_field_options",
          ].toSorted()
        );
        expect(edited.nodes.length).toBe(heroGraph().nodes.length - 1);
        expect(Array.from(parts).filter((p) => p.type === "graph")).toEqual([
          {
            type: "graph",
            graph: createSerializedWorkflowGraph({
              nodes: [...edited.nodes],
              edges: [...edited.edges],
            }),
          },
        ]);
      })
  );
});

describe("hostAgentRunner", () => {
  it.effect(
    "draws the draft after a host's successful write and drops its own graph parts",
    () =>
      Effect.gen(function* () {
        const session = yield* makeAgentToolSession({
          denied: ALL_AGENT_TOOLS_ALLOWED,
          document,
          catalog: { actions: [], entities: [], events: [], integrations: [] },
          integrations: [],
          validateDraft: () => ({
            draftValid: true,
            structuralIssues: [],
            publishBlockers: [],
            warnings: [],
          }),
        });
        const trace: AgentTraceEvent[] = [];
        let received: WfGraphAgentTurn | undefined;
        const runner = hostAgentRunner({
          provider: "host",
          model: "host-model",
          run: (turn) => {
            received = turn;
            return Stream.fromIterable<AgentStreamPart>([
              {
                type: "graph",
                graph: createSerializedWorkflowGraph({ nodes: [], edges: [] }),
              },
              { type: "tool-call", id: "c1", name: "add_node", input: {} },
              {
                type: "tool-result",
                id: "c1",
                name: "add_node",
                summary: "Added a step.",
                failed: false,
              },
              {
                type: "tool-result",
                id: "c2",
                name: "read_workflow",
                failed: false,
              },
            ]);
          },
        });

        const parts = yield* Stream.runCollect(
          runAgentRunner(runner, {
            workflowId: "workflow-1",
            selectedNodes: [],
            messages: [{ role: "user", content: "Add a step" }],
            session,
            observeTrace: (event) => trace.push(event),
          })
        );

        expect(Array.from(parts).map((streamed) => streamed.type)).toEqual([
          "tool-call",
          "tool-result",
          "graph",
          "tool-result",
        ]);
        expect(received?.workflowId).toBe("workflow-1");
        expect(received?.toolkit).toBe(session.toolkit);
        expect(received?.prompt.content.at(-1)).toMatchObject({
          role: "user",
        });
        expect(trace.map((event) => event.type)).toEqual([
          "tool-call",
          "tool-result",
          "graph-revision",
          "tool-result",
        ]);
      })
  );
});

describe("streamAgentTurn", () => {
  it.effect("runs the built-in loop on a model the host supplies", () =>
    Effect.gen(function* () {
      const session = yield* makeAgentToolSession({
        denied: ALL_AGENT_TOOLS_ALLOWED,
        document,
        catalog: { actions: [], entities: [], events: [], integrations: [] },
        integrations: [],
        validateDraft: () => ({
          draftValid: true,
          structuralIssues: [],
          publishBlockers: [],
          warnings: [],
        }),
      });
      const model = Layer.effect(
        LanguageModel.LanguageModel,
        LanguageModel.make({
          generateText: () => Effect.succeed([]),
          streamText: () =>
            Stream.fromIterable([
              part("text-delta", { id: "t1", delta: "Done" }),
              part("finish", {
                reason: "stop",
                usage: new Response.Usage({
                  inputTokens: { total: 3 },
                  outputTokens: { total: 1 },
                }),
              }),
            ]),
        })
      );

      const parts = yield* Stream.runCollect(
        streamAgentTurn(
          {
            workflowId: "workflow-1",
            selectedNodes: [],
            messages: [{ role: "user", content: "Hello" }],
            prompt: agentPrompt({
              messages: [{ role: "user", content: "Hello" }],
              selectedNodes: [],
            }),
            toolkit: session.toolkit,
            signal: yield* Effect.abortSignal,
          },
          model
        )
      );

      expect(Array.from(parts)).toEqual([
        { type: "text-delta", id: "t1", delta: "Done" },
      ]);
    })
  );
});

describe("agentPrompt", () => {
  it("names the attached steps under the newest message alone", () => {
    const prompt = agentPrompt({
      messages: [
        { role: "user", content: "Add a Slack step" },
        { role: "assistant", content: "Added it." },
        { role: "user", content: "Rename this step" },
      ],
      selectedNodes: [
        { id: "n3", label: 'Notify "ops"', stepNumber: 7 },
        { id: "lifecycle", label: "Appointment created" },
      ],
    });

    const texts = prompt.content.map((message) =>
      message.role === "system"
        ? message.content
        : message.content.flatMap((content) =>
            content.type === "text" ? [content.text] : []
          )
    );
    expect(texts[1]).toEqual(["Add a Slack step"]);
    expect(texts[3]).toEqual([
      'Rename this step\n\n[The person attached these steps to this message: step 7 "Notify \\"ops\\"" (id n3), "Appointment created" (id lifecycle). "This", "this step" or "these" refers to them.]',
    ]);
  });
});

describe("withTurnRecord", () => {
  it("writes a past turn's tool calls, nodes and refusals under its text", () => {
    expect(
      withTurnRecord("Added the step.", {
        tools: [
          { name: "add_node", failed: false, summary: "Added Notify." },
          {
            name: "update_node",
            failed: true,
            summary: "The field channel is unknown.",
          },
          { name: "read_workflow", failed: false },
        ],
        nodes: {
          added: [{ id: "n3", label: "Notify" }],
          changed: [],
          removed: [],
        },
      })
    ).toBe(
      [
        "Added the step.",
        "",
        "[The editor's record of this turn:",
        "- add_node: Added Notify.",
        "- update_node was refused: The field channel is unknown.",
        "- read_workflow",
        'Nodes added: "Notify" (id n3). Changed: none. Removed: none.]',
      ].join("\n")
    );
  });

  it("records a stopped turn that wrote nothing as an assistant message", () => {
    expect(withTurnRecord("", { stopped: true })).toBe(
      "[The editor's record of this turn:\nThe person stopped this turn before it finished.]"
    );
  });

  it("leaves a turn with no record as it was", () => {
    expect(withTurnRecord("Done.", undefined)).toBe("Done.");
    expect(withTurnRecord("Done.", {})).toBe("Done.");
  });
});
