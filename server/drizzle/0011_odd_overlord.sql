ALTER TABLE "player_states" DROP CONSTRAINT "player_states_best_stage_time_check";--> statement-breakpoint
ALTER TABLE "player_states" ADD COLUMN "best_stage_times" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "player_states" DROP COLUMN "best_stage_time_ms";