import type {Request, Response} from "express";
import type {AuditContext} from "../../repositories/auditLogRepository.ts";
import {uuidSchema} from "./schemas.ts";
import {z} from "zod";
import {Err, Result} from "../results.ts";
import {parseInput} from "./validation.ts";

export const ACTING_USER_ID_HEADER = "x-acting-user-id";

export type AuditContextError = "invalid-acting-user-id";

const actingUserIdHeaderSchema = z.object({
    [ACTING_USER_ID_HEADER]: uuidSchema
});

export function getAuditContext(
    req: Request,
    res: Response
): Result<AuditContext, AuditContextError> {
    const rawActingUserId = req.header(ACTING_USER_ID_HEADER)?.trim();
    let actorUserId: string | null = null;

    if (rawActingUserId) {
        const parsed = parseInput(
            actingUserIdHeaderSchema,
            { [ACTING_USER_ID_HEADER]: rawActingUserId },
            res
        );
        if (parsed instanceof Err) {
            return Result.err("invalid-acting-user-id");
        }
        actorUserId = parsed.value[ACTING_USER_ID_HEADER];
    }

    return Result.ok({
        actorApiKeyId: req.apiKey?.id ?? null,
        actorApiKeyName: req.apiKey?.name ?? null,
        actorUserId: actorUserId,
        requestId: req.requestId ?? null,
    });
}