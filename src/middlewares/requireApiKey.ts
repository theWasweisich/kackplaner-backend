import type {NextFunction, Request, Response} from "express";
import {type Scope} from "../lib/security/scopes.ts";
import {Err} from "../lib/results.ts";
import {
    type ApiKeyParseError,
    getAllowedScopes,
    validateRawKey
} from "../repositories/apiKeyRepository.ts";
import {type ErrorSpec, sendMappedError} from "../lib/http/httpErrors.ts";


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

export function requireApiKey(requiredScopes?: Scope | readonly Scope[]) {
    const allowedScopes: readonly Scope[] = getAllowedScopes(requiredScopes);

    return async (req: Request, res: Response, next: NextFunction) => {
        const parseResult = await validateRawKey(req.header("x-api-key"));

        if (parseResult instanceof Err) {
            return sendMappedError(res, req.logger, parseResult.error, API_KEY_ERRORS);
        }

        const apiKey = parseResult.value;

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