ALTER TABLE "ledger_entries" DROP CONSTRAINT "ledger_entries_item_change_check";--> statement-breakpoint
ALTER TABLE "ledger_entries" DROP CONSTRAINT "ledger_entries_reason_check";--> statement-breakpoint
ALTER TABLE "run_claims" DROP CONSTRAINT "run_claims_kind_check";--> statement-breakpoint
ALTER TABLE "items" ADD COLUMN "options" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "ledger_entries" ADD COLUMN "enhancement_stones_delta" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "ledger_entries" ADD COLUMN "purity_stones_delta" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "player_states" ADD COLUMN "enhancement_stones" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "player_states" ADD COLUMN "purity_stones" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_item_change_check" CHECK ("ledger_entries"."item_change" IS NULL OR "ledger_entries"."item_change" IN ('created','upgraded','downgraded','upgrade_failed','dismantled','removed','enhanced','options_reset'));--> statement-breakpoint
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_reason_check" CHECK ("ledger_entries"."reason" IN ('account_created','run_loot','run_end','run_surrender','upgrade','dismantle','skill_node','enhance','reset_options','dev'));--> statement-breakpoint
ALTER TABLE "player_states" ADD CONSTRAINT "player_states_enhancement_stones_check" CHECK ("player_states"."enhancement_stones" >= 0);--> statement-breakpoint
ALTER TABLE "player_states" ADD CONSTRAINT "player_states_purity_stones_check" CHECK ("player_states"."purity_stones" >= 0);--> statement-breakpoint
ALTER TABLE "run_claims" ADD CONSTRAINT "run_claims_kind_check" CHECK ("run_claims"."kind" IN ('gear','elite','chest','stone','purity'));