ALTER TABLE "user" ALTER COLUMN "displayName" SET NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "users_username_lower_idx" ON "user" (lower("username"));