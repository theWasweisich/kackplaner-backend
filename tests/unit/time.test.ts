import { describe, expect, it } from "vitest";
import { addExact } from "../../src/lib/time.ts";

describe("time helpers", () => {
    it("adds exact elapsed hours across fall-back DST", () => {
        const start = new Date("2026-10-25T00:30:00.000Z"); // 02:30 CEST (+02:00)
        const end = addExact(start, { hours: 1 });
        expect(end.toISOString()).toBe("2026-10-25T01:30:00.000Z"); // 02:30 CET (+01:00)
    })
})