import request from "supertest";
import {afterAll, describe, expect, it} from "vitest";
import { app } from "../../src/app.ts";
import {db, pool} from "../../src/db/database.ts";
import {
    auditLog as auditLogTable,
    user as userTable,
    apiRole as apiRoleTable,
    group as groupTable,
    userGroup as userGroupTable,
    event as eventTable,
    apiKey as apiKeyTable,
} from "../../src/db/schema/index.ts";

describe("integration smoke tests", () => {
    afterAll(async () => {
        await pool.end();
    })

    it("responds to GET /health", async () => {
        const _res = await request(app).get("/health").expect(200);
    });

    it("has migrated core tables available in Postgres", async () => {
        const tables = await Promise.all([
            db.select({ id: userTable.id }).from(userTable).limit(1),
            db.select({ id: auditLogTable.id }).from(auditLogTable).limit(1),
            db.select({ id: apiRoleTable.id }).from(apiRoleTable).limit(1),
            db.select({ id: groupTable.id }).from(groupTable).limit(1),
            db.select({ id: userGroupTable.groupId }).from(userGroupTable).limit(1),
            db.select({ id: eventTable.id }).from(eventTable).limit(1),
            db.select({ id: apiKeyTable.id }).from(apiKeyTable).limit(1),
        ]);

        for (const table of tables) {
            expect(Array.isArray(table)).toBe(true);
        }
    });

    it("rejects unauthenticated requests to protected routes with 401", async () => {
        await request(app).get("/api/v1/users").expect(401);
    })
})