import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { app } from "../../src/app.ts";
import { pool } from "../../src/db/database.ts";
import { SCOPE } from "../../src/lib/security/scopes.ts";
import { ACTING_USER_ID_HEADER } from "../../src/middlewares/requireAuditContext.ts";
import {
    TEST_PASSWORD,
    attachRoleToKey,
    bodyAs,
    resetDatabase,
    seedApiKey,
} from "./helpers.ts";

interface ErrorBody {
    error: string;
}

describe("requireApiKey & requireAuditContext", () => {
    beforeEach(async () => {
        await resetDatabase();
    });

    afterAll(async () => {
        await pool.end();
    });

    it("rejects missing and malformed API keys with 401", async () => {
        await request(app).get("/api/v1/users").expect(401);

        const malformed = ["nodot", "prefix.", ".secret", "a.b.c", "a".repeat(257)];
        for (const key of malformed) {
            await request(app)
                .get("/api/v1/users")
                .set("x-api-key", key)
                .expect(401);
        }
    });

    it("returns generic 401 for unknown, tampered, revoked, and expired keys", async () => {
        const valid = await seedApiKey("valid", [SCOPE.users.read]);
        const revoked = await seedApiKey("revoked", [SCOPE.users.read], {
            revokedAt: new Date("2026-01-01T00:00:00.000Z"),
        });
        const expired = await seedApiKey("expired", [SCOPE.users.read], {
            expiresAt: new Date("2020-01-01T00:00:00.000Z"),
        });

        const cases = [
            "kp_nonexistent.invalidsecret",
            `${valid.keyPrefix}.wrongsecret`,
            revoked.rawKey,
            expired.rawKey,
        ];

        for (const key of cases) {
            const res = await request(app)
                .get("/api/v1/users")
                .set("x-api-key", key)
                .expect(401);

            const body = bodyAs<ErrorBody>(res);
            expect(body.error.toLowerCase()).not.toContain("revoked");
            expect(body.error.toLowerCase()).not.toContain("this key is expired");
        }
    });

    it("accepts a key expiring in the future and rejects missing scopes with 403", async () => {
        const future = new Date(Date.now() + 60 * 60 * 1000);
        const readOnly = await seedApiKey("reader", [SCOPE.users.read], {
            expiresAt: future,
        });

        await request(app)
            .get("/api/v1/users")
            .set("x-api-key", readOnly.rawKey)
            .expect(200);

        await request(app)
            .post("/api/v1/users")
            .set("x-api-key", readOnly.rawKey)
            .send({
                username: "alice",
                displayName: "Alice",
                password: TEST_PASSWORD,
            })
            .expect(403);
    });

    it("rejects a valid roleless key with 403 on scoped routes", async () => {
        const roleless = await seedApiKey("roleless", [], { attachRole: false });

        await request(app)
            .get("/api/v1/users")
            .set("x-api-key", roleless.rawKey)
            .expect(403);
    });

    it("merges scopes across multiple roles assigned to one key", async () => {
        const multi = await seedApiKey("multi", [SCOPE.users.read]);
        await attachRoleToKey(multi.id, "groups-reader", [SCOPE.groups.read]);

        await request(app)
            .get("/api/v1/users")
            .set("x-api-key", multi.rawKey)
            .expect(200);

        await request(app)
            .get("/api/v1/groups")
            .set("x-api-key", multi.rawKey)
            .expect(200);
    });

    it("rejects malformed x-acting-user-id headers with 400 on audited routes", async () => {
        const writer = await seedApiKey("writer", [SCOPE.users.create]);

        await request(app)
            .post("/api/v1/users")
            .set("x-api-key", writer.rawKey)
            .set(ACTING_USER_ID_HEADER, "not-a-uuid")
            .send({
                username: "alice",
                displayName: "Alice",
                password: TEST_PASSWORD,
            })
            .expect(400);
    });
});