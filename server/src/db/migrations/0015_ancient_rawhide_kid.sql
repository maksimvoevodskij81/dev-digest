CREATE TABLE "eval_datasets" (
	"workspace_id" uuid NOT NULL,
	"owner_kind" text NOT NULL,
	"owner_id" uuid NOT NULL,
	"agent_id" uuid,
	"skill_id" uuid,
	"version" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "eval_datasets_workspace_id_owner_kind_owner_id_pk" PRIMARY KEY("workspace_id","owner_kind","owner_id"),
	CONSTRAINT "eval_datasets_owner_check" CHECK ((owner_kind = 'agent' AND agent_id IS NOT NULL AND skill_id IS NULL AND owner_id = agent_id) OR (owner_kind = 'skill' AND skill_id IS NOT NULL AND agent_id IS NULL AND owner_id = skill_id))
);
--> statement-breakpoint
CREATE TABLE "eval_run_results" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"run_id" uuid NOT NULL,
	"case_id" uuid NOT NULL,
	"case_name" text NOT NULL,
	"trial" integer NOT NULL,
	"findings" jsonb,
	"expectations" jsonb,
	"dropped" jsonb,
	"recall" double precision,
	"precision" double precision,
	"grounding_pass_rate" double precision,
	"pass" boolean,
	"outcome" text NOT NULL,
	"cost_usd" double precision,
	"duration_ms" integer,
	"error" text,
	CONSTRAINT "eval_run_results_run_case_trial_unique" UNIQUE("run_id","case_id","trial")
);
--> statement-breakpoint
CREATE TABLE "eval_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"owner_kind" text NOT NULL,
	"owner_id" uuid NOT NULL,
	"agent_id" uuid,
	"skill_id" uuid,
	"status" text NOT NULL,
	"scope" text NOT NULL,
	"trials" integer DEFAULT 1 NOT NULL,
	"dataset_version" integer NOT NULL,
	"case_ids" jsonb,
	"model" text,
	"provider" text,
	"prompt_version_label" text,
	"frozen_cases" jsonb,
	"config" jsonb,
	"metrics" jsonb,
	"cost_usd" double precision,
	"duration_ms" integer,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	"error" text,
	CONSTRAINT "eval_runs_owner_check" CHECK ((owner_kind = 'agent' AND agent_id IS NOT NULL AND skill_id IS NULL AND owner_id = agent_id) OR (owner_kind = 'skill' AND skill_id IS NOT NULL AND agent_id IS NULL AND owner_id = skill_id))
);
--> statement-breakpoint
ALTER TABLE "eval_datasets" ADD CONSTRAINT "eval_datasets_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "eval_datasets" ADD CONSTRAINT "eval_datasets_agent_id_agents_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."agents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "eval_datasets" ADD CONSTRAINT "eval_datasets_skill_id_skills_id_fk" FOREIGN KEY ("skill_id") REFERENCES "public"."skills"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "eval_run_results" ADD CONSTRAINT "eval_run_results_run_id_eval_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."eval_runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "eval_runs" ADD CONSTRAINT "eval_runs_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "eval_runs" ADD CONSTRAINT "eval_runs_agent_id_agents_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."agents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "eval_runs" ADD CONSTRAINT "eval_runs_skill_id_skills_id_fk" FOREIGN KEY ("skill_id") REFERENCES "public"."skills"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "eval_runs_one_active_per_owner" ON "eval_runs" USING btree ("owner_kind","owner_id") WHERE "eval_runs"."status" IN ('queued','running');--> statement-breakpoint
CREATE INDEX "eval_runs_owner_started_idx" ON "eval_runs" USING btree ("workspace_id","owner_kind","owner_id","started_at" DESC NULLS LAST);