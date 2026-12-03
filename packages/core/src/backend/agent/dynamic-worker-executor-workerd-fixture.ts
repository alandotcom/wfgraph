/**
 * The Worker `dynamic-worker-executor-workerd.test.ts` starts in the local
 * Workers runtime. Each path runs one script through the real `run_script`
 * handler and the real builder prelude on Cloudflare's own
 * `DynamicWorkerExecutor`, over the Worker Loader binding `LOADER`, and
 * answers the tool's result with the draft it left as JSON.
 */

import { DynamicWorkerExecutor } from "@cloudflare/codemode";
import { Effect, Stream } from "effect";
import type { BuilderFunctionName } from "@wfgraph/agent/script/builder-functions";
import type { ScriptExecutor } from "@wfgraph/agent/script/executor";
import { fixtureCatalog } from "@wfgraph/agent/tools/catalog-fixture";
import { makeAgentToolSession } from "#src/backend/agent/tool-session";

type Env = {
  readonly LOADER: ConstructorParameters<
    typeof DynamicWorkerExecutor
  >[0]["loader"];
};

/** A script and the builder functions its caller may not use. */
type Case = {
  readonly source: string;
  readonly refused?: readonly BuilderFunctionName[];
};

/** A script's opening lines that build two steps and read them back as `steps`. */
const TWO_STEPS = `await setStart({ events: ["applicant.created"] });
await add("score-applicant", { label: "Score applicant", after: start });
await add("score-applicant", { label: "Score again", after: start });
const { steps } = await workflow();`;

const CASES: Readonly<Record<string, Case>> = {
  "/edit": {
    source: `await setStart({ events: ["applicant.created"] });
const score = await add("score-applicant", { label: "Score applicant", after: start });
const notify = await add("slack/send-message", {
  label: "Notify recruiting",
  config: { channel: "#hiring", integrationId: "slack-1" },
});
await connect(score, notify);
await update(notify, { config: { text: \`Applicant \${start.ref("email")} scored \${score.ref("score")}\` } });
return (await workflow()).steps.map((each) => each.label);`,
  },
  "/refused-caught": {
    source: `try {
  await integrations();
  return "not refused";
} catch (error) {
  return error.message;
}`,
    refused: ["integrations"],
  },
  "/no-await-read": {
    source: 'const found = actions("slack");\nreturn found.length;',
  },
  "/no-await-text": { source: 'return `${actions("slack")}`;' },
  "/no-await-argument": {
    source: 'await setStart({ events: [events("applicant")] });',
  },
  "/no-await-return": { source: 'actions("slack");\nreturn 1;' },
  "/foreach-one-await": {
    source: `${TWO_STEPS}
steps.forEach(async (each) => {
  await update(each, { description: "Checked" });
});
return "done";`,
  },
  "/foreach-two-awaits": {
    source: `${TWO_STEPS}
steps.forEach(async (each) => {
  const found = await step(each.id);
  await update(found, { description: "Checked" });
});
return "done";`,
  },
  "/promise-all": {
    source: `${TWO_STEPS}
await Promise.all(steps.map(async (each) => {
  await update(each, { description: "Checked" });
}));
return "done";`,
  },
  "/to-json": {
    source:
      'return { toJSON() { setStart({ events: ["applicant.created"] }); return "x"; } };',
  },
  // A chain that waits only on microtasks reaches its next builder call
  // while finish yields to the host. One suspended on a timer is out of
  // scope: its late call throws in the script, and the host refuses it.
  "/after-return": {
    source: `[1].forEach(async () => {
  for (let i = 0; i < 5; i++) await null;
  await setStart({ events: ["applicant.created"] });
});
return "done";`,
  },
  "/after-return-two-stages": {
    source: `[1].forEach(async () => {
  for (let i = 0; i < 5; i++) await null;
  await workflow();
  await setStart({ events: ["applicant.created"] });
});
return "done";`,
  },
  "/thrown": {
    source:
      'await setStart({ events: ["applicant.created"] });\nthrow new TypeError("step 2 has no output named total");',
  },
  "/syntax": { source: "const = ;" },
};

/** Runs one case on `executor` over an empty workflow. */
function runCase(executor: ScriptExecutor, script: Case) {
  return Effect.gen(function* () {
    const session = yield* makeAgentToolSession({
      denied: {
        tools: new Set(),
        builderFunctions: new Set(script.refused ?? []),
      },
      document: { nodes: [], edges: [] },
      catalog: fixtureCatalog,
      integrations: [{ id: "slack-1", type: "slack" }],
      validateDraft: () => ({
        draftValid: true,
        structuralIssues: [],
        publishBlockers: [],
        warnings: [],
      }),
    });
    const toolkit = yield* session.scriptToolkit(executor);
    const results = yield* toolkit
      .handle("run_script", { source: script.source })
      .pipe(Effect.flatMap(Stream.runCollect));
    const last = Array.from(results).at(-1);
    const latest = yield* session.draft.latest;
    return {
      isFailure: last?.isFailure ?? true,
      answer: last?.encodedResult ?? null,
      revision: latest.revision,
      texts: latest.document.nodes.flatMap((node) => {
        const text = node.data.config?.text;
        return typeof text === "string" ? [text] : [];
      }),
      descriptions: latest.document.nodes.flatMap((node) =>
        node.data.description === undefined ? [] : [node.data.description]
      ),
    };
  }).pipe(Effect.orDie);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const script = CASES[new URL(request.url).pathname];
    if (script === undefined) {
      return new Response("Not found", { status: 404 });
    }
    // Assigned with no adapter: DynamicWorkerExecutor has the ScriptExecutor shape.
    const executor: ScriptExecutor = new DynamicWorkerExecutor({
      loader: env.LOADER,
      timeout: 10_000,
    });
    return Response.json(await Effect.runPromise(runCase(executor, script)));
  },
};
