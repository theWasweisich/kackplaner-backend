// tests/integration/auditLog.test.ts
import { asc, eq } from "drizzle-orm";
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { app } from "../../src/app.ts";
import { db, pool } from "../../src/db/database.ts";
import {
    apiKey as apiKeyTable,
    auditLog as auditLogTable,
} from "../../src/db/schema/index.ts";
import { SCOPE } from "../../src/lib/security/scopes.ts";
import { ACTING_USER_ID_HEADER } from "../../src/middlewares/requireAuditContext.ts";
import {
    TEST_PASSWORD,
    bodyAs,
    resetDatabase,
    seedApiKey,
    seedUser,
} from "./helpers.ts";

interface UserResponse {
    user: { id: string; username: string };
}

const AUDIT_SCOPES = [
    SCOPE.users.create,
    SCOPE.users.update,
    SCOPE.users.password.reset,
    SCOPE.users.delete,
] as const;

describe("audit_log persistence & atomicity", () => {
    beforeEach(async () => {
        await resetDatabase();
    });

    afterAll(async () => {
        await pool.end();
    });

    it("records the full user lifecycle with scalar targetId, actorUserId, and no leaked secrets", async () => {
        const key = await seedApiKey("bff-audit-test", AUDIT_SCOPES);
        const actingUser = await seedUser({ username: "operator" });
        const resetPassword = "super-secret-reset-password-9";

        const created = bodyAs<UserResponse>(
            await request(app)
                .post("/api/v1/users")
                .set("x-api-key", key.rawKey)
                .set(ACTING_USER_ID_HEADER, actingUser.id)
                .send({
                    username: "target",
                    displayName: "Target User",
                    password: TEST_PASSWORD,
                })
                .expect(201),
        ).user;

        await request(app)
            .patch(`/api/v1/users/${created.id}`)
            .set("x-api-key", key.rawKey)
            .set(ACTING_USER_ID_HEADER, actingUser.id)
            .send({ disabled: true })
            .expect(200);

        await request(app)
            .patch(`/api/v1/users/${created.id}`)
            .set("x-api-key", key.rawKey)
            .send({ disabled: false })
            .expect(200);

        await request(app)
            .post(`/api/v1/users/${created.id}/password/reset`)
            .set("x-api-key", key.rawKey)
            .send({ password: resetPassword })
            .expect(200);

        await request(app)
            .delete(`/api/v1/users/${created.id}`)
            .set("x-api-key", key.rawKey)
            .expect(204);

        // Deleting the acting API key preserves the snapshotted actor metadata
        await db.delete(apiKeyTable).where(eq(apiKeyTable.id, key.id));

        const logs = await db
            .select()
            .from(auditLogTable)
            .where(eq(auditLogTable.targetId, created.id))
            .orderBy(asc(auditLogTable.createdAt), asc(auditLogTable.id));

        expect(logs.map((row) => row.action)).toEqual([
            "user.created",
            "user.disabled",
            "user.enabled",
            "user.password.reset",
            "user.deleted",
        ]);

        expect(logs[0]?.actorUserId).toBe(actingUser.id);
        expect(logs[2]?.actorUserId).toBeNull();

        for (const row of logs) {
            expect(row.targetType).toBe("user");
            expect(row.targetId).toBe(created.id);
            expect(row.actorApiKeyId).toBe(key.id);
            expect(row.actorApiKeyName).toBe("bff-audit-test");
            expect(typeof row.requestId).toBe("string");
            expect(row.requestId?.length).toBeGreaterThan(0);

            const serialized = JSON.stringify(row.metadata);
            expect(serialized).not.toContain(TEST_PASSWORD);
            expect(serialized).not.toContain(resetPassword);
            expect(serialized).not.toContain("passwordHash");
        }
    });

    it("writes one audit row per bulk-created user sharing the same requestId", async () => {
        const key = await seedApiKey("bulk-audit", [SCOPE.users.create]);

        const res = await request(app)
            .post("/api/v1/users/bulk")
            .set("x-api-key", key.rawKey)
            .send([
                { username: "one", displayName: "One", password: TEST_PASSWORD },
                { username: "two", displayName: "Two", password: TEST_PASSWORD },
            ])
            .expect(201);

        const createdUsers = bodyAs<{ users: Array<{ id: string; username: string }> }>(
            res,
        ).users;
        const logs = await db.select().from(auditLogTable);

        expect(logs).toHaveLength(2);
        expect(logs[0]?.requestId).toBe(logs[1]?.requestId);
        expect(logs.map((row) => row.targetId).sort()).toEqual(
            createdUsers.map((u) => u.id).sort(),
        );
    });

    it("leaves no audit rows when a transaction rolls back on 409", async () => {
        const key = await seedApiKey("rollback-audit", [SCOPE.users.create]);
        await seedUser({ username: "existing" });

        await request(app)
            .post("/api/v1/users")
            .set("x-api-key", key.rawKey)
            .send({
                username: "EXISTING",
                displayName: "Dup",
                password: TEST_PASSWORD,
            })
            .expect(409);

        await request(app)
            .post("/api/v1/users/bulk")
            .set("x-api-key", key.rawKey)
            .send([
                { username: "fresh", displayName: "Fresh", password: TEST_PASSWORD },
                { username: "existing", displayName: "Dup", password: TEST_PASSWORD },
            ])
            .expect(409);

        const logs = await db.select().from(auditLogTable);
        expect(logs).toHaveLength(0);
    });
});