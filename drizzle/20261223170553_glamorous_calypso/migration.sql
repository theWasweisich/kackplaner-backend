CREATE TABLE "api_key" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"name" text NOT NULL,
	"keyPrefix" text NOT NULL UNIQUE,
	"keyHash" text NOT NULL,
	"expiresAt" timestamp with time zone,
	"revokedAt" timestamp with time zone,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "api_key_role" (
	"apiKeyId" uuid,
	"roleId" uuid,
	CONSTRAINT "api_key_role_pkey" PRIMARY KEY("apiKeyId","roleId")
);
--> statement-breakpoint
CREATE TABLE "api_role" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"name" text NOT NULL UNIQUE,
	"scopes" text[] DEFAULT '{}'::text[] NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"createdAt" timestamp with time zone,
	"title" text,
	"start" timestamp with time zone DEFAULT now(),
	"microlax" boolean DEFAULT false,
	"allDay" boolean DEFAULT false,
	"userId" uuid
);
--> statement-breakpoint
CREATE TABLE "group" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"name" text NOT NULL UNIQUE,
	"displayName" text,
	"scopes" text[] DEFAULT '{}'::text[] NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"displayName" text,
	"username" text NOT NULL UNIQUE,
	"password_hash" text NOT NULL,
	"tokenVersion" integer DEFAULT 0 NOT NULL,
	"disabledAt" timestamp with time zone,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_group" (
	"userId" uuid NOT NULL,
	"groupId" uuid NOT NULL
);
--> statement-breakpoint
ALTER TABLE "api_key_role" ADD CONSTRAINT "api_key_role_apiKeyId_api_key_id_fkey" FOREIGN KEY ("apiKeyId") REFERENCES "api_key"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "api_key_role" ADD CONSTRAINT "api_key_role_roleId_api_role_id_fkey" FOREIGN KEY ("roleId") REFERENCES "api_role"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_userId_user_id_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "user_group" ADD CONSTRAINT "user_group_userId_user_id_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "user_group" ADD CONSTRAINT "user_group_groupId_group_id_fkey" FOREIGN KEY ("groupId") REFERENCES "group"("id") ON DELETE CASCADE;