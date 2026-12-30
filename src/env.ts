import {configDotenv} from "dotenv";
import { z } from "zod";

configDotenv({ path: "../.env", quiet: true });

const envSchema = z.object({
    NODE_ENV: z.
        enum(["development", "test", "production"])
        .default("development"),
    PORT: z.coerce.number().int().min(1).max(65535).default(8080),
    LOG_LEVEL: z
        .enum(["error", "warn", "info", "http", "verbose", "debug", "silly"])
        .optional(),
    DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
    API_KEY_PEPPER: z
        .string()
        .min(32, "API_KEY_PEPPER must be at least 32 characters"),
    SHOW_TEST_LOGS: z
        .coerce
        .boolean()
        .optional()
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
    console.error(
        JSON.stringify({
            level: "error",
            message: "Invalid environment variables",
            issues: parsed.error.issues,
        })
    );
    process.exit(1);
}

export const env = parsed.data;
export const isDev = env.NODE_ENV === "development";
export const isTest = env.NODE_ENV === "test";
export const isProd = env.NODE_ENV === "production";