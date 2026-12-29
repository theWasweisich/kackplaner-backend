ALTER TABLE "api_role" RENAME COLUMN "scopes" TO "permissions";--> statement-breakpoint
ALTER TABLE "group" RENAME COLUMN "scopes" TO "permissions";