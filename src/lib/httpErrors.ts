import type { Response } from "express";
import type { Logger } from "winston";

export interface ErrorSpec {
    status: number;
    message: string;
    log?: {
        level: "warn" | "error";
        message: string;
    };
}

export function sendMappedError<E extends string>(
    res: Response,
    logger: Logger,
    error: E,
    map: Record<E, ErrorSpec>,
    meta?: Record<string, unknown>
) {
    const spec = map[error];

    if (spec.log) {
        const logMeta = { reason: error, ...meta };
        logger.log(spec.log.level, spec.log.message, logMeta);
    }

    return res.status(spec.status).json({ error: spec.message });
}