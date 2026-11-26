import { describe, expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { BUILT_IN_ACTION_IDS } from "@wfgraph/shared/actions/built-in-actions";
import { actionTypeOf } from "@wfgraph/shared/graph/node-config";
import type { WorkflowNode } from "@wfgraph/shared/graph/types";
import { isJsonObject, type JsonValue } from "@wfgraph/shared/types/json";
import {
  type AgentDocument,
  makeWorkflowDraft,
  type WorkflowDraftService,
} from "#src/document";
import { fixtureCatalog } from "#src/tools/catalog-fixture";
import { makeBuilderHost } from "#src/script/builder";
import {
  ALL_BUILDER_FUNCTIONS_ALLOWED,
  BUILDER_FUNCTION_NAMES,
  type BuilderFunctionName,
  type BuilderRefusals,
  CATALOG_BUILDER_FUNCTIONS,
  READ_BUILDER_FUNCTIONS,
  WRITE_BUILDER_FUNCTIONS,
} from "#src/script/builder-functions";
import type { ScriptHostAnswer } from "#src/script/sandbox";
import { makeReferenceRegistry } from "#src/script/script-references";

const emptyDocument: AgentDocument = { nodes: [], edges: [] };

/**
 * The builder's host functions over a fresh draft, called the way the
 * sandbox calls them: by name, with JSON arguments. A reference is the
 * marker string `ref` answers, which is what a script's reference object
 * turns into on the way to the host.
 */
function builderOver(
  document: AgentDocument = emptyDocument,
  refused: BuilderRefusals = ALL_BUILDER_FUNCTIONS_ALLOWED
) {
  const draft: WorkflowDraftService = Effect.runSync(
    makeWorkflowDraft({
      document,
      catalog: fixtureCatalog,
      integrations: [{ id: "slack-1", type: "slack" }],
      validateUpdate: () => null,
      validateDraft: () => ({
        draftValid: true,
        structuralIssues: [],
        publishBlockers: [],
        warnings: [],
      }),
    })
  );
  const host = makeBuilderHost({
    scratch: draft,
    opening: document,
    registry: makeReferenceRegistry("testnonce"),
    refused,
  });
  const call = (
    name: BuilderFunctionName,
    ...values: JsonValue[]
  ): ScriptHostAnswer => host[name](values);
  const value = (
    name: BuilderFunctionName,
    ...values: JsonValue[]
  ): JsonValue => {
    const answer = call(name, ...values);
    if (!answer.ok) {
      throw new Error(answer.message);
    }
    return answer.value;
  };
  const marker = (source: JsonValue, path: string): string => {
    const answer = value("ref", source, path);
    if (!isJsonObject(answer) || typeof answer.marker !== "string") {
      throw new Error("ref answered no marker");
    }
    return answer.marker;
  };
  const nodes = () => Effect.runSync(draft.current).nodes;
  return { call, value, marker, nodes, draft, host };
}

function idOf(step: JsonValue): string {
  if (!isJsonObject(step) || typeof step.id !== "string") {
    throw new Error("Expected a step handle");
  }
  return step.id;
}

function nodeWithAction(
  nodes: readonly WorkflowNode[],
  actionId: string
): WorkflowNode | undefined {
  return nodes.find((node) => actionTypeOf(node) === actionId);
}

describe("the script builder's references", () => {
  it("stores a readable reference as the token list_references offers", () => {
    const builder = builderOver();
    builder.value("setStart", { events: ["applicant.created"] });
    const email = builder.marker({ step: "$start" }, "email");

    builder.value("add", "slack/send-message", {
      label: "Notify recruiting",
      after: { step: "$start" },
      config: {
        channel: "#hiring",
        text: `New applicant: ${email}`,
        integrationId: "slack-1",
      },
    });

    const lifecycle = builder
      .nodes()
      .find((node) => node.data.type === "lifecycle");
    const notify = nodeWithAction(builder.nodes(), "slack/send-message");
    expect(notify?.data.config?.text).toBe(
      `New applicant: {{@${lifecycle?.id}:Lifecycle.email}}`
    );
    expect(notify?.data.config?.channel).toBe("#hiring");
  });

  it("refuses a reference from a step that is not connected, saying why", () => {
    const builder = builderOver();
    builder.value("setStart", { events: ["applicant.created"] });
    const email = builder.marker({ step: "$start" }, "email");

    const answer = builder.call("add", "slack/send-message", {
      label: "Notify recruiting",
      config: { text: email },
    });

    expect(answer).toEqual({
      ok: false,
      message: expect.stringContaining("is not connected yet"),
    });
    expect(nodeWithAction(builder.nodes(), "slack/send-message")).toBe(
      undefined
    );
  });

  it("refuses a start Event field below an Event wait, naming the wait", () => {
    const builder = builderOver();
    builder.value("setStart", { events: ["applicant.created"] });
    const wait = builder.value("add", BUILT_IN_ACTION_IDS.wait, {
      label: "Wait for withdrawal",
      after: { step: "$start" },
      wait: { event: "applicant.withdrawn", timeout: "7d" },
    });
    const email = builder.marker({ step: "$start" }, "email");

    const answer = builder.call("add", "slack/send-message", {
      label: "Notify recruiting",
      after: { step: idOf(wait) },
      config: { text: email },
    });

    expect(answer.ok).toBe(false);
    expect(!answer.ok && answer.message).toContain(
      'cannot read that start Event field. "Wait for withdrawal" is an Event Wait between that step and this one'
    );
    expect(!answer.ok && answer.message).toContain(
      "search actions() for a lookup whose output carries that value, add it above the Wait"
    );
    expect(!answer.ok && answer.message).not.toContain("email");
  });

  it("refuses text typed to look like a token", () => {
    const builder = builderOver();
    builder.value("setStart", { events: ["applicant.created"] });
    const lifecycleId = builder
      .nodes()
      .find((node) => node.data.type === "lifecycle")?.id;

    const answer = builder.call("add", "slack/send-message", {
      label: "Notify recruiting",
      after: { step: "$start" },
      config: { text: `Hi {{@${lifecycleId}:Lifecycle.email}}` },
    });

    expect(answer).toEqual({
      ok: false,
      message: expect.stringContaining("typed to look like a reference"),
    });
  });

  it("refuses a marker this run did not hand out", () => {
    const builder = builderOver();
    builder.value("setStart", { events: ["applicant.created"] });

    const answer = builder.call("add", "slack/send-message", {
      label: "Notify recruiting",
      after: { step: "$start" },
      config: { text: "⟦wfref:othernonce:0⟧" },
    });

    expect(answer).toEqual({
      ok: false,
      message: expect.stringContaining("did not create"),
    });
  });

  it("refuses an output path a step does not declare, listing the ones it does", () => {
    const builder = builderOver();
    builder.value("setStart", { events: ["applicant.created"] });
    const score = builder.value("add", "score-applicant", {
      label: "Score applicant",
      after: { step: "$start" },
    });

    expect(builder.call("ref", { step: idOf(score) }, "rating")).toEqual({
      ok: false,
      message:
        'step 1 "Score applicant" has no output field at that path. Its output fields are score.',
    });
  });

  it("tests a step's output in a Condition, typed from the reference", () => {
    const builder = builderOver();
    builder.value("setStart", { events: ["applicant.created"] });
    const score = builder.value("add", "score-applicant", {
      label: "Score applicant",
      after: { step: "$start" },
    });

    builder.value("add", BUILT_IN_ACTION_IDS.condition, {
      label: "High score?",
      after: { step: idOf(score) },
      condition: {
        field: builder.marker({ step: idOf(score) }, "score"),
        op: "greater_or_equal",
        value: 80,
      },
    });

    const condition = nodeWithAction(
      builder.nodes(),
      BUILT_IN_ACTION_IDS.condition
    );
    expect(condition?.data.config?.condition).toEqual(
      expect.stringContaining(">= 80")
    );
  });

  it("leaves nothing behind when a write the script catches is refused", () => {
    const builder = builderOver();
    builder.value("setStart", { events: ["applicant.created"] });
    const before = builder.nodes();

    const answer = builder.call("add", BUILT_IN_ACTION_IDS.wait, {
      label: "Wait",
      after: { step: "$start" },
      wait: { duration: "not a duration" },
    });

    expect(answer.ok).toBe(false);
    expect(builder.nodes()).toEqual(before);
  });

  it("names the config keys an action takes when given one it does not", () => {
    const builder = builderOver();
    builder.value("setStart", { events: ["applicant.created"] });

    expect(
      builder.call("add", "linear/create-issue", {
        label: "Open issue",
        after: { step: "$start" },
        config: { summary: "x" },
      })
    ).toEqual({
      ok: false,
      message:
        "linear/create-issue has no config key summary. Its config keys are title, integrationId.",
    });
  });

  it("puts the turn's opening graph back, even an empty one", () => {
    const builder = builderOver();
    builder.value("setStart", { events: ["applicant.created"] });

    builder.value("revertTurn");

    expect(builder.nodes()).toEqual([]);
  });
});

describe("the script builder's functions", () => {
  it.each(["actions", "events"] as const)(
    "takes at most 25 queries in one %s call",
    (name) => {
      const builder = builderOver();
      const queries = (count: number) =>
        Array.from({ length: count }, (_, index) => `query ${index}`);

      expect(builder.call(name, queries(25))).toMatchObject({ ok: true });
      expect(builder.call(name, queries(26))).toEqual({
        ok: false,
        message: `${name} takes at most 25 queries in one call. Split the lookups across several calls.`,
      });
    }
  );

  it("classifies every host function as exactly one of catalog, read or write", () => {
    const { host } = builderOver();
    const classes = [
      CATALOG_BUILDER_FUNCTIONS,
      READ_BUILDER_FUNCTIONS,
      WRITE_BUILDER_FUNCTIONS,
    ];

    expect(Object.keys(host).toSorted()).toEqual(
      [...BUILDER_FUNCTION_NAMES].toSorted()
    );
    for (const name of BUILDER_FUNCTION_NAMES) {
      expect(
        classes.filter((names) => names.has(name)),
        `${name} must be in exactly one of CATALOG_BUILDER_FUNCTIONS, READ_BUILDER_FUNCTIONS and WRITE_BUILDER_FUNCTIONS`
      ).toHaveLength(1);
    }
  });

  it("answers the refusal reason for each refused function and leaves the draft as it was", () => {
    const seeded = builderOver();
    seeded.value("setStart", { events: ["applicant.created"] });
    const score = idOf(
      seeded.value("add", "score-applicant", {
        label: "Score applicant",
        after: { step: "$start" },
      })
    );
    const opening = Effect.runSync(seeded.draft.current);
    const reason = "No permission for this function.";
    const refusedNames = new Set([
      ...READ_BUILDER_FUNCTIONS,
      ...WRITE_BUILDER_FUNCTIONS,
    ]);
    const builder = builderOver(opening, {
      functions: refusedNames,
      reason,
    });
    // Arguments each function would accept, so a refusal is the grant's and
    // not the arguments'.
    const calls: Record<string, JsonValue[]> = {
      ref: [{ step: score }, "score"],
      step: [1],
      readable: [{ step: score }],
      setStart: [{ events: ["applicant.updated"] }],
      add: ["score-applicant", { label: "Again", after: { step: score } }],
      insert: [
        "score-applicant",
        {
          label: "Between",
          after: { step: "$start" },
          before: { step: score },
        },
      ],
      update: [{ step: score }, { label: "Renamed" }],
      remove: [{ step: score }],
      connect: [{ step: "$start" }, { step: score }],
      disconnect: [{ step: "$start" }, { step: score }],
    };

    for (const name of refusedNames) {
      expect(builder.call(name, ...(calls[name] ?? [])), name).toEqual({
        ok: false,
        message: reason,
      });
    }
    expect(Effect.runSync(builder.draft.current)).toEqual(opening);
    expect(Effect.runSync(builder.draft.latest).revision).toBe(0);
    expect(builder.call("actions", "score")).toMatchObject({ ok: true });
  });
});
