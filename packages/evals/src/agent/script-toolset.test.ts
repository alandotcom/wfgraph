import { Effect, Layer, Stream } from "effect";
import { LanguageModel, Response } from "effect/ai";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  makeToolsetAgentRunner,
  scriptToolset,
} from "@wfgraph/core/backend/agent/chat";
import type { EnabledAgentSettings } from "@wfgraph/core/backend/agent/config";
import {
  createWorkflowAgentHarness,
  readEvalToolset,
} from "#src/agent/harness";
import {
  EvidenceUseJudge,
  RecoveryJudge,
  ValidationJudge,
} from "#src/agent/judges/index";
import { scenario } from "#src/agent/scenario-fixtures";
import { nodeScriptSandbox } from "@wfgraph/core/backend/agent/quickjs-sandbox-node";
import { selectSuccessfulGraphRevisions } from "#src/agent/trajectory";
import type { AgentEvalInput } from "#src/agent/types";

const part = Response.makePart;

const BUILD_SCRIPT = `
setStart({ events: ["applicant.created"] });
add("slack/send-message", {
  label: "Notify recruiting",
  after: start,
  config: {
    channel: "#hiring",
    text: \`New applicant \${start.ref("email")}\`,
    integrationId: "slack-primary",
  },
});`;

/**
 * Settings whose model calls run_script once with each source in turn, then
 * replies. No provider and no network: the parts are the ones a provider
 * would stream.
 */
function scriptedSettings(...sources: string[]): EnabledAgentSettings {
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
    sandbox: nodeScriptSandbox,
    modelLayer: () =>
      Layer.effect(
        LanguageModel.LanguageModel,
        LanguageModel.make({
          generateText: () => Effect.succeed([]),
          streamText: () => {
            const source = sources[modelCalls];
            modelCalls += 1;
            return source !== undefined
              ? Stream.fromIterable([
                  part("tool-call", {
                    id: `call-${modelCalls}`,
                    name: "run_script",
                    params: { source },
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
      'return actions("slack").map((action) => action.id);',
      BUILD_SCRIPT
    );
    const harness = createWorkflowAgentHarness(
      () => makeToolsetAgentRunner(settings, scriptToolset(nodeScriptSandbox)),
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
    const refused = 'add("no/such-action", { label: "Nothing" });';
    const settings = scriptedSettings(refused, refused);
    const harness = createWorkflowAgentHarness(
      () => makeToolsetAgentRunner(settings, scriptToolset(nodeScriptSandbox)),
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
      () => makeToolsetAgentRunner(settings, scriptToolset(nodeScriptSandbox)),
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

describe("readEvalToolset", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("measures today's tools when no toolset is named", () => {
    vi.stubEnv("WFGRAPH_EVAL_TOOLSET", "");

    expect(readEvalToolset()).toBe("tools");
  });

  it("measures the script toolset when it is named", () => {
    vi.stubEnv("WFGRAPH_EVAL_TOOLSET", "script");

    expect(readEvalToolset()).toBe("script");
  });

  it("refuses a toolset it does not know", () => {
    vi.stubEnv("WFGRAPH_EVAL_TOOLSET", "scripts");

    expect(() => readEvalToolset()).toThrow("Use one of tools, script");
  });
});
