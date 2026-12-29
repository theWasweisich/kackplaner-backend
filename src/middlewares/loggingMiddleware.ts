import type { Request, Response, NextFunction } from "express";
import * as crypto from "node:crypto";
import { logger } from "../lib/logging/logging.ts";

function loggingMiddleware(req: Request, res: Response, next: NextFunction){
    req.requestId = crypto.randomUUID();
    req.logger = logger.child({
        requestId: req.requestId,
        method: req.method,
        path: req.path,
    });
    next();
}

export default loggingMiddleware;