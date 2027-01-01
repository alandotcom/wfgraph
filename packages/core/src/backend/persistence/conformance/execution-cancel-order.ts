/**
 * The arrival-order rule between a Cancel Event and a start: a Cancel claims
 * a run whose start Event was received no later than the Cancel Event was, and
 * no run whose start Event was received after it, whichever of the two the
 * executor delivers first. A run no Event started, or whose start's inbox row
 * is gone, has no arrival to compare and is claimed as before.
 */

import { describe, expect, it } from "vitest";
import { Effect } from "effect";
import {
  type ExecutionEntitySelector,
  ExecutionRepo,
} from "#src/backend/services/executions/repo";
import {
  type CaseDatabase,
  type PersistenceTestRegistry,
  notYetDue,
  statementAtTicks,
} from "#src/backend/persistence/conformance/support";
import {
  T0,
  at,
  seeded,
} from "#src/backend/persistence/conformance/schedule-support";

const CANCEL_REASON = { reason: "customer left" };

/** Records one arrival of `name` in the inbox at `now`, answering its id. */
function arrive(name: string, now: Date) {
  return Effect.flatMap(ExecutionRepo, (executions) =>
    executions
      .insertInboxEvent({
        name,
        data: name === "appointment/cancelled" ? CANCEL_REASON : {},
        connectionId: null,
        idempotencyKey: null,
        now,
      })
      .pipe(Effect.map((arrival) => arrival.inboxId))
  );
}

/** The Cancel Event delivered under `deliveryId`, for `entity`. */
function cancel(
  deliveryId: string,
  now: Date,
  entity: ExecutionEntitySelector = { entityValue: "appointment_1" }
) {
  return Effect.flatMap(ExecutionRepo, (executions) =>
    executions.requestCancelForEntity({
      workflowId: "wf_1",
      eventName: "appointment/cancelled",
      payload: CANCEL_REASON,
      deliveryId,
      now,
      ...entity,
    })
  );
}

/** The start delivered under `deliveryId`, for `entity`, answering its run. */
function start(
  deliveryId: string | undefined,
  now: Date,
  entity: ExecutionEntitySelector = { entityValue: "appointment_1" }
) {
  return Effect.gen(function* () {
    const executions = yield* ExecutionRepo;
    const started = yield* executions.startForEntity({
      execution: {
        workflowId: "wf_1",
        workflowVersionId: "ver_1",
        startSource: deliveryId === undefined ? "manual" : "event",
        runMode: "live",
        startEventName:
          deliveryId === undefined ? undefined : "appointment/booked",
        deliveryId,
        input: {},
        ...entity,
      },
      concurrency: "unlimited",
      startedEntry: notYetDue.startedEntry,
      now,
    });
    if (started.status !== "started") throw new Error("Start refused");
    return started.execution.id;
  });
}

/** Whether the run carries a Cancel claim, and what its timeline says of it. */
function cancelOf(executionId: string) {
  return Effect.gen(function* () {
    const executions = yield* ExecutionRepo;
    const termination = yield* executions.findTerminationState(executionId);
    const timeline = yield* executions.listEvents(executionId);
    return {
      claim: termination?.claim?.kind ?? null,
      pending: yield* executions.findPendingCancel(executionId),
      requested: timeline.filter(
        (entry) => entry.eventType === "run_cancel_requested"
      ).length,
    };
  });
}

const canceled = {
  claim: "cancel",
  pending: { eventName: "appointment/cancelled", payload: CANCEL_REASON },
  requested: 1,
};
const untouched = { claim: null, pending: null, requested: 0 };

/**
 * Inserts a start and a Cancel Event received at the given ticks of
 * `statementAtTicks`, the way a host writes inbox rows with its own SQL, and
 * answers what became of the run in each delivery order. Each order has its
 * own Entity and its own two inbox rows.
 */
async function deliverInBothOrders(
  database: CaseDatabase,
  input: { startTick: number; cancelTick: number }
) {
  const connection = await seeded(await database.open());
  const reason = JSON.stringify(CANCEL_REASON);
  await database.execute(
    statementAtTicks(
      T0,
      (instantAt) => `
        insert into workflow_event_inbox (id, name, data, received_at) values
          ('start_a', 'appointment/booked', '{}', ${instantAt(input.startTick)}),
          ('cancel_a', 'appointment/cancelled', '${reason}', ${instantAt(input.cancelTick)}),
          ('start_b', 'appointment/booked', '{}', ${instantAt(input.startTick)}),
          ('cancel_b', 'appointment/cancelled', '${reason}', ${instantAt(input.cancelTick)})`
    )
  );
  return connection.run(
    Effect.gen(function* () {
      const entityA = { entityValue: "appointment_a" };
      const runA = yield* start("start_a", at(1_000), entityA);
      yield* cancel("cancel_a", at(2_000), entityA);

      const entityB = { entityValue: "appointment_b" };
      yield* cancel("cancel_b", at(1_000), entityB);
      const runB = yield* start("start_b", at(2_000), entityB);

      return {
        startDeliveredFirst: yield* cancelOf(runA),
        cancelDeliveredFirst: yield* cancelOf(runB),
      };
    })
  );
}

