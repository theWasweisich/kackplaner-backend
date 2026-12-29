import "./env.ts"
import { app } from "./app.ts";
import { env } from "./env.ts";
import { logger } from "./lib/logging/logging.ts";

const server = app.listen(env.PORT, (error) => {
    if (error !== undefined) {
        logger.error(error);
    }
    logger.info(`Server listening on port ${env.PORT}`);
});

process.on("SIGTERM", () => {
    logger.debug("received SIGTERM: closing server");
    server.close(() => {
        logger.debug("Server closed");
    })
})