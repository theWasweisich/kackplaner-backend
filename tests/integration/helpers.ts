import { sql } from "drizzle-orm";
import {db} from "../../src/db/database.ts";
import {generateApiKey} from "../../src/lib/security/apiKeys.ts";
import type {Scope} from "../../src/lib/security/scopes.ts";
import { type Response as SupertestResponse } from "supertest";
import {randomUUID} from "node:crypto";
import {
    apiKey as apiKeyTable,
    apiKeyRole as apiKeyRoleTable,
    apiRole as apiRoleTable,
    event as eventTable,
    group as groupTable,
    user as userTable,
} from "../../src/db/schema/index.ts";
import type {UserPermission} from "../../src/lib/security/userPermissions.ts";

export const TEST_PASSWORD = "correct-horse-battery-1";

export function bodyAs<T>(res: SupertestResponse): T {
    return res.body as T;
}

function assertTestDatabase(): void {
    const rawUrl = process.env.DATABASE_URL ?? "";
    if (process.env.NODE_ENV !== "test") {
        throw new Error(`Refusing to truncate with NODE_ENV=${process.env.NODE_ENV}`);
    }

    let parsed: URL;
    try {
        parsed = new URL(rawUrl);
    } catch {
        throw new Error(`Invalid DATABASE_URL for tests: ${rawUrl}`);
    }

    const isLocalHost =
        parsed.hostname === "localhost" ||
        parsed.hostname === "127.0.0.1" ||
        parsed.hostname === "::1";
    if (!isLocalHost)
        throw new Error(`Refusing to truncate non-local database: host=${parsed.hostname}`);

    const dbName = parsed.pathname.replace(/^\//, "");
    if (!dbName.includes("test"))
        throw new Error(`Refusing to truncate non-test database: db=${dbName}`);
}

export async function resetDatabase(): Promise<void> {
    assertTestDatabase();
    // Verify api_key_role / api_key / api_role match your actual SQL table names
    await db.execute(
        sql`TRUNCATE TABLE audit_log, event, user_group, "group", "user", api_key_role, api_key, api_role RESTART IDENTITY CASCADE`,
    );
}

export interface SeededApiKey {
    id: string;
    name: string;
    keyPrefix: string;
    rawKey: string;
}

export interface SeededApiKeyOptions {
    revokedAt?: Date | null;
    expiresAt?: Date | null;
    attachRole?: boolean;
}

export async function seedApiKey(
    name: string,
    scopes: readonly Scope[],
    options: SeededApiKeyOptions = {}
): Promise<SeededApiKey> {
    const { fullKey, keyPrefix, keyHash } = generateApiKey();

    const [keyRow] = await db
        .insert(apiKeyTable)
        .values({
            name,
            keyPrefix,
            keyHash,
            revokedAt: options.revokedAt ?? null,
            expiresAt: options.expiresAt ?? null,
        })
        .returning();

    if (!keyRow) {
        throw new Error("Failed to seed test API key");
    }

    if (options.attachRole !== false)
        await attachRoleToKey(keyRow.id, `${name}-${randomUUID().slice(0, 8)}`, scopes);

    return {
        id: keyRow.id,
        name: keyRow.name,
        keyPrefix: keyRow.keyPrefix,
        rawKey: fullKey,
    };
}

export async function attachRoleToKey(
    apiKeyId: string,
    roleName: string,
    scopes: readonly Scope[]
): Promise<void> {
    const [roleRow] = await db
        .insert(apiRoleTable)
        .values({ name: roleName, scopes: [...scopes] })
        .returning();

    if (!roleRow) throw new Error("Failed to seed test API role");

    await db.insert(apiKeyRoleTable).values({
        apiKeyId,
        roleId: roleRow.id
    });
}

export async function seedUser(
    overrides: Partial<typeof userTable.$inferInsert> = {}
) {
    const suffix = randomUUID().slice(0, 8);
    const [row] = await db
        .insert(userTable)
        .values({
            username: `user_${suffix}`,
            displayName: `User ${suffix}`,
            passwordHash: "not-a-real-bcrypt-hash-for-seeding",
            ...overrides
        })
        .returning();

    if (!row)
        throw new Error("Failed to seed test user");

    return row;
}

export async function seedGroup(
    overrides: Partial<{
        name: string;
        displayName: string | null;
        permissions: UserPermission[];
    }> = {},
) {
    const suffix = randomUUID().slice(0, 8);
    const [row] = await db
        .insert(groupTable)
        .values({
            name: `group_${suffix}`,
            displayName: `Group ${suffix}`,
            permissions: [],
            ...overrides,
        })
        .returning();

    if (!row) {
        throw new Error("Failed to seed test group");
    }
    return row;
}

export async function seedEvent(
    userId: string | null,
    overrides: Partial<typeof eventTable.$inferInsert> = {},
) {
    const start = new Date("2026-12-25T10:00:00.000Z");
    const end = new Date("2026-12-25T11:00:00.000Z");
    const [row] = await db
        .insert(eventTable)
        .values({
            userId,
            title: "Seeded event",
            start,
            end,
            allDay: false,
            microlax: false,
            ...overrides,
        })
        .returning();

    if (!row) {
        throw new Error("Failed to seed test event");
    }
    return row;
}