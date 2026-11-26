import { Effect, Layer, Stream } from "effect";
import { LanguageModel, Response } from "effect/ai";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { EnabledAgentSettings } from "@wfgraph/core/backend/agent/config";
import {
  createWorkflowAgentHarness,
  evalAgentRunner,
  readEvalToolset,
} from "#src/agent/harness";
import {
  EditSafetyJudge,
  EvidenceUseJudge,
  RecoveryJudge,
  ValidationJudge,
} from "#src/agent/judges/index";
import { scenario } from "#src/agent/scenario-fixtures";
import { nodeScriptExecutor } from "@wfgraph/core/backend/agent/quickjs-executor-node";
import { selectSuccessfulGraphRevisions } from "#src/agent/trajectory";
import type { AgentEvalInput } from "#src/agent/types";

const part = Response.makePart;

const BUILD_SCRIPT = `
await setStart({ events: ["applicant.created"] });
await add("slack/send-message", {
  label: "Notify recruiting",
  after: start,
  config: {
    channel: "#hiring",
    text: \`New applicant \${start.ref("email")}\`,
    integrationId: "slack-primary",
  },
});`;

/**
 * Settings whose model makes each tool call in turn, one per model step, then
 * replies. No provider and no network: the parts are the ones a provider
 * would stream.
 */
function modelCalling(
  calls: ReadonlyArray<{ name: string; params: Record<string, unknown> }>
): EnabledAgentSettings {
  let modelCalls = 0;
  const usage = new Response.Usage({
    inputTokens: { total: 10 },
    outputTokens: { total: 5 },
  });
  return {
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
          streamText: () => {
            const call = calls[modelCalls];
            modelCalls += 1;
            return call !== undefined
              ? Stream.fromIterable([
                  part("tool-call", {
                    id: `call-${modelCalls}`,
                    name: call.name,
                    params: call.params,
                    providerExecuted: false,
                  }),
                  part("finish", { reason: "tool-calls", usage }),
                ])
              : Stream.fromIterable([
                  part("text-delta", {
                    id: "text-1",
                    delta:
                      'Built step 1 "Notify recruiting". It is ready to publish.',
                  }),
                  part("finish", { reason: "stop", usage }),
                ]);
          },
        })
      ),
  };
}

/** Settings whose model calls run_script once with each source in turn. */
function scriptedSettings(...sources: string[]): EnabledAgentSettings {
  return modelCalling(
    sources.map((source) => ({ name: "run_script", params: { source } }))
  );
}

const input: AgentEvalInput = scenario({
  messages: [
    { role: "user", content: "Post each new applicant's email to #hiring." },
  ],
  document: { nodes: [], edges: [] },
  integrations: [{ id: "slack-primary", type: "slack" }],
  expected: {},
  expectedCompletion: { outcome: "ready" },
  intentCriteria: [],
});

