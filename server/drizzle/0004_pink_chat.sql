CREATE TABLE "player_materials" (
	"account_id" uuid NOT NULL,
	"material" text NOT NULL,
	"count" integer NOT NULL,
	CONSTRAINT "player_materials_pkey" PRIMARY KEY("account_id","material"),
	CONSTRAINT "player_materials_count_check" CHECK ("player_materials"."count" >= 0),
	CONSTRAINT "player_materials_material_check" CHECK ("player_materials"."material" IN ('scroll_low','scroll_medium','scroll_high','scroll_highest','enhancement_stone','purity_stone'))
);
--> statement-breakpoint
ALTER TABLE "player_materials" ADD CONSTRAINT "player_materials_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger_entries" DROP CONSTRAINT "ledger_entries_reason_check";--> statement-breakpoint
ALTER TABLE "ledger_entries" ADD COLUMN "material_deltas" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_reason_check" CHECK ("ledger_entries"."reason" IN ('account_created','run_loot','run_end','run_surrender','upgrade','dismantle','skill_node','enhance','reset_options','materials_reset','dev'));--> statement-breakpoint
-- Feature 012 (research R4, FR-013): the old balances are not converted. One ledger entry per
-- account with a non-zero balance writes them off, so the ledger still explains the dropped columns.
INSERT INTO "ledger_entries" ("account_id", "gold_delta", "diamonds_delta", "rare_scrolls_delta", "enhancement_stones_delta", "purity_stones_delta", "passive_points_delta", "reason", "details", "created_at")
SELECT "account_id", 0, 0, -"rare_scrolls", -"enhancement_stones", -"purity_stones", 0, 'materials_reset', '{"feature":"012"}'::jsonb, now()
FROM "player_states"
WHERE "rare_scrolls" <> 0 OR "enhancement_stones" <> 0 OR "purity_stones" <> 0;--> statement-breakpoint
ALTER TABLE "player_states" DROP CONSTRAINT "player_states_rare_scrolls_check";--> statement-breakpoint
ALTER TABLE "player_states" DROP CONSTRAINT "player_states_enhancement_stones_check";--> statement-breakpoint
ALTER TABLE "player_states" DROP CONSTRAINT "player_states_purity_stones_check";--> statement-breakpoint
ALTER TABLE "player_states" DROP COLUMN "rare_scrolls";--> statement-breakpoint
ALTER TABLE "player_states" DROP COLUMN "enhancement_stones";--> statement-breakpoint
ALTER TABLE "player_states" DROP COLUMN "purity_stones";--> statement-breakpoint
ALTER TABLE "run_claims" DROP CONSTRAINT "run_claims_kind_check";--> statement-breakpoint
ALTER TABLE "run_claims" ADD CONSTRAINT "run_claims_kind_check" CHECK ("run_claims"."kind" IN ('gear','elite','chest','stone','purity','scroll'));--> statement-breakpoint
ALTER TABLE "runs" ADD COLUMN "material_factor" double precision DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "runs" ADD CONSTRAINT "runs_material_factor_check" CHECK ("runs"."material_factor" >= 0.1 AND "runs"."material_factor" <= 1);
