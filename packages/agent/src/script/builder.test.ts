import { describe, expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { BUILT_IN_ACTION_IDS } from "@wfgraph/shared/actions/built-in-actions";
import { actionTypeOf } from "@wfgraph/shared/graph/node-config";
import type { WorkflowNode } from "@wfgraph/shared/graph/types";
import { emptyLifecycleRules } from "@wfgraph/shared/lifecycle/lifecycle-rules";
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
  type BuilderFunctionName,
  type BuilderRefusals,
  READ_BUILDER_FUNCTIONS,
  WRITE_BUILDER_FUNCTIONS,
} from "#src/script/builder-functions";
import type { ScriptHostAnswer } from "#src/script/builder-functions";
import {
  type ReferenceSource,
  referenceMarker,
  referenceMarkers,
} from "#src/script/script-references";

const NONCE = "testnonce";

const emptyDocument: AgentDocument = { nodes: [], edges: [] };

/**
 * A start Event, a score step and a Slack step below it, with the two steps
 * framed by a Group.
 */
const groupedDocument: AgentDocument = {
  nodes: [
    {
      id: "entry",
      type: "lifecycle",
      position: { x: 0, y: 0 },
      data: {
        type: "lifecycle",
        label: "Lifecycle",
        config: {
          lifecycleRules: {
            ...emptyLifecycleRules,
            startEvents: ["applicant.created"],
          },
        },
      },
    },
    {
      id: "group",
      type: "group",
      position: { x: 0, y: 100 },
      data: { type: "group", label: "Review" },
    },
    {
      id: "score",
      type: "action",
      parentId: "group",
      position: { x: 0, y: 100 },
      data: {
        type: "action",
        label: "Score applicant",
        config: { actionType: "score-applicant" },
      },
    },
    {
      id: "notify",
      type: "action",
      parentId: "group",
      position: { x: 0, y: 200 },
      data: {
        type: "action",
        label: "Notify recruiting",
        config: { actionType: "slack/send-message" },
      },
    },
  ],
  edges: [
    {
      id: "entry-score",
      source: "entry",
      target: "score",
      sourceHandle: "started",
    },
    { id: "score-notify", source: "score", target: "notify" },
  ],
};

