import "./env.ts";
import { env } from "./env.ts";
import cors from "cors";
import express, {type NextFunction, type Request, type Response} from "express";
import loggingMiddleware from "./middlewares/loggingMiddleware.ts";
import {errorHandlerMiddleware} from "./errorMiddleware.ts";
import {logger} from "./logging.ts";
import apiRouter from "./routers/apiRouter.ts";

const PORT = env.PORT;
const frontendOrigin = env.FRONTEND_URL;

const app = express();
app.use(loggingMiddleware);
app.disable("x-powered-by");

app.get("/health", (req: Request, res: Response) => {
    res.json({ status: "ok" });
});

app.use("/api", apiRouter);

app.use(errorHandlerMiddleware);

const server = app.listen(PORT, (err) => {
    if (err !== undefined) {
        logger.error(err);
    }
    logger.info("Server running", {
        port: PORT
    });
})

process.on("SIGTERM", () => {
    logger.debug("Sigterm received: closing server");
    server.close(() => {
        logger.debug("Server closed");
    });
})