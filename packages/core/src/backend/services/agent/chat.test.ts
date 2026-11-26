import {
  Cause,
  Deferred,
  Effect,
  Exit,
  Fiber,
  Layer,
  References,
  Semaphore,
  Stream,
} from "effect";
import { describe, expect, it } from "@effect/vitest";
import type { AgentStreamPart } from "@wfgraph/shared/rpc/agent-stream";
import { createSerializedWorkflowGraph } from "@wfgraph/shared/graph/graph";
import { emptyExtensionCatalog } from "@wfgraph/shared/extensions/catalog";
import {
  heroGraph,
  outlineTestCatalog,
} from "@wfgraph/shared/graph/workflow-outline-test-support";
import { WfGraphOperations } from "@wfgraph/shared/authorization/operations";
import {
  makeAgentConfigLayer,
  readAgentSettings,
} from "#src/backend/agent/config";
import { wfOpenAi } from "#src/openai";
import { nodeScriptExecutor } from "#src/backend/agent/quickjs-executor-node";
import {
  makeAgentRunnerLayer,
  type AgentRunner,
  type WfGraphAgentSelectedNode,
} from "#src/backend/agent/runner";
import { makeAgentTraceAccumulator } from "#src/backend/agent/trace";
import {
  makeRecordingLogger,
  stubExtensions,
  stubIntegrationRepo,
} from "#src/backend/lib/effect/test-layers";
import {
  agentTurnLogLevel,
  agentTurnStatus,
  limitAgentStream,
  observeAgentStream,
  observeAgentTurn,
  postAgentChat,
  selectedNodesOf,
} from "#src/backend/services/agent/chat";

const reply: AgentStreamPart = {
  type: "text-delta",
  id: "text-1",
  delta: "Ready",
};

describe("observeAgentStream", () => {
  it.effect("records a running failure before returning it to the client", () =>
    Effect.gen(function* () {
      const failures: unknown[] = [];
      const parts = yield* Stream.runCollect(
        observeAgentStream(Stream.fail(new Error("provider failed")), (cause) =>
          Effect.sync(() => failures.push(cause))
        )
      );

      expect(failures).toHaveLength(1);
      expect(parts).toEqual([{ type: "error", message: "provider failed" }]);
    })
  );

  it.effect("lets request cancellation end the stream quietly", () =>
    Effect.gen(function* () {
      const failures: unknown[] = [];
      const parts = yield* Stream.runCollect(
        observeAgentStream(Stream.failCause(Cause.interrupt()), (cause) =>
          Effect.sync(() => failures.push(cause))
        )
      );

      expect(failures).toEqual([]);
      expect(parts).toEqual([]);
    })
  );
});

describe("postAgentChat", () => {
  it.effect("uses the configured runner and preserves its browser stream", () =>
    Effect.gen(function* () {
      let receivedMessage = "";
      const runner: AgentRunner = {
        metadata: { provider: "test", model: "custom-runner" },
        run: (input) => {
          receivedMessage = input.messages[0]?.content ?? "";
          input.observeTrace({ type: "model-step-start", step: 1 });
          input.observeTrace({
            type: "model-step-finish",
            step: 1,
            reason: "stop",
            usage: { inputTokens: {}, outputTokens: {} },
          });
          return Effect.succeed(Stream.succeed(reply));
        },
      };
      const recording = makeRecordingLogger();

      const parts = yield* postAgentChat({
        workflowId: "workflow-1",
        selectedNodeIds: [],
        auth: { allows: async () => true },
        messages: [{ role: "user", content: "Build it" }],
        graph: createSerializedWorkflowGraph({ nodes: [], edges: [] }),
      }).pipe(
        Effect.provide(
          Layer.mergeAll(
            makeAgentConfigLayer(
              readAgentSettings(
                wfOpenAi({
                  apiKey: "test-key",
                  model: "unused-built-in-model",
                  reasoningEffort: "high",
                })
              )
            ),
            makeAgentRunnerLayer(runner),
            stubExtensions(),
            stubIntegrationRepo({ listIdentities: Effect.succeed([]) }),
            recording.layer
          )
        ),
        Effect.flatMap(Stream.runCollect)
      );

      expect(parts).toEqual([
        reply,
        {
          type: "usage",
          modelCalls: 1,
          toolCalls: 0,
          inputTokens: 0,
          cachedInputTokens: 0,
          outputTokens: 0,
          reasoningTokens: 0,
        },
      ]);
      expect(receivedMessage).toBe("Build it");
      expect(recording.infoLines[0]?.properties).toMatchObject({
        model: { id: "custom-runner" },
      });
    })
  );
});

