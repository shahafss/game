ALTER TABLE "player_states" ADD COLUMN "normal_won_stages" jsonb DEFAULT '[]'::jsonb NOT NULL;
--> statement-breakpoint
-- feature 042: every Normal-wins list starts empty, so Hard is locked everywhere
UPDATE "player_states" SET "selected_difficulty" = 'normal', "version" = "version" + 1 WHERE "selected_difficulty" = 'hard';
