import {and, eq, type SQL, sql} from "drizzle-orm";
import { db } from "../db/database.ts";
import {
    group as groupTable,
    userGroup as userGroupTable,
    user as userTable,
} from "../db/schema/index.ts";
import { getDummyPasswordHash, hashPassword, verifyPassword } from "../lib/security/passwords.ts";
import {type Scope} from "../lib/security/scopes.ts";
import {type PublicUser, publicUserColumns, toPublicUser} from "./userRepository.ts";
import {Result} from "../lib/results.ts";
import {resolveUserPermissions} from "./groupRepository.ts";
import type {UserPermission} from "../lib/security/userPermissions.ts";

export type VerifyCredentialsError = "invalid-credentials" | "account-disabled";
export type ChangePasswordError = "not-found" | "conflict" | VerifyCredentialsError;

function usernamesEqualWhereClause(username: string): SQL {
    return eq(
        sql`lower(${userTable.username})`,
        username.trim().toLowerCase()
    );
}

export async function verifyUserCredentials(
    username: string,
    password: string,
): Promise<Result<{ user: PublicUser, permissions: UserPermission[] }, VerifyCredentialsError>> {
    const [user] = await db
        .select()
        .from(userTable)
        .where(usernamesEqualWhereClause(username))
        .limit(1);

    if (!user) {
        await verifyPassword(password, await getDummyPasswordHash());
        return Result.err("invalid-credentials");
    }

    const validPassword = await verifyPassword(password, user.passwordHash);
    if (!validPassword) {
        return Result.err("invalid-credentials");
    }

    if (user.disabledAt) return Result.err("account-disabled");

    const permissions = await resolveUserPermissions(user.id);
    return Result.ok({
        user: toPublicUser(user),
        permissions: permissions,
    });
}

export async function changeUserPassword(
    userId: string,
    currentPassword: string,
    newPassword: string,
): Promise<Result<PublicUser, ChangePasswordError>> {
    const [user] = await db
        .select()
        .from(userTable)
        .where(eq(userTable.id, userId))
        .limit(1);

    if (!user) {
        return Result.err("not-found");
    }

    const validPassword = await verifyPassword(currentPassword, user.passwordHash);
    if (!validPassword) {
        return Result.err("invalid-credentials")
    }

    if (user.disabledAt) {
        return Result.err("account-disabled");
    }

    const newHash = await hashPassword(newPassword);

    const [updated] = await db
        .update(userTable)
        .set({
            passwordHash: newHash,
            tokenVersion: sql`${userTable.tokenVersion} + 1`,
            updatedAt: new Date(),
        })
        .where(and(
            eq(userTable.id, userId),
            eq(userTable.passwordHash, user.passwordHash)
        ))
        .returning(publicUserColumns);

    if (!updated) {
        return Result.err("conflict");
    }

    return Result.ok(updated);
}

export async function revokeUserSession(userId: string): Promise<PublicUser | null> {
    const [updated] = await db
        .update(userTable)
        .set({
            tokenVersion:  sql`${userTable.tokenVersion} + 1`,
            updatedAt: new Date(),
        })
        .where(eq(userTable.id, userId))
        .returning(publicUserColumns);

    return updated ? updated : null;
}