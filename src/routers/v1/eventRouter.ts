import type { Request, Response } from "express";
import {z} from "zod";
import {idParamSchema, isoDateTimeSchema, uuidSchema} from "../../lib/http/schemas.ts";
import {
    createEvent, deleteEvent,
    type EventError,
    getEventById,
    listEvents, replaceEvent,
    updateEvent
} from "../../repositories/eventRepository.ts";
import {type ErrorSpec, sendMappedError} from "../../lib/http/httpErrors.ts";
import express from "express";
import {requireApiKey} from "../../middlewares/requireApiKey.ts";
import {SCOPE} from "../../lib/security/scopes.ts";
import {parseInput} from "../../lib/http/validation.ts";
import {Err} from "../../lib/results.ts";
import {BODY_SIZE, jsonBody} from "../../middlewares/jsonBody.ts";

const isStartBeforeEnd =
    (start: Date | undefined, end?: Date | null)=> !start || !end || end > start;

const isFromDateBeforeOnOrToDate =
    (from: Date | undefined, to?: Date) => !from || !to || to >= from;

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
        (data) => isFromDateBeforeOnOrToDate(data.fromDate, data.toDate),
        { error: "toDate must be after or on fromDate", path: ["toDate"] },
    );

const createEventSchema = z
    .object({
        userId: uuidSchema,
        title: titleSchema.nullable().optional(),
        start: isoDateTimeSchema,
        end: isoDateTimeSchema.nullable().optional(),
        microlax: z.boolean().default(false),
        allDay: z.boolean().default(false),
    })
    .refine(
        (data) => isStartBeforeEnd(data.start, data.end),
        { error: "End must be after start", path: ["end"] },
    );
const replaceEventSchema = createEventSchema;

const updateEventSchema = z
    .object({
        title: titleSchema.nullable().optional(),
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

eventRouter.get("/", requireApiKey(SCOPE.events.view), async (req: Request, res: Response) => {
    const query = parseInput(listEventsQuerySchema, req.query, res);
    if (query instanceof Err) return;

    const result = await listEvents(query.value);
    return res.json(result);
})

eventRouter.get("/:id", requireApiKey(SCOPE.events.view), async (req: Request, res: Response) => {
    const params = parseInput(idParamSchema, req.params, res);
    if (params instanceof Err) return;

    const row = await getEventById(params.value.id);
    if (!row) {
        return sendMappedError(res, req.logger, "not-found", EVENT_ERROR_MAP);
    }
    return res.json({ event: row });
})

eventRouter.post("/", requireApiKey(SCOPE.events.new), jsonBody(BODY_SIZE.small), async (req: Request, res: Response) => {
    const body = parseInput(createEventSchema, req.body, res);
    if (body instanceof Err) return;

    const result = await createEvent(body.value);
    if (result instanceof Err) {
        return sendMappedError(res, req.logger, result.error, EVENT_ERROR_MAP, {
            userId: body.value.userId,
        });
    }

    req.logger.info("Event created", {
        eventId: result.value.id,
        userId: result.value.userId,
    });
    return res.status(201).json({ event: result.value });
})

eventRouter.put("/:id", requireApiKey(SCOPE.events.overwrite), jsonBody(BODY_SIZE.small), async (req: Request, res: Response) => {
    const params = parseInput(idParamSchema, req.params, res);
    if (params instanceof Err) return;

    const body = parseInput(replaceEventSchema, req.body, res);
    if (body instanceof Err) return;

    const result = await replaceEvent(params.value.id, body.value);
    if (result instanceof Err)
        return sendMappedError(res, req.logger, result.error, EVENT_ERROR_MAP, {
            eventId: params.value.id,
        });

    req.logger.info("Event overwritten", {
        eventId: result.value.id,
        userId: result.value.userId,
    });
    return res.json({ event: result.value });
})

eventRouter.patch("/:id", requireApiKey(SCOPE.events.edit), jsonBody(BODY_SIZE.small), async (req: Request, res: Response) => {
    const params = parseInput(idParamSchema, req.params, res);
    if (params instanceof Err) return;

    const body = parseInput(updateEventSchema, req.body, res);
    if (body instanceof Err) return;

    const result = await updateEvent(params.value.id, body.value);
    if (result instanceof Err) {
        return sendMappedError(res, req.logger, result.error, EVENT_ERROR_MAP, {
            eventId: params.value.id,
        });
    }

    const updatedFields = Object.entries(body.value)
        .filter(([, value]) => value !== undefined)
        .map(([key]) => key);

    req.logger.info("Event updated", {
        eventId: result.value.id,
        userId: result.value.userId,
        fields: updatedFields,
    });
    return res.json({ event: result.value });
});

eventRouter.delete("/:id", requireApiKey(SCOPE.events.delete), async (req: Request, res: Response) => {
    const params = parseInput(idParamSchema, req.params, res);
    if (params instanceof Err) return;

    const result = await deleteEvent(params.value.id);
    if (result instanceof Err) {
        return sendMappedError(res, req.logger, result.error, EVENT_ERROR_MAP, {
            eventId: params.value.id,
        });
    }

    req.logger.info("Event deleted", {
        eventId: params.value.id
    });
    return res.status(204).send();
})