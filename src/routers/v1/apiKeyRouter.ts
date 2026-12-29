import express from "express";
import type { Request, Response } from "express";
import {requireApiKey} from "../../middlewares/requireApiKey.ts";
import {SCOPE} from "../../lib/security/scopes.ts";
import {getAuthenticatedKeyFromKeyId, listAllKeys} from "../../repositories/apiKeyRepository.ts"
import {parseInput} from "../../lib/http/validation.ts";
import {idParamSchema} from "../../lib/http/schemas.ts";
import {Err} from "../../lib/results.ts";
import {type ErrorSpec, sendMappedError} from "../../lib/http/httpErrors.ts";

export const apiKeyRouter = express.Router();

apiKeyRouter.get("/", requireApiKey(SCOPE.sensitive.apiKeys.list), async (req: Request, res: Response) => {
    const allKeys = await listAllKeys();
    return res.json({ keys: allKeys });
})

apiKeyRouter.get("/:id", requireApiKey(SCOPE.sensitive.apiKeys.list), async (req: Request, res: Response) => {
    const params = parseInput(idParamSchema, req.params, res);
    if (params instanceof Err) return;
    const key = await getAuthenticatedKeyFromKeyId(params.value.id);
    if (key instanceof Err) return sendMappedError(res, req.logger, key.error, {
        "not-found": {
            status: 404,
            message: "Key was not found"
        }
    } satisfies Record<"not-found", ErrorSpec>);

    return res.json({ key: key.value });
})

apiKeyRouter.post("/", requireApiKey(SCOPE.sensitive.apiKeys.create), (req: Request, res: Response) => {
    return res.status(501).send();
})