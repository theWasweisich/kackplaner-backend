import type { Request, Response, NextFunction } from "express";
import { eq } from "drizzle-orm";
import type { Logger } from "winston";
import { db } from "../db/database.ts";
import { apiKeyRole, apiKey, apiRole } from "../db/schema/index.ts";
import { verifyApiKey } from "../lib/apiKeys.ts";
import {type Scope, isScope} from "../lib/scopes.ts";
import type {ErrorSpec} from "../lib/httpErrors.ts";

const INVALID_API_KEY_SPEC: ErrorSpec = {
    status: 401,
    message: "Invalid or expired API key",
    log: {
        level: "warn",
        message: "API key authentication failed",
    },
};

const API_KEY_ERRORS = {
    "invalid-key": {
        status: 401,
        message: "Missing or invalid api key",
    },
    "expired-key": INVALID_API_KEY_SPEC,
    "verification-failed": INVALID_API_KEY_SPEC,
    "revoked-key": INVALID_API_KEY_SPEC,
    "unknown-key": INVALID_API_KEY_SPEC,
} satisfies Record<ApiKeyParseError, ErrorSpec>;

type SelectedApiKey = typeof apiKey.$inferSelect;

export type AuthenticatedApiKey = Pick<SelectedApiKey, "id" | "name"> & {
    scopes: Scope[];
};

type ApiKeyParseError =
    | "invalid-key"
    | "unknown-key"
    | "verification-failed"
    | "revoked-key"
    | "expired-key";

type ApiKeyParseResult =
    | { success: true, apiKey: AuthenticatedApiKey }
    | { success: false, error: ApiKeyParseError };

const MAX_API_KEY_LENGTH = 256;

async function resolveScopes(apiKeyId: string): Promise<Scope[]> {
    const rows = await db
        .select({ scopes: apiRole.scopes })
        .from(apiKeyRole)
        .innerJoin(apiRole, eq(apiKeyRole.roleId, apiRole.id))
        .where(eq(apiKeyRole.apiKeyId, apiKeyId));

    const mappedScopes = rows.flatMap(row => row.scopes).filter(isScope);
    const scopesSet = new Set(mappedScopes);
    return Array.from(scopesSet);
}

async function parseApiKey(req: Request): Promise<ApiKeyParseResult> {
    const rawKey = req.header("x-api-key");
    if (!rawKey || rawKey.length > MAX_API_KEY_LENGTH) {
        return { success: false, error: "invalid-key" };
    }

    const parts = rawKey.split(".");
    const keyPrefix = parts[0];
    const secret = parts[1];
    if (parts.length !== 2 || !keyPrefix || !secret) {
        return { success: false, error: "invalid-key" }
    }

    const [row] = await db
        .select()
        .from(apiKey)
        .where(eq(apiKey.keyPrefix, keyPrefix))
        .limit(1);

    if (!row) return { success: false, error: "unknown-key" };
    if (!verifyApiKey(rawKey, row.keyHash)) {
        return { success: false, error: "verification-failed" };
    }
    if (row.revokedAt) return { success: false, error: "revoked-key" }
    if (row.expiresAt && row.expiresAt.getTime() <= Date.now()) {
        return { success: false, error: "expired-key" };
    }

    const scopes = await resolveScopes(row.id);

    return {
        success: true,
        apiKey: {
            id: row.id,
            name: row.name,
            scopes: scopes
        }
    }
}

function  hasScope(apiKey: AuthenticatedApiKey, scope: Scope): boolean {
    return apiKey.scopes.includes(scope);
}

function sendParseResponseError(
    res: Response,
    error: ApiKeyParseError,
    logger: Logger,
) {
    switch (error) {
        case "invalid-key":
            return res.status(401).json({ error: "Missing or malformed API key" });
        case "unknown-key":
        case "verification-failed":
        case "revoked-key":
        case "expired-key":
            logger.warn("Api Key authentication failed", { reason: error });
            return res.status(401).json({ error: "Invalid or expired API key" });
        default: {
            const _exhaustive: never = error;
            logger.error("Exhaustive switch/case fell through", {
                unexpectedError: _exhaustive,
            });
            return res.status(500).json({ error: "Internal Server Error" });
        }
    }
}

function getAllowedScopes(requiredScopes?: Scope | readonly Scope[]) {
    if (requiredScopes === undefined) return [];
    if (typeof requiredScopes === "string") return [requiredScopes];
    return [...requiredScopes];
}

export function requireApiKey(requiredScopes?: Scope | readonly Scope[]) {
    const allowedScopes: readonly Scope[] = getAllowedScopes(requiredScopes);

    return async (req: Request, res: Response, next: NextFunction) => {
        const parseResult = await parseApiKey(req);

        if (!parseResult.success) {
            return sendParseResponseError(res, parseResult.error, req.logger);
        }

        const { apiKey } = parseResult;

        if (req.apiKey?.id !== apiKey.id) {
            req.logger = req.logger.child({
                apiKey: {
                    id: apiKey.id,
                    name: apiKey.name
                }
            })
        }
        req.apiKey = apiKey;

        if (allowedScopes.length > 0 &&
            !allowedScopes.some((scope) => apiKey.scopes.includes(scope))
        ) {
            req.logger.warn("API key rejected due to an insufficient scope", {
                requiredScopes: requiredScopes,
            });
            return res.status(403).json({ error: "Insufficient scope" });
        }

        return next();
    }
}