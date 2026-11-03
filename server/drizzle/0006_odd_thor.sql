ALTER TABLE "ledger_entries" DROP CONSTRAINT "ledger_entries_reason_check";--> statement-breakpoint
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_reason_check" CHECK ("ledger_entries"."reason" IN ('account_created','run_loot','run_end','run_surrender','upgrade','dismantle','skill_node','enhance','reset_options','materials_reset','progress_reset','dev'));--> statement-breakpoint
-- Feature 014 (research R10): passive points are now per hero and derived from level and ranks, so
-- the shared balance is not converted. One ledger entry per account with a non-zero balance writes
-- it off, so the ledger still explains the dropped column.
INSERT INTO "ledger_entries" ("account_id", "gold_delta", "diamonds_delta", "passive_points_delta", "reason", "details", "created_at")
SELECT "account_id", 0, 0, -"passive_points", 'progress_reset', '{"feature":"014"}'::jsonb, now()
FROM "player_states"
WHERE "passive_points" <> 0;--> statement-breakpoint
-- The old hero XP and node ids don't fit the new XP curve and tree (sole player, data may be wiped).
UPDATE "player_states" SET "hero_progression" = '{}'::jsonb, "skill_tree" = '{}'::jsonb;--> statement-breakpoint
ALTER TABLE "player_states" DROP CONSTRAINT "player_states_passive_points_check";--> statement-breakpoint
ALTER TABLE "player_states" DROP COLUMN "passive_points";