describe("postAgentChat tool grants", () => {
  it.effect(
    "refuses list_integrations to a caller without integration.getAll",
    () =>
      Effect.gen(function* () {
        const answers: { name: string; isFailure: boolean; result: unknown }[] =
          [];
        const runner: AgentRunner = {
          metadata: { provider: "test", model: "custom-runner" },
          run: (input) =>
            Effect.gen(function* () {
              for (const name of [
                "list_integrations",
                "list_actions",
              ] as const) {
                const results = yield* input.session.toolkit
                  .handle(name, {})
                  .pipe(Effect.flatMap(Stream.runCollect));
                const last = Array.from(results).at(-1);
                answers.push({
                  name,
                  isFailure: last?.isFailure ?? false,
                  result: last?.encodedResult,
                });
              }
              return Stream.succeed(reply);
            }).pipe(Effect.orDie),
        };

        yield* postAgentChat({
          workflowId: "workflow-1",
          selectedNodeIds: [],
          auth: {
            allows: async (operation) =>
              operation.id !== WfGraphOperations.integrationGetAll.id,
          },
          messages: [{ role: "user", content: "Which connections exist?" }],
          graph: createSerializedWorkflowGraph({ nodes: [], edges: [] }),
        }).pipe(
          Effect.provide(
            Layer.mergeAll(
              makeAgentConfigLayer(
                readAgentSettings(
                  wfOpenAi({
                    apiKey: "test-key",
                    model: "unused-built-in-model",
                    reasoningEffort: "high",
                  })
                )
              ),
              makeAgentRunnerLayer(runner),
              stubExtensions(),
              stubIntegrationRepo({
                listIdentities: Effect.succeed([
                  { id: "conn-secret", type: "slack" },
                ]),
              }),
              makeRecordingLogger().layer
            )
          ),
          Effect.flatMap(Stream.runCollect)
        );

        expect(answers[0]).toMatchObject({
          name: "list_integrations",
          isFailure: true,
          result: { reason: expect.stringContaining("permission") },
        });
        expect(JSON.stringify(answers[0])).not.toContain("conn-secret");
        expect(answers[1]).toMatchObject({
          name: "list_actions",
          isFailure: false,
        });
      })
  );
});

const LIST_RUNS = Symbol("list_runs");

type ToolAnswer = {
  readonly name: string;
  readonly isFailure: boolean;
  readonly result: unknown;
};

/** The last result a tool call streamed, as the model reads it. */
function lastAnswer(
  results: Iterable<{
    readonly isFailure: boolean;
    readonly encodedResult: unknown;
  }>
): Omit<ToolAnswer, "name"> {
  const last = Array.from(results).at(-1);
  return { isFailure: last?.isFailure ?? false, result: last?.encodedResult };
}

/**
 * Runs one turn for a caller with `allows` over the outline test workflow,
 * whose runner calls the script toolkit's tools in order and answers what
 * each returned and the draft's revision afterwards.
 */
function scriptTurn(input: {
  readonly allows: (operation: { readonly id: string }) => Promise<boolean>;
  /** Each a script's source, or `list_runs` for that tool. */
  readonly calls: readonly (string | typeof LIST_RUNS)[];
  readonly integrations?: readonly { id: string; type: string }[];
}) {
  return Effect.gen(function* () {
    const answers: ToolAnswer[] = [];
    let revision = -1;
    const runner: AgentRunner = {
      metadata: { provider: "test", model: "custom-runner" },
      run: (turn) =>
        Effect.gen(function* () {
          const toolkit = yield* turn.session.scriptToolkit(nodeScriptExecutor);
          for (const call of input.calls) {
            const answer =
              call === LIST_RUNS
                ? lastAnswer(
                    yield* toolkit
                      .handle("list_runs", {})
                      .pipe(Effect.flatMap(Stream.runCollect))
                  )
                : lastAnswer(
                    yield* toolkit
                      .handle("run_script", { source: call })
                      .pipe(Effect.flatMap(Stream.runCollect))
                  );
            answers.push({
              name: call === LIST_RUNS ? "list_runs" : "run_script",
              ...answer,
            });
          }
          revision = (yield* turn.session.draft.latest).revision;
          return Stream.succeed(reply);
        }).pipe(Effect.orDie),
    };
    const { nodes, edges } = heroGraph();

    yield* postAgentChat({
      workflowId: "workflow-1",
      selectedNodeIds: [],
      auth: { allows: input.allows },
      messages: [{ role: "user", content: "Change it" }],
      graph: createSerializedWorkflowGraph({ nodes, edges }),
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          makeAgentConfigLayer(
            readAgentSettings(
              wfOpenAi({
                apiKey: "test-key",
                model: "unused-built-in-model",
              })
            )
          ),
          makeAgentRunnerLayer(runner),
          stubExtensions({ catalog: outlineTestCatalog }),
          stubIntegrationRepo({
            listIdentities: Effect.succeed([...(input.integrations ?? [])]),
          }),
          makeRecordingLogger().layer
        )
      ),
      Effect.flatMap(Stream.runCollect)
    );
    return { answers, revision };
  });
}

