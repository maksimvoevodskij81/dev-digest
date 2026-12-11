CREATE TABLE "eval_batch_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"batch_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"owner_kind" text NOT NULL,
	"owner_id" uuid NOT NULL,
	"owner_name" text NOT NULL,
	"host_agent_id" uuid,
	"host_agent_name" text,
	"outcome" text NOT NULL,
	"reason" text,
	"message" text,
	"run_id" uuid,
	"executions" integer NOT NULL,
	"estimated_cost_usd" double precision,
	"estimated_duration_ms" integer,
	CONSTRAINT "eval_batch_items_batch_position_unique" UNIQUE("batch_id","position")
);
--> statement-breakpoint
CREATE TABLE "eval_batches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"status" text NOT NULL,
	"max_executions" integer NOT NULL,
	"total_executions" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "eval_run_results" DROP CONSTRAINT "eval_run_results_run_case_trial_unique";--> statement-breakpoint
ALTER TABLE "eval_run_results" ADD COLUMN "arm" text;--> statement-breakpoint
ALTER TABLE "eval_runs" ADD COLUMN "arms" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "eval_runs" ADD COLUMN "batch_id" uuid;--> statement-breakpoint
ALTER TABLE "eval_runs" ADD COLUMN "host_agent_id" uuid;--> statement-breakpoint
ALTER TABLE "eval_runs" ADD COLUMN "host_agent_name" text;--> statement-breakpoint
ALTER TABLE "eval_runs" ADD COLUMN "estimated_cost_usd" double precision;--> statement-breakpoint
ALTER TABLE "eval_runs" ADD COLUMN "estimated_duration_ms" integer;--> statement-breakpoint
ALTER TABLE "eval_runs" ADD COLUMN "skill_disabled_at_start" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "eval_runs" ADD COLUMN "pairing" jsonb;--> statement-breakpoint
ALTER TABLE "eval_batch_items" ADD CONSTRAINT "eval_batch_items_batch_id_eval_batches_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."eval_batches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "eval_batch_items" ADD CONSTRAINT "eval_batch_items_run_id_eval_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."eval_runs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "eval_batches" ADD CONSTRAINT "eval_batches_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "eval_batches_one_active_per_ws" ON "eval_batches" USING btree ("workspace_id") WHERE "eval_batches"."status" = 'active';--> statement-breakpoint
CREATE INDEX "eval_batches_ws_created_idx" ON "eval_batches" USING btree ("workspace_id","created_at" DESC NULLS LAST);--> statement-breakpoint
ALTER TABLE "eval_runs" ADD CONSTRAINT "eval_runs_batch_id_eval_batches_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."eval_batches"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "eval_runs_ws_model_started_idx" ON "eval_runs" USING btree ("workspace_id","model","started_at" DESC NULLS LAST);--> statement-breakpoint
ALTER TABLE "eval_run_results" ADD CONSTRAINT "eval_run_results_run_case_trial_arm_unique" UNIQUE NULLS NOT DISTINCT("run_id","case_id","trial","arm");