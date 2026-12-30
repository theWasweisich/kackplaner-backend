import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { app } from "../../src/app.ts";
import { db, pool } from "../../src/db/database.ts";
import {
    group as groupTable,
    user as userTable,
    userGroup as userGroupTable,
} from "../../src/db/schema/index.ts";
import { SCOPE } from "../../src/lib/security/scopes.ts";
import {
    USER_PERMISSION,
    type UserPermission,
} from "../../src/lib/security/userPermissions.ts";
import {
    bodyAs,
    resetDatabase,
    seedApiKey,
    seedGroup,
    seedUser,
} from "./helpers.ts";

interface ApiGroup {
    id: string;
    name: string;
    displayName: string | null;
    permissions: UserPermission[];
    memberCount?: number;
}

interface GroupsListResponse {
    groups: ApiGroup[];
    total: number;
}

interface GroupMembersResponse {
    members: Array<{ id: string; username: string; passwordHash?: unknown }>;
    total: number;
}

interface UserPermissionsResponse {
    groups: ApiGroup[];
    permissions: UserPermission[];
}

const ALL_GROUP_AND_READ_SCOPES = [
    SCOPE.groups.read,
    SCOPE.groups.write,
    SCOPE.groups.edit,
    SCOPE.groups.delete,
    SCOPE.groups.members.edit,
    SCOPE.users.read,
] as const;

