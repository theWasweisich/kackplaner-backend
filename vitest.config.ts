import { defineConfig } from "vitest/config";

export default defineConfig({
    test: {
        fileParallelism: false,
        env: {
            NODE_ENV: "test",
            DATABASE_URL:
                process.env.DATABASE_URL ??
                "postgresql://postgres:postgres@localhost:5432/app_test",
            API_KEY_PEPPER:
                process.env.API_KEY_PEPPER ?? "test-pepper-must-be-at-least-32-chars-long",
        },
        coverage: {
            provider: "v8",
            reportsDirectory: './coverage',
            reporter: [ "text", "lcov" ],
            reportOnFailure: true,
        }
    },
});