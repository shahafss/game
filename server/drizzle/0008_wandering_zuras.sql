-- Feature 015 (timed stages): waves are gone. Hand-edited after generation (data wipe, user
-- decision 2026-10-23): every run is deleted (run_claims cascade), and the old highest wave is
-- reset because it is not a stage time.
DELETE FROM "runs";--> statement-breakpoint
ALTER TABLE "player_states" RENAME COLUMN "highest_wave" TO "best_stage_time_ms";--> statement-breakpoint
UPDATE "player_states" SET "best_stage_time_ms" = 0;--> statement-breakpoint
ALTER TABLE "player_states" DROP CONSTRAINT "player_states_highest_wave_check";--> statement-breakpoint
ALTER TABLE "run_claims" DROP CONSTRAINT "run_claims_kind_check";--> statement-breakpoint
ALTER TABLE "run_claims" ADD COLUMN "stage_time_ms" integer NOT NULL;--> statement-breakpoint
ALTER TABLE "run_claims" DROP COLUMN "wave";--> statement-breakpoint
ALTER TABLE "player_states" ADD CONSTRAINT "player_states_best_stage_time_check" CHECK ("player_states"."best_stage_time_ms" >= 0);--> statement-breakpoint
ALTER TABLE "run_claims" ADD CONSTRAINT "run_claims_stage_time_check" CHECK ("run_claims"."stage_time_ms" >= 0);--> statement-breakpoint
ALTER TABLE "run_claims" ADD CONSTRAINT "run_claims_kind_check" CHECK ("run_claims"."kind" IN ('gear','chest','miniChest','stone','purity','scroll'));