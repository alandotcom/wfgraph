import { Effect, Layer } from "effect";
import { describe, expect, it } from "vitest";
import { BUILT_IN_ACTION_IDS } from "@wfgraph/shared/actions/built-in-actions";
import { actionTypeOf } from "@wfgraph/shared/graph/node-config";
import { parseConditionModel } from "@wfgraph/shared/conditions/condition-schema";
import { type AgentDocument, layerFromDraft } from "@wfgraph/agent/document";
import { ALL_BUILDER_FUNCTIONS_ALLOWED } from "@wfgraph/agent/script/builder-functions";
import { runScriptHandlers } from "@wfgraph/agent/script/run-script";
import { validateAgentDraft } from "@wfgraph/core/backend/agent/publication-validation";
import { ALL_AGENT_TOOLS_ALLOWED } from "@wfgraph/core/backend/agent/tool-permissions";
import { makeAgentToolSession } from "@wfgraph/core/backend/agent/tool-session";
import { ScriptExecutor } from "@wfgraph/agent/script/executor";
import { nodeScriptExecutor } from "@wfgraph/core/backend/agent/quickjs-executor-node";
import {
  configuredApplicantDocument,
  connectedIntegrations,
  emptyDocument,
  evalCatalog,
} from "#src/agent/scenario-fixtures";

/** A turn's draft with the run_script handler over it, on the QuickJS executor. */
async function scriptSession(document: AgentDocument) {
  const session = await Effect.runPromise(
    makeAgentToolSession({
      denied: ALL_AGENT_TOOLS_ALLOWED,
      document,
      catalog: evalCatalog,
      integrations: connectedIntegrations,
      validateDraft: (candidate) =>
        validateAgentDraft({
          document: candidate,
          catalog: evalCatalog,
          integrations: connectedIntegrations,
        }),
    })
  );
  const handlers = await Effect.runPromise(
    Effect.provide(
      runScriptHandlers(ALL_BUILDER_FUNCTIONS_ALLOWED),
      Layer.mergeAll(
        layerFromDraft(session.draft),
        Layer.succeed(ScriptExecutor, nodeScriptExecutor)
      )
    )
  );
  const run = (source: string) =>
    Effect.runPromise(Effect.result(handlers.run_script({ source })));
  const latest = () => Effect.runPromise(session.draft.latest);
  return { run, latest };
}

