import type { Request } from "express";
import {uuidSchema} from "./schemas.ts";

export function resolveActingUser(req: Request) {
    const rawUserId = req.header("x-acting-user-id");
    if (!rawUserId) {
        return null;
    }

    const parseResponse = uuidSchema.safeParse(rawUserId);
    if (!parseResponse.success) return null;

    return parseResponse.data;
}