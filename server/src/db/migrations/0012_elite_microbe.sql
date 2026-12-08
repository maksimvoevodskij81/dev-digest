CREATE TABLE "project_doc_attachments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"owner_kind" text NOT NULL,
	"agent_id" uuid,
	"skill_id" uuid,
	"path" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "project_doc_attachments_owner_ck" CHECK (("project_doc_attachments"."owner_kind" = 'agent' AND "project_doc_attachments"."agent_id" IS NOT NULL AND "project_doc_attachments"."skill_id" IS NULL) OR ("project_doc_attachments"."owner_kind" = 'skill' AND "project_doc_attachments"."skill_id" IS NOT NULL AND "project_doc_attachments"."agent_id" IS NULL))
);
--> statement-breakpoint
ALTER TABLE "project_doc_attachments" ADD CONSTRAINT "project_doc_attachments_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_doc_attachments" ADD CONSTRAINT "project_doc_attachments_agent_id_agents_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."agents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_doc_attachments" ADD CONSTRAINT "project_doc_attachments_skill_id_skills_id_fk" FOREIGN KEY ("skill_id") REFERENCES "public"."skills"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "project_doc_attachments_agent_path_uq" ON "project_doc_attachments" USING btree ("agent_id","path");--> statement-breakpoint
CREATE UNIQUE INDEX "project_doc_attachments_skill_path_uq" ON "project_doc_attachments" USING btree ("skill_id","path");