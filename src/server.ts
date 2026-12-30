import "./env.ts"
import { app } from "./app.ts";
import { env } from "./env.ts";
import { logger } from "./lib/logging/logging.ts";
import {closeDb} from "./db/database.ts";

const server = app.listen(env.PORT, (error) => {
    if (error !== undefined) {
        logger.error(error);
    }
    logger.info(`Server listening on port ${env.PORT}`);
});

function shutdown(signal: string) {
    logger.info("Shutdown signal recieved", { signal });

    const forceTimer = setTimeout(() => {
        logger.error("Graceful shutdown timed out, forcing exit");
        process.exit(1);
    }, 10_000);
    forceTimer.unref();

    server.close(() => {
        closeDb()
            .then(() => {
                logger.info("Server and database connections closed");
                process.exit(0);
            })
            .catch((err: unknown) => {
                logger.error("Error closing database connections", { err });
                process.exit(1);
            })
    });
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
