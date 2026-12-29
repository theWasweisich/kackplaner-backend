import type {Scope} from "../lib/security/scopes.ts";
import {Result} from "../lib/results.ts";
import {db} from "../db/database.ts";
import {apiRole} from "../db/schema/index.ts";
import {and, eq, sql} from "drizzle-orm";

type SelectedRole = typeof apiRole.$inferSelect;

export type PublicRole = Pick<
    SelectedRole,
    "id" | "name" | "scopes"
>;

function toPublicRole(role: SelectedRole): PublicRole {
    return {
        id: role.id,
        name: role.name,
        scopes: role.scopes
    }
}

export type ModifyRoleErrors =
    | "not-found"
    | "scope-already-present"
    | "scope-not-present";

async function addScope(roleId: string, scope: Scope): Promise<Result<void, ModifyRoleErrors>> {
    const [updated] = await db
        .update(apiRole)
        .set({
            scopes: sql`array_append(${apiRole.scopes}, ${scope}::text)`
        })
        .where(
            and(
                eq(apiRole.id, roleId),
                sql`NOT (${scope}::text = ANY(${apiRole.scopes}))`,
            ),
        )
        .returning({ id: apiRole.id });

    if (!updated) {
        const exists = await getRoleById(roleId);
        return Result.err(exists ? "scope-already-present" : "not-found");
    }

    return Result.empty();
}

async function removeScope(roleId: string, scope: Scope): Promise<Result<void, ModifyRoleErrors>> {
    const [updated] = await db
        .update(apiRole)
        .set({
            scopes: sql`array_remove(${apiRole.scopes}, ${scope}::text)`
        })
        .where(
            and(
                eq(apiRole.id, roleId),
                sql`${scope}::text = ANY(${apiRole.scopes})`,
            ),
        )
        .returning({ id: apiRole.id });

    if (!updated) {
        const exists = await getRoleById(roleId);
        return Result.err(exists ? "scope-not-present" : "not-found");
    }

    return Result.empty();
}

export type RoleHasScopeError = "not-found";

async function roleHasScope(roleId: string, scope: Scope): Promise<Result<boolean, RoleHasScopeError>> {
    const selectedRoles: SelectedRole[] = await db
        .select()
        .from(apiRole)
        .where(eq(apiRole.id, roleId));

    const [role] = selectedRoles;
    if (!role) return Result.err("not-found");

    return Result.ok(role.scopes.includes(scope));
}

export const modifyScopes = {
    add: addScope,
    remove: removeScope,
}

export async function getRoleById(roleId: string): Promise<PublicRole | null> {
    const selectedRole = await db
        .select()
        .from(apiRole)
        .where(eq(apiRole.id, roleId))
        .limit(1);

    if (selectedRole.length !== 1) return null;
    return toPublicRole(selectedRole[0]);
}

export async function listRoles(): Promise<PublicRole[]> {
    const selectedRoles: SelectedRole[] = await db.select().from(apiRole);
    return selectedRoles.map(toPublicRole);
}