const removeFirstStep = "await remove(1);";
const countSteps = "return (await workflow()).steps.length;";

describe("postAgentChat script grants", () => {
  it.effect(
    "changes the draft through run_script for a caller granted everything",
    () =>
      Effect.gen(function* () {
        const { answers, revision } = yield* scriptTurn({
          allows: async () => true,
          calls: [removeFirstStep],
        });

        expect(answers[0]).toMatchObject({
          isFailure: false,
          result: { changedGraph: true },
        });
        expect(revision).toBe(1);
      })
  );

  it.effect(
    "refuses a write through run_script to a caller without workflow.update, and still reads",
    () =>
      Effect.gen(function* () {
        const { answers, revision } = yield* scriptTurn({
          allows: async (operation) =>
            operation.id !== WfGraphOperations.workflowUpdate.id,
          calls: [removeFirstStep, countSteps],
        });

        expect(answers[0]).toMatchObject({ isFailure: true });
        expect(JSON.stringify(answers[0]?.result)).toContain(
          "Line 1: The person using the editor does not have permission for this function."
        );
        expect(answers[1]).toMatchObject({
          isFailure: false,
          result: { changedGraph: false, result: expect.any(Number) },
        });
        expect(revision).toBe(0);
      })
  );

  it.effect(
    "refuses integrations() to a caller without integration.getAll",
    () =>
      Effect.gen(function* () {
        const { answers } = yield* scriptTurn({
          allows: async (operation) =>
            operation.id !== WfGraphOperations.integrationGetAll.id,
          integrations: [{ id: "conn-secret", type: "slack" }],
          calls: [
            "return await integrations();",
            "return (await actions('wait')).length;",
          ],
        });

        expect(answers[0]).toMatchObject({ isFailure: true });
        expect(JSON.stringify(answers[0]?.result)).toContain("permission");
        expect(JSON.stringify(answers[0])).not.toContain("conn-secret");
        expect(answers[1]).toMatchObject({ isFailure: false });
      })
  );

  it.effect(
    "refuses the run tools beside run_script to a caller without workflow.getById",
    () =>
      Effect.gen(function* () {
        const { answers } = yield* scriptTurn({
          allows: async (operation) =>
            operation.id !== WfGraphOperations.workflowGetById.id,
          calls: [
            LIST_RUNS,
            "return (await actions('wait')).length;",
            countSteps,
          ],
        });

        expect(answers[0]).toMatchObject({
          isFailure: true,
          result: { reason: expect.stringContaining("permission") },
        });
        expect(answers[1]).toMatchObject({ isFailure: false });
        expect(answers[2]).toMatchObject({ isFailure: true });
      })
  );
});

describe("selectedNodesOf", () => {
  it("names the attached nodes the graph holds, in graph order", () => {
    const node = (id: string, label: string) => ({
      id,
      type: "action" as const,
      position: { x: 0, y: 0 },
      data: { label, type: "action" as const, config: {} },
    });

    expect(
      selectedNodesOf(
        {
          nodes: [node("a", "First"), node("b", "Second")],
          edges: [{ id: "a->b", source: "a", target: "b" }],
        },
        ["b", "missing", "a"],
        emptyExtensionCatalog
      )
    ).toEqual([
      { id: "a", label: "First", stepNumber: 1 },
      { id: "b", label: "Second", stepNumber: 2 },
    ]);
  });
});

