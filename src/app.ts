import "./env.ts";
import { env } from "./env.ts";
import cors from "cors";
import express, {type NextFunction, type Request, type Response} from "express";
import loggingMiddleware from "./middlewares/loggingMiddleware.ts";
import {errorHandlerMiddleware} from "./errorMiddleware.ts";
import {logger} from "./lib/logging/logging.ts";
import apiRouter from "./routers/apiRouter.ts";

const PORT = env.PORT;
const frontendOrigin = env.FRONTEND_URL;

export const app = express();
app.use(loggingMiddleware);
app.disable("x-powered-by");

app.get("/health", (req: Request, res: Response) => {
    res.json({ status: "ok" });
});

app.use("/api", apiRouter);

app.use(errorHandlerMiddleware);
