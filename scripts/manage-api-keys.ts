import "../src/env.ts";
import { parseArgs } from "node:util";
import {and, eq, inArray, isNull, sql, type SQL} from "drizzle-orm";
import {db} from "../src/db/database.ts";
import {
    apiKeyRole as apiKeyRoleTable,
    apiKey as apiKeys,
    apiRole as apiRolesTable,
} from "../src/db/schema/index.ts";
import {generateApiKey} from "../src/lib/security/apiKeys.ts";
import {SCOPE, isScope, type Scope, SCOPE_CATALOG} from "../src/lib/security/scopes.ts";

function splitCsv(value: string | undefined): string[] {
    if (!value) return [];
    return value
        .split(",")
        .map(item => item.trim())
        .filter(item => item.length > 0);
}

async function setRole(name: string | undefined, rawScopes: string | undefined) {
    if (!name) throw new Error("--name is required");

    const parsedScopes = splitCsv(rawScopes);
    const invalid = parsedScopes.filter(scope => !isScope(scope));
    if (invalid.length > 0) {
        throw new Error(
            `Invalid scope(s): ${invalid.join(", ")}. Valid scopes: ${SCOPE_CATALOG.join(", ")}`,
        );
    }

    const scopes = Array.from(new Set(parsedScopes)) as Scope[];

    const toInsert: typeof apiRolesTable.$inferInsert = {
        name: name,
        permissions: scopes
    }

    const [role] = await db
        .insert(apiRolesTable)
        .values({ name: name, permissions: scopes })
        .onConflictDoUpdate({
            target: apiRolesTable.name,
            set: { permissions: scopes },
        })
        .returning();

    console.log("Saved role:", {
        id: role.id,
        name: role.name,
        scopes: role.scopes
    });
}

async function createKey(
    name: string | undefined,
    rawRoles: string | undefined,
    expiresInDaysRaw: string | undefined,
) {
    if (!name) throw new Error("--name is required");

    const roleNames = Array.from(new Set(splitCsv(rawRoles)));
    if (roleNames.length === 0) {
        throw new Error("--roles is required (comma-seperated role names");
    }

    const foundRoles = await db
        .select({ id: apiRolesTable.id, name: apiRolesTable.name })
        .from(apiRolesTable)
        .where(inArray(apiRolesTable.name, roleNames));

    const foundNames = new Set(foundRoles.map(role => role.name));
    const missing = roleNames.filter(role => !foundNames.has(role));
    if (missing.length > 0) {
        throw new Error(`Unknown role(s): ${missing.join(", ")}. Create them first with set-role`);
    }

    let expiresAt: Date | null = null;
    if (expiresInDaysRaw !== undefined) {
        const days = Number(expiresInDaysRaw);
        if (!Number.isFinite(days) || days <= 0) {
            throw new Error("--expires-in-days must be a positive number");
        }
        expiresAt = new Date();
        expiresAt.setDate(expiresAt.getDate() + days);
    }

    const { keyPrefix, fullKey, keyHash } = generateApiKey();

    const insertedApiKeyId = await db.transaction(async (tx) => {
        const [inserted] = await tx
            .insert(apiKeys)
            .values({ name, keyPrefix, keyHash, expiresAt })
            .returning({ id: apiKeys.id });

        await tx.insert(apiKeyRoleTable).values(
            foundRoles.map(role => ({
                apiKeyId: inserted.id,
                roleId: role.id,
            })),
        );
        return inserted.id;
    });

    console.log("Created API key (key will not be shown again)");
    console.log(`  Name:    ${name}`);
    console.log(`  Prefix:  ${keyPrefix}`);
    console.log(`  Roles:   ${roleNames.join(", ")}`);
    console.log(`  Expires: ${expiresAt ? expiresAt.toISOString() : "never"}`);
    console.log(`  Key:     ${fullKey}`);
}

interface KeyEntry {
    name: string;
    prefix: string;
    roles: string[];
    status: string;
    expires: string;
}

