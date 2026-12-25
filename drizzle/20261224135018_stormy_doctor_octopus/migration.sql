ALTER TABLE "event" ALTER COLUMN "microlax" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "event" ALTER COLUMN "allDay" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "event" ALTER COLUMN "end" DROP EXPRESSION;--> statement-breakpoint
ALTER TABLE "event" ADD CONSTRAINT "event_end_after_start" CHECK ("end" IS NULL OR "end" >= "start");