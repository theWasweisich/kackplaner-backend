CREATE TABLE "audit_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"action" text NOT NULL,
	"actorApiKeyId" uuid,
	"actorApiKeyName" text,
	"actorUserId" uuid,
	"targetType" text NOT NULL,
	"targetId" uuid[] NOT NULL,
	"metadata" jsonb DEFAULT '{}' NOT NULL,
	"requestId" text
);
--> statement-breakpoint
ALTER TABLE "user_group" ADD PRIMARY KEY ("groupId","userId");--> statement-breakpoint
CREATE INDEX "audit_log_target_idx" ON "audit_log" ("targetType","targetId","createdAt");--> statement-breakpoint
CREATE INDEX "audit_log_actor_key_idx" ON "audit_log" ("actorApiKeyId","createdAt");--> statement-breakpoint
CREATE INDEX "audit_log_created_at_idx" ON "audit_log" ("createdAt");