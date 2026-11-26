import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { unstable_startWorker } from "wrangler";

/**
 * Runs scripts on the Worker build of the QuickJS executor inside workerd, the
 * Workers runtime, which wrangler starts locally. wrangler bundles the fixture
 * the way it bundles a host's Worker, so `quickjs-wasi/quickjs.wasm` arrives
 * as the module the runtime compiled, and a runaway script has to be stopped
 * by the interpreter's own interrupt checks.
 */

const fixture = fileURLToPath(
  new URL("quickjs-executor-workerd-fixture.ts", import.meta.url)
);
const tsconfig = fileURLToPath(
  new URL("../../../../../tsconfig.json", import.meta.url)
);

type StartedWorker = Awaited<ReturnType<typeof unstable_startWorker>>;

describe("the QuickJS executor in the Workers runtime", () => {
  let worker: StartedWorker | undefined;

  beforeAll(async () => {
    worker = await unstable_startWorker({
      entrypoint: fixture,
      compatibilityDate: "2026-11-01",
      compatibilityFlags: ["nodejs_compat"],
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

  it("edits the draft through a host function and returns the script's value", async () => {
    await expect(answer("/edit")).resolves.toMatchObject({
      isFailure: false,
      answer: { changedGraph: true, result: expect.any(Number) },
      revision: 1,
      nodesRemoved: 1,
    });
  });

  it("stops a script that never ends on its check budget", async () => {
    await expect(answer("/loop-checks")).resolves.toEqual({
      error: expect.stringMatching(/^The script ran more steps/u),
    });
  }, 30_000);

  // The local runtime advances Date.now() while a script runs, so here the
  // clock stops the loop. A deployed Worker's clock stands still during
  // execution, which is why the check budget exists; this test cannot see that.
  it("stops a script that never ends on its clock", async () => {
    await expect(answer("/loop-clock")).resolves.toEqual({
      error:
        "The script ran longer than its 0.5-second limit and was stopped. Look for a loop that never ends.",
    });
  }, 30_000);

  it("stops a script that allocates past its memory limit", async () => {
    await expect(answer("/memory")).resolves.toEqual({
      error: "The script used more than its 4 MB memory limit and was stopped.",
    });
  }, 30_000);
});
