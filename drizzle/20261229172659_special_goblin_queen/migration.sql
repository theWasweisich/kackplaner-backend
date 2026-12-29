ALTER TABLE "user" RENAME COLUMN "password_hash" TO "passwordHash";--> statement-breakpoint
ALTER TABLE "group" DROP CONSTRAINT "group_name_key";--> statement-breakpoint
CREATE INDEX "event_user_id_start_idx" ON "event" ("userId","start");--> statement-breakpoint
CREATE UNIQUE INDEX "group_name_lower_idx" ON "group" (lower("name"));--> statement-breakpoint
CREATE INDEX "user_group_group_id_idx" ON "user_group" ("groupId");