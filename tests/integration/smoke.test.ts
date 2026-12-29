import request from "supertest";
import { describe, expect, it } from "vitest";
import { app } from "../../src/app.ts";
import { db } from "../../src/db/database.ts";
import { auditLog, user as userTable } from "../../src/db/schema/index.ts";

describe("integration smoke tests", () => {
    it("responds to GET /health", async () => {
        const _res = await request(app).get("/health").expect(200);
    });

    it("has migrated core tables available in Postgres", async () => {
        const [users, audits] = await Promise.all([
            db.select({ id: userTable.id }).from(userTable).limit(1),
            db.select({ id: auditLog.id }).from(auditLog).limit(1),
        ]);

        expect(Array.isArray(users)).toBe(true);
        expect(Array.isArray(audits)).toBe(true);
    });

    it("rejects unauthenticated requests to protected routes with 401", async () => {
        await request(app).get("/api/v1/users").expect(401);
    })
})