export function describeExecutionCancelOrderConformance({
  openConnection,
  openDatabase,
}: PersistenceTestRegistry): void {
  describe("Cancel Events and starts by arrival order", () => {
    it("claims a run whose start was received before the Cancel Event, whichever the executor delivers first", async () => {
      const connection = await seeded(await openConnection());
      const result = await connection.run(
        Effect.gen(function* () {
          // Delivered in arrival order.
          const inOrderStart = yield* arrive("appointment/booked", T0);
          const inOrderCancel = yield* arrive("appointment/cancelled", at(1));
          const inOrderRun = yield* start(inOrderStart, at(10));
          const inOrderClaims = yield* cancel(inOrderCancel, at(20));

          // The Cancel delivered first, while the start's delivery was held
          // back. The start, delivered later, finds the Cancel's decision.
          const lateStart = yield* arrive("appointment/booked", at(100));
          const earlyCancel = yield* arrive("appointment/cancelled", at(101));
          const earlyClaims = yield* cancel(earlyCancel, at(110));
          const lateRun = yield* start(lateStart, at(120));

          return {
            inOrderClaims: inOrderClaims.map((claim) => claim.executionId),
            inOrder: yield* cancelOf(inOrderRun),
            inOrderRun,
            earlyClaims,
            late: yield* cancelOf(lateRun),
          };
        })
      );

      expect(result.inOrderClaims).toEqual([result.inOrderRun]);
      expect(result.inOrder).toEqual(canceled);
      expect(result.earlyClaims).toEqual([]);
      expect(result.late).toEqual(canceled);
    });

    it("leaves alone a run whose start was received after the Cancel Event, whichever the executor delivers first", async () => {
      const connection = await seeded(await openConnection());
      const result = await connection.run(
        Effect.gen(function* () {
          // Delivered in arrival order: the Cancel reaches no run yet, and
          // the start opens one it does not concern.
          const firstCancel = yield* arrive("appointment/cancelled", T0);
          const laterStart = yield* arrive("appointment/booked", at(1));
          const inOrderClaims = yield* cancel(firstCancel, at(10));
          const inOrderRun = yield* start(laterStart, at(20));

          // The start delivered first, while the Cancel's delivery was held
          // back. The Cancel, delivered later, passes over its run.
          const heldCancel = yield* arrive("appointment/cancelled", at(100));
          const earlyStart = yield* arrive("appointment/booked", at(101));
          const earlyRun = yield* start(earlyStart, at(110));
          const lateClaims = yield* cancel(heldCancel, at(120));

          return {
            inOrderClaims,
            inOrder: yield* cancelOf(inOrderRun),
            lateClaims: lateClaims.map((claim) => claim.executionId),
            early: yield* cancelOf(earlyRun),
            inOrderRun,
          };
        })
      );

      expect(result.inOrderClaims).toEqual([]);
      expect(result.inOrder).toMatchObject({ claim: "cancel" });
      // The held-back Cancel claims the in-order run, whose start was
      // received before it, and passes over the run it was received before.
      expect(result.lateClaims).toEqual([result.inOrderRun]);
      expect(result.early).toEqual(untouched);
    });

    it("matches a Cancel decision to a later start by the start's own Entity, in its own identity form", async () => {
      const connection = await seeded(await openConnection());
      const typed = { entityType: "appointment", entityId: "appt_7" };
      const result = await connection.run(
        Effect.gen(function* () {
          const typedStart = yield* arrive("appointment/booked", T0);
          const otherStart = yield* arrive("appointment/booked", T0);
          const legacyStart = yield* arrive("appointment/booked", T0);
          const cancelArrival = yield* arrive("appointment/cancelled", at(1));
          // A Cancel whose rules track the Entity, reaching runs an older
          // untracked version started by their Entity Value too.
          yield* cancel(cancelArrival, at(10), {
            ...typed,
            entityValue: "appointment_1",
          });
          return {
            typed: yield* cancelOf(yield* start(typedStart, at(20), typed)),
            other: yield* cancelOf(
              yield* start(otherStart, at(20), {
                entityType: "appointment",
                entityId: "appt_8",
              })
            ),
            legacy: yield* cancelOf(yield* start(legacyStart, at(20))),
          };
        })
      );

      expect(result.typed).toEqual(canceled);
      expect(result.other).toEqual(untouched);
      expect(result.legacy).toEqual(canceled);
    });

    it("claims a run no Event started, though it opened after the Cancel Event was received", async () => {
      const connection = await seeded(await openConnection());
      const result = await connection.run(
        Effect.gen(function* () {
          const cancelArrival = yield* arrive("appointment/cancelled", T0);
          const manual = yield* start(undefined, at(10));
          const claims = yield* cancel(cancelArrival, at(20));
          return { claims: claims.map((claim) => claim.executionId), manual };
        })
      );

      expect(result.claims).toEqual([result.manual]);
    });

    // A host that inserts both Events in one transaction gives them one
    // `received_at`, because PostgreSQL's `now()` default is the transaction's
    // start time.
    it("claims a run whose start was received at the same instant as the Cancel Event, whichever the executor delivers first", async () => {
      const result = await deliverInBothOrders(await openDatabase(), {
        startTick: 2,
        cancelTick: 2,
      });

      expect(result).toEqual({
        startDeliveredFirst: canceled,
        cancelDeliveredFirst: canceled,
      });
    });

    it("claims a run whose start was received one tick before the Cancel Event, whichever the executor delivers first", async () => {
      const result = await deliverInBothOrders(await openDatabase(), {
        startTick: 1,
        cancelTick: 2,
      });

      expect(result).toEqual({
        startDeliveredFirst: canceled,
        cancelDeliveredFirst: canceled,
      });
    });

    it("leaves alone a run whose start was received one tick after the Cancel Event, whichever the executor delivers first", async () => {
      const result = await deliverInBothOrders(await openDatabase(), {
        startTick: 3,
        cancelTick: 2,
      });

      expect(result).toEqual({
        startDeliveredFirst: untouched,
        cancelDeliveredFirst: untouched,
      });
    });
  });
}
