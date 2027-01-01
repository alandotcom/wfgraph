/**
 * Waking the runs an arriving Event was the thing they parked for.
 *
 * Claim and wake are one write: a run is counted once its park is claimed and
 * resolved with the arrival. The claim stops two deliveries from waking one
 * node, while the resumed engine records the consumed wake and closes the row
 * it woke from.
 */

import { Effect } from "effect";
import { evaluateCompiledCondition } from "#src/backend/lib/cel/condition-payload";
import { DEFAULT_QUERY_CONNECTIONS } from "#src/backend/lib/db/config";
import { AppLogger } from "#src/backend/lib/effect/app-logger";
import { readCompiledWaitSubscriptions } from "#src/backend/engine/wait-match";
import { ExecutionDriver } from "#src/backend/services/executions/driver";
import { ExecutionRepo } from "#src/backend/services/executions/repo";
import { Extensions } from "#src/backend/lib/effect/extensions";
import type { ExtensionSet } from "#src/backend/extensions/extension-set";
import { uniq } from "es-toolkit/array";
import type {
  ParkWake,
  RunArrival,
  RunArrivalCursor,
  WorkflowWaitState,
} from "#src/backend/services/executions/repo/contracts";
import type { JsonObject } from "@wfgraph/shared/types/json";
import { connectionMatches } from "@wfgraph/shared/lifecycle/event-connections";

/** The JSON-safe portion of a wait row needed to match and wake one Event. */
export type WaitDeliveryCandidate = {
  id: string;
  executionId: string;
  nodeId: string;
  resumeToken: string | null;
  subscribedEvents: string[] | null;
  metadata: JsonObject | null;
};

/** Whether the row matched, and the error from every subscription that could not be evaluated. */
type WaitMatchResult = { matched: boolean; unevaluated: string[] };

/**
 * Whether a reread still names the same Event Wait under a newer park token,
 * either still `waiting` with no wake, or `resuming` on a `resume` wake this
 * delivery wrote. The second is a retried delivery whose earlier attempt
 * claimed the row under the newer token; its claim answers as claimed.
 */
function canRefreshWaitCandidate(input: {
  candidate: WaitDeliveryCandidate;
  current: WorkflowWaitState;
  /** The wake the row records, read from its `wake` column. */
  wake: ParkWake | null;
  workflowId: string;
  eventType: string;
  deliveryId?: string | undefined;
}): boolean {
  const { candidate, current, wake } = input;
  const wakeIsThisDelivery =
    input.deliveryId !== undefined &&
    wake?.kind === "resume" &&
    wake.eventName === input.eventType &&
    wake.deliveryId === input.deliveryId;
  return (
    current.id === candidate.id &&
    current.workflowId === input.workflowId &&
    current.executionId === candidate.executionId &&
    current.nodeId === candidate.nodeId &&
    current.waitType === "event" &&
    current.resumeToken !== null &&
    current.resumeToken !== candidate.resumeToken &&
    current.subscribedEvents?.includes(input.eventType) === true &&
    ((current.status === "waiting" && wake === null) ||
      (current.status === "resuming" && wakeIsThisDelivery))
  );
}

/**
 * Whether this arrival is one this row parked for.
 *
 * The row's own subscriptions decide, not the node's current ones: the node may
 * name different Events by now, and the run is owed what it waited for. A
 * subscription with no expression resumes on the next occurrence of its Event,
 * which is what the editor says a match-free subscription means.
 *
 * An expression that fails to evaluate does not wake the run: the payload
 * arrived from outside and may carry anything, so a field of the wrong type is
 * a payload that does not satisfy the match rather than a reason to resume. Its
 * error is handed back rather than logged here, because a pure predicate has no
 * logger of its own; `resumeOneWait` narrates it.
 */
function waitStateMatches(input: {
  waitState: WaitDeliveryCandidate;
  eventType: string;
  payload: JsonObject;
  connectionId?: string | undefined;
}): WaitMatchResult {
  const subscriptions = readCompiledWaitSubscriptions(
    input.waitState.metadata
  ).filter(
    (subscription) =>
      subscription.event === input.eventType &&
      connectionMatches(subscription.connectionId, input.connectionId)
  );

  const unevaluated: string[] = [];

  for (const subscription of subscriptions) {
    if (!subscription.match) {
      return { matched: true, unevaluated };
    }

    const evaluation = evaluateCompiledCondition({
      ...subscription.match,
      payload: input.payload,
      eventName: input.eventType,
    });

    if (!evaluation.ok) {
      unevaluated.push(evaluation.error);
      continue;
    }

    if (evaluation.value) {
      return { matched: true, unevaluated };
    }
  }

  return { matched: false, unevaluated };
}

