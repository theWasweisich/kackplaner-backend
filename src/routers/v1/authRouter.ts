import express, { type Request, type Response } from "express";
import {requireApiKey} from "../../middlewares/requireApiKey.ts";
import {SCOPE} from "../../lib/security/scopes.ts";
import {existingUsernameSchema, passwordSchema, uuidSchema} from "../../lib/http/schemas.ts";
import {z} from "zod";
import {parseInput} from "../../lib/http/validation.ts";
import {
    type ChangePasswordError,
    changeUserPassword,
    revokeUserSession,
    type VerifyCredentialsError,
    verifyUserCredentials
} from "../../repositories/authRepository.ts";
import { sendMappedError, type ErrorSpec } from "../../lib/http/httpErrors.ts";
import {Err} from "../../lib/results.ts";
import {BODY_SIZE, jsonBody} from "../../middlewares/jsonBody.ts";

const VERIFY_ERRORS = {
    "invalid-credentials": {
        status: 401,
        message: "Invalid username or password",
        log: { level: "warn", message: "Credential verification failed" },
    },
    "account-disabled": {
        status: 403,
        message: "Account is disabled",
        log: { level: "warn", message: "Disabled user attempted login" },
    },
} satisfies Record<VerifyCredentialsError, ErrorSpec>;

const CHANGE_PASSWORD_ERRORS = {
    "invalid-credentials": {
        status: 401,
        message: "Current password is incorrect",
        log: { level: "warn", message: "Password change failed: wrong current password" },
    },
    "not-found": { status: 404, message: "User not found" },
    "account-disabled": { status: 403, message: "Account is disabled" },
    "conflict": { status: 409, message: "Password changed concurrently; retry" },
} satisfies Record<ChangePasswordError, ErrorSpec>;

const existingPasswordSchema = z
    .string()
    .min(1, "Password is required")
    .max(1024, "Password is too long");

const verifySchema = z.object({
    username: existingUsernameSchema,
    password: existingPasswordSchema,
});

const changePasswordSchema = z
    .object({
        userId: uuidSchema,
        currentPassword: existingPasswordSchema,
        newPassword: passwordSchema,
    });

const revokeSessionSchema = z.object({
    userId: uuidSchema
});

export const authRouter = express.Router();

authRouter.post("/verify", requireApiKey(SCOPE.auth.verify), jsonBody(BODY_SIZE.small), async (req: Request, res: Response) => {
    const body = parseInput(verifySchema, req.body, res);
    if (body instanceof Err) return;

    const result = await verifyUserCredentials(
        body.value.username,
        body.value.password,
    );

    if (result instanceof Err) {
        return sendMappedError(res, req.logger, result.error, VERIFY_ERRORS);
    }

    req.logger.info("User credentials verified", {
        userId: result.value.user.id
    });

    return res.json({
        user: result.value.user,
        scopes: result.value.permissions,
    });
});

authRouter.patch("/password", requireApiKey(SCOPE.auth.password.update), jsonBody(BODY_SIZE.small), async (req: Request, res: Response) => {
    const body = parseInput(changePasswordSchema, req.body, res);
    if (body instanceof Err) return;

    const result = await changeUserPassword(
        body.value.userId,
        body.value.currentPassword,
        body.value.newPassword,
    );

    if (result instanceof Err) {
        return sendMappedError(res, req.logger, result.error, CHANGE_PASSWORD_ERRORS, {
            userId: body.value.userId
        });
    }

    req.logger.info("User password changed", {
        userId: result.value.id,
    });

    return res.json({ user: result.value });
})

authRouter.post("/sessions/revoke", requireApiKey(SCOPE.auth.revokeSessions), jsonBody(BODY_SIZE.small), async (req: Request, res: Response) => {
    const body = parseInput(revokeSessionSchema, req.body, res);
    if (body instanceof Err) return;

    const user = await revokeUserSession(body.value.userId);
    if (!user) {
        return res.status(404).json({ error: "User not found" });
    }

    req.logger.info("User sessions revoked", {
        userId: user.id,
        tokenVersion: user.tokenVersion,
    });

    return res.json({ user });
})