import {group as groupTable, user as userTable, userGroup as userGroupTable,} from "../db/schema/index.ts";
import {PG_ERROR, type PgErrorCode, withPgErrorMap} from "../db/pgErrors.ts";
import {isUserPermission, type UserPermission} from "../lib/security/userPermissions.ts";
import {type PublicUser, publicUserColumns} from "./userRepository.ts";
import {db} from "../db/database.ts";
import {and, asc, count, eq, ilike, or, sql, type SQL} from "drizzle-orm";
import {Err, Result} from "../lib/results.ts";
import {compactDefined} from "../lib/objects.ts";
import {type AuditContext, type DbOrTx, recordAuditLog} from "./auditLogRepository.ts";

export const publicGroupColumns = {
    id: groupTable.id,
    name: groupTable.name,
    displayName: groupTable.displayName,
    permissions: groupTable.permissions,
    createdAt: groupTable.createdAt,
    updatedAt: groupTable.updatedAt,
};

type SelectedGroup = typeof groupTable.$inferSelect;
export type PublicGroup = Pick<
    SelectedGroup,
    keyof typeof publicGroupColumns
>;

export type PublicGroupWithCount = PublicGroup & {
    memberCount: number;
};

type NotFoundError = "not-found";
type PermissionPresenceErrors =
    | "permission-already-present"
    | "permission-not-present";

export type GroupError =
    | NotFoundError
    | PermissionPresenceErrors
    | "name-taken"
    | "user-not-found";

export type ModifyGroupPermissionError =
    | NotFoundError
    | PermissionPresenceErrors;

export interface ListGroupsInput {
    limit: number;
    offset: number;
    search?: string;
}

export interface ListGroupsResult {
    groups: PublicGroupWithCount[];
    total: number;
    limit: number;
    offset: number;
}

export interface CreateGroupInput {
    name: string;
    displayName?: string | null;
    permissions?: UserPermission[];
}

export interface UpdateGroupInput {
    name?: string;
    displayName?: string | null;
}

export interface ListGroupMembersInput {
    limit: number;
    offset: number;
}

export interface ListGroupMembersResult {
    members: PublicUser[];
    total: number;
    limit: number;
    offset: number;
}

export interface UserPermissionsSummary {
    groups: PublicGroup[];
    permissions: UserPermission[];
}

const NAME_UNIQUE_ERROR_MAP = {
    [PG_ERROR.UNIQUE_VIOLATION]: "name-taken",
} satisfies Partial<Record<PgErrorCode, "name-taken">>;

const MEMBERSHIP_FK_ERROR_MAP = {
    [PG_ERROR.FOREIGN_KEY_VIOLATION]: "fk-violation",
} satisfies Partial<Record<PgErrorCode, "fk-violation">>;

function escapeLikePattern(value: string): string {
    return value.replace(/[\\%_]/g, "\\$&");
}

function toPublicGroup(row: PublicGroup): PublicGroup {
    return {
        ...row,
        permissions: row.permissions.filter(isUserPermission),
    };
}

function normalizeGroupName(name: string): string {
    return name.trim().toLowerCase();
}

async function groupExists(groupId: string, client: DbOrTx): Promise<boolean> {
    const [row] = await client
        .select({ id: groupTable.id })
        .from(groupTable)
        .where(eq(groupTable.id, groupId))
        .limit(1);

    return row !== undefined;
}