describe("postAgentChat attached steps", () => {
  // The seeded workflow stores its nodes in an order that differs from run
  // order, so a number taken from anything but the outline over the host's
  // catalog would name the wrong step.
  it.effect("hands the runner each attached step with its outline number", () =>
    Effect.gen(function* () {
      let received: readonly WfGraphAgentSelectedNode[] = [];
      const runner: AgentRunner = {
        metadata: { provider: "test", model: "custom-runner" },
        run: (input) => {
          received = input.selectedNodes;
          return Effect.succeed(Stream.succeed(reply));
        },
      };
      const { nodes, edges } = heroGraph();

      yield* postAgentChat({
        workflowId: "workflow-1",
        selectedNodeIds: ["Wait for deposit or reschedule", "lifecycle"],
        auth: { allows: async () => true },
        messages: [{ role: "user", content: "What does this wait for?" }],
        graph: createSerializedWorkflowGraph({ nodes, edges }),
      }).pipe(
        Effect.provide(
          Layer.mergeAll(
            makeAgentConfigLayer(
              readAgentSettings(
                wfOpenAi({
                  apiKey: "test-key",
                  model: "unused-built-in-model",
                  reasoningEffort: "high",
                })
              )
            ),
            makeAgentRunnerLayer(runner),
            stubExtensions({ catalog: outlineTestCatalog }),
            stubIntegrationRepo({ listIdentities: Effect.succeed([]) }),
            makeRecordingLogger().layer
          )
        ),
        Effect.flatMap(Stream.runCollect)
      );

      expect(received).toEqual([
        { id: "lifecycle", label: "Appointment booked" },
        {
          id: "Wait for deposit or reschedule",
          label: "Wait for deposit or reschedule",
          stepNumber: 7,
        },
      ]);
    })
  );
});

describe("agentTurnStatus", () => {
  it("classifies normal, incomplete, failed, and cancelled exits", () => {
    expect(agentTurnStatus(Exit.succeed(undefined), "stop")).toBe("completed");
    expect(agentTurnStatus(Exit.fail("limit"), "length")).toBe("incomplete");
    expect(agentTurnStatus(Exit.fail("provider"), undefined)).toBe("failed");
    expect(agentTurnStatus(Exit.failCause(Cause.interrupt()), undefined)).toBe(
      "cancelled"
    );
  });

  it("uses warning severity for unsuccessful provider finishes", () => {
    expect(agentTurnLogLevel("completed")).toBe("info");
    expect(agentTurnLogLevel("cancelled")).toBe("info");
    expect(agentTurnLogLevel("incomplete")).toBe("warn");
    expect(agentTurnLogLevel("failed")).toBe("warn");
  });
});

describe("observeAgentTurn", () => {
  it.effect(
    "writes one payload-free aggregate record for a completed turn",
    () =>
      Effect.gen(function* () {
        const trace = makeAgentTraceAccumulator();
        trace.observe({ type: "model-step-start", step: 1 });
        trace.observe({
          type: "tool-call",
          step: 1,
          id: "call-1",
          name: "read_workflow",
          input: { secretInput: "must-not-be-logged" },
        });
        trace.observe({
          type: "tool-result",
          step: 1,
          id: "call-1",
          name: "read_workflow",
          result: { secretResult: "must-not-be-logged" },
          failed: false,
        });
        trace.observe({
          type: "graph-revision",
          step: 1,
          toolCallId: "call-2",
          revision: 1,
          document: {
            nodes: [
              {
                id: "secret-node",
                type: "action",
                position: { x: 0, y: 0 },
                data: { label: "Secret node", type: "action", config: {} },
              },
            ],
            edges: [],
          },
        });
        trace.observe({
          type: "model-step-finish",
          step: 1,
          reason: "stop",
          usage: {
            inputTokens: { total: 100, cacheRead: 60 },
            outputTokens: { total: 20, reasoning: 5 },
          },
        });
        const recording = makeRecordingLogger();

        const parts = yield* Stream.runCollect(
          observeAgentTurn({
            parts: Stream.succeed(reply),
            trace,
            logger: recording.logger,
            workflowId: "workflow-1",
            messageCount: 2,
            model: "model-1",
            startedAt: 100,
            now: () => 150,
          })
        );

        expect(parts).toEqual([reply]);
        expect(recording.infoLines).toEqual([
          {
            message: "Agent turn finished",
            properties: {
              run: {
                workflowId: "workflow-1",
                status: "completed",
                messages: 2,
                ms: 50,
              },
              model: {
                id: "model-1",
                calls: 1,
                finishReason: "stop",
                finishReasons: ["stop"],
              },
              tools: { calls: 1, refusals: 0, graphRevisions: 1 },
              usage: {
                inputTokens: 100,
                cachedInputTokens: 60,
                outputTokens: 20,
                reasoningTokens: 5,
                totalTokens: 120,
              },
            },
          },
        ]);
        expect(recording.warnLines).toEqual([]);
        expect(JSON.stringify(recording.infoLines)).not.toContain("secret");
      })
  );

  it.effect("logs provider and thrown failures once at warning severity", () =>
    Effect.gen(function* () {
      const cases = [
        { reason: "error" as const, status: "incomplete" },
        { reason: undefined, status: "failed" },
      ];

      for (const testCase of cases) {
        const trace = makeAgentTraceAccumulator();
        if (testCase.reason) {
          trace.observe({
            type: "model-step-finish",
            step: 1,
            reason: testCase.reason,
            usage: { inputTokens: {}, outputTokens: {} },
          });
        }
        const recording = makeRecordingLogger();

        const parts = yield* Stream.runCollect(
          observeAgentTurn({
            parts: Stream.fail(new Error("provider failed")),
            trace,
            logger: recording.logger,
            workflowId: "workflow-1",
            messageCount: 1,
            model: "model-1",
            startedAt: 100,
            now: () => 150,
          })
        );

        expect(parts).toEqual([{ type: "error", message: "provider failed" }]);
        expect(recording.infoLines).toEqual([]);
        expect(recording.warnLines).toHaveLength(1);
        expect(recording.warnLines[0]?.properties).toMatchObject({
          run: { status: testCase.status },
          error: { message: "provider failed" },
        });
      }
    })
  );

  it.effect("logs an interrupted turn once and sends no browser error", () =>
    Effect.gen(function* () {
      const recording = makeRecordingLogger();

      const parts = yield* Stream.runCollect(
        observeAgentTurn({
          parts: Stream.failCause(Cause.interrupt()),
          trace: makeAgentTraceAccumulator(),
          logger: recording.logger,
          workflowId: "workflow-1",
          messageCount: 1,
          model: "model-1",
          startedAt: 100,
          now: () => 150,
        })
      );

      expect(parts).toEqual([]);
      expect(recording.infoLines).toHaveLength(1);
      expect(recording.infoLines[0]?.properties).toMatchObject({
        run: { status: "cancelled" },
      });
      expect(recording.warnLines).toEqual([]);
    })
  );
});