/** How many runs this arrival woke. */
export const resumeWaitsMatchingEvent = Effect.fn("resumeWaitsMatchingEvent")(
  function* (input: {
    workflowId: string;
    eventType?: string | undefined;
    payload: JsonObject;
    waitStates: WaitDeliveryCandidate[];
    connectionId?: string | undefined;
    deliveryId?: string | undefined;
  }) {
    const { eventType } = input;
    if (!eventType) {
      return 0;
    }

    // Bounded because each woken run costs a claim transaction, and the parked
    // population this walks is not bounded by anything: an event wait defaults
    // to a 7-day timeout, so one arrival can find a week's runs. Finish every
    // candidate in the saved page before failing the durable delivery step. A
    // claim that committed holds its arrival, so a retry of this same page
    // counts that park as woken and writes no second wake on it.
    const results = yield* Effect.forEach(
      input.waitStates,
      (waitState) =>
        resumeOneWait({
          workflowId: input.workflowId,
          eventType,
          payload: input.payload,
          waitState,
          connectionId: input.connectionId,
          deliveryId: input.deliveryId,
        }).pipe(
          Effect.match({
            onFailure: (error) => ({ _tag: "Failure" as const, error }),
            onSuccess: (count) => ({ _tag: "Success" as const, count }),
          })
        ),
      { concurrency: DEFAULT_QUERY_CONNECTIONS }
    );

    const failure = results.find((result) => result._tag === "Failure");
    if (failure?._tag === "Failure") {
      return yield* failure.error;
    }

    return results.reduce<number>(
      (total, result) => total + (result._tag === "Success" ? result.count : 0),
      0
    );
  }
);

/**
 * One wait, woken or left alone, answering 1 or 0 so the caller can add them up.
 *
 * A missing row is an ordinary race. A database failure escapes to the
 * durable page step so the same saved candidates can be retried.
 */
const resumeOneWait = Effect.fn("resumeOneWait")(function* (input: {
  workflowId: string;
  eventType: string;
  payload: JsonObject;
  waitState: WaitDeliveryCandidate;
  connectionId?: string | undefined;
  deliveryId?: string | undefined;
}) {
  const { waitState, eventType } = input;
  const repo = yield* ExecutionRepo;
  const driver = yield* ExecutionDriver;
  const logger = (yield* AppLogger).get("wait-resume");
  const resumeToken = waitState.resumeToken;
  if (!resumeToken) {
    // A row with no token can never be woken by an Event, whatever arrives, so
    // this is a defect in whatever wrote it rather than a routine miss.
    yield* logger.warn("Parked wait carries no resume token", {
      workflowId: input.workflowId,
      eventType,
      waitStateId: waitState.id,
      executionId: waitState.executionId,
      nodeId: waitState.nodeId,
    });
    return 0;
  }

  const { matched, unevaluated } = waitStateMatches({
    waitState,
    eventType,
    payload: input.payload,
    connectionId: input.connectionId,
  });

  for (const error of unevaluated) {
    yield* logger.warn("Wait match did not evaluate", {
      workflowId: input.workflowId,
      eventType,
      waitStateId: waitState.id,
      executionId: waitState.executionId,
      nodeId: waitState.nodeId,
      error,
    });
  }

  if (!matched) {
    // "The Event arrived and my run is still parked" is the question this module
    // exists to answer, and the row's frozen predicate is the only copy of the
    // rule: nothing can re-derive it from the graph the builder is looking at.
    yield* logger.debug("Wait match rejected an arrival", {
      workflowId: input.workflowId,
      eventType,
      waitStateId: waitState.id,
      executionId: waitState.executionId,
      nodeId: waitState.nodeId,
      subscribedEvents: waitState.subscribedEvents,
    });
    return 0;
  }

  const wakeCandidate = (candidate: WaitDeliveryCandidate, token: string) =>
    driver
      .resolvePark({
        target: {
          kind: "wait_state",
          waitStateId: candidate.id,
          token,
          eventName: eventType,
          deliveryId: input.deliveryId,
        },
        payload: input.payload,
      })
      .pipe(
        Effect.tapError((error) =>
          logger.error("Failed to resume wait", {
            workflowId: input.workflowId,
            eventType,
            waitStateId: candidate.id,
            executionId: candidate.executionId,
            nodeId: candidate.nodeId,
            error,
          })
        )
      );

  const firstClaim = yield* wakeCandidate(waitState, resumeToken);
  if (firstClaim !== null) {
    return 1;
  }

  // The durable candidate page stays fixed for this delivery. A migration can
  // re-park the same row and rotate its token after that page was selected, so
  // refresh only that row and only while its current Event rule still matches.
  let previousCandidate = waitState;
  while (true) {
    const current = yield* repo.findWaitStateById(waitState.id);
    // Read second, so a wake written between the two reads is still seen.
    const park = yield* repo.findPark(waitState.id);
    if (
      current === null ||
      current.resumeToken === null ||
      !canRefreshWaitCandidate({
        candidate: previousCandidate,
        current,
        wake: park?.wake ?? null,
        workflowId: input.workflowId,
        eventType,
        deliveryId: input.deliveryId,
      })
    ) {
      return 0;
    }

    const currentCandidate: WaitDeliveryCandidate = current;
    const currentMatch = waitStateMatches({
      waitState: currentCandidate,
      eventType,
      payload: input.payload,
      connectionId: input.connectionId,
    });

    for (const error of currentMatch.unevaluated) {
      yield* logger.warn("Wait match did not evaluate", {
        workflowId: input.workflowId,
        eventType,
        waitStateId: current.id,
        executionId: current.executionId,
        nodeId: current.nodeId,
        error,
      });
    }

    if (!currentMatch.matched) {
      yield* logger.debug("Wait match rejected an arrival", {
        workflowId: input.workflowId,
        eventType,
        waitStateId: current.id,
        executionId: current.executionId,
        nodeId: current.nodeId,
        subscribedEvents: current.subscribedEvents,
      });
      return 0;
    }

    const refreshedClaim = yield* wakeCandidate(
      currentCandidate,
      current.resumeToken
    );
    if (refreshedClaim !== null) {
      return 1;
    }
    previousCandidate = currentCandidate;
  }
});

