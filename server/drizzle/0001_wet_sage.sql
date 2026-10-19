CREATE TABLE "action_requests" (
	"account_id" uuid NOT NULL,
	"request_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"result" jsonb NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "action_requests_pkey" PRIMARY KEY("account_id","request_id"),
	CONSTRAINT "action_requests_kind_check" CHECK ("action_requests"."kind" IN ('action','run_start','run_end','run_abandon'))
);
--> statement-breakpoint
CREATE TABLE "items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"account_id" uuid NOT NULL,
	"base_id" text NOT NULL,
	"slot" text NOT NULL,
	"rarity" text NOT NULL,
	"level" integer NOT NULL,
	"invested_diamonds" integer NOT NULL,
	"base_stats" jsonb NOT NULL,
	"weapon_type" text,
	"equipped_hero_id" text,
	"created_at" timestamp with time zone NOT NULL,
	"source" text NOT NULL,
	CONSTRAINT "items_level_check" CHECK ("items"."level" BETWEEN 0 AND 10),
	CONSTRAINT "items_invested_diamonds_check" CHECK ("items"."invested_diamonds" >= 0),
	CONSTRAINT "items_source_check" CHECK ("items"."source" IN ('gear_drop','chest','dev'))
);
--> statement-breakpoint
CREATE TABLE "ledger_entries" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"account_id" uuid NOT NULL,
	"gold_delta" integer NOT NULL,
	"diamonds_delta" integer NOT NULL,
	"passive_points_delta" integer NOT NULL,
	"item_id" uuid,
	"item_change" text,
	"reason" text NOT NULL,
	"run_id" uuid,
	"request_id" uuid,
	"details" jsonb,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "ledger_entries_item_change_check" CHECK ("ledger_entries"."item_change" IS NULL OR "ledger_entries"."item_change" IN ('created','upgraded','downgraded','upgrade_failed','dismantled','removed')),
	CONSTRAINT "ledger_entries_reason_check" CHECK ("ledger_entries"."reason" IN ('account_created','run_loot','run_end','run_surrender','upgrade','dismantle','skill_node','dev'))
);
--> statement-breakpoint
CREATE TABLE "player_states" (
	"account_id" uuid PRIMARY KEY NOT NULL,
	"gold" integer NOT NULL,
	"diamonds" integer NOT NULL,
	"passive_points" integer NOT NULL,
	"highest_wave" integer NOT NULL,
	"selected_hero_id" text NOT NULL,
	"selected_stage_id" text NOT NULL,
	"selected_difficulty" text NOT NULL,
	"unlocked_stages" jsonb NOT NULL,
	"hero_progression" jsonb NOT NULL,
	"skill_tree" jsonb NOT NULL,
	"progressed_at" timestamp with time zone,
	"version" bigint DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "player_states_gold_check" CHECK ("player_states"."gold" >= 0),
	CONSTRAINT "player_states_diamonds_check" CHECK ("player_states"."diamonds" >= 0),
	CONSTRAINT "player_states_passive_points_check" CHECK ("player_states"."passive_points" >= 0),
	CONSTRAINT "player_states_highest_wave_check" CHECK ("player_states"."highest_wave" >= 0),
	CONSTRAINT "player_states_selected_difficulty_check" CHECK ("player_states"."selected_difficulty" IN ('normal','hard'))
);
--> statement-breakpoint
CREATE TABLE "review_flags" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"account_id" uuid NOT NULL,
	"run_id" uuid,
	"reason" text NOT NULL,
	"details" jsonb NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "review_flags_reason_check" CHECK ("review_flags"."reason" IN ('claim_over_limit','claim_rule','end_over_limit','end_rule','duration'))
);
--> statement-breakpoint
CREATE TABLE "run_claims" (
	"run_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"claim_key" integer NOT NULL,
	"wave" integer NOT NULL,
	"account_id" uuid NOT NULL,
	"granted" jsonb NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "run_claims_pkey" PRIMARY KEY("run_id","kind","claim_key"),
	CONSTRAINT "run_claims_kind_check" CHECK ("run_claims"."kind" IN ('gear','elite','chest'))
);
--> statement-breakpoint
CREATE TABLE "runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"account_id" uuid NOT NULL,
	"status" text NOT NULL,
	"end_reason" text,
	"hero_id" text NOT NULL,
	"loadout" jsonb NOT NULL,
	"stage_id" text NOT NULL,
	"difficulty" text NOT NULL,
	"seed" text NOT NULL,
	"device_key" uuid NOT NULL,
	"dev" boolean NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"last_activity_at" timestamp with time zone NOT NULL,
	"ended_at" timestamp with time zone,
	"result" jsonb,
	CONSTRAINT "runs_status_check" CHECK ("runs"."status" IN ('active','ended','abandoned')),
	CONSTRAINT "runs_end_reason_check" CHECK ("runs"."end_reason" IS NULL OR "runs"."end_reason" IN ('victory','death','surrender','abandoned','expired')),
	CONSTRAINT "runs_difficulty_check" CHECK ("runs"."difficulty" IN ('normal','hard'))
);
--> statement-breakpoint
ALTER TABLE "action_requests" ADD CONSTRAINT "action_requests_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "items" ADD CONSTRAINT "items_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "player_states" ADD CONSTRAINT "player_states_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_flags" ADD CONSTRAINT "review_flags_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "run_claims" ADD CONSTRAINT "run_claims_run_id_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "run_claims" ADD CONSTRAINT "run_claims_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "runs" ADD CONSTRAINT "runs_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "items_account_id_idx" ON "items" USING btree ("account_id");--> statement-breakpoint
CREATE UNIQUE INDEX "items_equipped_slot_unique" ON "items" USING btree ("account_id","equipped_hero_id","slot") WHERE "items"."equipped_hero_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "runs_one_active_per_account" ON "runs" USING btree ("account_id") WHERE "runs"."status" = 'active';--> statement-breakpoint
CREATE INDEX "runs_status_last_activity_idx" ON "runs" USING btree ("status","last_activity_at");