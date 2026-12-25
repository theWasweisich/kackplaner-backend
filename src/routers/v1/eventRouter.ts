import {z} from "zod";
import {isoDateTimeSchema, uuidSchema} from "../../lib/schemas.ts";
import type {EventError} from "../../repositories/eventRepository.ts";
import type {ErrorSpec} from "../../lib/httpErrors.ts";
import express from "express";

const isStartBeforeEnd =
    (start: Date | undefined, end: Date | undefined)=> !start || !end || end > start;

const listEventsQuerySchema = z
    .object({
        userId: uuidSchema,
        fromDate: isoDateTimeSchema.optional(),
        toDate: isoDateTimeSchema.optional(),
        limit: z.coerce.number().int().min(1).max(100).default(20),
        offset: z.coerce.number().int().min(0).default(0),
    })
    .refine(
        (data) => !data.fromDate || !data.toDate || data.toDate >= data.fromDate,
        { error: "toDate must be after fromDate", path: ["toDate"] },
    );

const createEventSchema = z
    .object({
        userId: uuidSchema,
        title: z.string().trim().min(1, "Title is required").max(200, "Title is too long"),
        start: isoDateTimeSchema,
        end: isoDateTimeSchema.nullable().optional(),
        microlax: z.boolean().default(false),
        allDay: z.boolean().default(false),
    })
    .refine(
        (data) => !data.end || data.end >= data.start,
        { error: "end must be on or after start", path: ["end"] },
    );

const EVENT_ERROR_MAP = {
    "not-found": { status: 404, message: "Event not found" },
    "user-not-found": { status: 404, message: "User not found" },
    "invalid-time-range": { status: 408, message: "End must be after start" }
} satisfies Record<EventError, ErrorSpec>;

const titleSchema = z
    .string()
    .trim()
    .min(1, "Title is required")
    .max(200, "Title is too long");


export const eventRouter = express.Router();