/**
 * How many arrivals a park that is catching up reads at once. The park reads as
 * many pages as it takes: a cap on them would leave a Wait parked behind
 * unrelated arrivals (ADR-0022, "A Wait catches up on an arrival it missed").
 */
const CATCH_UP_PAGE_SIZE = 100;

/**
 * The first of `arrivals` that `waitState` waits for, with the name of the
 * Event it is, or undefined when none is. Each arrival is resolved to its Event
 * as its delivery resolved it, and offered to the row's own subscriptions.
 */
function firstMatchingArrival(input: {
  waitState: WaitDeliveryCandidate;
  arrivals: readonly RunArrival[];
  resolveArrival: ExtensionSet["resolveArrival"];
}): { arrival: RunArrival; eventName: string } | undefined {
  const { waitState } = input;
  for (const arrival of input.arrivals) {
    const resolved = input.resolveArrival(arrival);
    if (resolved.kind !== "event") continue;
    const eventName = resolved.event.name;
    if (!waitState.subscribedEvents?.includes(eventName)) continue;
    const { matched } = waitStateMatches({
      waitState,
      eventType: eventName,
      payload: arrival.data,
      connectionId: arrival.connectionId ?? undefined,
    });
    if (matched) return { arrival, eventName };
  }
  return undefined;
}

/**
 * Wakes an event-mode Wait that just parked with an arrival it missed: one
 * delivered before the park, which no delivery will offer it again. Answers
 * whether this claimed the park.
 *
 * The arrivals are the run's since its start (`listArrivalsSinceRunStart`),
 * which leaves out the run's own start and Cancel arrivals and every arrival
 * that already woke a Wait of the run, so an arrival never resumes a run it
 * started, a run it canceled, or a second Wait of one run. They are read in
 * arrival order, a page at a time, until one matches, none is left, or
 * something else resolves the Wait. The first that matches claims the park the
 * way a delivery's claim does. A pending arrival is left to its own delivery,
 * which offers it to every Wait parked when it scans.
 */
export const catchUpParkedWait = Effect.fn("catchUpParkedWait")(function* (
  waitStateId: string
) {
  const repo = yield* ExecutionRepo;
  const driver = yield* ExecutionDriver;
  const extensions = yield* Extensions;
  const waitState = yield* repo.findWaitStateById(waitStateId);
  if (
    waitState === null ||
    waitState.waitType !== "event" ||
    waitState.status !== "waiting" ||
    waitState.resumeToken === null
  ) {
    return false;
  }
  const subscribed = waitState.subscribedEvents ?? [];
  // An arrival is recorded under its Event's name or the source name its
  // Event arrives under.
  const names = uniq(
    subscribed.flatMap((name) => {
      const event = extensions.eventByName(name);
      return event === undefined ? [name] : [name, event.source.event];
    })
  );
  let after: RunArrivalCursor | undefined;
  while (true) {
    const arrivals = yield* repo.listArrivalsSinceRunStart({
      executionId: waitState.executionId,
      names,
      limit: CATCH_UP_PAGE_SIZE,
      after,
    });
    const match = firstMatchingArrival({
      waitState,
      arrivals,
      resolveArrival: extensions.resolveArrival,
    });
    if (match !== undefined) {
      const claimed = yield* driver.resolvePark({
        target: {
          kind: "wait_state",
          waitStateId,
          token: waitState.resumeToken,
          eventName: match.eventName,
          deliveryId: match.arrival.id,
        },
        payload: match.arrival.data,
      });
      return claimed !== null;
    }
    if (arrivals.length < CATCH_UP_PAGE_SIZE) return false;
    after = arrivals.at(-1);
    // Something else, such as the delivery of a newer arrival, may have resolved
    // the Wait while this page was read. No later match could then claim it.
    const current = yield* repo.findWaitStateById(waitStateId);
    if (
      current?.status !== "waiting" ||
      current.resumeToken !== waitState.resumeToken
    ) {
      return false;
    }
  }
});
