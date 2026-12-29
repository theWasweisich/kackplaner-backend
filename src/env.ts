import {configDotenv} from "dotenv";
import { z } from "zod";
import {logger} from "./lib/logging/logging.ts";

configDotenv({ path: "../.env" });

const envSchema = z.object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    PORT: z.coerce.number().int().min(1).max(65535).default(8080),
    DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
    API_KEY_PEPPER: z.string().min(32, "API_KEY_PEPPER must be at least 32 characters"),
    FRONTEND_URL: z.string().default("http://localhost:5173"),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
    logger.crit("Invalid Environment variables", {
        zodError: parsed.error,
    });
    process.exit(1);
}

export const env = parsed.data;