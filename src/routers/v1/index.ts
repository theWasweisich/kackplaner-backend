import express from "express";
import {authRouter} from "./authRouter.ts";
import userRouter from "./userRouter.ts";
import {requireApiKey} from "../../middlewares/requireApiKey.ts";
import {eventRouter} from "./eventRouter.ts";

export const v1Router = express.Router();

v1Router.get("/whoami", requireApiKey(), (req, res) => {
    res.json({ apiKey: req.apiKey });
})

v1Router.use("/auth", authRouter);
v1Router.use("/users", userRouter);
v1Router.use("/events", eventRouter);