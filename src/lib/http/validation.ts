import type { Request, Response, NextFunction } from "express";
import type { z } from "zod";
import {Result} from "../results.ts";

export interface ValidationIssue {
    path: string;
    message: string;
}

export function formatZodIssues(error: z.ZodError): ValidationIssue[] {
    return error.issues.map(issue => ({
        path: issue.path.join("."),
        message: issue.message,
    }));
}

type ParseError = "unknown";
export type ParseResult<T> =
    | { success: true, data: z.infer<T> }
    | { success: false }

export function parseInput<T extends z.ZodType>(schema: T, input: unknown, res: Response): Result<z.infer<T>, ParseError> {
    const result = schema.safeParse(input);

    if (!result.success) {
        res.status(400).json({
            error: "Validation failed",
            issues: formatZodIssues(result.error),
        });
        return Result.err("unknown");
    }

    return Result.ok(result.data);
}