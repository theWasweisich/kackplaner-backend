import { and, eq, sql } from "drizzle-orm";
import { db } from "../db/database.ts";
import { z } from "zod";
import {
    group as groupTable,
    userGroup as userGroupTable,
    user as userTable,
} from "../db/schema/index.ts";
import { getDummyPasswordHash, hashPassword, verifyPassword } from "../lib/passwords.ts";
import type {Scope} from "../lib/scopes.ts";

type SelectedUser = typeof userTable.$inferSelect;

export type PublicUser = Pick<
    SelectedUser,
    "id" | "username" | "displayName" | "tokenVersion" | "disabledAt" | "createdAt" | "updatedAt"
>;

export type VerifyCredentialsError = "invalid-credentials" | "account-disabled";
export type ChangePasswordError = "not-found" | "conflict" | VerifyCredentialsError;

export type VerifyCredentialsResult =
    | { success: true; user: PublicUser; scopes: Scope[] }
    | { success: false, error: VerifyCredentialsError };

export type ChangePasswordResult =
    | { success: true, user: PublicUser }
    | { success: false, error: ChangePasswordError };

function toPublicUser(selected: SelectedUser): PublicUser {
    return {
        id: selected.id,
        username: selected.username,
        displayName: selected.displayName,
        tokenVersion: selected.tokenVersion,
        disabledAt: selected.disabledAt,
        createdAt: selected.createdAt,
        updatedAt: selected.updatedAt,
    };
}

export async function resolveUserScopes(userId: string): Promise<Scope[]> {
    const rows = await db
        .select({ scopes: groupTable.scopes })
        .from(userGroupTable)
        .innerJoin(groupTable, eq(userGroupTable.groupId, groupTable.id))
        .where(eq(userGroupTable.userId, userId));

    return Array.from(new Set(rows.flatMap(row => row.scopes)));
}

export async function verifyUserCredentials(
    username: string,
    password: string,
): Promise<VerifyCredentialsResult> {
    const [user] = await db
        .select()
        .from(userTable)
        .where(eq(userTable.username, username))
        .limit(1);

    if (!user) {
        await verifyPassword(password, await getDummyPasswordHash());
        return { success: false, error: "invalid-credentials" };
    }

    const validPassword = await verifyPassword(password, user.passwordHash);
    if (!validPassword) {
        return { success: false, error: "invalid-credentials" };
    }

    if (user.disabledAt) return { success: false, error: "account-disabled" };

    const scopes = await resolveUserScopes(user.id);
    return { success: true, user: toPublicUser(user), scopes: scopes };
}

export async function changeUserPassword(
    userId: string,
    currentPassword: string,
    newPassword: string,
): Promise<ChangePasswordResult> {
    const [user] = await db
        .select()
        .from(userTable)
        .where(eq(userTable.id, userId))
        .limit(1);

    if (!user) {
        return { success: false, error: "not-found" };
    }

    const validPassword = await verifyPassword(currentPassword, user.passwordHash);
    if (!validPassword) {
        return { success: false, error: "invalid-credentials" };
    }

    if (user.disabledAt) {
        return { success: false, error: "account-disabled" };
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
        .returning();

    if (!updated) {
        return { success: false, error: "conflict" };
    }

    return { success: true, user: toPublicUser(updated) };
}

export async function revokeUserSession(userId: string): Promise<PublicUser | null> {
    const [updated] = await db
        .update(userTable)
        .set({
            tokenVersion:  sql`${userTable.tokenVersion} + 1`,
            updatedAt: new Date(),
        })
        .where(eq(userTable.id, userId))
        .returning();

    return updated ? toPublicUser(updated) : null;
}