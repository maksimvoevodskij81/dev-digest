ALTER TABLE "repos" ADD COLUMN "fork_parent_owner" text;--> statement-breakpoint
ALTER TABLE "repos" ADD COLUMN "fork_check" text DEFAULT 'pending' NOT NULL;--> statement-breakpoint
ALTER TABLE "agent_runs" ADD COLUMN "profile" text;--> statement-breakpoint
ALTER TABLE "agent_runs" ADD COLUMN "remapped_from_provider" text;--> statement-breakpoint
ALTER TABLE "agent_runs" ADD COLUMN "remapped_from_model" text;