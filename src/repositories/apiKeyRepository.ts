import {isScope, type Scope} from "../lib/security/scopes.ts";
import {db} from "../db/database.ts";
import {apiKey, apiKeyRole, apiRole} from "../db/schema/index.ts";
import {eq} from "drizzle-orm";
import {Err, Result} from "../lib/results.ts";
import {verifyApiKey} from "../lib/security/apiKeys.ts";

export type ApiKeyParseError =
    | "invalid-key"
    | "unknown-key"
    | "verification-failed"
    | "revoked-key"
    | "expired-key";

type SelectedApiKey = typeof apiKey.$inferSelect;

export type AuthenticatedApiKey = Pick<SelectedApiKey, "id" | "name"> & {
    scopes: Scope[];
};
export const MAX_API_KEY_LENGTH = 256;

export async function resolveScopes(apiKeyId: string): Promise<Scope[]> {
    const rows = await db
        .select({scopes: apiRole.scopes})
        .from(apiKeyRole)
        .innerJoin(apiRole, eq(apiKeyRole.roleId, apiRole.id))
        .where(eq(apiKeyRole.apiKeyId, apiKeyId));

    const mappedScopes = rows.flatMap(row => row.scopes).filter(isScope);
    const scopesSet = new Set(mappedScopes);
    return Array.from(scopesSet);
}

export function getAllowedScopes(requiredScopes?: Scope | readonly Scope[]): Scope[] {
    if (requiredScopes === undefined) return [];
    if (typeof requiredScopes === "string") return [requiredScopes];
    return [...requiredScopes];
}

function getPartsFromKey(rawKey: string): Result<{ prefix: string, secret: string }, ApiKeyParseError> {
    const parts = rawKey.split(".");
    if (parts.length !== 2) return Result.err("invalid-key");
    const prefix = parts[0];
    const secret = parts[1];
    if (!prefix || !secret) return Result.err("invalid-key");
    return Result.ok({ prefix, secret });
}

export async function getAuthenticatedKeyFromKeyId(keyId: string): Promise<Result<AuthenticatedApiKey, "not-found">> {
    const [key] = await db
        .select({
            id: apiKey.id,
            name: apiKey.name
        })
        .from(apiKey)
        .where(eq(apiKey.id, keyId))
        .limit(1);

    if (!key) return Result.err("not-found");

    const scopes = await resolveScopes(key.id);

    return Result.ok({
        id: key.id,
        name: key.name,
        scopes: scopes
    });
}

export async function validateRawKey(rawKey: string | undefined): Promise<Result<AuthenticatedApiKey, ApiKeyParseError>> {
    if (!rawKey || rawKey.length > MAX_API_KEY_LENGTH) {
        return Result.err("invalid-key");
    }

    const splitResult = getPartsFromKey(rawKey);
    if (splitResult instanceof Err) return splitResult;

    const [row] = await db
        .select()
        .from(apiKey)
        .where(eq(apiKey.keyPrefix, splitResult.value.prefix))
        .limit(1);

    if (!row) return Result.err("unknown-key");
    if (!verifyApiKey(rawKey, row.keyHash)) return Result.err("verification-failed");
    if (row.revokedAt) return Result.err("revoked-key");
    if (row.expiresAt && row.expiresAt.getTime() <= Date.now()) return Result.err("expired-key");

    const scopes: Scope[] = await resolveScopes(row.id);

    return Result.ok({
        id: row.id,
        name: row.name,
        scopes: scopes,
    });
}

export async function listAllKeys() {
    const [keyRows, scopeRows] = await Promise.all([
        db.select({ id: apiKey.id, name: apiKey.name }).from(apiKey),
        db
            .select({ apiKeyId: apiKeyRole.apiKeyId, scopes: apiRole.scopes })
            .from(apiKeyRole)
            .innerJoin(apiRole, eq(apiKeyRole.roleId, apiRole.id)),
    ]);

    const scopesByKey = new Map<string, Set<Scope>>();
    for (const row of scopeRows) {
        let set = scopesByKey.get(row.apiKeyId);
        if (!set) {
            set = new Set<Scope>();
            scopesByKey.set(row.apiKeyId, set);
        }
        for (const scope of row.scopes) {
            if (isScope(scope)) set.add(scope);
        }
    }

    return keyRows.map((key) => ({
        id: key.id,
        name: key.name,
        scopes: Array.from(scopesByKey.get(key.id) ?? []),
    }));
}