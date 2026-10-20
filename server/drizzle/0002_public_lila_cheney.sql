ALTER TABLE "items" DROP CONSTRAINT "items_level_check";--> statement-breakpoint
ALTER TABLE "ledger_entries" ADD COLUMN "rare_scrolls_delta" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "player_states" ADD COLUMN "rare_scrolls" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "items" ADD CONSTRAINT "items_level_check" CHECK ("items"."level" BETWEEN 0 AND 15);--> statement-breakpoint
ALTER TABLE "player_states" ADD CONSTRAINT "player_states_rare_scrolls_check" CHECK ("player_states"."rare_scrolls" >= 0);