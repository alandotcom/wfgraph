import { Effect, Exit } from "effect";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ScriptRunInput } from "@wfgraph/agent/script/sandbox";
import { nodeScriptSandbox } from "#src/backend/agent/quickjs-sandbox-node";

function sandboxRun(input: Partial<ScriptRunInput> & { source: string }) {
  return nodeScriptSandbox.run({
    prelude: "",
    hostFunctions: {},
    memoryLimitBytes: 16 * 1024 * 1024,
    timeoutMs: 1000,
    maxInterruptChecks: 1_000_000,
    ...input,
  });
}

function runScript(input: Partial<ScriptRunInput> & { source: string }) {
  return Effect.runPromise(sandboxRun(input));
}

describe("nodeScriptSandbox", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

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

  it("keeps no memory for a host call once it has answered", async () => {
    // Each call that kept its answer would hold about 56 bytes, so 200,000
    // calls would need more than the 4 MB this run is given.
    let calls = 0;
    const outcome = await runScript({
      source: "for (let i = 0; i < 200000; i++) ping(i);\nreturn 'done';",
      hostFunctions: {
        ping: () => {
          calls += 1;
          return { ok: true, value: null };
        },
      },
      memoryLimitBytes: 4 * 1024 * 1024,
      timeoutMs: 60_000,
      maxInterruptChecks: Number.MAX_SAFE_INTEGER,
    });

    expect(outcome).toEqual({ status: "returned", value: "done" });
    expect(calls).toBe(200_000);
  });

  it("stops on its memory limit when the interpreter runs out of memory inside a host call", async () => {
    // The host's answer is larger than the memory left, so the interpreter
    // fails while turning that answer into a guest string, and the script
    // cannot catch that failure.
    await expect(
      runScript({
        source:
          "try { return big().length; } catch (error) { return 'caught'; }",
        hostFunctions: {
          big: () => ({ ok: true, value: "x".repeat(8 * 1024 * 1024) }),
        },
        memoryLimitBytes: 4 * 1024 * 1024,
      })
    ).resolves.toEqual({ status: "limit", limit: "memory" });
  });

  it("refuses a host call whose arguments nest more than 64 levels, without calling the host", async () => {
    let calls = 0;
    const outcome = await runScript({
      source: `const nested = (depth) => { let v = "leaf"; for (let i = 0; i < depth; i++) v = [v]; return v; };
f(nested(64));
try { f(nested(1000)); } catch (error) { return error.message; }
return "not refused";`,
      hostFunctions: {
        f: () => {
          calls += 1;
          return { ok: true, value: null };
        },
      },
    });

    expect(outcome).toEqual({
      status: "returned",
      value:
        "The arguments of this call nest more than 64 levels deep. Pass flatter values.",
    });
    expect(calls).toBe(1);
  });

  it("ends a script whose returned value nests more than 64 levels as thrown", async () => {
    const nested = (depth: number) =>
      `let v = "leaf"; for (let i = 0; i < ${depth}; i++) v = [v]; return v;`;

    await expect(runScript({ source: nested(64) })).resolves.toMatchObject({
      status: "returned",
    });
    await expect(runScript({ source: nested(1000) })).resolves.toEqual({
      status: "threw",
      name: "Error",
      message:
        "The script returned a value nested more than 64 levels deep. Return a flatter value.",
    });
  });

  // QuickJS recursion inside the interpreter runs out of V8's native stack
  // before QuickJS's own guard trips, and V8 raises a RangeError out of the
  // WebAssembly call rather than a JSException. Where the stack runs out
  // depends on how deep the test runner's own stack already is: the host
  // case ends either in the interpreter or in the host callback, whose
  // refusal the script throws, and both say the code nests too deeply.
  it.each([
    [
      "serializes a value nested 50,000 levels",
      "let v = []; for (let i = 0; i < 50000; i++) v = [v]; return JSON.stringify(v).length;",
    ],
    [
      "returns a value nested 50,000 levels",
      "let v = []; for (let i = 0; i < 50000; i++) v = [v]; return v;",
    ],
    [
      "recurses 100,000 calls deep",
      "function down(n) { return n === 0 ? 0 : 1 + down(n - 1); }\nreturn down(100000);",
    ],
    [
      "calls the host from 100,000 calls deep",
      "function down(n) { ping(); return n === 0 ? 0 : 1 + down(n - 1); }\nreturn down(100000);",
    ],
  ])(
    "ends a script that %s as thrown, without dying",
    async (_name, source) => {
      await expect(
        runScript({
          source,
          hostFunctions: { ping: () => ({ ok: true, value: null }) },
          maxInterruptChecks: Number.MAX_SAFE_INTEGER,
          timeoutMs: 60_000,
        })
      ).resolves.toMatchObject({
        status: "threw",
        message: expect.stringContaining("too deeply"),
      });
    }
  );

  // A deployed Cloudflare Worker does not advance Date.now() while a request
  // runs, so the check budget is all that stops a loop of host calls there.
  it.each([
    ["a loop of host calls", "for (;;) f();"],
    [
      "a loop that catches each refused host call",
      "for (;;) { try { f(); } catch (error) {} }",
    ],
  ])(
    "stops %s on its check budget when the clock is frozen",
    async (_name, source) => {
      vi.spyOn(Date, "now").mockReturnValue(1_700_000_000_000);
      let calls = 0;
      const outcome = await runScript({
        source,
        hostFunctions: {
          f: () => {
            calls += 1;
            return { ok: true, value: null };
          },
        },
        timeoutMs: 5_000,
        maxInterruptChecks: 50_000,
      });

      expect(outcome).toEqual({ status: "limit", limit: "steps" });
      // Each host call spends 100 of the 50,000 checks.
      expect(calls).toBeGreaterThan(400);
      expect(calls).toBeLessThanOrEqual(500);
    }
  );

  it("refuses a host call made after the deadline, and ends the run on time", async () => {
    // Each host call takes one second on this clock, which no guest
    // instruction sees advance.
    let now = 1_700_000_000_000;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    const deadline = now + 5_000;
    const callTimes: number[] = [];
    const outcome = await runScript({
      source: "for (;;) { try { f(); } catch (error) {} }",
      hostFunctions: {
        f: () => {
          callTimes.push(now);
          now += 1_000;
          return { ok: true, value: null };
        },
      },
      timeoutMs: 5_000,
      maxInterruptChecks: Number.MAX_SAFE_INTEGER,
    });

    expect(outcome).toEqual({ status: "limit", limit: "time" });
    expect(callTimes).toHaveLength(6);
    expect(callTimes.every((time) => time <= deadline)).toBe(true);
  });

  it("refuses a host call whose arguments are longer than 50,000 characters, without calling the host", async () => {
    const lengths: number[] = [];
    const outcome = await runScript({
      source: `f("x".repeat(49000));
try { f("x".repeat(50001)); } catch (error) { return error.message; }
return "not refused";`,
      hostFunctions: {
        f: (values) => {
          lengths.push(String(values[0]).length);
          return { ok: true, value: null };
        },
      },
    });

    expect(outcome).toEqual({
      status: "returned",
      value:
        "The arguments of this call are longer than 50000 characters as JSON. Pass less in one call.",
    });
    expect(lengths).toEqual([49_000]);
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
