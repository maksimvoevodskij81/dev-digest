-- Custom SQL migration file, put your code below! --
-- Keep the template-era eval_runs rows: copy the table and its data before 0014 drops it.
CREATE TABLE "eval_runs_legacy" (LIKE "eval_runs" INCLUDING ALL);--> statement-breakpoint
INSERT INTO "eval_runs_legacy" SELECT * FROM "eval_runs";
