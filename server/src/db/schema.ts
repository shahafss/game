import { sql } from "drizzle-orm"
import {
  bigint,
  bigserial,
  boolean,
  check,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core"
import type { AccountKind, RunClaim, RunEndReason, RunResultDto } from "@/types/api"
import type { StatBlock } from "@/types/character"
import type { HeroLoadout } from "@/types/events"
import type { RunEffects } from "@/types/character"
import type { StageId } from "@/types/ids"
import type { MaterialCounts } from "@/types/material"
import { MATERIAL_IDS } from "@/data/materials.config"
import { TUTORIAL_STEPS, TUTORIAL_TOURS } from "@/data/tutorial.rules"
import type { EquipSlot, ItemOption, ItemSource, Rarity, WeaponType } from "@/types/item"
import { MAX_ITEM_LEVEL } from "@/types/item"
import type { BestStageTimes, Difficulty } from "@/types/stages"
import type { TutorialStep, TutorialTour } from "@/types/tutorial"

// Timestamps have no database default: services write every value from CLOCK (data-model.md).

/**
 * A run's loadout as stored. Rows written before feature 011 have no `effects`, so the compiler
 * makes every reader go through `loadoutEffects` (src/runs/loadout-effects.ts).
 */
export type StoredLoadout = Omit<HeroLoadout, "effects"> & { effects?: RunEffects }

export const accounts = pgTable(
  "accounts",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    kind: text("kind").$type<AccountKind>().notNull(),
    email: text("email").unique("accounts_email_unique"),
    passwordHash: text("password_hash"),
    emailVerifiedAt: timestamp("email_verified_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    upgradedAt: timestamp("upgraded_at", { withTimezone: true }),
  },
  (table) => [
    check("accounts_kind_check", sql`${table.kind} IN ('guest','email')`),
    check("accounts_guest_email_check", sql`(${table.kind} = 'guest') = (${table.email} IS NULL)`),
    check(
      "accounts_guest_password_check",
      sql`(${table.kind} = 'guest') = (${table.passwordHash} IS NULL)`
    ),
  ]
)

export interface RetiredRefreshToken {
  hash: string
  retiredAt: string
}

export const sessions = pgTable(
  "sessions",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    accountId: uuid("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    refreshTokenHash: text("refresh_token_hash")
      .notNull()
      .unique("sessions_refresh_token_hash_unique"),
    previousRefreshTokenHash: text("previous_refresh_token_hash"),
    retiredRefreshTokens: jsonb("retired_refresh_tokens")
      .$type<RetiredRefreshToken[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    rotatedAt: timestamp("rotated_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }).notNull(),
    absoluteExpiresAt: timestamp("absolute_expires_at", { withTimezone: true }),
  },
  (table) => [
    index("sessions_account_id_idx").on(table.accountId),
    index("sessions_previous_refresh_token_hash_idx").on(table.previousRefreshTokenHash),
  ]
)

export const emailTokens = pgTable(
  "email_tokens",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    accountId: uuid("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    purpose: text("purpose").notNull(),
    tokenHash: text("token_hash").notNull().unique("email_tokens_token_hash_unique"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    index("email_tokens_account_id_idx").on(table.accountId),
    check("email_tokens_purpose_check", sql`${table.purpose} IN ('verify_email','reset_password')`),
  ]
)

// ─── Player state (feature 007, data-model.md) ───────────────────────────────
// Every table references accounts(id) ON DELETE CASCADE (research R15), except the ids that must
// outlive their rows: ledger_entries.run_id, ledger_entries.item_id and review_flags.run_id have
// no foreign key, so dismantling an item or deleting a run never touches the change record.

// The one list of item sources lives in src/types/item.ts (the admin view shares it).
export type { ItemSource }
export type RunStatus = "active" | "ended" | "abandoned"
export type LedgerItemChange =
  | "created"
  | "upgraded"
  | "downgraded"
  | "upgrade_failed"
  | "dismantled"
  | "removed"
  | "enhanced"
  | "options_reset"
export type LedgerReason =
  | "account_created"
  | "run_loot"
  | "run_end"
  | "run_surrender"
  | "upgrade"
  | "dismantle"
  | "skill_node"
  | "enhance"
  | "reset_options"
  | "materials_reset"
  | "progress_reset"
  | "dev"
  | "admin"
export type ActionRequestKind = "action" | "run_start" | "run_end" | "run_abandon" | "admin"
export type ReviewFlagReason =
  "claim_over_limit" | "claim_rule" | "end_over_limit" | "end_rule" | "duration"

export interface HeroProgressionRow {
  xp: number
  /** Highest stage this hero has cleared, 0 to 50; absent = 0 (feature 014). */
  highestClearedStage?: number
}

export const playerStates = pgTable(
  "player_states",
  {
    accountId: uuid("account_id")
      .primaryKey()
      .references(() => accounts.id, { onDelete: "cascade" }),
    gold: integer("gold").notNull(),
    diamonds: integer("diamonds").notNull(),
    /** Best time per stage and difficulty in ms, `{}` = none (feature 035). */
    bestStageTimes: jsonb("best_stage_times")
      .$type<BestStageTimes>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    selectedHeroId: text("selected_hero_id").notNull(),
    selectedStageId: text("selected_stage_id").$type<StageId>().notNull(),
    selectedDifficulty: text("selected_difficulty").$type<Difficulty>().notNull(),
    unlockedStages: jsonb("unlocked_stages").$type<StageId[]>().notNull(),
    /** Stages won on Normal, only ever added to; Hard opens on a stage after one (feature 042). */
    normalWonStages: jsonb("normal_won_stages")
      .$type<StageId[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    heroProgression: jsonb("hero_progression")
      .$type<Record<string, HeroProgressionRow>>()
      .notNull(),
    skillTree: jsonb("skill_tree").$type<Record<string, Record<string, number>>>().notNull(),
    /**
     * How far the new-player tutorial got (feature 044). Changed only by the `tutorial` action and
     * by a run start at `tourDone`.
     */
    tutorialStep: text("tutorial_step").$type<TutorialStep>().notNull().default("notStarted"),
    /**
     * The side tours this account has finished or skipped, in `TUTORIAL_TOURS` order without
     * duplicates (feature 044 Revision 1). Changed only by the `tutorial` action.
     */
    tutorialToursDone: jsonb("tutorial_tours_done").$type<TutorialTour[]>().notNull().default([]),
    /** Set by LedgerService on the first ledger entry other than account_created; never cleared. */
    progressedAt: timestamp("progressed_at", { withTimezone: true }),
    /**
     * Increased by 1 in every transaction that changes anything in `PlayerStateDto`. The row is
     * locked first, so versions follow the server's real order and a client can order answers.
     */
    version: bigint("version", { mode: "number" }).notNull().default(0),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    check("player_states_gold_check", sql`${table.gold} >= 0`),
    check("player_states_diamonds_check", sql`${table.diamonds} >= 0`),
    check(
      "player_states_selected_difficulty_check",
      sql`${table.selectedDifficulty} IN ('normal','hard')`
    ),
    check(
      "player_states_tutorial_step_check",
      sql`${table.tutorialStep} IN (${sql.raw(TUTORIAL_STEPS.map((step) => `'${step}'`).join(","))})`
    ),
    check(
      "player_states_tutorial_tours_done_check",
      sql`jsonb_typeof(${table.tutorialToursDone}) = 'array' AND ${table.tutorialToursDone} <@ ${sql.raw(`'${JSON.stringify(TUTORIAL_TOURS)}'::jsonb`)}`
    ),
  ]
)

/**
 * Scrolls and stones an account owns (feature 012, research R3): one row per material, created on
 * the first gain. Materials belong to the account, never to a hero (FR-015).
 */
export const playerMaterials = pgTable(
  "player_materials",
  {
    accountId: uuid("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    material: text("material").notNull(),
    count: integer("count").notNull(),
  },
  (table) => [
    primaryKey({ name: "player_materials_pkey", columns: [table.accountId, table.material] }),
    check("player_materials_count_check", sql`${table.count} >= 0`),
    check(
      "player_materials_material_check",
      sql`${table.material} IN (${sql.raw(MATERIAL_IDS.map((id) => `'${id}'`).join(","))})`
    ),
  ]
)

export const items = pgTable(
  "items",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    accountId: uuid("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    baseId: text("base_id").notNull(),
    slot: text("slot").$type<EquipSlot>().notNull(),
    rarity: text("rarity").$type<Rarity>().notNull(),
    level: integer("level").notNull(),
    investedDiamonds: integer("invested_diamonds").notNull(),
    baseStats: jsonb("base_stats").$type<StatBlock>().notNull(),
    weaponType: text("weapon_type").$type<WeaponType>(),
    /** Options rolled by an enhancement stone (feature 011); empty = not enhanced. */
    options: jsonb("options")
      .$type<ItemOption[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    /** Options rolled when a boss chest dropped the item (feature 014); never changed. */
    dropOptions: jsonb("drop_options")
      .$type<ItemOption[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    equippedHeroId: text("equipped_hero_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    source: text("source").$type<ItemSource>().notNull(),
  },
  (table) => [
    index("items_account_id_idx").on(table.accountId),
    // A hero wears at most one item per slot, and an item is worn by at most one hero.
    uniqueIndex("items_equipped_slot_unique")
      .on(table.accountId, table.equippedHeroId, table.slot)
      .where(sql`${table.equippedHeroId} IS NOT NULL`),
    check(
      "items_level_check",
      sql`${table.level} BETWEEN 0 AND ${sql.raw(String(MAX_ITEM_LEVEL))}`
    ),
    check("items_invested_diamonds_check", sql`${table.investedDiamonds} >= 0`),
    check("items_source_check", sql`${table.source} IN ('gear_drop','chest','dev','starter','admin')`),
  ]
)

export const runs = pgTable(
  "runs",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    accountId: uuid("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    status: text("status").$type<RunStatus>().notNull(),
    endReason: text("end_reason").$type<RunEndReason>(),
    heroId: text("hero_id").notNull(),
    /** Snapshot of the equipped items at the start; never changes. */
    loadout: jsonb("loadout").$type<StoredLoadout>().notNull(),
    stageId: text("stage_id").$type<StageId>().notNull(),
    difficulty: text("difficulty").$type<Difficulty>().notNull(),
    /** 32 lowercase hex characters (128 bits), made by the server. */
    seed: text("seed").notNull(),
    deviceKey: uuid("device_key").notNull(),
    /** True only for dev runs, which skip the plausibility limits (research R13). */
    dev: boolean("dev").notNull(),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
    lastActivityAt: timestamp("last_activity_at", { withTimezone: true }).notNull(),
    endedAt: timestamp("ended_at", { withTimezone: true }),
    result: jsonb("result").$type<RunResultDto>(),
    /** Scales every material drop chance of the run (feature 012, research R17); set at start. */
    materialFactor: doublePrecision("material_factor").notNull().default(1),
    /** Share of the run's hero XP the hero keeps (feature 014, research R6); set at start. */
    xpFactor: doublePrecision("xp_factor").notNull().default(1),
  },
  (table) => [
    // One active run per account (FR-014).
    uniqueIndex("runs_one_active_per_account")
      .on(table.accountId)
      .where(sql`${table.status} = 'active'`),
    // For the expiry sweep.
    index("runs_status_last_activity_idx").on(table.status, table.lastActivityAt),
    check("runs_status_check", sql`${table.status} IN ('active','ended','abandoned')`),
    check(
      "runs_end_reason_check",
      sql`${table.endReason} IS NULL OR ${table.endReason} IN ('victory','death','surrender','abandoned','expired')`
    ),
    check("runs_difficulty_check", sql`${table.difficulty} IN ('normal','hard')`),
    check(
      "runs_material_factor_check",
      sql`${table.materialFactor} >= 0.1 AND ${table.materialFactor} <= 1`
    ),
    check("runs_xp_factor_check", sql`${table.xpFactor} >= 0.1 AND ${table.xpFactor} <= 1`),
  ]
)

export interface RunClaimGrant {
  itemIds: string[]
  gold: number
  diamonds: number
  /** Feature 012: scrolls and stones granted. Missing = none. */
  materials?: MaterialCounts
  /**
   * Rows written before feature 012 carry `rareScrolls`, `enhancementStones` and `purityStones`
   * instead. Those balances were reset by migration 0004, so readers ignore the old fields.
   */
}

export const runClaims = pgTable(
  "run_claims",
  {
    runId: uuid("run_id")
      .notNull()
      .references(() => runs.id, { onDelete: "cascade" }),
    kind: text("kind").$type<RunClaim["kind"]>().notNull(),
    /** The drop index within its kind; each kind counts on its own (research R3). */
    claimKey: integer("claim_key").notNull(),
    /**
     * The chest piece's position in `chestPieces` (feature 037, research R3); 0 for every other
     * kind. A chest is granted piece by piece, one row each.
     */
    piece: integer("piece").notNull().default(0),
    /** The run's stage time in ms when the drop was created (for a chest, when its boss died). */
    stageTimeMs: integer("stage_time_ms").notNull(),
    accountId: uuid("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    granted: jsonb("granted").$type<RunClaimGrant>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    primaryKey({
      name: "run_claims_pkey",
      columns: [table.runId, table.kind, table.claimKey, table.piece],
    }),
    check(
      "run_claims_kind_check",
      sql`${table.kind} IN ('gear','chest','miniChest','stone','purity','scroll')`
    ),
    check("run_claims_stage_time_check", sql`${table.stageTimeMs} >= 0`),
  ]
)

export const ledgerEntries = pgTable(
  "ledger_entries",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    accountId: uuid("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    goldDelta: integer("gold_delta").notNull(),
    diamondsDelta: integer("diamonds_delta").notNull(),
    // History before feature 012; never written since (the migration reset entry and older entries
    // still explain themselves through these three columns). Materials use `materialDeltas`.
    rareScrollsDelta: integer("rare_scrolls_delta").notNull().default(0),
    enhancementStonesDelta: integer("enhancement_stones_delta").notNull().default(0),
    purityStonesDelta: integer("purity_stones_delta").notNull().default(0),
    /** Signed material deltas of the entry (feature 012). */
    materialDeltas: jsonb("material_deltas")
      .$type<MaterialCounts>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    passivePointsDelta: integer("passive_points_delta").notNull(),
    /** No foreign key, so the record survives a dismantle. */
    itemId: uuid("item_id"),
    itemChange: text("item_change").$type<LedgerItemChange>(),
    reason: text("reason").$type<LedgerReason>().notNull(),
    /** No foreign key, so deleting runs (dev reset) never touches the ledger. */
    runId: uuid("run_id"),
    requestId: uuid("request_id"),
    /**
     * The admin who made the change (reason `admin`, feature 024). No foreign key, so the record
     * outlives the admin's account.
     */
    adminAccountId: uuid("admin_account_id"),
    details: jsonb("details").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    // The admin history query (feature 024, research R8).
    index("ledger_entries_account_reason_idx").on(table.accountId, table.reason, table.id),
    check(
      "ledger_entries_admin_check",
      sql`${table.reason} <> 'admin' OR (${table.adminAccountId} IS NOT NULL AND ${table.requestId} IS NOT NULL)`
    ),
    check(
      "ledger_entries_item_change_check",
      sql`${table.itemChange} IS NULL OR ${table.itemChange} IN ('created','upgraded','downgraded','upgrade_failed','dismantled','removed','enhanced','options_reset')`
    ),
    check(
      "ledger_entries_reason_check",
      sql`${table.reason} IN ('account_created','run_loot','run_end','run_surrender','upgrade','dismantle','skill_node','enhance','reset_options','materials_reset','progress_reset','dev','admin')`
    ),
  ]
)

export const actionRequests = pgTable(
  "action_requests",
  {
    accountId: uuid("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    requestId: uuid("request_id").notNull(),
    kind: text("kind").$type<ActionRequestKind>().notNull(),
    /** The stored result, returned again on a repeat. */
    result: jsonb("result").$type<unknown>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    primaryKey({ name: "action_requests_pkey", columns: [table.accountId, table.requestId] }),
    check(
      "action_requests_kind_check",
      sql`${table.kind} IN ('action','run_start','run_end','run_abandon','admin')`
    ),
  ]
)

export const reviewFlags = pgTable(
  "review_flags",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    accountId: uuid("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    /** No foreign key (same reason as ledger_entries.run_id). */
    runId: uuid("run_id"),
    reason: text("reason").$type<ReviewFlagReason>().notNull(),
    details: jsonb("details").$type<Record<string, unknown>>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    check(
      "review_flags_reason_check",
      sql`${table.reason} IN ('claim_over_limit','claim_rule','end_over_limit','end_rule','duration')`
    ),
  ]
)
