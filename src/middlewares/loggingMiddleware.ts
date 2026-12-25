import type { Request, Response, NextFunction } from "express";
import * as crypto from "node:crypto";
import { logger } from "../logging.ts";

function loggingMiddleware(req: Request, res: Response, next: NextFunction){
    req.logger = logger.child({
        requestId: crypto.randomUUID(),
        method: req.method,
        path: req.path,
    });
    next();
}

export default loggingMiddleware;