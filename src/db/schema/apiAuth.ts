import {pgTable, primaryKey, text, timestamp, uuid} from "drizzle-orm/pg-core";
import type {Scope} from "../../lib/security/scopes.ts";

export const apiKey = pgTable("api_key", {
    id: uuid().defaultRandom().primaryKey(),
    name: text().notNull(),
    keyPrefix: text().notNull().unique(),
    keyHash: text().notNull(),
    expiresAt: timestamp({ withTimezone: true }),
    revokedAt: timestamp({ withTimezone: true }),
    createdAt: timestamp({ withTimezone: true }).defaultNow().notNull(),
});

export const apiRole = pgTable("api_role", {
    id: uuid().defaultRandom().primaryKey(),
    name: text().notNull().unique(),
    scopes: text().$type<Scope>().array().notNull().default([]),
    createdAt: timestamp({ withTimezone: true }).defaultNow().notNull(),
});

export const apiKeyRole = pgTable(
    "api_key_role",
    {
        apiKeyId: uuid()
            .notNull()
            .references(() => apiKey.id, { onDelete: "cascade" }),
        roleId: uuid()
            .notNull()
            .references(() => apiRole.id, { onDelete: "cascade" }),
    },
    (table) => [primaryKey({ columns: [table.apiKeyId, table.roleId] })],
);