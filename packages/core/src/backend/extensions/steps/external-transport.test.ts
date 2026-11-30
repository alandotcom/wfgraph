/**
 * That a step's HTTP calls read `globalThis.fetch` at the moment they are made.
 *
 * `FetchHttpClient.Fetch` is a `Context.Reference`, whose default is computed
 * once and kept for the life of the process. Effect's fetch client has read the
 * global per request without resolving that default since effect 4.1.6; before
 * it, the first stub a suite installed served every later case. Two runs against
 * two stubs say the lookup still happens per call.
 */

import { Effect, Schema } from "effect";
import { HttpClient } from "effect/http";
import { afterEach, describe, expect, it } from "vitest";
import { stubStepEnvironment } from "#src/backend/lib/effect/test-layers";
import { defineStep } from "#src/backend/extensions/steps/define-step";

const realFetch = globalThis.fetch;

function stubFetch(body: unknown): void {
  globalThis.fetch = (() =>
    Promise.resolve(Response.json(body))) as typeof fetch;
}

afterEach(() => {
  globalThis.fetch = realFetch;
});

const step = defineStep({
  label: "Fetch",
  description: "Reads a thing over HTTP",
  category: "Demo",
  input: Schema.Struct({ url: Schema.String }),
  output: Schema.Struct({ id: Schema.String }),
  configFields: [
    { key: "url", label: "URL", type: "template-input", required: true },
  ],
  handler: Effect.fn(function* (bag) {
    const client = yield* HttpClient.HttpClient;
    const response = yield* client.get(bag.input.url).pipe(Effect.orDie);
    const body = yield* response.json.pipe(Effect.orDie);

    return { id: String((body as { id: unknown }).id) };
  }),
});

const stepEffect = step.implement("demo/fetch")(stubStepEnvironment());
const run = (input: Record<string, unknown>) =>
  Effect.runPromise(stepEffect(input));

const CONTEXT = {
  executionId: "exec_1",
  nodeId: "n1",
  nodeName: "Fetch",
  nodeType: "action",
  runMode: "live",
};

describe("the transport a step's handler runs with", () => {
  it("reaches whichever fetch is installed when the step runs", async () => {
    stubFetch({ id: "first" });
    expect(
      await run({ url: "https://example.test/thing", _context: CONTEXT })
    ).toEqual({ success: true, data: { id: "first" } });

    stubFetch({ id: "second" });
    expect(
      await run({ url: "https://example.test/thing", _context: CONTEXT })
    ).toEqual({ success: true, data: { id: "second" } });
  });
});