/**
 * The builder's host functions over a fresh draft, called the way the
 * run_script calls them: by name, with JSON arguments. A reference is the
 * marker string the prelude's `ref` writes, which is what a script's
 * reference object turns into on the way to the host.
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
    markers: referenceMarkers(NONCE),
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
  const marker = (source: ReferenceSource, path: string): string =>
    referenceMarker({ nonce: NONCE, reference: { source, path } });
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
    const email = builder.marker({ kind: "start" }, "email");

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
    const email = builder.marker({ kind: "start" }, "email");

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
    const email = builder.marker({ kind: "start" }, "email");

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

  it.each([
    ["another run's marker", "⟦wfref:othernonce:start::email⟧"],
    ["a marker that does not decode", "⟦wfref:testnonce:start::%E0%A4%A⟧"],
    ["a marker with an unknown source", "⟦wfref:testnonce:secret::email⟧"],
  ])("refuses %s", (_name, text) => {
    const builder = builderOver();
    builder.value("setStart", { events: ["applicant.created"] });

    const answer = builder.call("add", "slack/send-message", {
      label: "Notify recruiting",
      after: { step: "$start" },
      config: { text },
    });

    expect(answer).toEqual({
      ok: false,
      message: expect.stringContaining("did not create"),
    });
  });

  it("refuses an output path a step does not declare where the reference is used, listing the ones it does", () => {
    const builder = builderOver();
    builder.value("setStart", { events: ["applicant.created"] });
    const score = builder.value("add", "score-applicant", {
      label: "Score applicant",
      after: { step: "$start" },
    });

    expect(
      builder.call("add", "slack/send-message", {
        label: "Notify recruiting",
        after: { step: idOf(score) },
        config: {
          text: `Rating ${builder.marker({ kind: "step", nodeId: idOf(score) }, "rating")}`,
        },
      })
    ).toEqual({
      ok: false,
      message:
        'config key text: step 1 "Score applicant" has no output field at that path. Its output fields are score.',
    });
  });

  it("refuses a reference to a Group, a removed step or a blank path where it is used", () => {
    const builder = builderOver(groupedDocument);
    const reads = (source: ReferenceSource, path: string) =>
      builder.call(
        "update",
        { step: "notify" },
        {
          config: { text: builder.marker(source, path) },
        }
      );

    expect(reads({ kind: "step", nodeId: "group" }, "score")).toEqual({
      ok: false,
      message: "config key text: A Group has no output to read.",
    });
    expect(reads({ kind: "step", nodeId: "gone" }, "score")).toEqual({
      ok: false,
      message:
        "config key text: ref: that step is no longer in the workflow. Call workflow() to see what it holds.",
    });
    expect(reads({ kind: "start" }, " ")).toEqual({
      ok: false,
      message: 'config key text: ref needs a field path, such as ref("email").',
    });
  });

  it("reads a reference to the Lifecycle Node's step as a start reference", () => {
    const builder = builderOver(groupedDocument);

    builder.value(
      "update",
      { step: "notify" },
      {
        config: {
          text: builder.marker({ kind: "step", nodeId: "entry" }, "email"),
        },
      }
    );

    expect(
      builder.nodes().find((node) => node.id === "notify")?.data.config?.text
    ).toBe("{{@entry:Lifecycle.email}}");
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
        field: builder.marker({ kind: "step", nodeId: idOf(score) }, "score"),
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
      step: [1],
      readable: [{ step: score }],
      setStart: [{ events: ["applicant.updated"] }],
      add: ["score-applicant", { label: "Again", after: { step: score } }],
      insert: [
        "score-applicant",
        {
          label: "Between",
          between: [{ step: "$start" }, { step: score }],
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

  it("does not leak Object.prototype properties for unknown action ids like toString", () => {
    const builder = builderOver(emptyDocument);
    const added = builder.call("add", "toString", {
      label: "Bad",
      config: { a: "1" },
    });
    expect(added.ok).toBe(false);
    if (!added.ok) {
      expect(added.message).not.toContain("[native code]");
    }
  });

  it("refuses references and typed tokens in catalogFieldRule values and wait.lateness", () => {
    const builder = builderOver(emptyDocument);
    expect(builder.call("setStart", { events: ["applicant.created"] }).ok).toBe(
      true
    );

    // Start Filter with typed token in values must be refused.
    const typedFilter = builder.call("setStart", {
      filters: {
        "applicant.created": {
          field: "email",
          op: "is_one_of",
          values: ["{{@entry:Lifecycle.email}}"],
        },
      },
    });
    expect(typedFilter.ok).toBe(false);

    // Start Filter with empty string in values must be accepted.
    const emptyValueFilter = builder.call("setStart", {
      filters: {
        "applicant.created": {
          field: "email",
          op: "is_one_of",
          values: ["", "a@b.com"],
        },
      },
    });
    expect(emptyValueFilter.ok).toBe(true);

    // Empty record clears stored start filters.
    const clearedFilters = builder.call("setStart", { filters: {} });
    expect(clearedFilters.ok).toBe(true);
    const afterClear = builder.call("workflow");
    expect(afterClear.ok).toBe(true);
    if (
      afterClear.ok &&
      typeof afterClear.value === "object" &&
      afterClear.value !== null &&
      "start" in afterClear.value
    ) {
      const start = afterClear.value.start as { rules?: { filters?: unknown } };
      expect(start.rules?.filters).toBeUndefined();
    }

    // wait.lateness must refuse typed {{...}} tokens.
    const badLateness = builder.call("add", "Wait", {
      label: "Wait",
      after: { step: "$start" },
      wait: { duration: "1d", lateness: "{{@entry:Lifecycle.email}}" },
    });
    expect(badLateness.ok).toBe(false);
  });

  it("refuses unknown keys in nested wait.events, condition groups, wait.window, and schedules", () => {
    const builder = builderOver(emptyDocument);
    expect(builder.call("setStart", { events: ["applicant.created"] }).ok).toBe(
      true
    );

    const badEventWait = builder.call("add", "Wait", {
      label: "Wait event",
      after: { step: "$start" },
      wait: {
        events: [
          {
            event: "applicant.updated",
            filter: { field: "email", op: "equals", value: "a@b.com" },
          },
        ],
      },
    });
    expect(badEventWait.ok).toBe(false);

    const badGroup = builder.call("setStart", {
      filters: {
        "applicant.created": {
          all: [{ field: "email", op: "equals", value: "a@b.com" }],
          extra: 1,
        },
      },
    });
    expect(badGroup.ok).toBe(false);

    const badWindow = builder.call("add", "Wait", {
      label: "Wait window",
      after: { step: "$start" },
      wait: {
        duration: "1d",
        window: { start: "09:00", end: "17:00", extra: true },
      },
    });
    expect(badWindow.ok).toBe(false);

    const badSchedule = builder.call("setStart", {
      schedules: [{ cron: "0 9 * * *", timeZone: "UTC", extra: 1 }],
    });
    expect(badSchedule.ok).toBe(false);
  });

  it("refuses wrong-typed optional fields rather than silently ignoring them", () => {
    const builder = builderOver(emptyDocument);
    expect(builder.call("setStart", { events: ["applicant.created"] }).ok).toBe(
      true
    );

    const badDescription = builder.call("add", "score-applicant", {
      label: "Score",
      after: { step: "$start" },
      description: null,
    });
    expect(badDescription.ok).toBe(false);

    const badTimeout = builder.call("add", "Wait", {
      label: "Wait",
      after: { step: "$start" },
      wait: { event: "applicant.updated", timeout: null },
    });
    expect(badTimeout.ok).toBe(false);
  });
});
