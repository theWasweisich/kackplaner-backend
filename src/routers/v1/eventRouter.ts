import type { Request, Response } from "express";
import {z} from "zod";
import {idParamSchema, isoDateTimeSchema, uuidSchema} from "../../lib/schemas.ts";
import {
    createEvent, deleteEvent,
    type EventError,
    getEventById,
    listEvents,
    updateEvent
} from "../../repositories/eventRepository.ts";
import {type ErrorSpec, sendMappedError} from "../../lib/httpErrors.ts";
import express from "express";
import {requireApiKey} from "../../middlewares/requireApiKey.ts";
import {SCOPE} from "../../lib/scopes.ts";
import {parseInput} from "../../lib/validation.ts";

const isStartBeforeEnd =
    (start: Date | undefined, end?: Date | null)=> !start || !end || end > start;

const titleSchema = z
    .string()
    .trim()
    .min(1, "Title must be at least one character")
    .max(200, "Title is too long");

const listEventsQuerySchema = z
    .object({
        userId: uuidSchema,
        fromDate: isoDateTimeSchema.optional(),
        toDate: isoDateTimeSchema.optional(),
        limit: z.coerce.number().int().min(1).max(100).default(20),
        offset: z.coerce.number().int().min(0).default(0),
    })
    .refine(
        (data) => isStartBeforeEnd(data.fromDate, data.toDate),
        { error: "toDate must be after fromDate", path: ["toDate"] },
    );

const createEventSchema = z
    .object({
        userId: uuidSchema,
        title: titleSchema.optional(),
        start: isoDateTimeSchema,
        end: isoDateTimeSchema.nullable().optional(),
        microlax: z.boolean().default(false),
        allDay: z.boolean().default(false),
    })
    .refine(
        (data) => isStartBeforeEnd(data.start, data.end),
        { error: "end must be after start", path: ["end"] },
    );

const updateEventSchema = z
    .object({
        title: titleSchema.optional(),
        start: isoDateTimeSchema.optional(),
        end: isoDateTimeSchema.nullable().optional(),
        microlax: z.boolean().optional(),
        allDay: z.boolean().optional(),
    })
    .refine(
        (data) => Object.values(data).some(value => value !== undefined), {
            error: "At least one field must be provided",
        })
    .refine(data => isStartBeforeEnd(data.start, data.end), {
        error: "End must be after start",
        path: ["end"],
    });

const EVENT_ERROR_MAP = {
    "not-found": { status: 404, message: "Event not found" },
    "user-not-found": { status: 404, message: "User not found" },
    "invalid-time-range": { status: 400, message: "End must be after start" }
} satisfies Record<EventError, ErrorSpec>;


export const eventRouter = express.Router();
const jsonBody = express.json({ limit: "16kb" });

eventRouter.get("/", requireApiKey(SCOPE.events.view), async (req: Request, res: Response) => {
    const query = parseInput(listEventsQuerySchema, req.query, res);
    if (!query.success) return;

    const result = await listEvents(query.data);
    return res.json(result);
})

eventRouter.get("/:id", requireApiKey(SCOPE.events.view), async (req: Request, res: Response) => {
    const params = parseInput(idParamSchema, req.params, res);
    if (!params.success) return;

    const row = await getEventById(params.data.id);
    if (!row) {
        return sendMappedError(res, req.logger, "not-found", EVENT_ERROR_MAP);
    }
    return res.json({ event: row });
})

eventRouter.post("/", requireApiKey(SCOPE.events.new), jsonBody, async (req: Request, res: Response) => {
    const body = parseInput(createEventSchema, req.body, res);
    if (!body.success) return;

    const result = await createEvent(body.data);
    if (!result.success) {
        return sendMappedError(res, req.logger, result.error, EVENT_ERROR_MAP, {
            userId: body.data.userId,
        });
    }

    req.logger.info("Event created", {
        eventId: result.event.id,
        userId: result.event.userId,
    });
    return res.status(201).json({ event: result.event });
})

eventRouter.patch("/:id", requireApiKey(SCOPE.events.edit), jsonBody, async (req: Request, res: Response) => {
    const params = parseInput(idParamSchema, req.params, res);
    if (!params.success) return;

    const body = parseInput(updateEventSchema, req.body, res);
    if (!body.success) return;

    const result = await updateEvent(params.data.id, body.data);
    if (!result.success) {
        return sendMappedError(res, req.logger, result.error, EVENT_ERROR_MAP, {
            eventId: params.data.id,
        });
    }

    const updatedFields = Object.entries(body.data)
        .filter(([, value]) => value !== undefined)
        .map(([key]) => key);

    req.logger.info("Event updated", {
        eventId: result.event.id,
        userId: result.event.userId,
        fields: updatedFields,
    });
    return res.json({ event: result.event });
});

eventRouter.delete("/:id", requireApiKey(SCOPE.events.delete), async (req: Request, res: Response) => {
    const params = parseInput(idParamSchema, req.params, res);
    if (!params.success) return;

    const result = await deleteEvent(params.data.id);
    if (!result.success) {
        return sendMappedError(res, req.logger, result.error, EVENT_ERROR_MAP, {
            eventId: params.data.id,
        });
    }

    req.logger.info("Event deleted", {
        eventId: params.data.id
    });
    return res.status(204).send();
})