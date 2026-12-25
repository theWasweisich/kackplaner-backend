import type { Request, Response, NextFunction } from "express";
import type { z } from "zod";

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

export type ParseResult<T> =
    | { success: true, data: z.infer<T> }
    | { success: false }

export function parseInput<T extends z.ZodType>(schema: T, input: unknown, res: Response): ParseResult<T> {
    const result = schema.safeParse(input);

    if (!result.success) {
        res.status(400).json({
            error: "Validation failed",
            issues: formatZodIssues(result.error),
        });
        return { success: false }
    }

    return { success: true, data: result.data }
}