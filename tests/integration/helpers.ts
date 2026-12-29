import { sql } from "drizzle-orm";
import { db } from "../../src/db/database.ts";
import {apiKey, apiKeyRole, apiRole} from "../../src/db/schema/index.ts";
import {generateApiKey} from "../../src/lib/security/apiKeys.ts";
import type {Scope} from "../../src/lib/security/scopes.ts";

function assertTestDatabase(): void {
    const url = process.env.DATABASE_URL ?? "";
    if (process.env.NODE_ENV !== "test" || !url.includes("test")) {
        throw new Error(
            `Refusing to truncate non-test database (NODE_ENV=${process.env.NODE_ENV}, DATABASE_URL=${url}`,
        );
    }
}

export async function resetDatabase(): Promise<void> {
    assertTestDatabase();
    // Verify api_key_role / api_key / api_role match your actual SQL table names
    await db.execute(
        sql`TRUNCATE TABLE audit_log, event, user_group, "group", "user", api_key_role, api_key, api_role RESTART IDENTITY CASCADE`,
    );
}

export async function seedApiKey(
    name: string,
    scopes: Scope[],
): Promise<string> {
    const [role] = await db
        .insert(apiRole)
        .values({ name: `${name}-role`, scopes })
        .returning();

    const { fullKey, keyPrefix, keyHash } = generateApiKey();

    const [keyRow] = await db
        .insert(apiKey)
        .values({ name, keyPrefix, keyHash })
        .returning();

    if (!role || !keyRow) {
        throw new Error("Failed to seed test API key");
    }

    await db.insert(apiKeyRole).values({
        apiKeyId: keyRow.id,
        roleId: role.id,
    });

    return fullKey;
}