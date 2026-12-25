import type { Logger } from "winston";
import type {AuthenticatedApiKey} from "../middlewares/requireApiKey.ts";

declare global {
    namespace Express {
        interface Request {
            logger: Logger;
            apiKey?: AuthenticatedApiKey;
        }
    }
}