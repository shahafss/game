ALTER TABLE "player_states" ADD COLUMN "tutorial_step" text DEFAULT 'notStarted' NOT NULL;--> statement-breakpoint
ALTER TABLE "player_states" ADD CONSTRAINT "player_states_tutorial_step_check" CHECK ("player_states"."tutorial_step" IN ('notStarted','tourDone','battleStarted','finished'));
--> statement-breakpoint
-- feature 044: accounts that already ended a run have finished the tutorial
UPDATE "player_states" SET "tutorial_step" = 'finished', "version" = "version" + 1 WHERE EXISTS (SELECT 1 FROM "runs" WHERE "runs"."account_id" = "player_states"."account_id" AND "runs"."status" <> 'active');
