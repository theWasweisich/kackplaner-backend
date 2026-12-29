import type { Logger } from "winston";

import type {AuthenticatedApiKey} from "../repositories/apiKeyRepository.ts";
import type {AuditContext} from "../repositories/auditLogRepository.ts";

declare global {
    namespace Express {
        interface Request {
            logger: Logger;
            apiKey?: AuthenticatedApiKey;
            requestId?: string;
            auditContext?: AuditContext;
        }
    }
}