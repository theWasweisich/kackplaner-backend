import { z } from "zod";

export const usernameSchema = z
    .string()
    .trim()
    .min(3, "Username must be at least 3 characters")
    .max(64, "Username must be at most 64 characters")
    .regex(
        /^[a-zA-Z0-9._-]+$/,
        "Username may only contain letters, numbers, dots, underscores and hyphens",
    );

export const existingUsernameSchema = z
    .string()
    .trim()
    .min(1, "Username is required")
    .max(64, "Username is too long");

export const passwordSchema = z
    .string()
    .min(8, "Password must be at least 8 characters")
    .refine(
        (password) => Buffer.byteLength(password, "utf-8") <= 72,
        "Password must be at most 72 bytes",
    );

export const uuidSchema = z.uuid("Invalid UUID");

export const isoDateTimeSchema = z
    .iso
    .datetime({ offset: true })
    .transform((value) => new Date(value))

export const idParamSchema = z.object({
    id: uuidSchema,
});