CREATE TABLE "iso_files" (
	"id" text PRIMARY KEY,
	"content" bytea NOT NULL
);
--> statement-breakpoint
CREATE TABLE "iso_members" (
	"email" text PRIMARY KEY,
	"name" text NOT NULL UNIQUE,
	"role" text NOT NULL,
	"disabled" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "iso_workspace" (
	"id" integer PRIMARY KEY,
	"version" integer DEFAULT 0 NOT NULL,
	"records" jsonb,
	"settings" jsonb
);
