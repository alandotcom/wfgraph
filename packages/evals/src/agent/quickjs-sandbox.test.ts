import { Effect, Exit } from "effect";
import { describe, expect, it } from "vitest";
import {
  ScriptSandbox,
  type ScriptRunInput,
} from "@wfgraph/agent/script/sandbox";
import { QuickJsScriptSandbox } from "#src/agent/quickjs-sandbox";

function sandboxRun(input: Partial<ScriptRunInput> & { source: string }) {
  return Effect.gen(function* () {
    const sandbox = yield* ScriptSandbox;
    return yield* sandbox.run({
      prelude: "",
      hostFunctions: {},
      memoryLimitBytes: 16 * 1024 * 1024,
      timeoutMs: 1000,
      maxInterruptChecks: 1_000_000,
      ...input,
    });
  }).pipe(Effect.provide(QuickJsScriptSandbox));
}

function runScript(input: Partial<ScriptRunInput> & { source: string }) {
  return Effect.runPromise(sandboxRun(input));
}

describe("QuickJsScriptSandbox", () => {
  it("answers the value the script returns, as JSON", async () => {
    await expect(
      runScript({ source: "return { total: 1 + 2, items: ['a'] };" })
    ).resolves.toEqual({
      status: "returned",
      value: { total: 3, items: ["a"] },
    });
  });

  it("answers no value for a script that returns nothing", async () => {
    await expect(runScript({ source: "const a = 1;" })).resolves.toEqual({
      status: "returned",
    });
  });

  it("gives the script no fetch, process, require, timers or console", async () => {
    await expect(
      runScript({
        source:
          "return [typeof fetch, typeof process, typeof require, typeof setTimeout, typeof console];",
      })
    ).resolves.toEqual({
      status: "returned",
      value: ["undefined", "undefined", "undefined", "undefined", "undefined"],
    });
  });

  it("passes JSON arguments to a host function and its value back", async () => {
    const calls: unknown[] = [];
    const outcome = await runScript({
      source: "return add({ a: 2, skip: undefined }, 3);",
      hostFunctions: {
        add: (values) => {
          calls.push(values);
          return { ok: true, value: "done" };
        },
      },
    });
    expect(calls).toEqual([[{ a: 2 }, 3]]);
    expect(outcome).toEqual({ status: "returned", value: "done" });
  });

  it("throws a host refusal inside the script at the script's line", async () => {
    await expect(
      runScript({
        source: "const a = 1;\nconst b = 2;\nrefuse();\nreturn a;",
        hostFunctions: {
          refuse: () => ({ ok: false, message: "That call was refused." }),
        },
      })
    ).resolves.toEqual({
      status: "threw",
      name: "Error",
      message: "That call was refused.",
      line: 3,
    });
  });

  it("lets the script catch a host refusal and carry on", async () => {
    await expect(
      runScript({
        source:
          "try { refuse(); } catch (error) { return error.message; }\nreturn 'not reached';",
        hostFunctions: {
          refuse: () => ({ ok: false, message: "No." }),
        },
      })
    ).resolves.toEqual({ status: "returned", value: "No." });
  });

  it("names the line of an error the script's own code raises", async () => {
    await expect(
      runScript({ source: "const a = null;\n\nreturn a.missing;" })
    ).resolves.toMatchObject({ status: "threw", name: "TypeError", line: 3 });
  });

  it("names the line of a syntax error", async () => {
    await expect(
      runScript({ source: "const a = 1;\nconst = 2;" })
    ).resolves.toMatchObject({ status: "threw", name: "SyntaxError", line: 2 });
  });

  it("runs the prelude before the script, with the host functions in reach", async () => {
    await expect(
      runScript({
        prelude: "globalThis.twice = (value) => double(value);",
        source: "return twice(4);",
        hostFunctions: {
          double: (values) => ({ ok: true, value: Number(values[0]) * 2 }),
        },
      })
    ).resolves.toEqual({ status: "returned", value: 8 });
  });

  it("stops a script that runs past its deadline", async () => {
    await expect(
      runScript({ source: "while (true) {}", timeoutMs: 50 })
    ).resolves.toEqual({ status: "limit", limit: "time" });
  });

  it("stops a script that runs past its check budget, even with time to spare", async () => {
    await expect(
      runScript({
        source: "while (true) {}",
        timeoutMs: 60_000,
        maxInterruptChecks: 5,
      })
    ).resolves.toEqual({ status: "limit", limit: "steps" });
  });

  it("stops a script that allocates past its memory limit", async () => {
    await expect(
      runScript({
        source:
          "const parts = []; while (true) { parts.push('x'.repeat(1024) + parts.length); }",
        memoryLimitBytes: 4 * 1024 * 1024,
      })
    ).resolves.toEqual({ status: "limit", limit: "memory" });
  });

  it("dies when a host function throws instead of answering", async () => {
    const exit = await Effect.runPromiseExit(
      sandboxRun({
        source: "broken();",
        hostFunctions: {
          broken: () => {
            throw new Error("host bug");
          },
        },
      })
    );
    expect(Exit.hasDies(exit)).toBe(true);
  });
});
