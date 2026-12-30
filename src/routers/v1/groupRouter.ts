import express from "express";
import type { Request, Response } from "express";
import { z } from "zod";
import {
    addUserToGroup,
    createGroup, deleteGroup,
    getGroupById,
    type GroupError,
    listGroupMembers,
    listGroups, modifyGroupPermissions, removeUserFromGroup, updateGroup
} from "../../repositories/groupRepository.ts";
import {type ErrorSpec, sendMappedError} from "../../lib/http/httpErrors.ts";
import {isUserPermission} from "../../lib/security/userPermissions.ts";
import {idParamSchema, uuidSchema} from "../../lib/http/schemas.ts";
import {requireApiKey} from "../../middlewares/requireApiKey.ts";
import {SCOPE} from "../../lib/security/scopes.ts";
import {parseInput} from "../../lib/http/validation.ts";
import {Err} from "../../lib/results.ts";
import {BODY_SIZE, jsonBody} from "../../middlewares/jsonBody.ts";
import {getAuditContext, requireAuditContext} from "../../middlewares/requireAuditContext.ts";

const GROUP_ERRORS = {
    "not-found": { status: 404, message: "Group not found" },
    "name-taken": { status: 409, message: "Group name already taken" },
    "permission-already-present": {
        status: 409,
        message: "Permission is already assigned to this group"
    },
    "permission-not-present": {
        status: 404,
        message: "Permission is not assigned to this group",
    },
    "user-not-found": {
        status: 404,
        message: "User not found",
    },
} satisfies Record<GroupError, ErrorSpec>;

const REMOVE_MEMBER_ERRORS = {
    "not-found": { status: 404, message: "User is not a member of this group" },
} satisfies Record<"not-found", ErrorSpec>;

const groupNameSchema = z
    .string()
    .trim()
    .min(1, "Group name is required")
    .max(64, "Group name is too long")
    .regex(
        /^[a-zA-Z0-9._-]+$/,
        "Group name may only contain letters, numbers, dots, underscores and hyphens",
    );

const displayNameSchema = z
    .string()
    .trim()
    .min(1, "Display name is required")
    .max(100, "Display Name is too long")
    .nullable()
    .optional();

const userPermissionSchema = z
    .string()
    .refine(isUserPermission, "Invalid user permission");

const groupMemberParamsSchema = z.object({
    id: uuidSchema,
    userId: uuidSchema
});

const listGroupsQuerySchema = z.object({
    limit: z.coerce.number().int().min(1).max(100).default(20),
    offset: z.coerce.number().int().min(0).default(0),
    search: z.string().trim().min(1).max(64).optional(),
});

const listMembersQuerySchema = z.object({
    limit: z.coerce.number().int().min(1).max(100).default(20),
    offset: z.coerce.number().int().min(0).default(0),
});

const createGroupSchema = z.object({
    name: groupNameSchema,
    displayName: displayNameSchema,
    permissions: z.array(userPermissionSchema).max(100, "Too many permissions").optional(),
});

const updateGroupSchema = z
    .object({
        name: groupNameSchema.optional(),
        displayName: displayNameSchema,
    })
    .refine((data) => Object.values(data).some((value) => value !== undefined), {
        error: "At least one field must be provided",
    });

const modifyPermissionSchema = z.object({
    permission: userPermissionSchema,
});

export const groupRouter = express.Router();

groupRouter.get("/", requireApiKey(SCOPE.groups.read), async (req: Request, res: Response) => {
    const query = parseInput(listGroupsQuerySchema, req.query, res);
    if (query instanceof Err) return;

    const result = await listGroups(query.value);
    return res.json(result);
});

groupRouter.get("/:id", requireApiKey(SCOPE.groups.read), async (req: Request, res: Response) => {
    const params = parseInput(idParamSchema, req.params, res);
    if (params instanceof Err) return;

    const group = await getGroupById(params.value.id);
    if (!group) {
        return sendMappedError(res, req.logger, "not-found", GROUP_ERRORS);
    }

    return res.json({ group });
})

groupRouter.get("/:id/members", requireApiKey(SCOPE.groups.read), async (req: Request, res: Response) => {
    const params = parseInput(idParamSchema, req.params, res);
    if (params instanceof Err) return;

    const query = parseInput(listMembersQuerySchema, req.query, res);
    if (query instanceof Err) return;

    const result = await listGroupMembers(params.value.id, query.value);
    if (result instanceof Err) {
        return sendMappedError(res, req.logger, result.error, GROUP_ERRORS, {
            groupId: params.value.id
        });
    }

    return res.json(result.value);
})

groupRouter.post(
    "/",
    requireApiKey(SCOPE.groups.write),
    requireAuditContext,
    jsonBody(BODY_SIZE.small),
    async (req: Request, res: Response) => {
    const body = parseInput(createGroupSchema, req.body, res);
    if (body instanceof Err) return;

    const result = await createGroup(body.value, getAuditContext(req));
    if (result instanceof Err) {
        return sendMappedError(res, req.logger, result.error, GROUP_ERRORS);
    }

    req.logger.info("Group created", {
        groupId: result.value.id,
        name: result.value.name,
    });
    return res.status(201).json({ group: result.value });
})