describe("limitAgentStream", () => {
  it.effect("refuses a turn when every agent permit is occupied", () =>
    Effect.gen(function* () {
      const capacity = yield* Semaphore.make(1);
      yield* capacity.take(1);

      const parts = yield* Stream.runCollect(
        limitAgentStream(Stream.succeed(reply), capacity)
      );

      expect(parts).toEqual([
        {
          type: "error",
          message:
            "The build agent is busy with other turns. Wait for one to finish and try again.",
        },
      ]);
      yield* capacity.release(1);
    })
  );

  it.effect("returns its permit when the stream finishes", () =>
    Effect.gen(function* () {
      const capacity = yield* Semaphore.make(1);
      const parts = yield* Stream.runCollect(
        limitAgentStream(Stream.succeed(reply), capacity)
      );

      expect(parts).toEqual([reply]);
      expect(yield* capacity.takeIfAvailable(1)).toBe(true);
      yield* capacity.release(1);
    })
  );

  it.effect("returns its permit when the stream is interrupted", () =>
    Effect.gen(function* () {
      const capacity = yield* Semaphore.make(1);

      yield* Stream.runDrain(
        limitAgentStream(Stream.failCause(Cause.interrupt()), capacity)
      ).pipe(Effect.exit);

      expect(yield* capacity.takeIfAvailable(1)).toBe(true);
      yield* capacity.release(1);
    })
  );

  it.effect(
    "returns its permit when the consumer is interrupted during acquisition",
    () =>
      Effect.gen(function* () {
        const capacity = yield* Semaphore.make(1);
        const acquired = yield* Deferred.make<void>();
        const continueAcquisition = yield* Deferred.make<void>();
        const takeIfAvailable = capacity.takeIfAvailable.bind(capacity);
        capacity.takeIfAvailable = (permits) =>
          Effect.gen(function* () {
            const result = yield* takeIfAvailable(permits);
            yield* Deferred.succeed(acquired, undefined);
            yield* Deferred.await(continueAcquisition);
            return result;
          });
        const fiber = yield* Effect.forkChild(
          Stream.runDrain(limitAgentStream(Stream.never, capacity))
        );

        yield* Deferred.await(acquired);
        const interruption = yield* Effect.forkChild(Fiber.interrupt(fiber));
        yield* Deferred.succeed(continueAcquisition, undefined);
        yield* Fiber.join(interruption);

        expect(yield* capacity.takeIfAvailable(1)).toBe(true);
        yield* capacity.release(1);
      }).pipe(Effect.provideService(References.MaxOpsBeforeYield, 3))
  );
});
