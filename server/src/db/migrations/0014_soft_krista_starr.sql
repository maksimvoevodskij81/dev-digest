ALTER TABLE "eval_runs" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
DROP TABLE "eval_runs" CASCADE;--> statement-breakpoint
ALTER TABLE "eval_cases" ADD COLUMN "agent_id" uuid;--> statement-breakpoint
ALTER TABLE "eval_cases" ADD COLUMN "skill_id" uuid;--> statement-breakpoint
ALTER TABLE "eval_cases" ADD COLUMN "status" text DEFAULT 'active' NOT NULL;--> statement-breakpoint
ALTER TABLE "eval_cases" ADD COLUMN "source" jsonb;--> statement-breakpoint
ALTER TABLE "eval_cases" ADD COLUMN "source_finding_id" uuid;--> statement-breakpoint
ALTER TABLE "eval_cases" ADD COLUMN "created_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "eval_cases" ADD COLUMN "updated_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "eval_cases" ADD CONSTRAINT "eval_cases_agent_id_agents_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."agents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "eval_cases" ADD CONSTRAINT "eval_cases_skill_id_skills_id_fk" FOREIGN KEY ("skill_id") REFERENCES "public"."skills"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "eval_cases_source_finding_unique" ON "eval_cases" USING btree ("workspace_id","owner_kind","owner_id","source_finding_id") WHERE "eval_cases"."source_finding_id" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "eval_cases" ADD CONSTRAINT "eval_cases_owner_name_unique" UNIQUE("workspace_id","owner_kind","owner_id","name");--> statement-breakpoint
ALTER TABLE "eval_cases" ADD CONSTRAINT "eval_cases_owner_check" CHECK ((owner_kind = 'agent' AND agent_id IS NOT NULL AND skill_id IS NULL AND owner_id = agent_id) OR (owner_kind = 'skill' AND skill_id IS NOT NULL AND agent_id IS NULL AND owner_id = skill_id));