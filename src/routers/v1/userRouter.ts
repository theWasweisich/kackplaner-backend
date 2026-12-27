import express, { type Request, type Response } from "express";
import { z } from "zod";
import { sendMappedError, type ErrorSpec } from "../../lib/httpErrors.ts";
import {
    idParamSchema,
    passwordSchema,
    usernameSchema
} from "../../lib/schemas.ts";
import { parseInput } from "../../lib/validation.ts";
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
import {SCOPE} from "../../lib/scopes.ts";

const jsonBody = express.json({ limit: "100kb" });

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

const updateUserSchema = z
    .object({
        username: usernameSchema.optional(),
        displayName: displayNameSchema.optional(),
        disabled: z.boolean().optional(),
    })
    .refine((data) => Object.values(data).some((value) => value !== undefined), {
        message: "At least one field must be provided",
    });

const resetPasswordSchema = z.object({
    password: passwordSchema,
});

const userRouter = express.Router();

userRouter.get("/", requireApiKey("users:read"), async (req, res) => {
    const query = parseInput(listUsersQuerySchema, req.query, res);
    if (!query.success) return;

    const result = await listUsers(query.data);
    return res.json(result);
})

userRouter.get("/:id", requireApiKey("users:read"), async (req, res) => {
    const params = parseInput(idParamSchema, req.params, res);
    if (!params.success) return;

    const user = await getUserById(params.data.id);
    if (!user) {
        return sendMappedError(res, req.logger, "not-found", USER_ERRORS);
    }

    return res.json({ user });
});

userRouter.post(
    "/",
    requireApiKey("users:create"),
    jsonBody,
    async (req, res) => {
        const body = parseInput(createUserSchema, req.body, res);
        if (!body.success) return;

        const result = await createUser(body.data);
        if (!result.success)
            return sendMappedError(res, req.logger, result.error, USER_ERRORS);

        req.logger.info("User created", { userId: result.user.id });
        return res.status(201).json({ user: result.user });
    }
)

userRouter.post("/bulk", requireApiKey(SCOPE.users.create), jsonBody, async (req: Request, res: Response) => {
    const body = parseInput(createUserSchema.array(), req.body, res);
    if (!body.success) return;

    const result = await createUsers(body.data);
    return res.json({
        users: result,
    });
})

userRouter.patch(
    "/:id",
    requireApiKey("users:update"),
    jsonBody,
    async (req, res) => {
        const params = parseInput(idParamSchema, req.params, res);
        if (!params.success) return;

        const body = parseInput(updateUserSchema, req.body, res);
        if (!body.success) return;

        const result = await updateUser(params.data.id, body.data);
        if (!result.success) {
            return sendMappedError(res, req.logger, result.error, USER_ERRORS, {
                userId: params.data.id,
            });
        }

        const updatedFields = Object.entries(body.data)
            .filter(([, value]) => value !== undefined)
            .map(([key]) => key);

        req.logger.info("User updated", {
            userId: result.user.id,
            fields: updatedFields,
        });
        return res.json({ user: result.user });
    },
);

userRouter.post(
    "/:id/password/reset",
    requireApiKey("users:password:reset"),
    jsonBody,
    async (req, res) => {
        const params = parseInput(idParamSchema, req.params, res);
        if (!params.success) return;

        const body = parseInput(resetPasswordSchema, req.body, res);
        if (!body.success) return;

        const result = await resetUserPassword(params.data.id, body.data.password);
        if (!result.success) {
            return sendMappedError(res, req.logger, result.error, USER_ERRORS, {
                userId: params.data.id,
            });
        }

        req.logger.info("User password reset", { userId: result.user.id });
        return res.json({ user: result.user });
    },
);

userRouter.delete("/:id", requireApiKey("users:delete"), async (req, res) => {
    const params = parseInput(idParamSchema, req.params, res);
    if (!params.success) return;

    const result = await deleteUser(params.data.id);
    if (!result.success) {
        return sendMappedError(res, req.logger, result.error, USER_ERRORS, {
            userId: params.data.id,
        });
    }

    req.logger.info("User deleted", { userId: params.data.id });
    return res.status(204).send();
});

export default userRouter;