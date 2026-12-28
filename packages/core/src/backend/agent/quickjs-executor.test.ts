import { JSValueHandle } from "quickjs-wasi";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ScriptExecuteResult } from "@wfgraph/agent/script/executor";
import { omitUndefined } from "@wfgraph/shared/utils/omit-undefined";
import {
  DEFAULT_QUICKJS_LIMITS,
  makeQuickJsExecutor,
  type QuickJsLimits,
} from "#src/backend/agent/quickjs-executor";
import { nodeQuickJsInterpreter } from "#src/backend/agent/quickjs-executor-node";

type HostFns = Record<string, (...args: unknown[]) => Promise<unknown>>;

/**
 * Runs `source` as the body of an async function on a QuickJS executor, with
 * `fns` as the provider `host` and `prelude` as its prelude, under limits
 * small enough for a test.
 */
function runScript(input: {
  readonly source: string;
  readonly fns?: HostFns;
  readonly prelude?: string;
  readonly limits?: Partial<QuickJsLimits>;
}): Promise<ScriptExecuteResult> {
  const executor = makeQuickJsExecutor(nodeQuickJsInterpreter, {
    ...DEFAULT_QUICKJS_LIMITS,
    memoryLimitBytes: 16 * 1024 * 1024,
    timeoutMs: 1000,
    maxInterruptChecks: 1_000_000,
    ...input.limits,
  });
  return executor.execute(`async () => {${input.source}\n}`, [
    omitUndefined({
      name: "host",
      fns: input.fns ?? {},
      prelude: input.prelude,
    }),
  ]);
}

const answering = (value: unknown) => async (): Promise<unknown> => value;

