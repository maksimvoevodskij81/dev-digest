CREATE TABLE "pr_external_imports" (
	"pr_id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"last_attempt_at" timestamp with time zone NOT NULL,
	"last_success_at" timestamp with time zone,
	"last_error" text,
	"last_result" jsonb
);
--> statement-breakpoint
ALTER TABLE "findings" ADD COLUMN "source" text DEFAULT 'devdigest' NOT NULL;--> statement-breakpoint
ALTER TABLE "findings" ADD COLUMN "external_id" bigint;--> statement-breakpoint
ALTER TABLE "findings" ADD COLUMN "html_url" text;--> statement-breakpoint
ALTER TABLE "findings" ADD COLUMN "author" text;--> statement-breakpoint
ALTER TABLE "findings" ADD COLUMN "edited" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "findings" ADD COLUMN "outdated" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "findings" ADD COLUMN "deleted_on_github" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "findings" ADD COLUMN "body_cut" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "reviews" ADD COLUMN "source" text DEFAULT 'devdigest' NOT NULL;--> statement-breakpoint
ALTER TABLE "skill_versions" ADD COLUMN "change_note" text;--> statement-breakpoint
ALTER TABLE "skill_versions" ADD COLUMN "source_finding_id" uuid;--> statement-breakpoint
ALTER TABLE "pr_external_imports" ADD CONSTRAINT "pr_external_imports_pr_id_pull_requests_id_fk" FOREIGN KEY ("pr_id") REFERENCES "public"."pull_requests"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pr_external_imports" ADD CONSTRAINT "pr_external_imports_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "findings_review_external_uq" ON "findings" USING btree ("review_id","external_id") WHERE "findings"."external_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "reviews_pr_source_ext_uq" ON "reviews" USING btree ("pr_id","source") WHERE "reviews"."source" <> 'devdigest';