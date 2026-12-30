import express, { type Request, type Response } from "express";
import { z } from "zod";
import { sendMappedError, type ErrorSpec } from "../../lib/http/httpErrors.ts";
import {
    idParamSchema,
    passwordSchema,
    usernameSchema
} from "../../lib/http/schemas.ts";
import { parseInput } from "../../lib/http/validation.ts";
import { requireApiKey } from "../../middlewares/requireApiKey.ts";
import {
    createUser, createUsers,
    deleteUser,
    getUserById,
    listUsers,
    resetUserPassword,
    updateUser,
    type UserError
} from "../../repositories/userRepository.ts";
import {SCOPE} from "../../lib/security/scopes.ts";
import { Err } from "../../lib/results.ts";
import {BODY_SIZE, jsonBody} from "../../middlewares/jsonBody.ts";
import {getUserPermissionsSummary} from "../../repositories/groupRepository.ts";
import {requireAuditContext, getAuditContext} from "../../middlewares/requireAuditContext.ts";

const USER_ERRORS = {
    "not-found": { status: 404, message: "User not found" },
    "username-taken": { status: 409, message: "Username is already taken" },
    "has-references": {
        status: 409,
        message: "User still owns related records; disable instead",
    },
} satisfies Record<UserError, ErrorSpec>;

const displayNameSchema = z
    .string()
    .trim()
    .min(1, "Display name is required")
    .max(100, "Display name is too long")
    .optional();

const listUsersQuerySchema = z.object({
    limit: z.coerce.number().int().min(1).max(100).default(20),
    offset: z.coerce.number().int().min(0).default(0),
    search: z.string().trim().min(1).max(64).optional(),
    includeDisabled: z
        .enum(["true", "false"])
        .optional()
        .transform((value) => value === "true"),
});

const createUserSchema = z.object({
    username: usernameSchema,
    displayName: displayNameSchema,
    password: passwordSchema,
});

const createUserBulkSchema = createUserSchema
    .array()
    .min(1, "At least one user is required")
    .max(50, "Cannot create more than 50 users at once")
    .refine(
        (items) => new Set(items.map((u) => u.username.trim().toLowerCase())).size === items.length,
        { error: "Duplicate usernames in batch" },
    );

const updateUserSchema = z
    .object({
        username: usernameSchema.optional(),
        displayName: displayNameSchema,
        disabled: z.boolean().optional(),
    })
    .refine((data) => Object.values(data).some((value) => value !== undefined), {
        message: "At least one field must be provided",
    });

const resetPasswordSchema = z.object({
    password: passwordSchema,
});

export const userRouter = express.Router();

userRouter.get("/", requireApiKey(SCOPE.users.read), async (req: Request, res: Response) => {
    const query = parseInput(listUsersQuerySchema, req.query, res);
    if (query instanceof Err) return;

    const result = await listUsers(query.value);
    return res.json(result);
})

userRouter.get("/:id", requireApiKey(SCOPE.users.read), async (req: Request, res: Response) => {
    const params = parseInput(idParamSchema, req.params, res);
    if (params instanceof Err) return;

    const user = await getUserById(params.value.id);
    if (!user) {
        return sendMappedError(res, req.logger, "not-found", USER_ERRORS);
    }

    return res.json({ user });
});

userRouter.get(
    "/:id/permissions",
    requireApiKey(SCOPE.users.read),
    async (req: Request, res: Response) => {
        const params = parseInput(idParamSchema, req.params, res);
        if (params instanceof Err) return;

        const result = await getUserPermissionsSummary(params.value.id);
        if (result instanceof Err) {
            return sendMappedError(res, req.logger, result.error, USER_ERRORS, {
                userId: params.value.id,
            });
        }

        return res.json(result.value);
    }
);

userRouter.get("/:id/permissions", requireApiKey(SCOPE.users.read), async (req: Request, res: Response) => {
    const params = parseInput(idParamSchema, req.params, res);
    if (params instanceof Err) return;

    const result = await getUserPermissionsSummary(params.value.id);
    if (result instanceof Err) {
        return sendMappedError(res, req.logger, result.error, USER_ERRORS, {
            userId: params.value.id,
        });
    }

    return res.json(result.value);
})

userRouter.post(
    "/",
    requireApiKey(SCOPE.users.create),
    requireAuditContext,
    jsonBody(BODY_SIZE.medium),
    async (req: Request, res: Response) => {
        const body = parseInput(createUserSchema, req.body, res);
        if (body instanceof Err) return;

        const result = await createUser(body.value, getAuditContext(req));
        if (result instanceof Err) {
            return sendMappedError(res, req.logger, result.error, USER_ERRORS);
        }
        req.logger.info("User created", { userId: result.value.id });
        return res.status(201).json({ user: result.value });
    }
)

userRouter.post(
    "/bulk",
    requireApiKey(SCOPE.users.create),
    requireAuditContext,
    jsonBody(BODY_SIZE.medium),
    async (req: Request, res: Response) => {
    const body = parseInput(createUserBulkSchema, req.body, res);
    if (body instanceof Err) return;

    const result = await createUsers(body.value, getAuditContext(req));
    if (result instanceof Err) {
        return sendMappedError(res, req.logger, result.error, USER_ERRORS);
    }

    req.logger.info("Users created in bulk", { count: result.value.length });
    return res.status(201).json({
        users: result.value,
    });
})

userRouter.patch(
    "/:id",
    requireApiKey(SCOPE.users.update),
    requireAuditContext,
    jsonBody(BODY_SIZE.medium),
    async (req: Request, res: Response) => {
        const params = parseInput(idParamSchema, req.params, res);
        if (params instanceof Err) return;

        const body = parseInput(updateUserSchema, req.body, res);
        if (body instanceof Err) return;

        const result = await updateUser(params.value.id, body.value, getAuditContext(req));
        if (result instanceof Err) {
            return sendMappedError(res, req.logger, result.error, USER_ERRORS, {
                userId: params.value.id,
            });
        }

        const updatedFields = Object.entries(body.value)
            .filter(([, value]) => value !== undefined)
            .map(([key]) => key);

        req.logger.info("User updated", {
            userId: result.value.id,
            fields: updatedFields,
        });
        return res.json({ user: result.value });
    },
);

userRouter.post(
    "/:id/password/reset",
    requireApiKey(SCOPE.users.password.reset),
    requireAuditContext,
    jsonBody(BODY_SIZE.medium),
    async (req: Request, res: Response) => {
        const params = parseInput(idParamSchema, req.params, res);
        if (params instanceof Err) return;

        const body = parseInput(resetPasswordSchema, req.body, res);
        if (body instanceof Err) return;

        const result = await resetUserPassword(params.value.id, body.value.password, getAuditContext(req));
        if (result instanceof Err) {
            return sendMappedError(res, req.logger, result.error, USER_ERRORS, {
                userId: params.value.id,
            });
        }

        req.logger.info("User password reset", { userId: result.value.id });
        return res.json({ user: result.value });
    },
);

userRouter.delete(
    "/:id",
    requireApiKey(SCOPE.users.delete),
    requireAuditContext,
    async (req: Request, res: Response) => {
    const params = parseInput(idParamSchema, req.params, res);
    if (params instanceof Err) return;

    const result = await deleteUser(params.value.id, getAuditContext(req));
    if (result instanceof Err) {
        return sendMappedError(res, req.logger, result.error, USER_ERRORS, {
            userId: params.value.id,
        });
    }

    req.logger.info("User deleted", { userId: params.value.id });
    return res.status(204).send();
});