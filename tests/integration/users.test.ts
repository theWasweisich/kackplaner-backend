import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { app } from "../../src/app.ts";
import { db, pool } from "../../src/db/database.ts";
import { user as userTable } from "../../src/db/schema/index.ts";
import { verifyPassword } from "../../src/lib/security/passwords.ts";
import { SCOPE } from "../../src/lib/security/scopes.ts";
import {
    TEST_PASSWORD,
    bodyAs,
    resetDatabase,
    seedApiKey,
    seedUser,
} from "./helpers.ts";

interface ApiUser {
    id: string;
    username: string;
    displayName: string;
    tokenVersion: number;
    disabledAt: string | null;
    createdAt: string;
    updatedAt: string;
    passwordHash?: unknown;
}

interface UserResponse {
    user: ApiUser;
}

interface UsersListResponse {
    users: ApiUser[];
    total: number;
    limit: number;
    offset: number;
}

const ALL_USER_SCOPES = [
    SCOPE.users.read,
    SCOPE.users.create,
    SCOPE.users.update,
    SCOPE.users.password.reset,
    SCOPE.users.delete,
] as const;

describe("/api/v1/users", () => {
    let apiKey: string;

    beforeEach(async () => {
        await resetDatabase();
        apiKey = (await seedApiKey("users-admin", ALL_USER_SCOPES)).rawKey;
    });

    afterAll(async () => {
        await pool.end();
    });

    it("creates users with lowercase usernames, omits passwordHash, and rejects case-insensitive duplicates", async () => {
        const createdRes = await request(app)
            .post("/api/v1/users")
            .set("x-api-key", apiKey)
            .send({
                username: "Alice",
                displayName: "Alice Example",
                password: TEST_PASSWORD,
            })
            .expect(201);

        const { user } = bodyAs<UserResponse>(createdRes);
        expect(user.username).toBe("alice");
        expect(user.displayName).toBe("Alice Example");
        expect("passwordHash" in user).toBe(false);

        await request(app)
            .post("/api/v1/users")
            .set("x-api-key", apiKey)
            .send({
                username: "ALICE",
                displayName: "Duplicate Alice",
                password: TEST_PASSWORD,
            })
            .expect(409);
    });

    it("filters disabled users by default and escapes LIKE wildcards in search", async () => {
        await seedUser({ username: "user_one", displayName: "One" });
        await seedUser({ username: "userXone", displayName: "Two" });
        await seedUser({
            username: "disabled_user",
            displayName: "Disabled",
            disabledAt: new Date("2026-01-01T00:00:00.000Z"),
        });

        const defaultList = bodyAs<UsersListResponse>(
            await request(app).get("/api/v1/users").set("x-api-key", apiKey).expect(200),
        );
        expect(defaultList.total).toBe(2);

        const withDisabled = bodyAs<UsersListResponse>(
            await request(app)
                .get("/api/v1/users?includeDisabled=true")
                .set("x-api-key", apiKey)
                .expect(200),
        );
        expect(withDisabled.total).toBe(3);

        const escapedSearch = bodyAs<UsersListResponse>(
            await request(app)
                .get("/api/v1/users?search=user_")
                .set("x-api-key", apiKey)
                .expect(200),
        );
        expect(escapedSearch.users.map((u) => u.username)).toEqual(["user_one"]);
    });

    it("handles bulk validation and atomic 409 rollback", async () => {
        await request(app)
            .post("/api/v1/users/bulk")
            .set("x-api-key", apiKey)
            .send([])
            .expect(400);

        const tooMany = Array.from({ length: 51 }, (_, i) => ({
            username: `bulkuser${i}`,
            displayName: `Bulk ${i}`,
            password: TEST_PASSWORD,
        }));
        await request(app)
            .post("/api/v1/users/bulk")
            .set("x-api-key", apiKey)
            .send(tooMany)
            .expect(400);

        await request(app)
            .post("/api/v1/users/bulk")
            .set("x-api-key", apiKey)
            .send([
                { username: "Bob", displayName: "Bob 1", password: TEST_PASSWORD },
                { username: "bob", displayName: "Bob 2", password: TEST_PASSWORD },
            ])
            .expect(400);

        const createdRes = await request(app)
            .post("/api/v1/users/bulk")
            .set("x-api-key", apiKey)
            .send([
                { username: "carol", displayName: "Carol", password: TEST_PASSWORD },
                { username: "dave", displayName: "Dave", password: TEST_PASSWORD },
            ])
            .expect(201);

        const created = bodyAs<{ users: ApiUser[] }>(createdRes);
        expect(created.users).toHaveLength(2);
        for (const u of created.users) {
            expect("passwordHash" in u).toBe(false);
        }

        // Partial conflict rolls back the entire batch
        await request(app)
            .post("/api/v1/users/bulk")
            .set("x-api-key", apiKey)
            .send([
                { username: "erin", displayName: "Erin", password: TEST_PASSWORD },
                { username: "carol", displayName: "Dup", password: TEST_PASSWORD },
            ])
            .expect(409);

        const [erin] = await db
            .select({ id: userTable.id })
            .from(userTable)
            .where(eq(userTable.username, "erin"));
        expect(erin).toBeUndefined();
    });

    it("updates, disables idempotently, re-enables, resets password, and advances updatedAt", async () => {
        const seeded = await seedUser({ username: "frank", displayName: "Frank" });
        const oldUpdatedAt = new Date("2020-01-01T00:00:00.000Z");
        await db
            .update(userTable)
            .set({ updatedAt: oldUpdatedAt })
            .where(eq(userTable.id, seeded.id));

        await request(app)
            .patch(`/api/v1/users/${seeded.id}`)
            .set("x-api-key", apiKey)
            .send({})
            .expect(400);

        const disabled1 = bodyAs<UserResponse>(
            await request(app)
                .patch(`/api/v1/users/${seeded.id}`)
                .set("x-api-key", apiKey)
                .send({ disabled: true })
                .expect(200),
        ).user;
        expect(disabled1.disabledAt).not.toBeNull();
        expect(disabled1.tokenVersion).toBe(1);
        expect(new Date(disabled1.updatedAt).getTime()).toBeGreaterThan(
            oldUpdatedAt.getTime(),
        );

        // Re-disabling preserves the original disabledAt timestamp
        const disabled2 = bodyAs<UserResponse>(
            await request(app)
                .patch(`/api/v1/users/${seeded.id}`)
                .set("x-api-key", apiKey)
                .send({ disabled: true })
                .expect(200),
        ).user;
        expect(disabled2.disabledAt).toBe(disabled1.disabledAt);

        const enabled = bodyAs<UserResponse>(
            await request(app)
                .patch(`/api/v1/users/${seeded.id}`)
                .set("x-api-key", apiKey)
                .send({ disabled: false, username: "Franklin" })
                .expect(200),
        ).user;
        expect(enabled.disabledAt).toBeNull();
        expect(enabled.username).toBe("franklin");

        const newPassword = "brand-new-secure-password-2";
        const resetRes = bodyAs<UserResponse>(
            await request(app)
                .post(`/api/v1/users/${seeded.id}/password/reset`)
                .set("x-api-key", apiKey)
                .send({ password: newPassword })
                .expect(200),
        ).user;
        expect("passwordHash" in resetRes).toBe(false);
        expect(resetRes.tokenVersion).toBeGreaterThan(enabled.tokenVersion);

        const [stored] = await db
            .select({ passwordHash: userTable.passwordHash })
            .from(userTable)
            .where(eq(userTable.id, seeded.id));
        expect(stored).toBeDefined();
        expect(await verifyPassword(newPassword, stored.passwordHash)).toBe(true);
        expect(await verifyPassword(TEST_PASSWORD, stored.passwordHash)).toBe(
            false,
        );
    });

    it("returns 404 on unknown user UUIDs and deletes cleanly", async () => {
        await request(app)
            .get(`/api/v1/users/${randomUUID()}`)
            .set("x-api-key", apiKey)
            .expect(404);

        const seeded = await seedUser({ username: "grace" });
        await request(app)
            .delete(`/api/v1/users/${seeded.id}`)
            .set("x-api-key", apiKey)
            .expect(204);

        await request(app)
            .delete(`/api/v1/users/${seeded.id}`)
            .set("x-api-key", apiKey)
            .expect(404);

        const [countRow] = await db
            .select({ total: sql<number>`count(*)::int` })
            .from(userTable);
        expect(countRow?.total).toBe(0);
    });
});