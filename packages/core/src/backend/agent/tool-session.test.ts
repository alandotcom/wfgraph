import { Effect } from "effect";
import { describe, expect, it } from "@effect/vitest";
import { ALL_AGENT_TOOLS_ALLOWED } from "#src/backend/agent/tool-permissions";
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