async function listKeys() {
    const rows = await db
        .select({
            id: apiKeys.id,
            name: apiKeys.name,
            keyPrefix: apiKeys.keyPrefix,
            revokedAt: apiKeys.revokedAt,
            expiresAt: apiKeys.expiresAt,
            roleName: apiRolesTable.name,
        })
        .from(apiKeys)
        .leftJoin(apiKeyRoleTable, eq(apiKeys.id, apiKeyRoleTable.apiKeyId))
        .leftJoin(apiRolesTable, eq(apiKeyRoleTable.roleId, apiRolesTable.id));

    const grouped = new Map<string, KeyEntry>();

    for (let row of rows) {
        let entry = grouped.get(row.id);
        if (!entry) {
            const status = row.revokedAt
                ? "revoked"
                : row.expiresAt && row.expiresAt.getTime() <= Date.now()
                    ? "expired"
                    : "active";

            entry = {
                name: row.name,
                prefix: row.keyPrefix,
                roles: [],
                status: status,
                expires: row.expiresAt ? row.expiresAt.toISOString() : "never",
            };
            grouped.set(row.id, entry);
        }

        if (row.roleName) {
            entry.roles.push(row.roleName);
        }
    }

    console.table(
        Array.from(grouped.values()).map(entry => ({
            ...entry,
            roles: entry.roles.join(", "),
        })),
    );
}

async function listRoles(scope?: string) {
    type SelectedRole = typeof apiRolesTable.$inferSelect;
    const whereClauses: SQL[] = [];

    if (scope) {
        whereClauses.push(eq(apiRolesTable.id, scope));
    }

    const roles: SelectedRole[] = await db.select().from(apiRolesTable).where(and(...whereClauses));

    console.table(
        Array.from(roles).map(role => ({
            ...role,
            id: role.id.split("-")[0],
            // scopes: role.scopes.join(", "),
        })),
    );
}

async function updateRole(roleId: string | undefined, scope: Scope | undefined) {
    if (!roleId) throw new Error("--roleId is required");
    if (!scope) throw new Error("--scope is required");

    await db
        .update(apiRolesTable)
        .set({
            permissions: sql`${apiRolesTable.scopes} || '${scope}'`
        })
        .where(eq(apiRolesTable.id, roleId));
}

async function revokeKey(prefix: string | undefined) {
    if (!prefix) throw new Error("--prefix is required");

    const [updated] = await db
        .update(apiKeys)
        .set({ revokedAt: new Date() })
        .where(and(eq(apiKeys.name, prefix), isNull(apiKeys.revokedAt)))
        .returning({ name: apiKeys.name, keyPrefix: apiKeys.keyPrefix });

    if (!updated)
        throw new Error(`No active API key found for ${prefix}`);

    console.log("Revoked API key:", updated);
}

const COMMANDS = [
    "set-role",
    "create-key",
    "list-keys",
    "revoke-key",
    "list-roles"
] as const;

async function main() {
    const { positionals, values } = parseArgs({
        allowPositionals: true,
        options: {
            name: { type: "string" },
            scopes: { type: "string" },
            roles: { type: "string" },
            prefix: { type: "string" },
            scope: { type: "string" },
            roleId: { type: "string" },
            "expires-in-days": { type: "string" },
        },
    });

    const command = positionals[0] as typeof COMMANDS[number];

    switch (command) {
        case "set-role":
            await setRole(values.name, values.scopes);
            break;
        case "create-key":
            await createKey(values.name, values.roles, values["expires-in-days"]);
            break;
        case "list-keys":
            await listKeys();
            break;
        case "revoke-key":
            await revokeKey(values.prefix);
            break;
        case "list-roles":
            await listRoles(values.scope);
            break;
        default:
            throw new Error(`Usage: manage-api-keys.ts <${COMMANDS.join("|")}> [flags]`);
    }
}

main()
    .then(() => {
        process.exit(0);
    })
    .catch(err => {
        console.error(err instanceof Error ? err.message : err);
        process.exit(1);
    })