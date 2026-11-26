/**
 * The Worker `quickjs-executor-workerd.test.ts` starts in the local Workers
 * runtime. Each path runs a script on the QuickJS executor the `workerd`
 * build of `@wfgraph/core/openai` hands the built-in agent, and answers the
 * outcome as JSON.
 */

import { Effect, Stream } from "effect";
import type { ScriptExecuteResult } from "@wfgraph/agent/script/executor";
import {
  heroGraph,
  outlineTestCatalog,
} from "@wfgraph/shared/graph/workflow-outline-test-support";
import { agentModelSettings } from "#src/backend/agent/config";
import {
  DEFAULT_QUICKJS_LIMITS,
  makeQuickJsExecutor,
} from "#src/backend/agent/quickjs-executor";
import { workerdQuickJsInterpreter } from "#src/backend/agent/quickjs-executor-workerd";
import { ALL_AGENT_TOOLS_ALLOWED } from "#src/backend/agent/tool-permissions";
import { makeAgentToolSession } from "#src/backend/agent/tool-session";
import { wfOpenAi } from "#src/openai.workerd";

/** The executor `wfOpenAi` carries, as `makeBuiltInAgentRunner` reads it. */
function providerExecutor() {
  const settings = agentModelSettings(wfOpenAi({ apiKey: "unused" }));
  if (settings === undefined || !settings.enabled) {
    throw new Error("wfOpenAi left the agent off");
  }
  return settings.executor;
}

/**
 * `run_script` over the outline test workflow, under the tool's own limits: a
 * script that removes step 1 through the builder and returns the steps left.
 */
const editThroughRunScript = Effect.gen(function* () {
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
  const toolkit = yield* session.scriptToolkit(providerExecutor());
  const results = yield* toolkit
    .handle("run_script", {
      source: "await remove(1);\nreturn (await workflow()).steps.length;",
    })
    .pipe(Effect.flatMap(Stream.runCollect));
  const last = Array.from(results).at(-1);
  const latest = yield* session.draft.latest;
  return {
    isFailure: last?.isFailure ?? true,
    answer: last?.encodedResult ?? null,
    revision: latest.revision,
    nodesRemoved: heroGraph().nodes.length - latest.document.nodes.length,
  };
}).pipe(Effect.orDie);

/**
 * The same interpreter alone, on a memory limit and a clock or check budget
 * small enough that a runaway script stops in about a second.
 */
function stopped(input: {
  readonly source: string;
  readonly timeoutMs: number;
  readonly maxInterruptChecks: number;
}): Effect.Effect<ScriptExecuteResult> {
  const executor = makeQuickJsExecutor(workerdQuickJsInterpreter, {
    ...DEFAULT_QUICKJS_LIMITS,
    timeoutMs: input.timeoutMs,
    maxInterruptChecks: input.maxInterruptChecks,
    memoryLimitBytes: 4 * 1024 * 1024,
  });
  return Effect.promise(() =>
    executor.execute(`async () => {${input.source}\n}`, [])
  );
}

const RUNAWAY = "while (true) {}";

const routes: Record<string, Effect.Effect<unknown>> = {
  "/edit": editThroughRunScript,
  // The clock has a minute, so only the check budget can stop the loop.
  "/loop-checks": stopped({
    source: RUNAWAY,
    timeoutMs: 60_000,
    maxInterruptChecks: 5_000,
  }),
  // The check budget is far off, so the clock stops the loop wherever it
  // advances during execution.
  "/loop-clock": stopped({
    source: RUNAWAY,
    timeoutMs: 500,
    maxInterruptChecks: 1_000_000,
  }),
  "/memory": stopped({
    source:
      "const parts = []; while (true) { parts.push('x'.repeat(1024) + parts.length); }",
    timeoutMs: 5_000,
    maxInterruptChecks: 1_000_000,
  }),
};

export default {
  async fetch(request: Request): Promise<Response> {
    const route = routes[new URL(request.url).pathname];
    if (route === undefined) {
      return new Response("Not found", { status: 404 });
    }
    return Response.json(await Effect.runPromise(route));
  },
};
