import { Result } from "../lib/results.ts";

const SQLSTATE_PATTERN = /^[0-9A-Z]{5}$/;

export const PG_ERROR = {
    FOREIGN_KEY_VIOLATION: "23503",
    UNIQUE_VIOLATION: "23505",
    CHECK_VIOLATION: "23514",
} as const;

export type PgErrorCode = (typeof PG_ERROR)[keyof typeof PG_ERROR];
export type PgErrorMap<E> = Partial<Record<PgErrorCode, E>>;

export type PgResult<T, E extends string> =
    | { success: true, data: T }
    | { success: false; error: E };

export function getPgErrorCode(error: unknown): string | undefined {
    let current: unknown = error;

    for (
        let depth = 0;
        depth < 5 && typeof current === "object" && current !== null;
        depth++
    ) {
        if (
            "code" in current &&
            typeof current.code === "string" &&
            SQLSTATE_PATTERN.test(current.code)
        ) {
            return current.code;
        }
        current = "cause" in current ? current.cause : undefined;
    }

    return undefined;
}

export async function withPgErrorMap<T, E extends string>(
    operation: () => Promise<T>,
    errorMap: PgErrorMap<E>
): Promise<Result<T, E>> {
    try {
        return Result.ok(await operation());
    } catch (err) {
        const code = getPgErrorCode(err);
        if (code !== undefined && Object.keys(errorMap).includes(code)) {
            const mapped = errorMap[code as PgErrorCode];
            if (mapped !== undefined) return Result.err(mapped);
        }
        throw err;
    }
}