describe.skip("/api/v1/groups & /api/v1/users/:id/permissions", () => {
    let apiKey: string;

    beforeEach(async () => {
        await resetDatabase();
        apiKey = (await seedApiKey("groups-admin", ALL_GROUP_AND_READ_SCOPES)).rawKey;
    });

    afterAll(async () => {
        await pool.end();
    });

    it("creates, lists empty groups with memberCount 0, rejects case-insensitive duplicates, and renames safely", async () => {
        const created = bodyAs<{ group: ApiGroup }>(
            await request(app)
                .post("/api/v1/groups")
                .set("x-api-key", apiKey)
                .send({
                    name: "Admins",
                    displayName: "Administrators",
                    permissions: [USER_PERMISSION.users.list],
                })
                .expect(201),
        ).group;

        expect(created.name).toBe("admins");
        expect(created.permissions).toEqual([USER_PERMISSION.users.list]);

        await request(app)
            .post("/api/v1/groups")
            .set("x-api-key", apiKey)
            .send({ name: "ADMINS" })
            .expect(409);

        const list = bodyAs<GroupsListResponse>(
            await request(app)
                .get("/api/v1/groups")
                .set("x-api-key", apiKey)
                .expect(200),
        );
        expect(list.total).toBe(1);
        expect(list.groups[0]?.memberCount).toBe(0);

        await request(app)
            .patch(`/api/v1/groups/${created.id}`)
            .set("x-api-key", apiKey)
            .send({})
            .expect(400);

        const renamed = bodyAs<{ group: ApiGroup }>(
            await request(app)
                .patch(`/api/v1/groups/${created.id}`)
                .set("x-api-key", apiKey)
                .send({ name: "SuperAdmins" })
                .expect(200),
        ).group;

        expect(renamed.name).toBe("superadmins");
        expect(renamed.displayName).toBe("Administrators");
    });

    it("handles concurrent duplicate permission PUTs atomically and removes permissions cleanly", async () => {
        const seeded = await seedGroup({ name: "editors" });
        const perm = USER_PERMISSION.events.edit.any;

        await request(app)
            .put(`/api/v1/groups/${seeded.id}/permissions`)
            .set("x-api-key", apiKey)
            .send({ permission: "not:a:real:permission" })
            .expect(400);

        const responses = await Promise.all([
            request(app)
                .put(`/api/v1/groups/${seeded.id}/permissions`)
                .set("x-api-key", apiKey)
                .send({ permission: perm }),
            request(app)
                .put(`/api/v1/groups/${seeded.id}/permissions`)
                .set("x-api-key", apiKey)
                .send({ permission: perm }),
        ]);

        const statuses = responses.map((r) => r.status).sort((a, b) => a - b);
        expect(statuses).toEqual([204, 409]);

        const [stored] = await db
            .select({ permissions: groupTable.permissions })
            .from(groupTable)
            .where(eq(groupTable.id, seeded.id));
        expect(stored?.permissions).toEqual([perm]);

        await request(app)
            .delete(`/api/v1/groups/${seeded.id}/permissions`)
            .set("x-api-key", apiKey)
            .send({ permission: perm })
            .expect(204);

        await request(app)
            .delete(`/api/v1/groups/${seeded.id}/permissions`)
            .set("x-api-key", apiKey)
            .send({ permission: perm })
            .expect(404);
    });

    it("keeps member PUT idempotent, lists members without passwordHash, and cascades group deletion", async () => {
        const group = await seedGroup({ name: "moderators" });
        const user = await seedUser({ username: "heidi" });

        await request(app)
            .put(`/api/v1/groups/${group.id}/members/${randomUUID()}`)
            .set("x-api-key", apiKey)
            .expect(404);

        await request(app)
            .put(`/api/v1/groups/${group.id}/members/${user.id}`)
            .set("x-api-key", apiKey)
            .expect(204);

        // Repeating PUT stays idempotent thanks to composite PK + onConflictDoNothing
        await request(app)
            .put(`/api/v1/groups/${group.id}/members/${user.id}`)
            .set("x-api-key", apiKey)
            .expect(204);

        const membersRes = bodyAs<GroupMembersResponse>(
            await request(app)
                .get(`/api/v1/groups/${group.id}/members`)
                .set("x-api-key", apiKey)
                .expect(200),
        );
        expect(membersRes.total).toBe(1);
        expect("passwordHash" in (membersRes.members[0] ?? {})).toBe(false);

        const listRes = bodyAs<GroupsListResponse>(
            await request(app)
                .get("/api/v1/groups")
                .set("x-api-key", apiKey)
                .expect(200),
        );
        expect(listRes.groups[0]?.memberCount).toBe(1);

        await request(app)
            .delete(`/api/v1/groups/${group.id}`)
            .set("x-api-key", apiKey)
            .expect(204);

        const memberships = await db
            .select()
            .from(userGroupTable)
            .where(eq(userGroupTable.userId, user.id));
        expect(memberships).toHaveLength(0);

        const [stillExists] = await db
            .select({ id: userTable.id })
            .from(userTable)
            .where(eq(userTable.id, user.id));
        expect(stillExists).toBeDefined();
    });

    it("deduplicates resolved user permissions and filters stale DB entries", async () => {
        const user = await seedUser({ username: "ivan" });
        const g1 = await seedGroup({
            name: "g1",
            permissions: [USER_PERMISSION.users.list, USER_PERMISSION.events.view.any],
        });
        const g2 = await seedGroup({
            name: "g2",
            permissions: [USER_PERMISSION.users.list, USER_PERMISSION.groups.read],
        });

        // Inject a stale/removed permission string directly in Postgres
        await db
            .update(groupTable)
            .set({
                permissions: [
                    USER_PERMISSION.users.list,
                    "legacy:removed:perm" as UserPermission,
                ],
            })
            .where(eq(groupTable.id, g2.id));

        await request(app)
            .put(`/api/v1/groups/${g1.id}/members/${user.id}`)
            .set("x-api-key", apiKey)
            .expect(204);
        await request(app)
            .put(`/api/v1/groups/${g2.id}/members/${user.id}`)
            .set("x-api-key", apiKey)
            .expect(204);

        const summary = bodyAs<UserPermissionsResponse>(
            await request(app)
                .get(`/api/v1/users/${user.id}/permissions`)
                .set("x-api-key", apiKey)
                .expect(200),
        );

        expect(summary.groups.map((g) => g.name)).toEqual(["g1", "g2"]);
        expect(summary.permissions.sort()).toEqual(
            [USER_PERMISSION.events.view.any, USER_PERMISSION.users.list].sort(),
        );

        await request(app)
            .get(`/api/v1/users/${randomUUID()}/permissions`)
            .set("x-api-key", apiKey)
            .expect(404);
    });
});