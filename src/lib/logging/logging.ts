import * as winston from "winston";
import { redactSensitive } from "./logRedact.ts";
import {env, isDev, isTest} from "../../env.ts";

const devFormat = winston.format.combine(
    winston.format.colorize(),
    winston.format.printf(({ level, message, timestamp, ...meta }) => {
        const rest = Object.keys(meta).length > 0 ? `${JSON.stringify(meta)}` : "";
        return `${String(timestamp)} ${level}: ${String(message)}${rest}`;
    })
)

export const logger = winston.createLogger({
    level: process.env.LOG_LEVEL ?? (isDev ? "debug" : "info"),
    silent: isTest && !env.SHOW_TEST_LOGS,
    defaultMeta: { service: "kackplaner-backend" },
    format: winston.format.combine(
        winston.format.errors({ stack: true }),
        winston.format.splat(),
        winston.format.timestamp(),
        redactSensitive(),
        isDev ? devFormat : winston.format.json(),
    ),
    transports: [
        new winston.transports.Console({
            stderrLevels: [],
        }),
    ],
});