groupRouter.patch(
    "/:id",
    requireApiKey(SCOPE.groups.edit),
    requireAuditContext,
    jsonBody(BODY_SIZE.small),
    async (req: Request, res: Response) => {
        const params = parseInput(idParamSchema, req.params, res);
        if (params instanceof Err) return;

        const body = parseInput(updateGroupSchema, req.body, res);
        if (body instanceof Err) return;

        const result = await updateGroup(params.value.id, body.value, getAuditContext(req));
        if (result instanceof Err) {
            return sendMappedError(res, req.logger, result.error, GROUP_ERRORS, {
                groupId: params.value.id,
            });
        }

        const updatedFields = Object.entries(body.value)
            .filter(([, value]) => value !== undefined)
            .map(([key]) => key);

        req.logger.info("Group updated", {
            groupId: result.value.id,
            fields: updatedFields,
        });
        return res.json({ group: result.value });
    },
);

groupRouter.delete(
    "/:id",
    requireApiKey(SCOPE.groups.delete),
    requireAuditContext,
    async (req: Request, res: Response) => {
        const params = parseInput(idParamSchema, req.params, res);
        if (params instanceof Err) return;

        const result = await deleteGroup(params.value.id, getAuditContext(req));
        if (result instanceof Err) {
            return sendMappedError(res, req.logger, result.error, GROUP_ERRORS, {
                groupId: params.value.id,
            });
        }

        req.logger.info("Group deleted", { groupId: params.value.id });
        return res.status(204).send();
    },
);

groupRouter.put(
    "/:id/permissions",
    requireApiKey(SCOPE.groups.edit),
    requireAuditContext,
    jsonBody(BODY_SIZE.tiny),
    async (req: Request, res: Response) => {
        const params = parseInput(idParamSchema, req.params, res);
        if (params instanceof Err) return;

        const body = parseInput(modifyPermissionSchema, req.body, res);
        if (body instanceof Err) return;

        const result = await modifyGroupPermissions.add(
            params.value.id,
            body.value.permission,
            getAuditContext(req)
        );
        if (result instanceof Err) {
            return sendMappedError(res, req.logger, result.error, GROUP_ERRORS, {
                groupId: params.value.id,
                permission: body.value.permission,
            });
        }

        req.logger.info("Group permission added", {
            groupId: params.value.id,
            permission: body.value.permission,
        });
        return res.status(204).send();
    },
);

groupRouter.delete(
    "/:id/permissions",
    requireApiKey(SCOPE.groups.edit),
    requireAuditContext,
    jsonBody(BODY_SIZE.tiny),
    async (req: Request, res: Response) => {
        const params = parseInput(idParamSchema, req.params, res);
        if (params instanceof Err) return;

        const body = parseInput(modifyPermissionSchema, req.body, res);
        if (body instanceof Err) return;

        const result = await modifyGroupPermissions.remove(
            params.value.id,
            body.value.permission,
            getAuditContext(req)
        );
        if (result instanceof Err) {
            return sendMappedError(res, req.logger, result.error, GROUP_ERRORS, {
                groupId: params.value.id,
                permission: body.value.permission,
            });
        }

        req.logger.info("Group permission removed", {
            groupId: params.value.id,
            permission: body.value.permission,
        });
        return res.status(204).send();
    },
);

groupRouter.put(
    "/:id/members/:userId",
    requireApiKey(SCOPE.groups.members.edit),
    requireAuditContext,
    async (req: Request, res: Response) => {
        const params = parseInput(groupMemberParamsSchema, req.params, res);
        if (params instanceof Err) return;

        const result = await addUserToGroup(params.value.id, params.value.userId, getAuditContext(req));
        if (result instanceof Err) {
            return sendMappedError(res, req.logger, result.error, GROUP_ERRORS, {
                groupId: params.value.id,
                userId: params.value.userId,
            });
        }

        req.logger.info("User added to group", {
            groupId: params.value.id,
            userId: params.value.userId,
        });
        return res.status(204).send();
    },
);

groupRouter.delete(
    "/:id/members/:userId",
    requireApiKey(SCOPE.groups.members.edit),
    requireAuditContext,
    async (req: Request, res: Response) => {
        const params = parseInput(groupMemberParamsSchema, req.params, res);
        if (params instanceof Err) return;

        const result = await removeUserFromGroup(
            params.value.id,
            params.value.userId,
            getAuditContext(req)
        );
        if (result instanceof Err) {
            return sendMappedError(
                res,
                req.logger,
                result.error,
                REMOVE_MEMBER_ERRORS,
                {
                    groupId: params.value.id,
                    userId: params.value.userId,
                },
            );
        }

        req.logger.info("User removed from group", {
            groupId: params.value.id,
            userId: params.value.userId,
        });
        return res.status(204).send();
    },
);