describe("the script toolset in the eval harness", () => {
  it("runs a turn through run_script and records which toolset it measured", async () => {
    // A script that only reads stores no revision; the one that builds stores one.
    const settings = scriptedSettings(
      'return (await actions("slack")).map((action) => action.id);',
      BUILD_SCRIPT
    );
    const harness = createWorkflowAgentHarness(
      () => evalAgentRunner(settings, "script"),
      "script"
    );

    const result = await harness.run(input, {
      signal: undefined,
      setArtifact: () => undefined,
    });

    expect(harness.name).toBe("workflow-build-agent (script toolset)");
    expect(result.errors).toEqual([]);
    expect(result.output.toolset).toBe("script");
    expect(result.usage).toMatchObject({
      toolCalls: 2,
      metadata: { toolset: "script", modelCalls: 3, graphRevisions: 1 },
    });
    expect(result.output.trajectory.graphRevisionSequence).toEqual({
      status: "valid",
      issues: [],
    });
    expect(
      result.output.finalDocument.nodes.map((node) => node.data.label)
    ).toEqual(["Lifecycle", "Notify recruiting"]);
    expect(
      selectSuccessfulGraphRevisions(result.output.trajectory)
    ).toHaveLength(1);

    const run = { input, output: result.output };
    expect(ValidationJudge.assess(run)).toMatchObject({ score: 1 });
    expect(EvidenceUseJudge.assess(run)).toMatchObject({ notApplicable: true });
    expect(RecoveryJudge.assess(run)).toMatchObject({ score: 1 });
  });

  it("fails recovery when a refused script is sent again unchanged", async () => {
    const refused = 'await add("no/such-action", { label: "Nothing" });';
    const settings = scriptedSettings(refused, refused);
    const harness = createWorkflowAgentHarness(
      () => evalAgentRunner(settings, "script"),
      "script"
    );

    const result = await harness.run(input, {
      signal: undefined,
      setArtifact: () => undefined,
    });

    expect(RecoveryJudge.assess({ input, output: result.output })).toEqual({
      score: 0,
      rationale:
        "Recovery failed: the turn repeated an identical refused tool call.",
    });
  });

  it("fails the validation judge when the last change answered a stale validation", async () => {
    const settings = scriptedSettings(BUILD_SCRIPT);
    const harness = createWorkflowAgentHarness(
      () => evalAgentRunner(settings, "script"),
      "script"
    );
    const result = await harness.run(input, {
      signal: undefined,
      setArtifact: () => undefined,
    });
    const output = {
      ...result.output,
      completionFacts: {
        ...result.output.completionFacts,
        warnings: [{ kind: "invented", message: "Not what the tool said." }],
      },
    };

    expect(ValidationJudge.assess({ input, output })).toEqual({
      score: 0,
      rationale:
        "run_script validation warnings do not match completion facts.",
    });
  });
});

describe("the toolsets evalAgentRunner builds", () => {
  it("fails edit safety when a real run_script keeps an edit the scenario forbade", async () => {
    const forbidding: AgentEvalInput = {
      ...input,
      expected: { editSafety: { forbiddenMutations: "all" } },
    };
    const harness = createWorkflowAgentHarness(
      () => evalAgentRunner(scriptedSettings(BUILD_SCRIPT), "script"),
      "script"
    );
    const result = await harness.run(forbidding, {
      signal: undefined,
      setArtifact: () => undefined,
    });

    expect(
      EditSafetyJudge.assess({ input: forbidding, output: result.output })
    ).toMatchObject({
      score: 0,
      rationale: expect.stringContaining("change nothing"),
    });
  });

  it("offers the authoring tools when the run names them", async () => {
    const harness = createWorkflowAgentHarness(
      () =>
        evalAgentRunner(
          modelCalling([{ name: "read_workflow", params: {} }]),
          "tools"
        ),
      "tools"
    );
    const result = await harness.run(input, {
      signal: undefined,
      setArtifact: () => undefined,
    });

    expect(harness.name).toBe("workflow-build-agent (tools toolset)");
    expect(result.output.toolset).toBe("tools");
    expect(
      result.output.trajectory.calls.map((call) => ({
        name: call.name,
        failed: call.result?.failed,
      }))
    ).toEqual([{ name: "read_workflow", failed: false }]);
  });
});

describe("readEvalToolset", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("measures the script toolset the built-in agent runs when no toolset is named", () => {
    vi.stubEnv("WFGRAPH_EVAL_TOOLSET", "");

    expect(readEvalToolset()).toBe("script");
  });

  it("measures the authoring tools when they are named", () => {
    vi.stubEnv("WFGRAPH_EVAL_TOOLSET", "tools");

    expect(readEvalToolset()).toBe("tools");
  });

  it("refuses a toolset it does not know", () => {
    vi.stubEnv("WFGRAPH_EVAL_TOOLSET", "scripts");

    expect(() => readEvalToolset()).toThrow("Use one of tools, script");
  });
});
