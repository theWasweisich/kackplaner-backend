import { type Request, type Response, type NextFunction } from "express";
import {logger} from "./lib/logging/logging.ts";

function errorHandlerMiddleware(err: unknown, req: Request, res: Response, next: NextFunction) {
    const errorDetails =
        err instanceof Error
            ? { name: err.name, message: err.message, stack: err.stack, cause: err.cause }
            : { raw: err };

    if (res.headersSent) {
        logger.error("Error occurred after send", errorDetails);
        return next(err);
    }

    logger.error("Unhandled Error", err);
    return res.status(500).json({ error: "Internal Server Error" });
}

export {
    errorHandlerMiddleware
}