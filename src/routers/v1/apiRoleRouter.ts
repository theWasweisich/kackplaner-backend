import express from "express";
import type {Request, Response} from "express";
import {requireApiKey} from "../../middlewares/requireApiKey.ts";
import {isScope, SCOPE} from "../../lib/security/scopes.ts";
import {getRoleById, listRoles, modifyScopes, type ModifyRoleErrors} from "../../repositories/apiRoleRepository.ts";
import {z} from "zod";
import {idParamSchema} from "../../lib/http/schemas.ts";
import {parseInput} from "../../lib/http/validation.ts";
import {Err} from "../../lib/results.ts";
import {type ErrorSpec, sendMappedError} from "../../lib/http/httpErrors.ts";
import {BODY_SIZE, jsonBody} from "../../middlewares/jsonBody.ts";

const apiScopeSchema = z.string().refine((value) => isScope(value), "Invalid Scope");

const modifyScopeInRoleSchema = z
    .object({
        scope: apiScopeSchema,
    });

export const apiRoleRouter = express.Router();

apiRoleRouter.get("/", requireApiKey(SCOPE.sensitive.role.view), async (req: Request, res: Response) => {
    const roles = await listRoles();

    return res.json({
        roles: roles
    });
});

apiRoleRouter.get("/:id", requireApiKey(SCOPE.sensitive.role.view), async (req: Request, res: Response) => {
    const params = parseInput(idParamSchema, req.params, res);
    if (params instanceof Err) return;

    const role = await getRoleById(params.value.id);
    if (!role) return sendMappedError(res, req.logger, "role-not-found", {
        "role-not-found": {
            status: 404,
            message: "Role not found"
        }
    } satisfies Record<"role-not-found", ErrorSpec>);

    return res.json({
        role: role,
    });
})

apiRoleRouter.put("/:id/scope", requireApiKey(SCOPE.sensitive.role.edit), jsonBody(BODY_SIZE.small), async (req: Request, res: Response) => {
    const params = parseInput(idParamSchema, req.params, res);
    if (params instanceof Err) return;

    const scope = parseInput(modifyScopeInRoleSchema, req.body, res);
    if (scope instanceof Err) return;

    const result = await modifyScopes.add(params.value.id, scope.value.scope);
    if (result instanceof Err) return sendMappedError(res, req.logger, result.error, {
        "not-found": {
            message: "Role not found",
            status: 404
        },
        "scope-already-present": { message: "This scope exists already", status: 409 },
        "scope-not-present": { message: "Scope is not a valid scope", status: 404 }
    } satisfies Record<ModifyRoleErrors, ErrorSpec>)

    req.logger.info("Scopes updated", {
        roleId: params.value.id,
        scope: scope.value.scope
    });
    return res.status(204).send();
})

apiRoleRouter.delete("/:id/scope", requireApiKey(SCOPE.sensitive.role.edit), jsonBody(BODY_SIZE.small), async (req: Request, res: Response) => {
    const params = parseInput(idParamSchema, req.params, res);
    if (params instanceof Err) return;

    const scope = parseInput(modifyScopeInRoleSchema, req.body, res);
    if (scope instanceof Err) return;

    const result = await modifyScopes.remove(params.value.id, scope.value.scope);
    if (result instanceof Err) {
        return sendMappedError(res, req.logger, result.error, {
            "not-found": { status: 404, message: "Role not found" },
            "scope-not-present": { status: 404, message: "Role not found" },
            "scope-already-present": { status: 404, message: "This scope exists already", log: { level: "error", message: "This should have never happend. We want to remove a scope and then complain that it exists" } },
        } satisfies Record<ModifyRoleErrors, ErrorSpec>);
    }

    req.logger.info("Scopes updated", {
        roleId: params.value.id,
        scope: scope.value.scope,
    });
    return res.status(204).send();
})