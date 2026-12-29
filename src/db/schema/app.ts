import {
    boolean,
    check,
    index,
    integer,
    interval,
    pgTable, primaryKey,
    text,
    timestamp,
    uniqueIndex,
    uuid
} from "drizzle-orm/pg-core";
import {defineRelations, type SQL, sql} from "drizzle-orm";
import type {Scope} from "../../lib/security/scopes.ts";
import type {UserPermission} from "../../lib/security/userPermissions.ts";

export const user = pgTable(
    "user",
    {
        id: uuid().defaultRandom().primaryKey(),
        username: text().notNull().unique(),
        displayName: text().notNull(),
        passwordHash: text().notNull(),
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
    name: text().notNull(),
    displayName: text(),
    permissions: text().$type<UserPermission>().array().notNull().default([]),
    createdAt: timestamp({ withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp({ withTimezone: true }).defaultNow().notNull(),
}, (table) => [
    uniqueIndex("group_name_lower_idx").on(sql`lower(${table.name})`)
]);

export const userGroup = pgTable("user_group", {
    userId: uuid()
        .notNull()
        .references(() => user.id, { onDelete: "cascade" }),
    groupId: uuid()
        .notNull()
        .references(() => group.id, { onDelete: "cascade" }),
}, (table) => [
    primaryKey({ columns: [table.groupId, table.userId] }),
    index("user_group_group_id_idx").on(table.groupId),
]);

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
            sql`${table.end} IS NULL OR ${table.end} > ${table.start}`,
        ),
        index("event_user_id_start_idx").on(table.userId, table.start),
    ]
    );

export const relations = defineRelations({ events: event, users: user, groups: group }, (r) => ({
    events: {
        owner: r.one.users({
            from: r.events.userId,
            to: r.users.id,
        })
    },
}));