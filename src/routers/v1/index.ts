import express from "express";
import {requireApiKey} from "../../middlewares/requireApiKey.ts";
import {authRouter} from "./authRouter.ts";
import {userRouter} from "./userRouter.ts";
import {eventRouter} from "./eventRouter.ts";
import {apiKeyRouter} from "./apiKeyRouter.ts";
import {apiRoleRouter} from "./apiRoleRouter.ts";
import {groupRouter} from "./groupRouter.ts";

export const v1Router = express.Router();

v1Router.get("/whoami", requireApiKey(), (req, res) => {
    res.json({ apiKey: req.apiKey });
})

v1Router.use("/auth", authRouter);
v1Router.use("/users", userRouter);
v1Router.use("/events", eventRouter);
v1Router.use("/groups", groupRouter);
v1Router.use("/apiKeys", apiKeyRouter);
v1Router.use("/apiRoles", apiRoleRouter);