describe("the QuickJS executor", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("answers the value the code returns", async () => {
    await expect(
      runScript({ source: "return { total: 1 + 2, items: ['a'] };" })
    ).resolves.toEqual({ result: { total: 3, items: ["a"] } });
    await expect(runScript({ source: "return 'text';" })).resolves.toEqual({
      result: "text",
    });
  });

  it("answers no value for code that returns nothing", async () => {
    await expect(runScript({ source: "const a = 1;" })).resolves.toEqual({
      result: undefined,
    });
  });

  it("gives the code no fetch, process, require, timers or console", async () => {
    await expect(
      runScript({
        source:
          "return [typeof fetch, typeof process, typeof require, typeof setTimeout, typeof console];",
      })
    ).resolves.toEqual({
      result: ["undefined", "undefined", "undefined", "undefined", "undefined"],
    });
  });

  it("passes JSON arguments to a provider function and its value back", async () => {
    const calls: unknown[] = [];
    const outcome = await runScript({
      source: "return await host.add({ a: 2, skip: undefined }, 3);",
      fns: {
        add: async (...args) => {
          calls.push(args);
          return "done";
        },
      },
    });
    expect(calls).toEqual([[{ a: 2 }, 3]]);
    expect(outcome).toEqual({ result: "done" });
  });

  it("throws a provider function's rejection inside the code, at the line of the call", async () => {
    await expect(
      runScript({
        source: "const a = 1;\nconst b = 2;\nawait host.refuse();\nreturn a;",
        fns: {
          refuse: () => Promise.reject(new Error("That call was refused.")),
        },
      })
    ).resolves.toEqual({
      result: undefined,
      error: "Line 3: That call was refused.",
    });
  });

  it("lets the code catch a rejection and carry on", async () => {
    await expect(
      runScript({
        source:
          "try { await host.refuse(); } catch (error) { return error.message; }\nreturn 'not reached';",
        fns: { refuse: () => Promise.reject(new Error("No.")) },
      })
    ).resolves.toEqual({ result: "No." });
  });

  it("names the line and kind of an error the code raises, after an await", async () => {
    const outcome = await runScript({
      source: "await host.ping();\nconst a = null;\n\nreturn a.missing;",
      fns: { ping: answering(null) },
    });
    expect(outcome.error).toMatch(/^Line 4: TypeError: /u);
  });

  it("names the line of a syntax error", async () => {
    const outcome = await runScript({ source: "const a = 1;\nconst = 2;" });
    expect(outcome.error).toMatch(/^Line 2: SyntaxError: /u);
  });

  it("runs the prelude before the code, with the provider in reach", async () => {
    await expect(
      runScript({
        prelude: "globalThis.twice = (value) => host.double(value);",
        source: "return await twice(4);",
        fns: { double: async (value) => Number(value) * 2 },
      })
    ).resolves.toEqual({ result: 8 });
  });

  it("refuses a provider that is not a distinct JavaScript identifier", async () => {
    const executor = makeQuickJsExecutor(nodeQuickJsInterpreter);
    await expect(
      executor.execute("async () => 1", [{ name: "not valid", fns: {} }])
    ).resolves.toEqual({
      result: undefined,
      error:
        'The provider name "not valid" is not a distinct JavaScript identifier.',
    });
  });

  it("ends code that waits on a promise nothing can settle", async () => {
    await expect(
      runScript({ source: "await new Promise(() => {});" })
    ).resolves.toEqual({
      result: undefined,
      error:
        "The script waited on a promise that nothing settles, so it was stopped. Await only builder calls, and promises the script resolves itself.",
    });
  });

  it.each([
    ["made before it returned", "host.never();\nreturn 1;"],
    [
      "made in a later microtask",
      "Promise.resolve().then(() => host.never());\nreturn 1;",
    ],
  ])(
    "fails code that returns while a call it did not await is open, %s",
    async (_name, source) => {
      await expect(
        runScript({ source, fns: { never: () => new Promise(() => {}) } })
      ).resolves.toEqual({
        result: undefined,
        error:
          "The script returned while never() was still running. Await every call before the script returns.",
      });
    }
  );

  it("stops code that awaits a call past its deadline", async () => {
    await expect(
      runScript({
        source: "await host.never();",
        fns: { never: () => new Promise(() => {}) },
        limits: { timeoutMs: 50 },
      })
    ).resolves.toEqual({
      result: undefined,
      error:
        "The script ran longer than its 0.05-second limit and was stopped. Look for a loop that never ends.",
    });
  });

  it("stops code that runs past its deadline", async () => {
    await expect(
      runScript({ source: "while (true) {}", limits: { timeoutMs: 50 } })
    ).resolves.toEqual({
      result: undefined,
      error:
        "The script ran longer than its 0.05-second limit and was stopped. Look for a loop that never ends.",
    });
  });

  it("stops code that runs past its check budget, even with time to spare", async () => {
    const outcome = await runScript({
      source: "while (true) {}",
      limits: { timeoutMs: 60_000, maxInterruptChecks: 5 },
    });
    expect(outcome.error).toMatch(
      /^The script ran more steps, or made more builder calls, than one script is allowed/u
    );
  });

  it("stops code that allocates past its memory limit", async () => {
    await expect(
      runScript({
        source:
          "const parts = []; while (true) { parts.push('x'.repeat(1024) + parts.length); }",
        limits: { memoryLimitBytes: 4 * 1024 * 1024 },
      })
    ).resolves.toEqual({
      result: undefined,
      error: "The script used more than its 4 MB memory limit and was stopped.",
    });
  });

  it("keeps no memory for a provider call once it has answered", async () => {
    // Each call that kept its answer or its promise would hold memory, so
    // 200,000 calls would need more than the 4 MB this run is given.
    let calls = 0;
    const outcome = await runScript({
      source:
        "for (let i = 0; i < 200000; i++) await host.ping(i);\nreturn 'done';",
      fns: {
        ping: async () => {
          calls += 1;
          return null;
        },
      },
      limits: {
        memoryLimitBytes: 4 * 1024 * 1024,
        timeoutMs: 60_000,
        maxInterruptChecks: Number.MAX_SAFE_INTEGER,
      },
    });

    expect(outcome).toEqual({ result: "done" });
    expect(calls).toBe(200_000);
  }, 60_000);

  it("stops on its memory limit when the interpreter runs out of memory reading an answer", async () => {
    // The answer is larger than the memory left, so the interpreter fails
    // while turning it into a guest string, and the code cannot catch that.
    await expect(
      runScript({
        source:
          "try { return (await host.big()).length; } catch (error) { return 'caught'; }",
        fns: { big: answering("x".repeat(8 * 1024 * 1024)) },
        limits: { memoryLimitBytes: 4 * 1024 * 1024 },
      })
    ).resolves.toEqual({
      result: undefined,
      error: "The script used more than its 4 MB memory limit and was stopped.",
    });
  });

  it("refuses a call whose arguments nest more than 64 levels, without calling the provider", async () => {
    let calls = 0;
    const outcome = await runScript({
      source: `const nested = (depth) => { let v = "leaf"; for (let i = 0; i < depth; i++) v = [v]; return v; };
await host.f(nested(64));
try { await host.f(nested(1000)); } catch (error) { return error.message; }
return "not refused";`,
      fns: {
        f: async () => {
          calls += 1;
          return null;
        },
      },
    });

    expect(outcome).toEqual({
      result:
        "The arguments of this call nest more than 64 levels deep. Pass flatter values.",
    });
    expect(calls).toBe(1);
  });

  it("ends code whose returned value nests more than 64 levels", async () => {
    const nested = (depth: number) =>
      `let v = "leaf"; for (let i = 0; i < ${depth}; i++) v = [v]; return v;`;

    await expect(runScript({ source: nested(64) })).resolves.toMatchObject({
      result: expect.anything(),
    });
    await expect(runScript({ source: nested(1000) })).resolves.toEqual({
      result: undefined,
      error:
        "The script returned a value nested more than 64 levels deep. Return a flatter value.",
    });
  });

  // QuickJS's stack guard raises a RangeError inside the interpreter before
  // V8's native stack runs out, so a script can also catch it and carry on.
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
      "calls a provider from 100,000 calls deep",
      "function down(n) { host.ping(); return n === 0 ? 0 : 1 + down(n - 1); }\nreturn down(100000);",
    ],
  ])(
    "ends code that %s with a reason, without dying",
    async (_name, source) => {
      const outcome = await runScript({
        source,
        fns: { ping: answering(null) },
        limits: {
          maxInterruptChecks: Number.MAX_SAFE_INTEGER,
          timeoutMs: 60_000,
        },
      });
      expect(outcome.error).toContain("too deeply");
    }
  );

  it("names the line that recursed too deep", async () => {
    const outcome = await runScript({
      source: "const x = 1;\nfunction down() { return 1 + down(); }\ndown();",
    });
    expect(outcome.error).toMatch(/^Line 2: RangeError: .* too deeply /u);
  });

  it("lets code catch running out of stack and carry on", async () => {
    const outcome = await runScript({
      source:
        'function down() { return 1 + down(); }\ntry { down(); } catch (error) { await host.ping(); return "carried on"; }',
      fns: { ping: answering(null) },
    });
    expect(outcome).toEqual({ result: "carried on" });
  });

  // A deployed Cloudflare Worker does not advance Date.now() while a request
  // runs, so the check budget is all that stops a loop of host calls there.
  it.each([
    ["a loop of provider calls", "for (;;) await host.f();"],
    [
      "a loop that catches each refused provider call",
      "for (;;) { try { await host.f(); } catch (error) {} }",
    ],
  ])(
    "stops %s on its check budget when the clock is frozen",
    async (_name, source) => {
      vi.spyOn(Date, "now").mockReturnValue(1_700_000_000_000);
      let calls = 0;
      const outcome = await runScript({
        source,
        fns: {
          f: async () => {
            calls += 1;
            return null;
          },
        },
        limits: { timeoutMs: 5_000, maxInterruptChecks: 50_000 },
      });

      expect(outcome.error).toBe(
        "The script ran more steps, or made more builder calls, than one script is allowed (at most 500 builder calls) and was stopped. Look for a loop that never ends, or split the work across scripts."
      );
      // Each host call spends 100 of the 50,000 checks.
      expect(calls).toBeGreaterThan(400);
      expect(calls).toBeLessThanOrEqual(500);
    }
  );

  it("refuses a call made after the deadline, and ends the run on time", async () => {
    // Each call takes one second on this clock, which no guest instruction
    // sees advance.
    let now = 1_700_000_000_000;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    const deadline = now + 5_000;
    const callTimes: number[] = [];
    const outcome = await runScript({
      source: "for (;;) { try { await host.f(); } catch (error) {} }",
      fns: {
        f: async () => {
          callTimes.push(now);
          now += 1_000;
          return null;
        },
      },
      limits: {
        timeoutMs: 5_000,
        maxInterruptChecks: Number.MAX_SAFE_INTEGER,
      },
    });

    expect(outcome.error).toBe(
      "The script ran longer than its 5-second limit and was stopped. Look for a loop that never ends."
    );
    expect(callTimes).toHaveLength(6);
    expect(callTimes.every((time) => time <= deadline)).toBe(true);
  });

  it("refuses a call whose arguments are longer than 50,000 characters, without calling the provider", async () => {
    const lengths: number[] = [];
    const outcome = await runScript({
      source: `await host.f("x".repeat(49000));
try { await host.f("x".repeat(50001)); } catch (error) { return error.message; }
return "not refused";`,
      fns: {
        f: async (value) => {
          lengths.push(String(value).length);
          return null;
        },
      },
    });

    expect(outcome).toEqual({
      result:
        "The arguments of this call are longer than 50000 characters as JSON. Pass less in one call.",
    });
    expect(lengths).toEqual([49_000]);
  });

  it("refuses a call whose function answers a value JSON cannot carry", async () => {
    const cycle: Record<string, unknown> = {};
    cycle.self = cycle;
    const outcome = await runScript({
      source: `const messages = [];
for (const name of ["big", "cycle"]) {
  try { await host[name](); } catch (error) { messages.push(error.message); }
}
return messages;`,
      fns: { big: answering(BigInt(1)), cycle: answering(cycle) },
    });

    expect(outcome).toEqual({
      result: [
        "The host answered this call with a value JSON cannot carry.",
        "The host answered this call with a value JSON cannot carry.",
      ],
    });
  });

  it("describes a thrown error after the code replaced JSON.stringify and String", async () => {
    await expect(
      runScript({
        source:
          'JSON.stringify = () => "nope"; globalThis.String = () => "nope"; throw new TypeError("x");',
      })
    ).resolves.toEqual({ result: undefined, error: "Line 1: TypeError: x" });
  });

  it("answers a generic sentence for a failure whose description the code made unreadable", async () => {
    await expect(
      runScript({
        source:
          'Object.prototype.toJSON = function () { return "nope"; }; throw new Error("x");',
      })
    ).resolves.toEqual({
      result: undefined,
      error: "The script failed with an error that could not be read.",
    });
  });

  it("ends the run when V8 runs out of native stack inside a host call, and calls nothing more", async () => {
    // The first handle read is the call's argument text; failing it the way
    // a deep native stack fails stands in for a call made from deep inside
    // the interpreter.
    vi.spyOn(JSValueHandle.prototype, "toString").mockImplementationOnce(() => {
      throw new RangeError("Maximum call stack size exceeded");
    });
    let calls = 0;
    const outcome = await runScript({
      source:
        'try { await host.ping("x"); } catch (error) {}\nreturn "carried on";',
      fns: {
        ping: async () => {
          calls += 1;
          return null;
        },
      },
    });

    expect(outcome).toEqual({
      result: undefined,
      error:
        "RangeError: The script nested its calls or values too deeply for the interpreter's stack. Replace deep recursion with a loop, and keep values flatter.",
    });
    expect(calls).toBe(0);
  });

  it.each([
    ["text", 'return "x".repeat(1_000_001);'],
    ["a value", "return Array(200_000).fill([1, 2]);"],
  ])(
    "refuses to hand back %s longer than a million characters",
    async (_name, source) => {
      const outcome = await runScript({ source });
      expect(outcome).toEqual({
        result: undefined,
        error: expect.stringMatching(
          /^The script returned \d+ characters, more than the 1000000 this interpreter hands back\. Return fewer fields, or filter the list in the script\.$/u
        ),
      });
    }
  );

  it("refuses a call cleanly when Array.prototype.toJSON turns its arguments into undefined", async () => {
    const outcome = await runScript({
      source: `Array.prototype.toJSON = () => undefined;
try {
  await host.ping("x");
  return "unexpected";
} catch (error) {
  return error.message;
}`,
      fns: { ping: answering("ok") },
    });
    expect(outcome).toEqual({
      result: "The arguments of this call could not be serialized as JSON.",
    });
  });

  it("ends the run on native stack overflow before argument decoding starts", async () => {
    vi.spyOn(JSValueHandle.prototype, "length", "get").mockImplementationOnce(
      () => {
        throw new RangeError("Maximum call stack size exceeded");
      }
    );
    let calls = 0;
    const outcome = await runScript({
      source:
        'try { await host.ping("x"); } catch (error) {}\nreturn "carried on";',
      fns: {
        ping: async () => {
          calls += 1;
          return null;
        },
      },
    });
    expect(outcome).toEqual({
      result: undefined,
      error:
        "RangeError: The script nested its calls or values too deeply for the interpreter's stack. Replace deep recursion with a loop, and keep values flatter.",
    });
    expect(calls).toBe(0);
  });

  it("caps failure text copied out of the interpreter on oversized errors or toJSON overrides", async () => {
    const bigMessage = await runScript({
      source: 'throw new Error("x".repeat(200_000));',
    });
    expect(bigMessage.result).toBeUndefined();
    expect(bigMessage.error?.length).toBeLessThan(5_000);

    const undefinedToJson = await runScript({
      source:
        'Object.prototype.toJSON = function () { return undefined; }; throw new Error("x");',
    });
    expect(undefinedToJson).toEqual({
      result: undefined,
      error: "The script failed with an error that could not be read.",
    });

    const hugeToJson = await runScript({
      source:
        'Object.prototype.toJSON = function () { return "x".repeat(1_000_001); }; throw new Error("x");',
    });
    expect(hugeToJson).toEqual({
      result: undefined,
      error: "The script failed with an error that could not be read.",
    });
  });

  it("accepts code ending in a single-line comment without a trailing newline", async () => {
    const executor = makeQuickJsExecutor(nodeQuickJsInterpreter);
    const outcome = await executor.execute(
      "async () => 42 // trailing comment",
      []
    );
    expect(outcome).toEqual({ result: 42 });
  });

  it("fails a script whose toJSON calls a host function while serializing its return value", async () => {
    let calls = 0;
    const outcome = await runScript({
      source: 'return { toJSON() { host.ping("late"); return "x"; } };',
      fns: {
        ping: async () => {
          calls += 1;
          return null;
        },
      },
    });
    expect(outcome).toEqual({
      result: undefined,
      error:
        "The script returned while ping() was still running. Await every call before the script returns.",
    });
    expect(calls).toBe(0);
  });
});
