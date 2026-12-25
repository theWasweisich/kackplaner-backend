import express, { type Request, type Response } from "express";
import {requireApiKey} from "../../middlewares/requireApiKey.ts";
import {SCOPE, type Scope} from "../../lib/scopes.ts";
import {existingUsernameSchema, passwordSchema, uuidSchema} from "../../lib/schemas.ts";
import {z} from "zod";
import {parseInput} from "../../lib/validation.ts";
import {
    type ChangePasswordError,
    changeUserPassword,
    revokeUserSession,
    type VerifyCredentialsError,
    verifyUserCredentials
} from "../../repositories/authRepository.ts";
import { sendMappedError, type ErrorSpec } from "../../lib/httpErrors.ts";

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

const jsonBody = express.json({ limit: "16kb" });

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

authRouter.post("/verify", requireApiKey(SCOPE.auth.verify), jsonBody, async (req: Request, res: Response) => {
    const body = parseInput(verifySchema, req.body, res);
    if (!body.success) return;

    const result = await verifyUserCredentials(
        body.data.username,
        body.data.password,
    );

    if (!result.success) {
        return sendMappedError(res, req.logger, result.error, VERIFY_ERRORS);
    }

    req.logger.info("User credentials verified", {
        userId: result.user.id
    });

    return res.json({
        user: result.user,
        scopes: result.scopes,
    });
});

authRouter.patch("/password", requireApiKey(SCOPE.auth.password.update), jsonBody, async (req: Request, res: Response) => {
    const body = parseInput(changePasswordSchema, req.body, res);
    if (!body.success) return;

    const result = await changeUserPassword(
        body.data.userId,
        body.data.currentPassword,
        body.data.newPassword,
    );

    if (!result.success) {
        return sendMappedError(res, req.logger, result.error, CHANGE_PASSWORD_ERRORS, {
            userId: body.data.userId
        });
    }

    req.logger.info("User password changed", {
        userId: result.user.id,
    });

    return res.json({ user: result.user });
})

authRouter.post("/sessions/revoke", requireApiKey(SCOPE.auth.revokeSessions), jsonBody, async (req: Request, res: Response) => {
    const body = parseInput(revokeSessionSchema, req.body, res);
    if (!body.success) return;

    const user = await revokeUserSession(body.data.userId);
    if (!user) {
        return res.status(404).json({ error: "User not found" });
    }

    req.logger.info("User sessions revoked", {
        userId: user.id,
        tokenVersion: user.tokenVersion,
    });

    return res.json({ user });
})