ALTER TABLE "trip" ADD COLUMN "seat_capacity" integer DEFAULT 1;--> statement-breakpoint
ALTER TABLE "trip" ADD CONSTRAINT "trip_seat_capacity" CHECK ("trip"."seat_capacity" between 1 and 12);