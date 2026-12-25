const SQLSTATE_PATTERN = /^[0-9A-Z]{5}$/;

export const PG_ERROR = {
    FOREIGN_KEY_VIOLATION: "23503",
    UNIQUE_VIOLATION: "23505",
    CHECK_VIOLATION: "23514",
} as const;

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