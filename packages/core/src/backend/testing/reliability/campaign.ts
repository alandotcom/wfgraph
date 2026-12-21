import * as fc from "fast-check";

type ScenarioParameters<S> = Pick<
  fc.Parameters<[S]>,
  "numRuns" | "examples" | "seed" | "path"
>;

type ScenarioResult = Pick<
  fc.RunDetails<unknown>,
  | "failed"
  | "counterexample"
  | "counterexamplePath"
  | "seed"
  | "numShrinks"
  | "errorInstance"
  | "interrupted"
>;

export type ScenarioCheck = {
  details: ScenarioResult;
  reproduced: boolean;
  interrupted: boolean;
};

/** Shrinking has its own budget; an interrupted trial must release its resources. */
export async function checkScenarios<S>(input: {
  arbitrary: fc.Arbitrary<S>;
  execute: (value: S) => Promise<void>;
  parameters: ScenarioParameters<S>;
  shrinkTimeMs?: number | undefined;
}): Promise<ScenarioCheck> {
  const activeTrials = new Set<Promise<void>>();
  const property = fc.property(input.arbitrary, (value) => {
    const trial = input.execute(value);
    activeTrials.add(trial);
    return trial.finally(() => {
      activeTrials.delete(trial);
    });
  });
  const initialResult = await runProperty(property, {
    ...input.parameters,
    endOnFailure: true,
  });
  let replayResult: ScenarioResult = initialResult;
  if (initialResult.failed && initialResult.counterexamplePath !== null) {
    replayResult = await runProperty(property, {
      ...input.parameters,
      numRuns: 1,
      path: initialResult.counterexamplePath,
      plugins: [
        fc.interruptAfterTimeLimit(input.shrinkTimeMs ?? 120_000, {
          failOnInterrupt: true,
        }),
      ],
    });
  }

  // fast-check interrupts its wait, not the trial that owns the live resources.
  await Promise.allSettled(activeTrials);
  // A deadline can mark replay failed without observing a counterexample.
  const reproduced =
    replayResult.failed && replayResult.counterexample !== null;
  return {
    details: reproduced ? replayResult : initialResult,
    reproduced,
    interrupted: replayResult.interrupted,
  };
}

/**
 * fast-check 5 has no `check`. A capturing plugin replaces the default reporter,
 * and a plugin that throws after the details exist (a failing interrupt) reports
 * through those details rather than the rejection.
 */
async function runProperty<Ts>(
  property: fc.Property<Ts>,
  parameters: fc.Parameters<Ts>
): Promise<fc.RunDetails<Ts>> {
  let details: fc.RunDetails<Ts> | undefined;
  try {
    await fc.assert(property, {
      ...parameters,
      noDefaultPlugins: true,
      plugins: [
        () => ({
          onAllRunsComplete: (runDetails) => {
            details = runDetails;
          },
        }),
        ...(parameters.plugins ?? []),
      ],
    });
  } catch (error) {
    if (details === undefined) throw error;
  }
  if (details === undefined) {
    throw new Error("fast-check completed without run details");
  }
  return details;
}

export async function withCleanup<A extends { close: () => Promise<void> }>(
  acquire: () => Promise<A>,
  run: (resource: A) => Promise<void>
): Promise<void> {
  const resource = await acquire();
  let failure: unknown;
  try {
    await run(resource);
  } catch (error) {
    failure = error;
  }
  try {
    await resource.close();
  } catch (error) {
    if (failure) {
      throw new AggregateError(
        [failure, error],
        "Scenario and cleanup failed",
        {
          cause: error,
        }
      );
    }
    throw error;
  }
  if (failure) throw failure;
}
