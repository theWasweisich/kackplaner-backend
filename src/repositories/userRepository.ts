import {and, asc, count, eq, ilike, isNull, or, sql, type SQL,} from "drizzle-orm";
import {db} from "../db/database.ts";
import {user as userTable} from "../db/schema/index.ts";
import {hashPassword} from "../lib/passwords.ts";
import {PG_ERROR, type PgErrorCode, withPgErrorMap} from "../lib/pgErrors.ts";
import {Result} from "../lib/results.ts";
import {compactDefined} from "../lib/objects.ts";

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

async function createUsersBulk(creationValues: UserCreateValues[]) {
    return await withPgErrorMap(
        () => db.insert(userTable).values(creationValues).returning(publicUserColumns),
        USERNAME_UNIQUE_ERROR_MAP
    );
}

export async function createUsers(inputs: CreateUserInput[]): Promise<Result<PublicUser[], CreateUserError>> {
    const creationValues: UserCreateValues[] = await Promise.all(inputs.map(inputToCreation));

    const res = await createUsersBulk(creationValues);
    if (!res.ok) {
        return Result.err(res.error);
    }
    const created = res.value;
    if (!created) throw new Error("Inserting into user returned no row");
    return Result.ok(created);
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
    input: CreateUserInput
): Promise<Result<PublicUser, CreateUserError>> {
    const values = await inputToCreation(input);

    const result = await withPgErrorMap(
        () => db.insert(userTable).values(values).returning(publicUserColumns),
        USERNAME_UNIQUE_ERROR_MAP
    );
    if (!result.ok) return result;
    const [created] = result.value;
    return Result.ok(created);
}

export async function updateUser(
    userId: string,
    input: UpdateUserInput,
): Promise<Result<PublicUser, UpdateUserError>> {
    const updateOperation = db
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

    const result = await withPgErrorMap(() => updateOperation, USERNAME_UNIQUE_ERROR_MAP);

    if (!result.ok) return result;
    const [updated] = result.value;
    if (!updated) return Result.err("not-found");

    return Result.ok(updated);
}

export async function resetUserPassword(
    userId: string,
    newPassword: string,
): Promise<Result<PublicUser, ResetPasswordError>> {
    const passwordHash = await hashPassword(newPassword);
    const updateValues = {
        passwordHash: passwordHash,
        tokenVersion: sql`${userTable.tokenVersion} + 1`,
    }

    const operation = db
        .update(userTable)
        .set(updateValues)
        .where(eq(userTable.id, userId))
        .returning(publicUserColumns);

    const [updated] = await operation;
    if (!updated) return Result.err("not-found");
    return Result.ok(updated);
}

export async function deleteUser(userId: string): Promise<Result<void, DeleteUserError>> {
    const operation = db.delete(userTable).where(eq(userTable.id, userId)).returning({ id: userTable.id });
    const pgErrorMap = {
        [PG_ERROR.FOREIGN_KEY_VIOLATION]: "has-references"
    } satisfies Partial<Record<PgErrorCode, DeleteUserError>>;

    const result = await withPgErrorMap(() => operation, pgErrorMap);

    if (!result.ok) return result;
    if (result.value.length === 0) return Result.err("not-found");
    return Result.empty();
}