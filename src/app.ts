import "./env.ts";

import express, {type Request, type Response} from "express";
import loggingMiddleware from "./middlewares/loggingMiddleware.ts";
import {errorHandlerMiddleware} from "./errorMiddleware.ts";

import apiRouter from "./routers/apiRouter.ts";

export const app = express();
app.use(loggingMiddleware);
app.disable("x-powered-by");

app.get("/health", (req: Request, res: Response) => {
    res.json({ status: "ok" });
});

app.use("/api", apiRouter);

app.use(errorHandlerMiddleware);
