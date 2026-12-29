import { pgTable, index, jsonb, text, timestamp, uuid } from "drizzle-orm/pg-core";

export const auditLog = pgTable(
    "audit_log",
    {
        id: uuid().defaultRandom().primaryKey(),
        createdAt: timestamp({ withTimezone: true }).defaultNow().notNull(),
        action: text().notNull(),
        actorApiKeyId: uuid(),
        actorApiKeyName: text(),
        actorUserId: uuid(),
        targetType: text().notNull(),
        targetId: uuid().notNull(),
        metadata: jsonb().$type<Record<string, unknown>>().notNull().default({}),
        requestId: text()
    },
    (table) => [
        index("audit_log_target_idx").on(table.targetType, table.targetId, table.createdAt),
        index("audit_log_actor_key_idx").on(table.actorApiKeyId, table.createdAt),
        index("audit_log_created_at_idx").on(table.createdAt),
    ],
);