describe("run_script", () => {
  it("builds a new workflow with references in one script", async () => {
    const session = await scriptSession(emptyDocument);

    const outcome = await session.run(`
      await setStart({ events: ["applicant.created"] });
      const score = await add("score-applicant", {
        label: "Score applicant",
        after: start,
        config: { applicantId: start.ref("applicantId") },
      });
      const high = await add("${BUILT_IN_ACTION_IDS.condition}", {
        label: "High score?",
        after: score,
        condition: { field: score.ref("score"), op: "greater_or_equal", value: 80 },
      });
      await add("slack/send-message", {
        label: "Notify recruiting",
        after: high,
        outlet: "true",
        config: {
          channel: "#hiring",
          text: \`Applicant \${start.ref("email")} scored \${score.ref("score")}\`,
          integrationId: "slack-primary",
        },
      });
      return { built: true };
    `);

    expect(outcome._tag).toBe("Success");
    const answer = outcome._tag === "Success" ? outcome.success : undefined;
    expect(answer).toMatchObject({
      changedGraph: true,
      result: { built: true },
      summary: expect.stringContaining(
        'Added 3 steps "Score applicant", "High score?", "Notify recruiting".'
      ),
      validation: { canSave: true, canPublish: true, publishBlockers: [] },
      steps: [
        { stepNumber: 1, label: "Score applicant" },
        { stepNumber: 2, label: "High score?" },
        { stepNumber: 3, label: "Notify recruiting" },
      ],
    });

    const { revision, document } = await session.latest();
    // One script is one write.
    expect(revision).toBe(1);
    const lifecycle = document.nodes.find(
      (node) => node.data.type === "lifecycle"
    );
    const score = document.nodes.find(
      (node) => actionTypeOf(node) === "score-applicant"
    );
    const notify = document.nodes.find(
      (node) => actionTypeOf(node) === "slack/send-message"
    );
    expect(score?.data.config?.applicantId).toBe(
      `{{@${lifecycle?.id}:Lifecycle.applicantId}}`
    );
    expect(notify?.data.config?.text).toBe(
      `Applicant {{@${lifecycle?.id}:Lifecycle.email}} scored {{@${score?.id}:Score applicant.score}}`
    );
    const condition = document.nodes.find(
      (node) => actionTypeOf(node) === BUILT_IN_ACTION_IDS.condition
    );
    const parsed = parseConditionModel(condition?.data.config?.conditionModel);
    expect(
      parsed.valid ? parsed.model.groups[0]?.conditions[0] : undefined
    ).toMatchObject({
      field: `$node:${score?.id}.score`,
      operator: "greater_or_equal",
      value: 80,
    });
  });

  it("keeps the stored start rules on a partial setStart and reads them back in its shape", async () => {
    // The script gpt-6-sol wrote for "adds cancellation to an existing workflow".
    const session = await scriptSession(configuredApplicantDocument);

    const outcome = await session.run(`
      const written = await setStart({
        cancelEvents: ["applicant.withdrawn"],
        correlation: { "applicant.created": "applicantId", "applicant.withdrawn": "applicantId" },
      });
      return { written, read: (await workflow()).start.rules };
    `);

    const rules = {
      events: ["applicant.created"],
      cancelEvents: ["applicant.withdrawn"],
      manualStart: true,
      concurrency: "newest-wins",
      filters: {
        "applicant.created": { all: [{ field: "email", op: "is_set" }] },
      },
      correlation: {
        "applicant.created": "applicantId",
        "applicant.withdrawn": "applicantId",
      },
    };
    expect(outcome).toMatchObject({
      _tag: "Success",
      success: { result: { written: rules, read: rules } },
    });

    // What a script reads back, it can write back as it is. A filter written
    // again is stored with fresh rule ids, so the rules are compared, not the
    // graph.
    const rewritten = await session.run(
      "await setStart((await workflow()).start.rules); return (await workflow()).start.rules;"
    );
    expect(rewritten).toMatchObject({
      _tag: "Success",
      success: { result: rules },
    });
  });

  it("checks each setStart call whole, and says to give its keys in one call", async () => {
    const session = await scriptSession(configuredApplicantDocument);

    const outcome = await session.run(
      [
        'await setStart({ cancelEvents: ["applicant.withdrawn"] });',
        'await setStart({ correlation: { "applicant.withdrawn": "applicantId" } });',
      ].join("\n")
    );

    expect(outcome).toMatchObject({
      _tag: "Failure",
      failure: {
        reason: expect.stringContaining(
          "Each setStart call is checked whole when it runs"
        ),
      },
    });
    expect(outcome._tag === "Failure" && outcome.failure.reason).toMatch(
      /^Line 1: /u
    );
  });

  it("edits an existing workflow and leaves the rest of it alone", async () => {
    const session = await scriptSession(configuredApplicantDocument);

    const outcome = await session.run(`
      const score = await step("Score applicant");
      const notify = await step(2);
      await insert("${BUILT_IN_ACTION_IDS.wait}", {
        label: "Wait two days",
        between: [score, notify],
        wait: { duration: "2d" },
      });
      await update(notify, { config: { channel: "#hiring" } });
    `);

    expect(outcome).toMatchObject({
      _tag: "Success",
      success: {
        changedGraph: true,
        summary: expect.stringContaining('Added step "Wait two days".'),
        steps: [
          { stepNumber: 1, label: "Score applicant" },
          { stepNumber: 2, label: "Wait two days" },
          { stepNumber: 3, label: "Notify recruiting" },
        ],
      },
    });
    const { document } = await session.latest();
    const original = configuredApplicantDocument.nodes;
    expect(document.nodes.find((node) => node.id === "score")).toEqual(
      original.find((node) => node.id === "score")
    );
    expect(
      document.nodes.find((node) => node.id === "notify")?.data.config
    ).toMatchObject({
      channel: "#hiring",
      text: "Applicant score: {{@score:Score applicant.score}}",
    });
    expect(document.edges.find((edge) => edge.id === "entry-score")).toEqual(
      configuredApplicantDocument.edges.find(
        (edge) => edge.id === "entry-score"
      )
    );
  });

  it("keeps nothing from a script that throws, and names the line", async () => {
    const session = await scriptSession(configuredApplicantDocument);
    const before = await session.latest();

    const outcome = await session.run(`
      await update(await step("Notify recruiting"), { label: "Renamed" });
      await add("slack/send-message", { label: "Second notice", after: await step(2) });
      throw new Error("Changed my mind.");
    `);

    expect(outcome).toMatchObject({
      _tag: "Failure",
      failure: {
        reason:
          "Line 4: Changed my mind. Nothing the script did was kept: the workflow is as it was before this script ran.",
      },
    });
    expect(await session.latest()).toEqual(before);
  });

  it("keeps nothing from a script a builder call refuses, and says why", async () => {
    const session = await scriptSession(configuredApplicantDocument);
    const before = await session.latest();

    const outcome = await session.run(
      [
        'const notify = await step("Notify recruiting");',
        "await update(notify, { label: 'Renamed' });",
        "await update(notify, { config: { text: 'Hi {{@entry:Lifecycle.email}}' } });",
      ].join("\n")
    );

    expect(outcome).toMatchObject({
      _tag: "Failure",
      failure: {
        reason: expect.stringMatching(
          /^Line 3: config key text holds text typed to look like a reference/u
        ),
      },
    });
    expect(await session.latest()).toEqual(before);
  });

  it("answers what a reading script returns, and stores no revision for it", async () => {
    const session = await scriptSession(configuredApplicantDocument);

    const outcome = await session.run(`
      return {
        sms: (await actions(["sms", "slack"])).map((action) => action.id),
        readable: (await readable(await step("Notify recruiting"))).map((entry) => entry.code),
        event: (await event("applicant.created")).payloadFields.map((field) => field.path),
      };
    `);

    expect(outcome).toMatchObject({
      _tag: "Success",
      success: {
        changedGraph: false,
        summary: "The script changed nothing in the workflow.",
        result: {
          sms: ["slack/send-message"],
          readable: expect.arrayContaining([
            'start.ref("email")',
            '(await step("score")).ref("score")',
          ]),
          event: ["applicantId", "email", "score"],
        },
      },
    });
    expect(outcome._tag === "Success" && "validation" in outcome.success).toBe(
      false
    );
    expect((await session.latest()).revision).toBe(0);
  });

  it("shows a stored token in config as the script code that reads it", async () => {
    const session = await scriptSession(configuredApplicantDocument);

    const outcome = await session.run(
      'return (await workflow()).steps.find((each) => each.id === "notify").config.text;'
    );

    expect(outcome).toMatchObject({
      _tag: "Success",
      success: {
        result: 'Applicant score: ${(await step("score")).ref("score")}',
      },
    });
  });

  it("describes each reference a script returns, as an object or inside text", async () => {
    const session = await scriptSession(configuredApplicantDocument);

    const outcome = await session.run(`
      const score = await step("Score applicant");
      return {
        object: score.ref("score"),
        text: \`Hi \${start.ref("email")}, you scored \${score.ref("score")}\`,
      };
    `);

    expect(outcome).toMatchObject({
      _tag: "Success",
      success: {
        result: {
          object: { reference: '"Score applicant".score' },
          text: 'Hi [reference start.email], you scored [reference "Score applicant".score]',
        },
      },
    });
  });

  it("fails a script that returns a reference no step could read, and says why", async () => {
    const session = await scriptSession(configuredApplicantDocument);

    const outcome = await session.run(
      'return `${(await step("Score applicant")).ref("rating")}`;'
    );

    expect(outcome).toMatchObject({
      _tag: "Failure",
      failure: {
        reason:
          'step 1 "Score applicant" has no output field at that path. Its output fields are score. Nothing the script did was kept: the workflow is as it was before this script ran.',
      },
    });
  });

  it("answers a reason for a value nested a thousand levels deep, and keeps nothing", async () => {
    const session = await scriptSession(emptyDocument);
    const deep = "let v = []; for (let i = 0; i < 1000; i++) v = [v];";

    const returned = await session.run(
      `await setStart({ events: ["applicant.created"] }); ${deep} return v;`
    );
    const passed = await session.run(`${deep} await actions(v);`);

    expect(returned).toMatchObject({
      _tag: "Failure",
      failure: {
        reason: expect.stringContaining(
          "The script returned a value nested more than 64 levels deep."
        ),
      },
    });
    expect(passed).toMatchObject({
      _tag: "Failure",
      failure: {
        reason: expect.stringContaining(
          "The arguments of this call nest more than 64 levels deep."
        ),
      },
    });
    expect((await session.latest()).revision).toBe(0);
  });

  it("cuts a thrown error whose message or name is too long", async () => {
    const session = await scriptSession(emptyDocument);

    const message = await session.run('throw new Error("x".repeat(8e6));');
    const named = await session.run(
      'const error = new Error("short"); error.name = "N".repeat(1e5); throw error;'
    );

    for (const outcome of [message, named]) {
      expect(outcome._tag).toBe("Failure");
      expect(
        outcome._tag === "Failure" ? outcome.failure.reason.length : 0
      ).toBeLessThan(2_300);
    }
    expect(message).toMatchObject({
      failure: {
        reason: expect.stringContaining(
          "more than the 2000 this tool answers, so it was cut here."
        ),
      },
    });
    expect(named).toMatchObject({
      failure: {
        reason: expect.stringContaining(
          "more than the 2000 this tool answers, so it was cut here."
        ),
      },
    });
  });

  it("cuts a returned value that is too long, and says so", async () => {
    const session = await scriptSession(emptyDocument);

    const outcome = await session.run('return "x".repeat(20000);');

    expect(outcome).toMatchObject({
      _tag: "Success",
      success: {
        resultNote: expect.stringContaining(
          "The returned value was 20002 characters"
        ),
      },
    });
    expect(outcome._tag === "Success" && "result" in outcome.success).toBe(
      false
    );
  });

  it.each([
    [
      "reads a property of an un-awaited call",
      'const added = add("score-applicant", { label: "Added", after: start });\nreturn added.id;',
      "add",
    ],
    [
      "puts an un-awaited call in a template literal",
      "const found = step(1);\nreturn `${found}`;",
      "step",
    ],
    [
      "passes an un-awaited call to a builder function",
      'const found = step("Score applicant");\nawait update(found, { label: "Renamed" });',
      "step",
    ],
    [
      "returns while a call was never awaited",
      'add("score-applicant", { label: "Added", after: start });\nreturn "done";',
      "add",
    ],
  ])(
    "fails a script that %s, at the line of the call, and keeps nothing",
    async (_name, source, name) => {
      const session = await scriptSession(configuredApplicantDocument);
      const before = await session.latest();

      const outcome = await session.run(source);

      expect(outcome).toMatchObject({
        _tag: "Failure",
        failure: {
          reason: `Line 1: ${name}() returns a promise, and the script used it without await. Write await before the call: await ${name}(...). Nothing the script did was kept: the workflow is as it was before this script ran.`,
        },
      });
      expect(await session.latest()).toEqual(before);
    }
  );

  it("lets a script catch a refused builder call and carry on, and awaits calls in Promise.all", async () => {
    const session = await scriptSession(configuredApplicantDocument);

    const outcome = await session.run(`
      let refused;
      try {
        await step(99);
      } catch (error) {
        refused = error.message;
      }
      const [found, offered] = await Promise.all([actions("slack"), events("applicant")]);
      return { refused, found: found.length > 0, offered: offered.length > 0 };
    `);

    expect(outcome).toMatchObject({
      _tag: "Success",
      success: {
        result: {
          refused:
            "step: no step has that number. The steps are numbered 1 to 2.",
          found: true,
          offered: true,
        },
      },
    });
  });

  it.each([
    [
      "awaits one call",
      [
        "const { steps } = await workflow();",
        "steps.forEach(async (each) => {",
        '  await update(each, { description: "Checked" });',
        "});",
        'return "done";',
      ],
      "Line 3: update()",
    ],
    [
      "reads, then edits",
      [
        "const { steps } = await workflow();",
        "steps.forEach(async (each) => {",
        "  const found = await step(each.id);",
        '  await update(found, { description: "Checked" });',
        "});",
        'return "done";',
      ],
      "Line 3: step()",
    ],
  ])(
    "fails a script that returns while a forEach callback that %s is still running, and keeps nothing",
    async (_name, lines, call) => {
      const session = await scriptSession(configuredApplicantDocument);
      const before = await session.latest();

      const outcome = await session.run(lines.join("\n"));

      expect(outcome).toMatchObject({
        _tag: "Failure",
        failure: {
          reason: `${call} was still running when the script returned. Await every builder call before the script ends, and use for...of in place of forEach with an async function. Nothing the script did was kept: the workflow is as it was before this script ran.`,
        },
      });
      expect(await session.latest()).toEqual(before);
    }
  );

  it("keeps the edits of async callbacks the script awaits with Promise.all", async () => {
    const session = await scriptSession(configuredApplicantDocument);

    const outcome = await session.run(`
      const { steps } = await workflow();
      await Promise.all(steps.map(async (each) => {
        await update(each, { description: "Checked" });
      }));
      return "done";
    `);

    expect(outcome).toMatchObject({
      _tag: "Success",
      success: { changedGraph: true, result: "done" },
    });
    const { document } = await session.latest();
    expect(
      document.nodes
        .filter((node) => node.data.type !== "lifecycle")
        .map((node) => node.data.description)
    ).toEqual(["Checked", "Checked"]);
  });

  it("describes a reference used as an object key", async () => {
    const session = await scriptSession(configuredApplicantDocument);

    const outcome = await session.run('return { [start.ref("email")]: 1 };');

    expect(outcome).toMatchObject({
      _tag: "Success",
      success: { result: { "[reference start.email]": 1 } },
    });
  });

  it("answers no marker text inside a description, even from a forged marker", async () => {
    const session = await scriptSession(configuredApplicantDocument);

    // A marker of this run whose path decodes to another marker's text.
    const outcome = await session.run(`
      const real = \`\${start.ref("email")}\`;
      return real.replace(":email⟧", ":" + encodeURIComponent(real) + "⟧");
    `);

    expect(outcome._tag).toBe("Success");
    const text = JSON.stringify(
      outcome._tag === "Success" ? outcome.success.result : null
    );
    expect(text).toMatch(/^"\[reference start\.wfref:/u);
    expect(text).not.toMatch(/[⟦⟧]/u);
  });

  it("leaves no builder function on the provider namespace for a script to call", async () => {
    const session = await scriptSession(emptyDocument);

    const outcome = await session.run(
      "return [typeof wfgraph.setStart, typeof setStart];"
    );
    const called = await session.run(
      'wfgraph.setStart({ events: ["applicant.created"] });\nreturn "ok";'
    );

    expect(outcome).toMatchObject({
      _tag: "Success",
      success: { result: ["undefined", "function"] },
    });
    expect(called).toMatchObject({
      _tag: "Failure",
      failure: { reason: expect.stringMatching(/^Line 1: TypeError: /u) },
    });
    expect((await session.latest()).revision).toBe(0);
  });

  it("fails a script whose returned value is megabytes of JSON, without the host reading it", async () => {
    const session = await scriptSession(emptyDocument);
    const started = Date.now();

    const outcome = await session.run(
      "return Array(2000).fill(Array(1000).fill({}));"
    );

    expect(outcome).toMatchObject({
      _tag: "Failure",
      failure: {
        reason: expect.stringMatching(
          /^The script returned \d+ characters, more than the 1000000 this interpreter hands back\./u
        ),
      },
    });
    expect(Date.now() - started).toBeLessThan(3_000);
  });

  it.each([
    [
      "a toJSON in the returned value",
      'return { toJSON() { setStart({ events: ["applicant.created"] }); return "x"; } };',
      "Line 1: setStart() returns a promise, and the script used it without await. Write await before the call: await setStart(...).",
    ],
    [
      "a forEach callback after a few microtasks",
      '[1].forEach(async () => {\n  for (let i = 0; i < 5; i++) await null;\n  await setStart({ events: ["applicant.created"] });\n});\nreturn "done";',
      "Line 3: setStart() was called after the script returned. Await every async function the script starts before the script ends.",
    ],
    [
      "a two-stage chain the script left running",
      '[1].forEach(async () => {\n  for (let i = 0; i < 5; i++) await null;\n  await workflow();\n  await setStart({ events: ["applicant.created"] });\n});\nreturn "done";',
      "Line 3: workflow() was called after the script returned. Await every async function the script starts before the script ends.",
    ],
  ])(
    "fails a script whose builder call comes from %s, and keeps nothing",
    async (_name, source, reason) => {
      const session = await scriptSession(emptyDocument);

      const outcome = await session.run(source);

      expect(outcome).toMatchObject({
        _tag: "Failure",
        failure: {
          reason: `${reason} Nothing the script did was kept: the workflow is as it was before this script ran.`,
        },
      });
      expect((await session.latest()).revision).toBe(0);
    }
  );
});
