import { Effect, Option, Stream } from "effect";
import { describe, expect, it } from "@effect/vitest";
import { fixtureCatalog } from "@wfgraph/agent/tools/catalog-fixture";
import {
  type WfGraphOperation,
  WfGraphOperations,
} from "@wfgraph/shared/authorization/operations";
import { nodeScriptExecutor } from "#src/backend/agent/quickjs-executor-node";
import {
  ALL_AGENT_TOOLS_ALLOWED,
  deniedAgentTools,
} from "#src/backend/agent/tool-permissions";
import { makeAgentToolSession } from "#src/backend/agent/tool-session";

describe("makeAgentToolSession", () => {
  it.effect("numbers its draft's revisions from the opening graph", () =>
    Effect.gen(function* () {
      const session = yield* makeAgentToolSession({
        denied: ALL_AGENT_TOOLS_ALLOWED,
        document: { nodes: [], edges: [] },
        catalog: { actions: [], entities: [], events: [], integrations: [] },
        integrations: [],
        validateDraft: () => ({
          draftValid: true,
          structuralIssues: [],
          publishBlockers: [],
          warnings: [],
        }),
      });
      yield* session.draft.update(() => ({
        nodes: [
          {
            id: "entry",
            type: "lifecycle",
            position: { x: 0, y: 0 },
            data: { label: "Lifecycle", type: "lifecycle", config: {} },
          },
        ],
        edges: [],
      }));

      const revision = yield* session.draft.latest;
      expect(revision).toEqual({
        revision: 1,
        document: {
          nodes: [
            {
              id: "entry",
              type: "lifecycle",
              position: { x: 0, y: 0 },
              data: { label: "Lifecycle", type: "lifecycle", config: {} },
            },
          ],
          edges: [],
        },
      });
    })
  );
});

/** The operator's Connection ids in the session below, which no answer may carry to a caller lacking integration.getAll. */
const CONNECTION_IDS = ["conn-secret-slack", "conn-secret-linear"];

/**
 * Calls every catalog and read builder function, and two writes so the answer
 * also carries a change summary, validation and the step list. Each call that
 * throws answers its message, so a refused function does not end the script.
 */
const EVERY_FUNCTION_SCRIPT = `
const answers = {};
const attempt = async (name, call) => {
  try { answers[name] = await call(); } catch (error) { answers[name] = String(error.message); }
};
await attempt("actions", () => actions());
await attempt("action", async () => Promise.all((await actions()).map((found) => action(found.id))));
await attempt("events", () => events());
await attempt("event", async () => Promise.all((await events()).map((found) => event(found.name))));
await attempt("integrations", () => integrations());
await attempt("setStart", () => setStart({ events: ["applicant.created"] }));
await attempt("add", () => add("slack/send-message", { label: "Notify", after: start, config: { channel: "#hiring", text: "Hi" } }));
await attempt("workflow", () => workflow());
await attempt("step", () => step(1));
await attempt("readable", () => readable(1));
await attempt("ref", () => start.ref("email"));
await attempt("validate", () => validate());
return answers;`;

/** What run_script answers a caller granted `granted`, with every Start Event owned by Slack. */
const runEveryFunction = (granted: readonly WfGraphOperation[]) =>
  Effect.gen(function* () {
    const denied = yield* Effect.promise(() =>
      deniedAgentTools(async (operation) => granted.includes(operation))
    );
    const session = yield* makeAgentToolSession({
      denied,
      document: { nodes: [], edges: [] },
      catalog: {
        ...fixtureCatalog,
        events: fixtureCatalog.events.map((event) => ({
          ...event,
          integration: "slack",
        })),
      },
      integrations: [
        { id: "conn-secret-slack", type: "slack" },
        { id: "conn-secret-linear", type: "linear" },
      ],
      validateDraft: () => ({
        draftValid: true,
        structuralIssues: [],
        publishBlockers: [],
        warnings: [],
      }),
    });
    const toolkit = yield* session.scriptToolkit(nodeScriptExecutor);
    const last = yield* Stream.runLast(
      yield* toolkit.handle(
        "run_script",
        { source: EVERY_FUNCTION_SCRIPT },
        "call-1"
      )
    );
    return Option.getOrUndefined(last)?.encodedResult;
  });

describe("a script run by a caller without integration.getAll", () => {
  const { workflowGetById, workflowUpdate, integrationGetAll } =
    WfGraphOperations;

  // The second caller's writes run, so its answer also carries the change
  // summary, the validation result and the step list.
  it.effect.each([
    ["no grant", [], false],
    [
      "the workflow read and update grants",
      [workflowGetById, workflowUpdate],
      true,
    ],
  ] as const)(
    "answers no Connection id to a caller with %s",
    ([, granted, changedGraph]) =>
      Effect.gen(function* () {
        const answer = yield* runEveryFunction(granted);
        const text = JSON.stringify(answer);

        expect(answer).toMatchObject({ changedGraph });

        expect(text).toContain("does not have permission for this function");
        for (const id of CONNECTION_IDS) {
          expect(text).not.toContain(id);
        }
      })
  );

  it.effect(
    "answers an action's Connection ids to a caller granted integration.getAll",
    () =>
      Effect.gen(function* () {
        const answer = yield* runEveryFunction([
          workflowGetById,
          workflowUpdate,
          integrationGetAll,
        ]);

        expect(answer).toMatchObject({
          changedGraph: true,
          result: {
            action: expect.arrayContaining([
              expect.objectContaining({
                id: "slack/send-message",
                connectionIds: ["conn-secret-slack"],
              }),
            ]),
            event: expect.arrayContaining([
              expect.objectContaining({ connectionIds: ["conn-secret-slack"] }),
            ]),
          },
        });
      })
  );
});
