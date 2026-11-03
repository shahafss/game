ALTER TABLE "action_requests" DROP CONSTRAINT "action_requests_kind_check";--> statement-breakpoint
ALTER TABLE "items" DROP CONSTRAINT "items_source_check";--> statement-breakpoint
ALTER TABLE "ledger_entries" DROP CONSTRAINT "ledger_entries_reason_check";--> statement-breakpoint
ALTER TABLE "ledger_entries" ADD COLUMN "admin_account_id" uuid;--> statement-breakpoint
CREATE INDEX "ledger_entries_account_reason_idx" ON "ledger_entries" USING btree ("account_id","reason","id");--> statement-breakpoint
ALTER TABLE "action_requests" ADD CONSTRAINT "action_requests_kind_check" CHECK ("action_requests"."kind" IN ('action','run_start','run_end','run_abandon','admin'));--> statement-breakpoint
ALTER TABLE "items" ADD CONSTRAINT "items_source_check" CHECK ("items"."source" IN ('gear_drop','chest','dev','starter','admin'));--> statement-breakpoint
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_admin_check" CHECK ("ledger_entries"."reason" <> 'admin' OR ("ledger_entries"."admin_account_id" IS NOT NULL AND "ledger_entries"."request_id" IS NOT NULL));--> statement-breakpoint
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_reason_check" CHECK ("ledger_entries"."reason" IN ('account_created','run_loot','run_end','run_surrender','upgrade','dismantle','skill_node','enhance','reset_options','materials_reset','progress_reset','dev','admin'));