CREATE TABLE "routing_rate_limit" (
	"provider" text PRIMARY KEY NOT NULL,
	"next_request_at" timestamp with time zone DEFAULT now() NOT NULL
);

--> statement-breakpoint
INSERT INTO "routing_rate_limit" ("provider") VALUES ('public-osrm');
