import express, {type NextFunction, type RequestHandler} from "express";

export const BODY_SIZE = {
    tiny: "4kb",
    small: "16kb",
    medium: "32kb",
    bulk: "100kb",
} as const;

export type BodySize = (typeof BODY_SIZE)[keyof typeof BODY_SIZE];

const parsers = Object.fromEntries(
    Array.from(
        new Set(Object.values(BODY_SIZE)),
        (limit) => [limit, express.json({ limit })] as const,
    ),
) as Record<BodySize, NextFunction>;

export function jsonBody(size: BodySize = BODY_SIZE.medium): NextFunction {
    return parsers[size];
}