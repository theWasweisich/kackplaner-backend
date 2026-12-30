import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { app } from "../../src/app.ts";
import { db, pool } from "../../src/db/database.ts";
import { PG_ERROR, getPgErrorCode } from "../../src/db/pgErrors.ts";
import { event as eventTable } from "../../src/db/schema/index.ts";
import { SCOPE } from "../../src/lib/security/scopes.ts";
import {
    bodyAs,
    resetDatabase,
    seedApiKey,
    seedEvent,
    seedUser,
} from "./helpers.ts";

interface ApiEvent {
    id: string;
    userId: string | null;
    title: string | null;
    start: string;
    end: string | null;
    allDay: boolean;
    microlax: boolean;
    createdAt: string;
    updatedAt: string;
}

interface EventsListResponse {
    events: ApiEvent[];
    total: number;
}

const ALL_EVENT_SCOPES = [
    SCOPE.events.view,
    SCOPE.events.new,
    SCOPE.events.overwrite,
    SCOPE.events.edit,
    SCOPE.events.delete,
] as const;

describe("/api/v1/events", () => {
    let apiKey: string;

    beforeEach(async () => {
        await resetDatabase();
        apiKey = (await seedApiKey("events-admin", ALL_EVENT_SCOPES)).rawKey;
    });

    afterAll(async () => {
        await pool.end();
    });

    it("computes default end for timed and allDay events, and enforces user FK and time range", async () => {
        const alice = await seedUser({ username: "alice" });
        const start = "2026-12-25T10:00:00.000Z";

        const timed = bodyAs<{ event: ApiEvent }>(
            await request(app)
                .post("/api/v1/events")
                .set("x-api-key", apiKey)
                .send({ userId: alice.id, title: "Timed", start, allDay: false })
                .expect(201),
        ).event;
        expect(timed.end).toBe("2026-12-25T11:00:00.000Z");

        const allDay = bodyAs<{ event: ApiEvent }>(
            await request(app)
                .post("/api/v1/events")
                .set("x-api-key", apiKey)
                .send({ userId: alice.id, title: "All Day", start, allDay: true })
                .expect(201),
        ).event;
        expect(allDay.end).toBeNull();

        await request(app)
            .post("/api/v1/events")
            .set("x-api-key", apiKey)
            .send({
                userId: alice.id,
                title: "Open-ended",
                start,
                end: null,
                allDay: false,
            })
            .expect(201)
            .then((res) => {
                expect(bodyAs<{ event: ApiEvent }>(res).event.end).toBeNull();
            });

        // Reject end <= start
        await request(app)
            .post("/api/v1/events")
            .set("x-api-key", apiKey)
            .send({
                userId: alice.id,
                title: "Zero length",
                start,
                end: start,
            })
            .expect(400);

        await request(app)
            .post("/api/v1/events")
            .set("x-api-key", apiKey)
            .send({
                userId: randomUUID(),
                title: "Orphan",
                start,
            })
            .expect(404);
    });

    it("enforces event_end_after_start CHECK constraint directly in Postgres", async () => {
        const start = new Date("2026-12-25T10:00:00.000Z");

        let caughtCode: string | undefined;
        try {
            await db.insert(eventTable).values({
                title: "Invalid DB row",
                start,
                end: start,
                allDay: false,
                microlax: false,
            });
        } catch (err) {
            caughtCode = getPgErrorCode(err);
        }

        expect(caughtCode).toBe(PG_ERROR.CHECK_VIOLATION);
    });

    it("filters events by userId, allows fromDate === toDate, and returns real end on GET /:id", async () => {
        const alice = await seedUser({ username: "alice" });
        const bob = await seedUser({ username: "bob" });

        const exact = new Date("2026-12-25T12:00:00.000Z");
        const e1 = await seedEvent(alice.id, {
            title: "Alice Noon",
            start: exact,
            end: new Date("2026-12-25T13:00:00.000Z"),
        });
        await seedEvent(bob.id, {
            title: "Bob Noon",
            start: exact,
            end: new Date("2026-12-25T13:00:00.000Z"),
        });

        const filtered = bodyAs<EventsListResponse>(
            await request(app)
                .get(
                    `/api/v1/events?userId=${alice.id}&fromDate=${exact.toISOString()}&toDate=${exact.toISOString()}`,
                )
                .set("x-api-key", apiKey)
                .expect(200),
        );
        expect(filtered.total).toBe(1);
        expect(filtered.events[0]?.id).toBe(e1.id);

        await request(app)
            .get(
                `/api/v1/events?fromDate=2026-12-26T00:00:00.000Z&toDate=2026-12-25T00:00:00.000Z`,
            )
            .set("x-api-key", apiKey)
            .expect(400);

        const single = bodyAs<{ event: ApiEvent }>(
            await request(app)
                .get(`/api/v1/events/${e1.id}`)
                .set("x-api-key", apiKey)
                .expect(200),
        ).event;
        expect(single.end).toBe("2026-12-25T13:00:00.000Z");
        expect(single.end).not.toBe(single.updatedAt);
    });

    it("preserves title on partial PATCH, advances updatedAt via trigger, and catches DB time-range violations", async () => {
        const alice = await seedUser({ username: "alice" });
        const seeded = await seedEvent(alice.id, {
            title: "Original title",
            start: new Date("2026-12-25T10:00:00.000Z"),
            end: new Date("2026-12-25T11:00:00.000Z"),
        });

        const oldUpdatedAt = new Date("2020-01-01T00:00:00.000Z");
        await db
            .update(eventTable)
            .set({ updatedAt: oldUpdatedAt })
            .where(eq(eventTable.id, seeded.id));

        const patched = bodyAs<{ event: ApiEvent }>(
            await request(app)
                .patch(`/api/v1/events/${seeded.id}`)
                .set("x-api-key", apiKey)
                .send({ microlax: true })
                .expect(200),
        ).event;
        expect(patched.title).toBe("Original title");
        expect(patched.microlax).toBe(true);
        expect(new Date(patched.updatedAt).getTime()).toBeGreaterThan(
            oldUpdatedAt.getTime(),
        );

        // Moving only start past existing end hits Postgres CHECK -> 400
        await request(app)
            .patch(`/api/v1/events/${seeded.id}`)
            .set("x-api-key", apiKey)
            .send({ start: "2026-12-25T12:00:00.000Z" })
            .expect(400);
    });

    it.skip("overwrites with PUT, deletes with DELETE, and sets userId to null when user is deleted", async () => {
        const alice = await seedUser({ username: "alice" });
        const bob = await seedUser({ username: "bob" });
        const seeded = await seedEvent(alice.id, { title: "Initial" });

        const replaced = bodyAs<{ event: ApiEvent }>(
            await request(app)
                .put(`/api/v1/events/${seeded.id}`)
                .set("x-api-key", apiKey)
                .send({
                    userId: bob.id,
                    title: "Overwritten",
                    start: "2026-12-26T08:00:00.000Z",
                    allDay: true,
                    microlax: true,
                })
                .expect(200),
        ).event;
        expect(replaced.userId).toBe(bob.id);
        expect(replaced.title).toBe("Overwritten");
        expect(replaced.end).toBeNull();

        // Verify user delete triggers onDelete: "set null"
        const deleteUserKey = (await seedApiKey("deleter", [SCOPE.users.delete]))
            .rawKey;
        await request(app)
            .delete(`/api/v1/users/${bob.id}`)
            .set("x-api-key", deleteUserKey)
            .expect(204);

        const [orphaned] = await db
            .select({ userId: eventTable.userId })
            .from(eventTable)
            .where(eq(eventTable.id, seeded.id));
        expect(orphaned?.userId).toBeNull();

        await request(app)
            .delete(`/api/v1/events/${seeded.id}`)
            .set("x-api-key", apiKey)
            .expect(204);

        await request(app)
            .get(`/api/v1/events/${seeded.id}`)
            .set("x-api-key", apiKey)
            .expect(404);
    });
});