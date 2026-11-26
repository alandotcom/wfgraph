import { fileURLToPath } from "node:url";
import type { DynamicWorkerExecutor } from "@cloudflare/codemode";
import {
  afterAll,
  beforeAll,
  describe,
  expect,
  expectTypeOf,
  it,
} from "vitest";
import { unstable_startWorker } from "wrangler";
import type { ScriptExecutor } from "@wfgraph/agent/script/executor";

/**
 * Runs `run_script` on Cloudflare's `DynamicWorkerExecutor` inside workerd,
 * the Workers runtime, which wrangler starts locally with a Worker Loader
 * binding. Each script runs in a Dynamic Worker of its own, so these cases
 * check the builder prelude and the host's wrappers on an executor wfgraph
 * did not write.
 */

const fixture = fileURLToPath(
  new URL("dynamic-worker-executor-workerd-fixture.ts", import.meta.url)
);
const tsconfig = fileURLToPath(
  new URL("../../../../../tsconfig.json", import.meta.url)
);

const KEPT =
  "Nothing the script did was kept: the workflow is as it was before this script ran.";

const unawaited = (name: string) =>
  `${name}() returns a promise, and the script used it without await. Write await before the call: await ${name}(...). ${KEPT}`;

type StartedWorker = Awaited<ReturnType<typeof unstable_startWorker>>;

describe("run_script on DynamicWorkerExecutor in the Workers runtime", () => {
  let worker: StartedWorker | undefined;

  beforeAll(async () => {
    worker = await unstable_startWorker({
      entrypoint: fixture,
      compatibilityDate: "2026-11-01",
      compatibilityFlags: ["nodejs_compat"],
      bindings: { LOADER: { type: "worker_loader" } },
      build: { tsconfig },
      dev: {
        server: { port: 0 },
        inspector: false,
        persist: false,
        watch: false,
        logLevel: "warn",
      },
    });
    await worker.ready;
  }, 60_000);

  afterAll(async () => {
    await worker?.dispose();
  });

  async function answer(path: string): Promise<unknown> {
    if (worker === undefined) {
      throw new Error("The Worker did not start");
    }
    const response = await worker.fetch(`http://executor.test${path}`);
    expect(response.status).toBe(200);
    return await response.json();
  }

  it("is a ScriptExecutor with no adapter", () => {
    expectTypeOf<DynamicWorkerExecutor>().toExtend<ScriptExecutor>();
  });

  it("adds and connects steps, with references in a template literal", async () => {
    const outcome = await answer("/edit");
    expect(outcome).toMatchObject({
      isFailure: false,
      answer: {
        changedGraph: true,
        result: ["Score applicant", "Notify recruiting"],
      },
      revision: 1,
    });
    expect(outcome).toMatchObject({
      texts: [
        expect.stringMatching(
          /^Applicant \{\{@[^:]+:Lifecycle\.email\}\} scored \{\{@[^:]+:Score applicant\.score\}\}$/u
        ),
      ],
    });
  }, 30_000);

  it("lets a script catch a refused builder function and carry on", async () => {
    await expect(answer("/refused-caught")).resolves.toMatchObject({
      isFailure: false,
      answer: {
        result:
          "The person using the editor does not have permission for this function. Tell them what it would need, and continue without it.",
      },
    });
  }, 30_000);

  it.each([
    ["reads a property of", "/no-await-read", "actions"],
    ["puts in a template literal", "/no-await-text", "actions"],
    ["passes to a builder function", "/no-await-argument", "events"],
    ["returns without awaiting", "/no-await-return", "actions"],
  ])(
    "fails a script that %s a call made without await",
    async (_name, path, name) => {
      await expect(answer(path)).resolves.toMatchObject({
        isFailure: true,
        answer: { reason: unawaited(name) },
        revision: 0,
      });
    },
    30_000
  );

  it.each([
    ["awaits one call", "/foreach-one-await", "update"],
    ["reads, then edits", "/foreach-two-awaits", "step"],
  ])(
    "fails a script that returns while a forEach callback that %s is still running",
    async (_name, path, name) => {
      await expect(answer(path)).resolves.toMatchObject({
        isFailure: true,
        answer: {
          reason: `${name}() was still running when the script returned. Await every builder call before the script ends, and use for...of in place of forEach with an async function. ${KEPT}`,
        },
        revision: 0,
      });
    },
    30_000
  );

  it("keeps the edits of async callbacks the script awaits with Promise.all", async () => {
    await expect(answer("/promise-all")).resolves.toMatchObject({
      isFailure: false,
      answer: { changedGraph: true, result: "done" },
      revision: 1,
      descriptions: ["Checked", "Checked"],
    });
  }, 30_000);

  it.each([
    ["a toJSON in the returned value", "/to-json", unawaited("setStart")],
    [
      "a forEach callback after a few microtasks",
      "/after-return",
      `setStart() was called after the script returned. Await every async function the script starts before the script ends. ${KEPT}`,
    ],
    [
      "a two-stage chain the script left running",
      "/after-return-two-stages",
      `workflow() was called after the script returned. Await every async function the script starts before the script ends. ${KEPT}`,
    ],
  ])(
    "fails a script whose builder call comes from %s, and keeps nothing",
    async (_name, path, reason) => {
      await expect(answer(path)).resolves.toMatchObject({
        isFailure: true,
        answer: { reason },
        revision: 0,
      });
    },
    30_000
  );

  it("fails a script that throws, with the error's message, and keeps nothing", async () => {
    await expect(answer("/thrown")).resolves.toMatchObject({
      isFailure: true,
      answer: { reason: `step 2 has no output named total ${KEPT}` },
      revision: 0,
    });
  }, 30_000);

  it("fails a script that does not parse, with the executor's rejection", async () => {
    await expect(answer("/syntax")).resolves.toMatchObject({
      isFailure: true,
      answer: {
        reason: expect.stringMatching(
          /^Failed to start Worker:\s+Uncaught SyntaxError: [\s\S]* Nothing the script did was kept/u
        ),
      },
      revision: 0,
    });
  }, 30_000);
});
