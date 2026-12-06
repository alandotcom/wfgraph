import { describe, expect, it } from "@effect/vitest";
import { Effect, Exit, Layer } from "effect";
import {
  layerFromDraft,
  makeWorkflowDraft,
  type WorkflowDraftInput,
} from "#src/document";
import { fixtureCatalog } from "#src/tools/catalog-fixture";
import { ALL_BUILDER_FUNCTIONS_ALLOWED } from "#src/script/builder-functions";
import {
  MAX_BUILDER_CALLS,
  runScriptHandlers,
  scriptFailureReason,
} from "#src/script/run-script";
import {
  type ScriptExecuteResult,
  ScriptExecutor,
  type ScriptProvider,
} from "#src/script/executor";

describe("scriptFailureReason", () => {
  it("quotes a short error whole", () => {
    expect(scriptFailureReason("Line 3: TypeError: a is null")).toBe(
      "Line 3: TypeError: a is null Nothing the script did was kept: the workflow is as it was before this script ran."
    );
  });

  it("cuts an error longer than 2000 characters, and says so", () => {
    const reason = scriptFailureReason(`Line 1: ${"x".repeat(8_000_000)}`);

    expect(reason.length).toBeLessThan(2_300);
    expect(reason).toMatch(/^Line 1: x/u);
    expect(reason).toContain(
      "(The error message was 8000008 characters, more than the 2000 this tool answers, so it was cut here.)"
    );
    expect(reason).toContain("Nothing the script did was kept");
  });
});

/**
 * An executor that runs no interpreter: it hands the builder's provider to
 * `run`, in place of a script, and answers what `run` answers.
 */
function executorRunning(
  run: (provider: ScriptProvider) => Promise<ScriptExecuteResult>
): ScriptExecutor {
  return {
    execute: async (_code, providers) => {
      const [provider] = providers;
      if (provider === undefined) {
        throw new Error("run_script passed no provider");
      }
      return await run(provider);
    },
  };
}

const validDraft: WorkflowDraftInput["validateDraft"] = () => ({
  draftValid: true,
  structuralIssues: [],
  publishBlockers: [],
  warnings: [],
});

/** `run_script` over an empty draft, with each script run on `executor`. */
function runOn(
  executor: ScriptExecutor,
  validateDraft: WorkflowDraftInput["validateDraft"] = validDraft
) {
  return Effect.gen(function* () {
    const draft = yield* makeWorkflowDraft({
      document: { nodes: [], edges: [] },
      catalog: fixtureCatalog,
      integrations: [],
      validateUpdate: () => null,
      validateDraft,
    });
    const handlers = yield* Effect.provide(
      runScriptHandlers(ALL_BUILDER_FUNCTIONS_ALLOWED),
      Layer.merge(
        layerFromDraft(draft),
        Layer.succeed(ScriptExecutor, executor)
      )
    );
    return { handlers, draft };
  });
}

/** A provider function by name, which the builder provider always has. */
function fn(provider: ScriptProvider, name: string) {
  const found = provider.fns[name];
  if (found === undefined) {
    throw new Error(`The builder provider has no ${name}`);
  }
  return found;
}

