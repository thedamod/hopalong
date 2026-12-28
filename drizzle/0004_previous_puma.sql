CREATE TABLE "ride_message" (
	"id" uuid PRIMARY KEY NOT NULL,
	"sequence" serial NOT NULL,
	"connection_id" uuid NOT NULL,
	"sender_id" text NOT NULL,
	"body" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ride_message_sequence_unique" UNIQUE("sequence"),
	CONSTRAINT "ride_message_body" CHECK (char_length("ride_message"."body") <= 2000 and "ride_message"."body" ~ '[^[:space:]]')
);
--> statement-breakpoint
ALTER TABLE "ride_message" ADD CONSTRAINT "ride_message_connection_id_ride_connection_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."ride_connection"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ride_message" ADD CONSTRAINT "ride_message_sender_id_user_id_fk" FOREIGN KEY ("sender_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ride_message_thread_idx" ON "ride_message" USING btree ("connection_id","sequence");