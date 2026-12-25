import { db } from "../db/database.ts";
import { event as eventTable } from "../db/schema/index.ts";
import { PG_ERROR, getPgErrorCode } from "../lib/pgErrors.ts";
import {and, asc, count, eq, gte, lte, type SQL} from "drizzle-orm";

const ONE_HOUR_IN_MS = 60 * 60 * 1000;

export const publicEventColumns = {
    id: eventTable.id,
    title: eventTable.title,
    start: eventTable.start,
    end: eventTable.updatedAt,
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
    title: string;
    start: Date;
    end?: Date | null;
    microlax: boolean;
    allDay: boolean;
    userId: string;
}


export interface UpdateEventInput {
    title?: string;
    start?: Date;
    end?: Date | null;
    microlax?: boolean;
    allDay?: boolean;
}


export type CreateEventError = EventErrorUserNotFound | EventErrorInvalidTimeRange;
export type CreateEventResult =
    | { success: true, event: PublicEvent }
    | { success: false, error: CreateEventError | null };

export type UpdateEventError = EventErrorNotFound | EventErrorInvalidTimeRange;
export type UpdateEventResult =
    | { success: true, event: PublicEvent }
    | { success: false, error: UpdateEventError };

export type DeleteEventError = EventErrorNotFound;
export type DeleteEventResult =
    | { success: true }
    | { success: false, error: DeleteEventError };

function resolveEnd(allDay: boolean, start: Date, end?: Date | null): Date | null {
    if (end !== undefined) return end;
    if (allDay) return null;
    return new Date(start.getTime() + ONE_HOUR_IN_MS);
}

function eventByIdWhereClause(eventId: string, ownerUserId?: string) {
    const eventIdEquals = eq(eventTable.id, eventId);
    if (ownerUserId === undefined) return eventIdEquals;
    return and(eventIdEquals, eq(eventTable.userId, ownerUserId));
}

export async function listEvents(input: ListEventsInput) {
    const orderByClause: SQL[] = [
        asc(eventTable.createdAt),
        asc(eventTable.id),
    ];

    const conditions: SQL[] = [];
    conditions.push(eq(eventTable.userId, input.userId));

    if (input.fromDate) conditions.push(gte(eventTable.start, input.fromDate));
    if (input.toDate) conditions.push(lte(eventTable.start, input.toDate));

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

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


export async function createEvent(input: CreateEventInput): Promise<CreateEventResult> {
    const end = resolveEnd(input.allDay, input.start, input.end);

    const eventValues: typeof eventTable.$inferInsert = {
        userId: input.userId,
        title: input.title,
        start: input.start,
        end: end,
        microlax: input.microlax,
        allDay: input.allDay,
    };

    try {
        const [created] = await db
            .insert(eventTable)
            .values(eventValues)
            .returning(publicEventColumns);

        if (!created)
            return { success: false, error: null };

        return { success: true, event: created }
    } catch (err) {
        switch (getPgErrorCode(err)) {
            case PG_ERROR.FOREIGN_KEY_VIOLATION: return { success: false, error: "user-not-found" };
            case PG_ERROR.CHECK_VIOLATION: return { success: false, error: "invalid-time-range" };
        }
        throw err;
    }
}

function addIfNotUndefined<T>(input: T, item: keyof T) {
    if (input[item] === undefined) return {};
    return { [item]: input[item] };
}

function buildUpdatedValues<T extends object>(input: T) {
    const keys = Object.keys(input) as (keyof T)[];
    let values = {};
    for (const key of keys) {
        values = { ...values, ...addIfNotUndefined(input, key) };
    }
    return values;
}

export async function updateEvent(eventId: string, input: UpdateEventInput, ownerUserId?: string): Promise<UpdateEventResult> {
    try {
        const values: Partial<typeof eventTable.$inferInsert> = buildUpdatedValues(input);

        const [updated] = await db
            .update(eventTable)
            .set(values)
            .where(eventByIdWhereClause(eventId, ownerUserId))
            .returning(publicEventColumns);

        if (!updated) {
            return { success: false, error: "not-found" }
        }

        return { success: true, event: updated };
    } catch (err) {
        if (getPgErrorCode(err) === PG_ERROR.CHECK_VIOLATION) {
            return { success: false, error: "invalid-time-range" };
        }
        throw err;
    }
}

export async function deleteEvent(eventId: string, ownerUserId?: string): Promise<DeleteEventResult> {
    const [deleted] = await db
        .delete(eventTable)
        .where(eventByIdWhereClause(eventId, ownerUserId))
        .returning({ id: eventTable.id });

    if (!deleted) {
        return { success: false, error: "not-found" };
    }

    return { success: true };
}