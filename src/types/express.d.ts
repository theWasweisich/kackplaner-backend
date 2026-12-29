import type { Logger } from "winston";

import type {AuthenticatedApiKey} from "../repositories/apiKeyRepository.ts";

declare global {
    namespace Express {
        interface Request {
            logger: Logger;
            apiKey?: AuthenticatedApiKey;
        }
    }
}