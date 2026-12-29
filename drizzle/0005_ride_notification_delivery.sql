CREATE TABLE IF NOT EXISTS "ride_notification_delivery" (
  "connection_id" uuid PRIMARY KEY NOT NULL,
  "attempted_at" timestamp with time zone DEFAULT now() NOT NULL,
  "sent_at" timestamp with time zone,
  "status" text DEFAULT 'sending' NOT NULL,
  CONSTRAINT "ride_notification_status" CHECK ("status" in ('sending', 'sent', 'failed', 'skipped')),
  CONSTRAINT "ride_notification_delivery_connection_id_ride_connection_id_fk"
    FOREIGN KEY ("connection_id") REFERENCES "public"."ride_connection"("id") ON DELETE cascade
);
