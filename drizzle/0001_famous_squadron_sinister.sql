ALTER TABLE "ride_connection" ADD COLUMN "stop_index" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "trip" ADD COLUMN "stops" jsonb DEFAULT '[]'::jsonb NOT NULL;