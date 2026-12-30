import { db } from "../db/database.ts";
import { event as eventTable } from "../db/schema/index.ts";
import {PG_ERROR, withPgErrorMap, type PgErrorCode} from "../db/pgErrors.ts";
import {and, asc, count, eq, gte, lte, type SQL} from "drizzle-orm";
import * as timeLib from "../lib/time.ts";
import {Err, Result} from "../lib/results.ts";
import {compactDefined} from "../lib/objects.ts";

export const publicEventColumns = {
    id: eventTable.id,
    title: eventTable.title,
    start: eventTable.start,
    end: eventTable.end,
    microlax: eventTable.microlax,
    allDay: eventTable.allDay,
    userId: eventTable.userId,
    createdAt: eventTable.createdAt,
    updatedAt: eventTable.updatedAt,
}

export type PublicEvent = Pick<
    typeof eventTable.$inferSelect,
    keyof typeof publicEventColumns
>;

type EventErrorNotFound = "not-found";
type EventErrorUserNotFound = "user-not-found";
type EventErrorInvalidTimeRange = "invalid-time-range";
export type EventError = EventErrorNotFound | EventErrorUserNotFound | EventErrorInvalidTimeRange;

interface ListEventsInput {
    userId: string;
    fromDate?: Date;
    toDate?: Date;
    limit: number;
    offset: number;
}

export interface CreateEventInput {
    title?: string | null;
    start: Date;
    end?: Date | null;
    microlax: boolean;
    allDay: boolean;
    userId: string;
}
export type ReplaceEventInput = CreateEventInput;

export interface UpdateEventInput {
    title?: string | null;
    start?: Date;
    end?: Date | null;
    microlax?: boolean;
    allDay?: boolean;
}


export type CreateEventError = EventErrorUserNotFound | EventErrorInvalidTimeRange;
export type UpdateEventError = EventErrorNotFound | EventErrorInvalidTimeRange;
export type ReplaceEventError = EventError;
export type DeleteEventError = EventErrorNotFound;

function resolveEnd(allDay: boolean, start: Date, end?: Date | null): Date | null {
    if (end !== undefined) return end;
    if (allDay) return null;
    return timeLib.addExact(start, { hours: 1 });
}

function eventByIdWhereClause(eventId: string) {
    return eq(eventTable.id, eventId);
}

export async function listEvents(input: ListEventsInput) {
    const orderByClause: SQL[] = [
        asc(eventTable.start),
        asc(eventTable.id),
    ];

    const conditions: SQL[] = [];
    conditions.push(eq(eventTable.userId, input.userId));

    if (input.fromDate) conditions.push(gte(eventTable.start, input.fromDate));
    if (input.toDate) conditions.push(lte(eventTable.start, input.toDate));

    const whereClause = and(...conditions);

    const [rows, [countRow]] = await Promise.all([
        db
            .select(publicEventColumns)
            .from(eventTable)
            .where(whereClause)
            .orderBy(...orderByClause)
            .limit(input.limit)
            .offset(input.offset),
        db.select({ total: count() }).from(eventTable).where(whereClause),
    ]);

    return {
        events: rows,
        total: countRow?.total ?? 0,
        limit: input.limit,
        offset: input.offset,
    };
}

export async function getEventById(eventId: string): Promise<PublicEvent | null> {
    const [event] = await db
        .select(publicEventColumns)
        .from(eventTable)
        .where(eq(eventTable.id, eventId))
        .limit(1);

    return event ?? null;
}


export async function createEvent(input: CreateEventInput): Promise<Result<PublicEvent, CreateEventError>> {
    const end = resolveEnd(input.allDay, input.start, input.end);

    const eventValues: typeof eventTable.$inferInsert = {
        userId: input.userId,
        title: input.title ?? null,
        start: input.start,
        end: end,
        microlax: input.microlax,
        allDay: input.allDay,
    };

    const result = await withPgErrorMap(
        () => db
            .insert(eventTable)
            .values(eventValues)
            .returning(publicEventColumns),
        {
            [PG_ERROR.FOREIGN_KEY_VIOLATION]: "user-not-found",
            [PG_ERROR.CHECK_VIOLATION]: "invalid-time-range",
        } satisfies Partial<Record<PgErrorCode, CreateEventError>>
    );

    if (!result.ok) return result;
    const [created] = result.value;

    if (!created) throw new Error("Something went wrong during event creation");
    return Result.ok(created);
}

export async function updateEvent(eventId: string, input: UpdateEventInput): Promise<Result<PublicEvent, UpdateEventError>> {
    const values = compactDefined({
        title: input.title,
        start: input.start,
        end: input.end,
        allDay: input.allDay,
        microlax: input.microlax,
    }) satisfies Partial<typeof eventTable.$inferInsert>;

    const result = await withPgErrorMap(
        () => db
            .update(eventTable)
            .set(values)
            .where(eventByIdWhereClause(eventId))
            .returning(publicEventColumns),
        {
            [PG_ERROR.CHECK_VIOLATION]: "invalid-time-range"
        } satisfies Partial<Record<PgErrorCode, UpdateEventError>>
    );

    if (!result.ok) return result;

    const [updated] = result.value;
    if (!updated) return Result.err("not-found");

    return Result.ok(updated);
}

export async function replaceEvent(
    eventId: string,
    input: ReplaceEventInput
): Promise<Result<PublicEvent, ReplaceEventError>> {
    const end = resolveEnd(input.allDay, input.start, input.end);

    const result = await withPgErrorMap(
        () => db
            .update(eventTable)
            .set({
                userId: input.userId,
                title: input.title ?? null,
                start: input.start,
                end,
                microlax: input.microlax,
                allDay: input.allDay,
            })
            .where(eventByIdWhereClause(eventId))
            .returning(publicEventColumns),
        {
            [PG_ERROR.FOREIGN_KEY_VIOLATION]: "user-not-found",
            [PG_ERROR.CHECK_VIOLATION]: "invalid-time-range",
        } satisfies Partial<Record<PgErrorCode, ReplaceEventError>>,
    );

    if (result instanceof Err) return result;
    const [updated] = result.value;
    if (!updated) return Result.err("not-found");

    return Result.ok(updated);
}

export async function deleteEvent(eventId: string): Promise<Result<void, DeleteEventError>> {
    const [deleted] = await db
        .delete(eventTable)
        .where(eventByIdWhereClause(eventId))
        .returning({ id: eventTable.id });

    if (!deleted) return Result.err("not-found");
    return Result.empty();
}