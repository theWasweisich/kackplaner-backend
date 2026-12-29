import type { Request, Response, NextFunction } from "express";
import { z } from "zod";
import { uuidSchema } from "../lib/http/schemas.ts";
import { parseInput } from "../lib/http/validation.ts";
import { Err } from "../lib/results.ts";
import type {AuditContext} from "../repositories/auditLogRepository.ts";

export const ACTING_USER_ID_HEADER = "x-acting-user-id";

const actingUserIdHeaderSchema = z.object({
    [ACTING_USER_ID_HEADER]: uuidSchema,
});

export function requireAuditContext(req: Request, res: Response, next: NextFunction) {
    if (!req.apiKey) {
        throw new Error(
            "requireAuditContext must be mounted after requireApiKey",
        );
    }

    const rawActingUserId = req.header(ACTING_USER_ID_HEADER)?.trim();
    let actorUserId: string | null = null;

    if (rawActingUserId) {
        const parsed = parseInput(
            actingUserIdHeaderSchema,
            { [ACTING_USER_ID_HEADER]: rawActingUserId },
            res
        );
        if (parsed instanceof Err) return;
        actorUserId = parsed.value[ACTING_USER_ID_HEADER];
    }

    req.auditContext = {
        actorApiKeyId: req.apiKey.id,
        actorApiKeyName: req.apiKey.name,
        actorUserId: actorUserId,
        requestId: req.requestId ?? null,
    };

    return next();
}

export function getAuditContext(req: Request): AuditContext {
    if (!req.auditContext)
        throw new Error(
            "req.auditContext is missing; mount requireAuditContext on this route",
        );
    return req.auditContext;
}