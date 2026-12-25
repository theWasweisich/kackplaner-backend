import "dotenv/config";
import { defineConfig } from "drizzle-kit";
import {configDotenv} from "dotenv";

export default defineConfig({
    out: './drizzle',
    schema: './src/db/schema/index.ts',
    dialect: "postgresql",
    dbCredentials: {
        url: process.env.DATABASE_URL!,
    }
});