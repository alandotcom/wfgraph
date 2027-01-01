/**
 * The event inbox slice of the SQLite `ExecutionRepo`, as `InboxRepoMethods`
 * in `repo/inbox.ts` describes it. Every write runs in one `BEGIN IMMEDIATE`
 * transaction, which holds the one writer from its first statement, so the
 * poll needs no `SKIP LOCKED` and a fence check needs no row lock.
 */

import { Effect } from "effect";
import { and, asc, eq, gte, inArray, notExists, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import { generateId } from "@wfgraph/shared/utils/id";
import type {
  DeliveryFence,
  InboxInsert,
  NewInboxEvent,
} from "#src/backend/services/executions/repo/contracts";
import type { InboxRepoMethods } from "#src/backend/services/executions/repo/inbox";
import {
  awaitsSchedule,
  holdsInboxKey,
  inboxEventOf,
  resendOnHeldKey,
  settleableInbox,
  settledDeliverySchedule,
  sweepableInbox,
} from "#src/backend/services/executions/repo/inbox-policy";
import type {
  SqliteDatabase,
  SqliteExecutor,
} from "#src/backend/persistence/sqlite/database";
import {
  workflowEventInbox,
  workflowExecutionSchedule,
  workflowExecutions,
  workflowWaitStates,
} from "#src/backend/persistence/sqlite/schema";
import { writeFenced } from "#src/backend/persistence/sqlite/executions/schedule";
import { deleteOldestBatch } from "#src/backend/persistence/sqlite/batched-delete";
import { optionalJsonObject } from "#src/backend/persistence/sqlite/executions/rows";

type SqliteInboxRow = typeof workflowEventInbox.$inferSelect;

/** An inbox row read back from SQLite's text and epoch columns. */
function sqliteInboxEvent(row: SqliteInboxRow) {
  const data = optionalJsonObject(row.data, "inbox data");
  if (data === null) throw new Error("Invalid SQLite inbox data");
  return inboxEventOf({
    ...row,
    data,
    receivedAt: new Date(row.receivedAt),
    settledAt: row.settledAt === null ? null : new Date(row.settledAt),
  });
}

/** Gives one inbox row its `delivery` schedule row, `queued` and due at `wakeAt`. */
function insertDeliverySchedule(
  database: SqliteExecutor,
  input: { inboxId: string; wakeAt: Date }
) {
  const scheduleId = generateId();
  return database
    .insert(workflowExecutionSchedule)
    .values({
      id: scheduleId,
      kind: "delivery",
      inboxId: input.inboxId,
      state: "queued",
      wakeAt: input.wakeAt.getTime(),
    })
    .pipe(Effect.as(scheduleId));
}

/**
 * Queues the `settled` schedule row of a failed delivery again, as
 * `requeueDeliverySchedule` in `repo/inbox.ts` describes.
 */
function requeueDeliverySchedule(
  database: SqliteExecutor,
  input: { inboxId: string; wakeAt: Date }
) {
  return Effect.gen(function* () {
    const [requeued] = yield* database
      .update(workflowExecutionSchedule)
      .set({
        state: "queued",
        wakeAt: input.wakeAt.getTime(),
        attempt: 0,
        lastError: null,
      })
      .where(
        and(
          eq(workflowExecutionSchedule.inboxId, input.inboxId),
          eq(workflowExecutionSchedule.state, "settled")
        )
      )
      .returning({ id: workflowExecutionSchedule.id });
    return requeued?.id ?? (yield* insertDeliverySchedule(database, input));
  });
}

/**
 * Records an arrival inside the caller's write transaction, as `writeArrival`
 * in `repo/inbox.ts` describes. The transaction holds the one writer from its
 * first statement, so no sweep or second resend can act between the insert
 * and the read of the row that holds the key.
 */
export function writeArrival(
  database: SqliteExecutor,
  input: NewInboxEvent & { now: Date }
) {
  return Effect.gen(function* () {
    const inboxId = generateId();
    // The inbox id is minted here, so the only unique index a new row can
    // meet is the idempotency key's.
    const inserted = yield* database
      .insert(workflowEventInbox)
      .values({
        id: inboxId,
        name: input.name,
        data: JSON.stringify(input.data),
        connectionId: input.connectionId,
        idempotencyKey: input.idempotencyKey,
        receivedAt: input.now.getTime(),
        status: "pending",
        scheduledAt: input.now.getTime(),
      })
      .onConflictDoNothing()
      .returning({ id: workflowEventInbox.id });
    if (inserted.length > 0) {
      const scheduleId = yield* insertDeliverySchedule(database, {
        inboxId,
        wakeAt: input.now,
      });
      return {
        duplicate: false,
        inboxId,
        scheduleId,
      } satisfies InboxInsert;
    }

    const { idempotencyKey } = input;
    const held =
      idempotencyKey === null
        ? undefined
        : yield* database
            .select({
              id: workflowEventInbox.id,
              status: workflowEventInbox.status,
            })
            .from(workflowEventInbox)
            .where(
              holdsInboxKey(workflowEventInbox, { ...input, idempotencyKey })
            )
            .get();
    if (!held) {
      throw new Error(
        "An inbox insert conflicted, and no row holds its idempotency key"
      );
    }
    if (resendOnHeldKey(held.status) === "duplicate") {
      return { duplicate: true, inboxId: held.id } satisfies InboxInsert;
    }
    yield* database
      .update(workflowEventInbox)
      .set({
        status: "pending",
        error: null,
        settledAt: null,
        scheduledAt: input.now.getTime(),
      })
      .where(eq(workflowEventInbox.id, held.id));
    const scheduleId = yield* requeueDeliverySchedule(database, {
      inboxId: held.id,
      wakeAt: input.now,
    });
    return {
      duplicate: false,
      inboxId: held.id,
      scheduleId,
    } satisfies InboxInsert;
  });
}

export function makeSqliteInboxMethods(
  store: SqliteDatabase
): InboxRepoMethods {
  const settle = (
    fence: DeliveryFence,
    settled: { status: "delivered" | "failed"; error: string | null; now: Date }
  ) =>
    writeFenced(store, fence, (database) =>
      Effect.gen(function* () {
        yield* database
          .update(workflowEventInbox)
          .set({
            status: settled.status,
            error: settled.error,
            settledAt: settled.now.getTime(),
          })
          .where(settleableInbox(workflowEventInbox, fence.inboxId));
        if (settled.status === "failed") {
          const columns = settledDeliverySchedule(settled);
          yield* database
            .update(workflowExecutionSchedule)
            .set({ ...columns, wakeAt: columns.wakeAt.getTime() })
            .where(eq(workflowExecutionSchedule.id, fence.scheduleId));
          return;
        }
        // The memo rows go with the schedule row by cascade.
        yield* database
          .delete(workflowExecutionSchedule)
          .where(eq(workflowExecutionSchedule.id, fence.scheduleId));
      })
    );

  return {
    insertInboxEvent: (input) =>
      store.write((database) => writeArrival(database, input)),

    scheduleUnscheduledInbox: (input) =>
      store.write((database) =>
        Effect.gen(function* () {
          const awaiting = yield* database
            .select({ id: workflowEventInbox.id })
            .from(workflowEventInbox)
            .where(awaitsSchedule(workflowEventInbox))
            .orderBy(
              asc(workflowEventInbox.receivedAt),
              asc(workflowEventInbox.id)
            )
            .limit(input.limit);
          if (awaiting.length === 0) return [];
          const scheduled = yield* database
            .insert(workflowExecutionSchedule)
            .values(
              awaiting.map((row) => ({
                id: generateId(),
                kind: "delivery" as const,
                inboxId: row.id,
                state: "queued" as const,
                wakeAt: input.now.getTime(),
              }))
            )
            .onConflictDoNothing({ target: workflowExecutionSchedule.inboxId })
            .returning({
              scheduleId: workflowExecutionSchedule.id,
              inboxId: workflowExecutionSchedule.inboxId,
            });
          // Every row taken is marked, including one a schedule row already
          // named, which only a row written before the marker existed is.
          yield* database
            .update(workflowEventInbox)
            .set({ scheduledAt: input.now.getTime() })
            .where(
              inArray(
                workflowEventInbox.id,
                awaiting.map((row) => row.id)
              )
            );
          return scheduled.flatMap((row) =>
            row.inboxId === null
              ? []
              : [{ scheduleId: row.scheduleId, inboxId: row.inboxId }]
          );
        })
      ),

    finishDelivery: (input) =>
      settle(input.fence, { status: "delivered", error: null, now: input.now }),

    failDelivery: (input) =>
      settle(input.fence, {
        status: "failed",
        error: input.error,
        now: input.now,
      }),

    sweepSettledInbox: (input) =>
      store.write((database) =>
        deleteOldestBatch(database, {
          table: workflowEventInbox,
          id: workflowEventInbox.id,
          where: sweepableInbox(workflowEventInbox, input.olderThan.getTime()),
          oldestFirst: workflowEventInbox.receivedAt,
          limit: input.limit,
        })
      ),

    findInboxEvent: (inboxId) =>
      store.read((database) =>
        database
          .select()
          .from(workflowEventInbox)
          .where(eq(workflowEventInbox.id, inboxId))
          .get()
          .pipe(Effect.map((row) => (row ? sqliteInboxEvent(row) : null)))
      ),

    listArrivalsSinceRunStart: (input) =>
      store.read((database) => {
        if (input.names.length === 0) return Effect.succeed([]);
        const start = alias(workflowEventInbox, "start_arrival");
        return database
          .select({
            id: workflowEventInbox.id,
            name: workflowEventInbox.name,
            data: workflowEventInbox.data,
            connectionId: workflowEventInbox.connectionId,
            receivedAtText: sql<string>`cast(${workflowEventInbox.receivedAt} as text)`,
          })
          .from(workflowEventInbox)
          .where(
            and(
              // Both terms, so the settled index's predicate is stated.
              sql`${workflowEventInbox.status} <> 'pending'`,
              eq(workflowEventInbox.status, "delivered"),
              inArray(workflowEventInbox.name, [...input.names]),
              // The one lower bound of the index range. The cursor is one row
              // comparison, and the run's start is a scalar subquery.
              input.after
                ? sql`(${workflowEventInbox.receivedAt}, ${workflowEventInbox.id}) > (cast(${input.after.receivedAtText} as integer), ${input.after.id})`
                : gte(
                    workflowEventInbox.receivedAt,
                    database
                      .select({
                        since: sql`coalesce(${start.receivedAt}, ${workflowExecutions.startedAt})`,
                      })
                      .from(workflowExecutions)
                      .leftJoin(
                        start,
                        eq(start.id, workflowExecutions.deliveryId)
                      )
                      .where(eq(workflowExecutions.id, input.executionId))
                  ),
              notExists(
                database
                  .select({ id: workflowExecutions.id })
                  .from(workflowExecutions)
                  .where(
                    and(
                      eq(workflowExecutions.id, input.executionId),
                      or(
                        eq(
                          workflowExecutions.deliveryId,
                          workflowEventInbox.id
                        ),
                        eq(
                          workflowExecutions.cancelDeliveryId,
                          workflowEventInbox.id
                        )
                      )
                    )
                  )
              ),
              notExists(
                database
                  .select({ id: workflowWaitStates.id })
                  .from(workflowWaitStates)
                  .where(
                    and(
                      eq(workflowWaitStates.executionId, input.executionId),
                      sql`json_extract(${workflowWaitStates.wake}, '$.deliveryId') = ${workflowEventInbox.id}`
                    )
                  )
              )
            )
          )
          .orderBy(
            asc(workflowEventInbox.receivedAt),
            asc(workflowEventInbox.id)
          )
          .limit(input.limit)
          .pipe(
            Effect.map((rows) =>
              rows.map((row) => {
                const data = optionalJsonObject(row.data, "inbox data");
                if (data === null) throw new Error("Invalid SQLite inbox data");
                return { ...row, data };
              })
            )
          );
      }),
  };
}
