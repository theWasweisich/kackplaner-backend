import {and, asc, count, eq, ilike, isNull, or, sql, type SQL,} from "drizzle-orm";
import {db} from "../db/database.ts";
import {user as userTable} from "../db/schema/index.ts";
import {hashPassword} from "../lib/security/passwords.ts";
import {PG_ERROR, type PgErrorCode, withPgErrorMap} from "../db/pgErrors.ts";
import {Err, Result} from "../lib/results.ts";
import {compactDefined} from "../lib/objects.ts";
import {
    type AuditAction,
    type AuditContext,
    type AuditEntryInput,
    recordAuditLog,
    recordAuditLogs
} from "./auditLogRepository.ts";

export const publicUserColumns = {
    id: userTable.id,
    username: userTable.username,
    displayName: userTable.displayName,
    tokenVersion: userTable.tokenVersion,
    disabledAt: userTable.disabledAt,
    createdAt: userTable.createdAt,
    updatedAt: userTable.updatedAt,
};

export type SelectedUser = typeof userTable.$inferSelect;
export type PublicUser = Pick<
    SelectedUser,
    keyof typeof publicUserColumns
>;

export function toPublicUser(user: typeof userTable.$inferSelect): PublicUser {
    return {
        id: user.id,
        username: user.username,
        displayName: user.displayName,
        tokenVersion: user.tokenVersion,
        disabledAt: user.disabledAt,
        createdAt: user.createdAt,
        updatedAt: user.updatedAt
    };
}

type UserErrorNotFound = "not-found";
type UserErrorUsernameTaken = "username-taken";
type UserErrorHasReferences = "has-references";

export type UserError = UserErrorNotFound | UserErrorUsernameTaken | UserErrorHasReferences;

export interface ListUsersInput {
    limit: number;
    offset: number;
    search?: string;
    includeDisabled: boolean;
}

export interface ListUsersResult {
    users: PublicUser[];
    total: number;
    limit: number;
    offset: number;
}

export interface CreateUserInput {
    username: string;
    displayName?: string;
    password: string;
}

export interface UpdateUserInput {
    username?: string;
    displayName?: string;
    disabled?: boolean;
}

export type CreateUserError = UserErrorUsernameTaken;
export type UpdateUserError = UserErrorNotFound | UserErrorUsernameTaken;
export type ResetPasswordError = UserErrorNotFound;
export type DeleteUserError = UserErrorNotFound | UserErrorHasReferences;

const USERNAME_UNIQUE_ERROR_MAP = {
    [PG_ERROR.UNIQUE_VIOLATION]: "username-taken",
} satisfies Partial<Record<PgErrorCode, "username-taken">>;

function escapeLikePattern(value: string): string {
    return value.replace(/[\\%_]/g, "\\$&");
}