export async function listGroups(input: ListGroupsInput): Promise<ListGroupsResult> {
    const conditions: SQL[] = [];

    if (input.search) {
        const pattern = `%${escapeLikePattern(input.search)}%`;
        const searchFilter = or(
            ilike(groupTable.name, pattern),
            ilike(groupTable.displayName, pattern),
        );
        if (searchFilter) conditions.push(searchFilter);
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const [rows, [countRow]] = await Promise.all([
        db
            .select({
                ...publicGroupColumns,
                memberCount: count(userGroupTable.userId),
            })
            .from(groupTable)
            .leftJoin(userGroupTable, eq(groupTable.id, userGroupTable.groupId))
            .where(whereClause)
            .groupBy(groupTable.id)
            .orderBy(asc(groupTable.name), asc(groupTable.id))
            .limit(input.limit)
            .offset(input.offset),
        db.select({ total: count() }).from(groupTable).where(whereClause),
    ]);

    return {
        groups: rows.map(row => ({
            ...toPublicGroup(row),
            memberCount: row.memberCount
        })),
        total: countRow?.total ?? 0,
        limit: input.limit,
        offset: input.offset
    };
}

export async function getGroupById(
    groupId: string,
): Promise<PublicGroup | null> {
    const [row] = await db
        .select(publicGroupColumns)
        .from(groupTable)
        .where(eq(groupTable.id, groupId))
        .limit(1);

    return row ? toPublicGroup(row) : null;
}

export async function createGroup(
    input: CreateGroupInput,
    audit: AuditContext
): Promise<Result<PublicGroup, "name-taken">> {
    const values: typeof groupTable.$inferInsert = {
        name: normalizeGroupName(input.name),
        displayName: input.displayName ?? null,
        permissions: Array.from(new Set(input.permissions ?? [])),
    };

    const created = await withPgErrorMap(
        () => db.transaction(async (tx) => {
            const [row] = await tx.insert(groupTable).values(values).returning(publicGroupColumns);
            if (!row)
                throw new Error("Inserting into group returned no row");

            await recordAuditLog(tx, audit, {
                action: "group.created",
                targetType: "group",
                targetId: row.id,
                metadata: {
                    name: row.name,
                    permissions: row.permissions,
                },
            });

            return row;
        }),
        NAME_UNIQUE_ERROR_MAP,
    );

    if (created instanceof Err) return created;

    return Result.ok(toPublicGroup(created.value));
}

export async function updateGroup(
    groupId: string,
    input: UpdateGroupInput,
    audit: AuditContext
): Promise<Result<PublicGroup, "not-found" | "name-taken">> {
    const values = compactDefined({
        name: input.name !== undefined ? normalizeGroupName(input.name) : undefined,
        displayName: input.displayName,
    }) satisfies Partial<typeof groupTable.$inferInsert>;

    const changedFields = Object.entries(input)
        .filter(([, value]) => value !== undefined)
        .map(([key]) => key);

    const result = await withPgErrorMap(
        () =>
            db.transaction(async (tx) => {
                const [updated] = await tx
                    .update(groupTable)
                    .set(values)
                    .where(eq(groupTable.id, groupId))
                    .returning(publicGroupColumns);

                if (!updated) return null;

                await recordAuditLog(tx, audit, {
                    action: "group.updated",
                    targetType: "group",
                    targetId: updated.id,
                    metadata: {
                        name: updated.name,
                        fields: changedFields
                    },
                });
                return updated;
            }),
        NAME_UNIQUE_ERROR_MAP,
    );

    if (!result.ok) return result;
    if (!result.value) return Result.err("not-found");
    return Result.ok(toPublicGroup(result.value));
}

export async function deleteGroup(
    groupId: string,
    audit: AuditContext
): Promise<Result<void, "not-found">> {
    const deleted = await db.transaction(async (tx) => {
        const [row] = await tx
            .delete(groupTable)
            .where(eq(groupTable.id, groupId))
            .returning({ id: groupTable.id, name: groupTable.name });

        if (!row) return null;

        await recordAuditLog(tx, audit, {
            action: "group.deleted",
            targetType: "group",
            targetId: row.id,
            metadata: { name: row.name },
        });

        return row;
    })

    if (!deleted) return Result.err("not-found");
    return Result.empty();
}

async function addPermission(
    groupId: string,
    permission: UserPermission,
    audit: AuditContext
): Promise<Result<void, ModifyGroupPermissionError>> {
    return await db.transaction(async (tx) => {
        const [updated] = await tx
            .update(groupTable)
            .set({
                permissions: sql`array_append(${groupTable.permissions}, ${permission}::text)`,
            })
            .where(
                and(
                    eq(groupTable.id, groupId),
                    sql`NOT (${permission}::text = ANY(${groupTable.permissions}))`,
                ),
            )
            .returning({id: groupTable.id});

        if (!updated) {
            return (await groupExists(groupId, tx))
                ? Result.err("permission-already-present")
                : Result.err("not-found");
        }

        await recordAuditLog(tx, audit, {
            action: "group.permission.added",
            targetType: "group",
            targetId: updated.id,
            metadata: {permission},
        });

        return Result.empty();
    });
}

async function removePermission(
    groupId: string,
    permission: UserPermission,
    audit: AuditContext
): Promise<Result<void, ModifyGroupPermissionError>> {
    return await db.transaction(async (tx) => {
        const [updated] = await tx
            .update(groupTable)
            .set({
                permissions: sql`array_remove(${groupTable.permissions}, ${permission}::text)`,
            })
            .where(
                and(
                    eq(groupTable.id, groupId),
                    sql`${permission}::text = ANY(${groupTable.permissions})`,
                ),
            )
            .returning({ id: groupTable.id });

        if (!updated) return (await groupExists(groupId, tx))
            ? Result.err("permission-not-present")
            : Result.err("not-found");

        await recordAuditLog(tx, audit, {
            action: "group.permission.removed",
            targetType: "group",
            targetId: updated.id,
            metadata: { permission },
        });

        return Result.empty();
    });
}

export const modifyGroupPermissions = {
    add: addPermission,
    remove: removePermission,
};

export async function addUserToGroup(
    groupId: string,
    userId: string,
    audit: AuditContext
): Promise<Result<void, "not-found" | "user-not-found">> {
    const result = await withPgErrorMap(
        () =>
            db.transaction(async (tx) => {
                const [inserted] = await tx
                        .insert(userGroupTable)
                        .values({ groupId, userId })
                        .onConflictDoNothing()
                        .returning({ userId: userGroupTable.userId });

                if (inserted)
                    await recordAuditLog(tx, audit, {
                        action: "group.member.added",
                        targetType: "group",
                        targetId: groupId,
                        metadata: { userId },
                    });
            }),
        MEMBERSHIP_FK_ERROR_MAP,
    );
    if (!result.ok) {
        return Result.err(
            (await groupExists(groupId, db)) ? "user-not-found" : "not-found",
        );
    }

    return Result.empty();
}

export async function removeUserFromGroup(
    groupId: string,
    userId: string,
    audit: AuditContext
): Promise<Result<void, "not-found">> {
    const deleted = await db.transaction(async (tx) => {
        const [row] = await tx
            .delete(userGroupTable)
            .where(
                and(
                    eq(userGroupTable.groupId, groupId),
                    eq(userGroupTable.userId, userId),
                ),
            )
            .returning({ userId: userGroupTable.userId });

        if (!row) return null;

        await recordAuditLog(tx, audit, {
            action: "group.member.removed",
            targetType: "group",
            targetId: groupId,
            metadata: { userId },
        });

        return row;
    })

    if (!deleted) return Result.err("not-found");
    return Result.empty();
}

export async function listGroupMembers(
    groupId: string,
    input: ListGroupMembersInput,
): Promise<Result<ListGroupMembersResult, "not-found">> {
    if (!(await groupExists(groupId, db))) {
        return Result.err("not-found");
    }

    const whereClause = eq(userGroupTable.groupId, groupId);

    const [members, [countRow]] = await Promise.all([
        db
            .select(publicUserColumns)
            .from(userGroupTable)
            .innerJoin(userTable, eq(userGroupTable.userId, userTable.id))
            .where(whereClause)
            .orderBy(asc(userTable.username), asc(userTable.id))
            .limit(input.limit)
            .offset(input.offset),
        db.select({ total: count() }).from(userGroupTable).where(whereClause),
    ]);

    return Result.ok({
        members,
        total: countRow?.total ?? 0,
        limit: input.limit,
        offset: input.offset,
    });
}

export async function resolveUserPermissions(
    userId: string,
): Promise<UserPermission[]> {
    const rows = await db
        .select({ permissions: groupTable.permissions })
        .from(userGroupTable)
        .innerJoin(groupTable, eq(userGroupTable.groupId, groupTable.id))
        .where(eq(userGroupTable.userId, userId));

    return Array.from(
        new Set(rows.flatMap(
            (row) => row.permissions).filter(isUserPermission)
        ),
    );
}

export async function getUserPermissionsSummary(
    userId: string,
): Promise<Result<UserPermissionsSummary, "not-found">> {
    const [userRow] = await db
        .select({ id: userTable.id })
        .from(userTable)
        .where(eq(userTable.id, userId))
        .limit(1);

    if (!userRow) return Result.err("not-found");

    const rows = await db
        .select(publicGroupColumns)
        .from(userGroupTable)
        .innerJoin(groupTable, eq(userGroupTable.groupId, groupTable.id))
        .where(eq(userGroupTable.userId, userId))
        .orderBy(asc(groupTable.name), asc(groupTable.id));

    const groups = rows.map(toPublicGroup);
    const permissions = Array.from(
        new Set(
            groups.flatMap((group) => group.permissions)
        ),
    );

    return Result.ok({ groups, permissions });
}