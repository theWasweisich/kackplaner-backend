import {boolean, check, integer, interval, pgTable, text, timestamp, uniqueIndex, uuid} from "drizzle-orm/pg-core";
import {defineRelations, type SQL, sql} from "drizzle-orm";
import type {ApiScope} from "../../lib/scopes.ts";

export const user = pgTable(
    "user",
    {
        id: uuid().defaultRandom().primaryKey(),
        username: text().notNull().unique(),
        displayName: text().notNull(),
        passwordHash: text("password_hash").notNull(),
        tokenVersion: integer().notNull().default(0),
        disabledAt: timestamp({ withTimezone: true }),
        createdAt: timestamp({ withTimezone: true }).defaultNow().notNull(),
        updatedAt: timestamp({ withTimezone: true }).defaultNow().notNull(),
    },
    (table) => [
        uniqueIndex("users_username_lower_idx").on(sql`lower(${table.username})`),
    ],
);

export const group = pgTable("group", {
    id: uuid().defaultRandom().primaryKey(),
    name: text().notNull().unique(),
    displayName: text(),
    scopes: text().$type<ApiScope>().array().notNull().default([]),
    createdAt: timestamp({ withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp({ withTimezone: true }).defaultNow().notNull(),
});

export const userGroup = pgTable("user_group", {
    userId: uuid()
        .notNull()
        .references(() => user.id, { onDelete: "cascade" }),
    groupId: uuid()
        .notNull()
        .references(() => group.id, { onDelete: "cascade" }),
});

export const event = pgTable(
    "event",
    {
        id: uuid().defaultRandom().primaryKey(),
        createdAt: timestamp({ withTimezone: true }).defaultNow().notNull(),
        updatedAt: timestamp({ withTimezone: true }).defaultNow().notNull(),
        title: text(),
        start: timestamp({ withTimezone: true }).defaultNow().notNull(),
        end: timestamp({ withTimezone: true }),
        microlax: boolean().default(false).notNull(),
        allDay: boolean().default(false).notNull(),
        userId: uuid()
            .references(() => user.id, { onDelete: "set null" }),
    },
    (table) => [
        check(
            "event_end_after_start",
            sql`${table.end} IS NULL OR ${table.end} >= ${table.start}`,
        ),
    ]
    );

export const relations = defineRelations({ events: event, users: user }, (r) => ({
    events: {
        owner: r.one.users({
            from: r.events.userId,
            to: r.users.id,
        })
    },

}));