/** The message a rejected call carries. */
async function rejection(call: Promise<unknown>): Promise<string> {
  try {
    await call;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  return "not refused";
}

describe("run_script on an executor", () => {
  it.effect(
    "passes the model's source on the code's first line, inside an async function",
    () =>
      Effect.gen(function* () {
        const codes: string[] = [];
        const { handlers } = yield* runOn({
          execute: async (code) => {
            codes.push(code);
            return { result: '"done"' };
          },
        });

        const answer = yield* handlers.run_script({ source: "return 1;" });

        expect(answer.result).toBe("done");
        expect(codes[0]).toMatch(/^async \(\) => \{.*\{return 1;\n\}/u);
      })
  );

  it.effect(
    "fails a script whose executor rejects, with the rejection's message",
    () =>
      Effect.gen(function* () {
        const { handlers } = yield* runOn({
          execute: () =>
            Promise.reject(
              new Error(
                "Failed to start Worker: Uncaught SyntaxError: Unexpected token ';'"
              )
            ),
        });

        const exit = yield* Effect.exit(
          handlers.run_script({ source: "const = ;" })
        );

        expect(exit).toEqual(
          Exit.fail({
            reason:
              "Failed to start Worker: Uncaught SyntaxError: Unexpected token ';' Nothing the script did was kept: the workflow is as it was before this script ran.",
          })
        );
      })
  );

  it.effect("fails a script whose result is not JSON text", () =>
    Effect.gen(function* () {
      const { handlers } = yield* runOn({
        execute: async () => ({ result: { total: 1 } }),
      });

      const exit = yield* Effect.exit(
        handlers.run_script({ source: "return 1;" })
      );

      expect(exit).toEqual(
        Exit.fail({
          reason:
            "The script's returned value did not reach the host as JSON text. Nothing the script did was kept: the workflow is as it was before this script ran.",
        })
      );
    })
  );

  it.effect(
    "fails a script past the builder call limit, even when it caught the refusal",
    () =>
      Effect.gen(function* () {
        let refusal = "";
        const { handlers, draft } = yield* runOn(
          executorRunning(async (provider) => {
            for (let call = 0; call < MAX_BUILDER_CALLS; call += 1) {
              await fn(provider, "validate")();
            }
            refusal = await rejection(fn(provider, "validate")());
            await fn(
              provider,
              "setStart"
            )({ events: ["applicant.created"] }).catch(() => undefined);
            return { result: '"caught it"' };
          })
        );

        const exit = yield* Effect.exit(
          handlers.run_script({ source: "return 1;" })
        );

        expect(refusal).toContain("at most 500 builder calls");
        expect(Exit.isFailure(exit)).toBe(true);
        expect(JSON.stringify(exit)).toContain(
          "The script ran more steps, or made more builder calls, than one script is allowed (at most 500 builder calls) and was stopped."
        );
        expect((yield* draft.current).nodes).toEqual([]);
      })
  );

  it.effect(
    "refuses arguments that are not JSON, nest too deeply or are too long, without calling the builder",
    () =>
      Effect.gen(function* () {
        const refusals: string[] = [];
        const { handlers, draft } = yield* runOn(
          executorRunning(async (provider) => {
            const setStart = fn(provider, "setStart");
            let nested: unknown = "leaf";
            for (let level = 0; level < 65; level += 1) {
              nested = [nested];
            }
            refusals.push(
              await rejection(setStart({ events: [new Uint8Array(1)] })),
              await rejection(
                setStart({ events: ["applicant.created"], extra: nested })
              ),
              await rejection(setStart({ events: ["x".repeat(50_000)] }))
            );
            return { result: undefined };
          })
        );

        yield* handlers.run_script({ source: "return;" });

        expect(refusals).toEqual([
          "The arguments of this call hold a value JSON cannot carry. Pass text, numbers, true or false, null, arrays and plain objects.",
          "The arguments of this call nest more than 64 levels deep. Pass flatter values.",
          "The arguments of this call are longer than 50000 characters as JSON. Pass less in one call.",
        ]);
        expect((yield* draft.current).nodes).toEqual([]);
      })
  );

  it.effect("answers no call that arrives after the run has settled", () =>
    Effect.gen(function* () {
      let late: ((...args: unknown[]) => Promise<unknown>) | undefined;
      const { handlers, draft } = yield* runOn(
        executorRunning(async (provider) => {
          late = fn(provider, "setStart");
          return { result: undefined };
        })
      );

      yield* handlers.run_script({ source: "return;" });
      const message = yield* Effect.promise(() =>
        rejection(
          late?.({ events: ["applicant.created"] }) ?? Promise.resolve()
        )
      );

      expect(message).toBe(
        "The script had already finished when this call arrived. Await every builder call before the script returns."
      );
      expect((yield* draft.current).nodes).toEqual([]);
    })
  );

  it.effect(
    "refuses a call made just after execute resolves, and keeps nothing",
    () =>
      Effect.gen(function* () {
        let late: Promise<string> | undefined;
        const { handlers, draft } = yield* runOn({
          execute: (_code, providers) =>
            new Promise((resolve) => {
              const [provider] = providers;
              resolve({ result: undefined });
              // Two microtasks on, this runs after run_script's handler on
              // execute's promise and before the Effect awaiting it resumes.
              queueMicrotask(() => {
                queueMicrotask(() => {
                  if (provider !== undefined) {
                    late = rejection(
                      fn(
                        provider,
                        "setStart"
                      )({ events: ["applicant.created"] })
                    );
                  }
                });
              });
            }),
        });

        const answer = yield* handlers.run_script({ source: "return;" });
        const message = yield* Effect.promise(
          () => late ?? Promise.resolve("no call made")
        );

        expect(message).toBe(
          "The script had already finished when this call arrived. Await every builder call before the script returns."
        );
        expect(answer.changedGraph).toBe(false);
        expect((yield* draft.current).nodes).toEqual([]);
      })
  );

  it.effect(
    "answers a host function that throws as a host failure, then dies with the throw",
    () =>
      Effect.gen(function* () {
        const messages: string[] = [];
        const { handlers } = yield* runOn(
          executorRunning(async (provider) => {
            messages.push(await rejection(fn(provider, "validate")()));
            return { result: undefined };
          }),
          () => {
            throw new Error("validator bug");
          }
        );

        const exit = yield* Effect.exit(
          handlers.run_script({ source: "return;" })
        );

        expect(messages).toEqual([
          "The host failed while answering this call.",
        ]);
        expect(Exit.hasDies(exit)).toBe(true);
      })
  );

  it.effect(
    "answers the start of a returned text past ten times the answer limit without parsing it, and keeps the edits",
    () =>
      Effect.gen(function* () {
        const marker = "⟦wfref:anything:start::email⟧";
        // Not JSON at all, so only a reader that does not parse it can succeed.
        const text = `{"note": "${marker}" ${"x".repeat(200_000)}`;
        const { handlers, draft } = yield* runOn(
          executorRunning(async (provider) => {
            await fn(provider, "setStart")({ events: ["applicant.created"] });
            return { result: text };
          })
        );

        const answer = yield* handlers.run_script({ source: "return 1;" });

        expect(answer.changedGraph).toBe(true);
        expect("result" in answer).toBe(false);
        expect(answer.resultNote).toContain(
          `The returned value was ${text.length} characters, more than the 12000 this tool answers, so it was cut.`
        );
        expect(answer.resultNote).toContain(
          'It began: {"note": "[reference]" xxx'
        );
        expect(answer.resultNote).not.toMatch(/[⟦⟧]/u);
        expect((yield* draft.current).nodes).toHaveLength(1);
      })
  );

  it.effect("preserves null when a script returns null", () =>
    Effect.gen(function* () {
      const { handlers } = yield* runOn(
        executorRunning(async () => ({ result: "null" }))
      );
      const answer = yield* handlers.run_script({ source: "return null;" });
      expect("result" in answer).toBe(true);
      expect(answer.result).toBeNull();
    })
  );

  it.effect(
    "describes clearing the start rules when revertTurn removes the Lifecycle Node",
    () =>
      Effect.gen(function* () {
        let step = 0;
        const { handlers } = yield* runOn(
          executorRunning(async (provider) => {
            step += 1;
            if (step === 1) {
              await fn(provider, "setStart")({ events: ["applicant.created"] });
            } else {
              await fn(provider, "revertTurn")();
            }
            return { result: undefined };
          })
        );
        const first = yield* handlers.run_script({
          source: 'await setStart({ events: ["applicant.created"] });',
        });
        expect(first.summary).toBe("Set the start rules.");

        const second = yield* handlers.run_script({
          source: "await revertTurn();",
        });
        expect(second.changedGraph).toBe(true);
        expect(second.summary).toBe("Cleared the start rules.");
      })
  );

  it.effect(
    "gives the provider a null-prototype fns map and guards roundTrip",
    () =>
      Effect.gen(function* () {
        let proto: unknown;
        const errors: string[] = [];
        const { handlers } = yield* runOn(
          executorRunning(async (provider) => {
            proto = Object.getPrototypeOf(provider.fns);
            const roundTrip = fn(provider, "roundTrip");
            errors.push(await rejection(roundTrip("unexpected")));
            expect(await roundTrip()).toBeNull();
            errors.push(await rejection(roundTrip()));
            return { result: undefined };
          })
        );
        const exit = yield* Effect.exit(
          handlers.run_script({ source: "return;" })
        );
        expect(proto).toBeNull();
        expect(errors).toEqual([
          "The round-trip helper takes no arguments.",
          expect.stringContaining("at most 500 builder calls"),
        ]);
        expect(Exit.isFailure(exit)).toBe(true);
      })
  );
});
