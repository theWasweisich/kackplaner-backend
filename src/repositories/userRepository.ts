import {and, asc, count, eq, ilike, isNull, or, sql, type SQL,} from "drizzle-orm";
import {db} from "../db/database.ts";
import {user as userTable} from "../db/schema/index.ts";
import {hashPassword} from "../lib/passwords.ts";
import {getPgErrorCode, PG_ERROR} from "../lib/pgErrors.ts";

export const publicUserColumns = {
    id: userTable.id,
    username: userTable.username,
    displayName: userTable.displayName,
    tokenVersion: userTable.tokenVersion,
    disabledAt: userTable.disabledAt,
    createdAt: userTable.createdAt,
    updatedAt: userTable.updatedAt,
};

export type PublicUser = Pick<
    typeof userTable.$inferSelect,
    keyof typeof publicUserColumns
>;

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
export type CreateUserResult =
    | { success: true, user: PublicUser }
    | { success: false, error?: CreateUserError };

export type UpdateUserError = UserErrorNotFound | UserErrorUsernameTaken;
export type UpdateUserResult =
    | { success: true, user: PublicUser }
    | { success: false, error: UpdateUserError };

export type ResetPasswordError = UserErrorNotFound;
export type ResetPasswordResult =
    | { success: true, user: PublicUser }
    | { success: false, error: ResetPasswordError };

export type DeleteUserError = UserErrorNotFound | UserErrorHasReferences;
export type DeleteUserResult =
    | { success: true }
    | { success: false, error: DeleteUserError };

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
    const insertedUsers: PublicUser[] = await db.transaction(async tx => {
        return await tx.insert(userTable).values(creationValues).returning();
    });

    return insertedUsers;
}

export async function createUsers(inputs: CreateUserInput[]): Promise<PublicUser[]> {
    const creationValues: UserCreateValues[] = [];

    for (const input of inputs) {
        creationValues.push(await inputToCreation(input));
    }

    return await createUsersBulk(creationValues);
}

async function inputToCreation(input: CreateUserInput): Promise<UserCreateValues> {
    const normalizedUsername = input.username.trim();
    return {
        username: normalizedUsername,
        displayName: input.displayName ?? normalizedUsername,
        passwordHash: await hashPassword(input.password),
    }
}

export async function createUser(
    input: CreateUserInput
): Promise<CreateUserResult> {
    try {
        const [created] = await db
            .insert(userTable)
            .values(await inputToCreation(input))
            .returning(publicUserColumns);

        if (!created)
            return { success: false }

        return { success: true, user: created };
    } catch (err) {
        if (getPgErrorCode(err) === PG_ERROR.UNIQUE_VIOLATION) {
            return { success: false, error: "username-taken" };
        }
        throw err;
    }
}

export async function updateUser(
    userId: string,
    input: UpdateUserInput,
): Promise<UpdateUserResult> {
    try {
        const [updated] = await db
            .update(userTable)
            .set({
                ...(input.username !== undefined
                    ? { username: input.username.trim() }
                    : {}),
                ...(input.displayName !== undefined
                    ? { displayName: input.displayName }
                    : {}),
                ...(input.disabled === true
                    ? {
                        disabledAt: sql`coalesce(${userTable.disabledAt}, now())`,
                        tokenVersion: sql`${userTable.tokenVersion} + 1`,
                    }
                    : {}),
                ...(input.disabled === false ? { disabledAt: null } : {}),
                updatedAt: new Date(),
            })
            .where(eq(userTable.id, userId))
            .returning(publicUserColumns);

        if (!updated) {
            return { success: false, error: "not-found" };
        }

        return { success: true, user: updated };
    } catch (err) {
        if (getPgErrorCode(err) === PG_ERROR.UNIQUE_VIOLATION) {
            return { success: false, error: "username-taken" };
        }
        throw err;
    }
}

export async function resetUserPassword(
    userId: string,
    newPassword: string,
): Promise<ResetPasswordResult> {
    const passwordHash = await hashPassword(newPassword);

    const [updated] = await db
        .update(userTable)
        .set({
            passwordHash: passwordHash,
            tokenVersion: sql`${userTable.tokenVersion} + 1`,
            updatedAt: new Date(),
        })
        .where(eq(userTable.id, userId))
        .returning(publicUserColumns);

    if (!updated) {
        return { success: false, error: "not-found" };
    }

    return { success: true, user: updated };
}

export async function deleteUser(userId: string): Promise<DeleteUserResult> {
    try {
        const [deleted] = await db
            .delete(userTable)
            .where(eq(userTable.id, userId))
            .returning({ id: userTable.id });

        if (!deleted) {
            return { success: false, error: "not-found" };
        }

        return { success: true };
    } catch (err) {
        if (getPgErrorCode(err) === PG_ERROR.FOREIGN_KEY_VIOLATION) {
            return { success: false, error: "has-references" };
        }
        throw err;
    }
}