export async function listUsers(input: ListUsersInput): Promise<ListUsersResult> {
    const conditions: SQL[] = [];

    if (!input.includeDisabled) conditions.push(isNull(userTable.disabledAt));

    if (input.search) {
        const pattern = `%${escapeLikePattern(input.search)}%`;
        const searchFilter = or(
            ilike(userTable.username, pattern),
            ilike(userTable.displayName, pattern),
        );
        if (searchFilter) conditions.push(searchFilter);
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const [rows, [countRow]] = await Promise.all([
        db
            .select(publicUserColumns)
            .from(userTable)
            .where(whereClause)
            .orderBy(asc(userTable.createdAt), asc(userTable.id))
            .limit(input.limit)
            .offset(input.offset),
        db.select({ total: count() }).from(userTable).where(whereClause),
    ]);

    return {
        users: rows,
        total: countRow?.total ?? 0,
        limit: input.limit,
        offset: input.offset,
    };
}

export async function getUserById(userId: string): Promise<PublicUser | null> {
    const [user] = await db
        .select(publicUserColumns)
        .from(userTable)
        .where(eq(userTable.id, userId))
        .limit(1);

    return user ?? null;
}

interface UserCreateValues {
    username: string;
    displayName: string;
    passwordHash: string;
}

async function createUsersFromValues(
    values: UserCreateValues[],
    audit: AuditContext
): Promise<Result<PublicUser[], CreateUserError>> {
    if (values.length === 0) {
        return Result.ok([]);
    }

    return withPgErrorMap(
        () =>
            db.transaction(async (tx) => {
                const created = await tx
                    .insert(userTable)
                    .values(values)
                    .returning(publicUserColumns);

                await recordAuditLogs(
                    tx,
                    audit,
                    created.map((u: PublicUser): AuditEntryInput => (
                        {
                            action: "user.created",
                            targetType: "user",
                            targetId: u.id,
                            metadata: { username: u.username },
                        })
                    ),
                );

                return created;
            }),
        USERNAME_UNIQUE_ERROR_MAP
    );
}

export async function createUsers(inputs: CreateUserInput[], audit: AuditContext): Promise<Result<PublicUser[], CreateUserError>> {
    const creationValues: UserCreateValues[] = await Promise.all(inputs.map(inputToCreation));
    const result = await createUsersFromValues(creationValues, audit);
    return await createUsersFromValues(creationValues, audit);
}

async function inputToCreation(input: CreateUserInput): Promise<UserCreateValues> {
    const normalizedUsername = input.username.toLowerCase().trim();
    return {
        username: normalizedUsername,
        displayName: input.displayName ?? normalizedUsername,
        passwordHash: await hashPassword(input.password),
    }
}

export async function createUser(
    input: CreateUserInput,
    audit: AuditContext
): Promise<Result<PublicUser, CreateUserError>> {
    const values = await inputToCreation(input);
    const result = await createUsersFromValues([values], audit);
    if (result instanceof Err) return result;

    const [created] = result.value;
    if (!created || result.value.length !== 1) {
        throw new Error(`Intended to create 1 user, created ${result.value.length} users instead`);
    }
    return Result.ok(result.value[0]);
}

export async function updateUser(
    userId: string,
    input: UpdateUserInput,
    audit: AuditContext
): Promise<Result<PublicUser, UpdateUserError>> {
    const changedFields = Object.entries(input)
        .filter(([, value]) => value !== undefined)
        .map(([key]) => key);

    const auditAction: AuditAction =
        input.disabled === true
            ? "user.disabled"
            : input.disabled === false
                ? "user.enabled"
                : "user.updated";

    const result = await withPgErrorMap(() =>
        db.transaction(async (tx) => {
            const [updated] = await tx
                .update(userTable)
                .set({
                    ...compactDefined({
                        username: input.username?.trim().toLowerCase(),
                        displayName: input.displayName,
                    }),
                    ...(input.disabled === true
                        ? {
                            disabledAt: sql`coalesce(${userTable.disabledAt}, now())`,
                            tokenVersion: sql`${userTable.tokenVersion} + 1`,
                        }
                        : input.disabled === false
                            ? { disabledAt: null }
                            : {}),
                })
                .where(eq(userTable.id, userId))
                .returning(publicUserColumns);

            if (!updated) return null;

            await recordAuditLog(tx, audit, {
                action: auditAction,
                targetType: "user",
                targetId: updated.id,
                metadata: { username: updated.username, fields: changedFields },
            });
            return updated;
        }), USERNAME_UNIQUE_ERROR_MAP);

    if (result instanceof Err) return Result.err(result.error);
    if (!result.value) return Result.err("not-found");
    return Result.ok(result.value);
}

export async function resetUserPassword(
    userId: string,
    newPassword: string,
    audit: AuditContext
): Promise<Result<PublicUser, ResetPasswordError>> {
    const passwordHash = await hashPassword(newPassword);

    const updated = await db.transaction(async (tx) => {
        const [row] = await tx
            .update(userTable)
            .set({
                passwordHash,
                tokenVersion: sql`${userTable.tokenVersion} + 1`,
            })
            .where(eq(userTable.id, userId))
            .returning(publicUserColumns);

        if (!row) return null;

        await recordAuditLog(tx, audit, {
            action: "user.password.reset",
            targetType: "user",
            targetId: row.id,
            metadata: { username: row.username },
        });
        return row;
    });
    if (!updated) return Result.err("not-found");
    return Result.ok(updated);
}

export async function deleteUser(userId: string, audit: AuditContext): Promise<Result<void, DeleteUserError>> {
    const pgErrorMap = {
        [PG_ERROR.FOREIGN_KEY_VIOLATION]: "has-references"
    } satisfies Partial<Record<PgErrorCode, DeleteUserError>>;

    const result = await withPgErrorMap(async () =>
        db.transaction(async (tx) => {
            const [deleted] = await tx.delete(userTable).where(eq(userTable.id, userId)).returning({ id: userTable.id, username: userTable.username });
            if (!deleted) return null;

            await recordAuditLog(tx, audit, {
                action: "user.deleted",
                targetType: "user",
                targetId: deleted.id,
                metadata: { username: deleted.username }
            });
            return deleted;
        })
    , pgErrorMap);

    if (result instanceof Err) return Result.err(result.error);
    if (!result.value) return Result.err("not-found");
    return Result.empty();
}