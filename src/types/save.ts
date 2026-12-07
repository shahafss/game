import type { Item } from "@/types/item"
import type { StageId } from "@/types/ids"
import type { Difficulty } from "@/types/stages"
import type { HealKind } from "@/types/healing"
import type { EquippedWeaponInfo, HeroLoadout } from "@/types/events"
import type { ActiveSkillId } from "@/types/skills"
import type { EnemyArchetype } from "@/data/enemies.config"
import type { RunStreamStates } from "@/data/runRandom"
import type { MaterialCounts, MaterialId } from "@/types/material"
import type { DevClaimDebugItemRequest, EndRunRequest, RunClaim } from "@/types/api"
import { toStageId } from "@/types/ids"

export interface EnemySnapshot {
  archetypeId: EnemyArchetype
  isElite: boolean
  x: number
  y: number
  hp: number
  /** Splitter copy only (feature 016): its share of the parent's XP. */
  xpValue?: number
  /** Splitter copy only (feature 016): its share of the parent's gold. */
  goldValue?: number
  /** Spawn-time strength (feature 038); absent on bosses and in saves written before 038. */
  maxHp?: number
  /** Spawn-time strength (feature 038); absent on bosses and in saves written before 038. */
  damage?: number
  /** Spawn-time strength (feature 038); absent on bosses and in saves written before 038. */
  moveSpeed?: number
}

export interface XpLootSnapshot {
  type: "xp"
  value: number
  x: number
  y: number
}

/**
 * What kind of drop a ground item is. `gear`, `stone`, `purity` and `scroll` drops are
 * claimed on pickup (a `stone`, `purity` or `scroll` drop carries no item: it is an Enhancement
 * Stone, a Purity Stone (feature 011) or an upgrade scroll whose rank is derived at spawn from
 * the run seed and the drop's index (feature 012), so the picture shows it before the pickup).
 * `chestPiece`: one piece of a chest, claimed on pickup with its chest kind, chest index and
 * piece (feature 037). `display`: a DEV showcase material, visual only, no claim. A `debug` drop
 * (DEV only, an explicit item) sends no run claim and has no index in the run's sequence: picking
 * it up reports it in `debugItems` instead.
 */
export type GearDropKind =
  | "gear"
  | "stone"
  | "purity"
  | "scroll"
  | "chestPiece"
  | "display"
  | "debug"

/** The drop kinds that carry a stone instead of an item. */
export type StoneDropKind = "stone" | "purity"

/** Which stone a `stone` or `purity` drop holds (saved in the snapshot). */
export type StoneMaterial = "enhancementStone" | "purityStone"

/**
 * Names a drop for the server (feature 007, R3; feature 015): its kind, its index within the kind
 * and the stage time it was created at.
 */
export interface GearDropIdentity {
  dropKind: GearDropKind
  /** Index of the drop within its kind; for a chest piece, the index of the chest it came from. */
  dropIndex: number
  /** The stage time (ms) the drop was created at (not the time it is picked up at). */
  stageTimeMs: number
  /** Set only for `chestPiece`: the kind of chest it came from; `dropIndex` is then the chest index. */
  chestKind?: ChestKind
  /**
   * Set only for `chestPiece`: its position in `chestPieces` of its chest (feature 037);
   * `dropIndex` is then the chest index.
   */
  piece?: number
}

/** Which kind of chest: a boss chest or the small chest of a mini-boss (feature 015). */
export type ChestKind = "boss" | "mini"

/**
 * Names a chest for the server: its index within its kind and the stage time its boss or
 * mini-boss died at.
 */
export interface ChestIdentity {
  chestIndex: number
  stageTimeMs: number
  chestKind: ChestKind
}

export interface GearLootSnapshot extends GearDropIdentity {
  type: "gear"
  /** Full item preserved so restoration is byte-for-byte identical. */
  item: Item
  x: number
  y: number
}

export interface ChestLootSnapshot extends ChestIdentity {
  type: "chest"
  x: number
  y: number
}

/** A stone or Purity Stone on the ground (feature 011): no item, only its identity. */
export interface StoneLootSnapshot {
  type: "stone"
  material: StoneMaterial
  /** Index within its kind: stones and Purity Stones are counted apart. */
  dropIndex: number
  stageTimeMs: number
  x: number
  y: number
}

/** A scroll on the ground (feature 012): no item; its rank comes from the index at spawn (feature 025: the picture shows it). */
export interface ScrollLootSnapshot {
  type: "scroll"
  /** Index within the run's scroll drops. */
  dropIndex: number
  stageTimeMs: number
  x: number
  y: number
}

/**
 * A DEV loot showcase material lying on the ground as a visual-only `display` drop (feature 025;
 * feature 037: only display drops are saved this way, chest pieces have their own entry):
 * restoring it grants nothing.
 */
export interface SpilledMaterialLootSnapshot {
  type: "spilledMaterial"
  material: MaterialId
  /** The drop's dropIndex (0 for a display drop). */
  chestIndex: number
  stageTimeMs: number
  /** The landing point while it is still flying. */
  x: number
  y: number
}

/**
 * One unpicked piece of an opened chest (feature 037, research R7): only its identity is saved; the
 * content is rebuilt on restore with `rollChestByIdentity` + `chestPieces`, so it always equals
 * what the server grants for the piece's claim. A picked piece is never saved.
 */
export interface ChestPieceLootSnapshot {
  type: "chestPiece"
  chestKind: ChestKind
  chestIndex: number
  /** The piece's position in `chestPieces` of its chest. */
  piece: number
  /** The stage time the chest's boss or mini-boss died at (every piece of a chest has the same). */
  stageTimeMs: number
  /** The landing point while it is still flying. */
  x: number
  y: number
}

/**
 * A boss skill chest on the ground (feature 028): no identity, no claim (it grants no server
 * loot). The chest being opened is never listed, so a resume cannot apply its upgrades twice.
 */
export interface SkillChestLootSnapshot {
  type: "skillChest"
  x: number
  y: number
}

/** A healing pickup on the ground (feature 043): meat or elixir at its position. */
export interface HealLootSnapshot {
  type: "heal"
  kind: HealKind
  x: number
  y: number
}

export type LootSnapshot =
  | XpLootSnapshot
  | GearLootSnapshot
  | ChestLootSnapshot
  | StoneLootSnapshot
  | ScrollLootSnapshot
  | SpilledMaterialLootSnapshot
  | ChestPieceLootSnapshot
  | SkillChestLootSnapshot
  | HealLootSnapshot

/** Loot granted mid-run (gear picked up, chest gold and diamonds), recorded for the whole run. */
export interface RunLootSnapshot {
  /** ReadonlyArray like the other snapshot arrays: the saved run is read through a readonly state. */
  items: ReadonlyArray<Item>
  gold: number
  diamonds: number
  /** Scrolls and stones collected, by material id. Missing in a run saved before feature 012. */
  materials?: MaterialCounts
  /** Pre-012 fields, only read on restore (a run saved before feature 012); never written. */
  enhancementStones?: number
  purityStones?: number
}

/**
 * Reports loot that was just collected: the ledger's shape plus the claims the server must be
 * asked to grant. A chest piece's report holds one chest claim with its piece (feature 037).
 */
export interface LootReport extends Omit<RunLootSnapshot, "enhancementStones" | "purityStones"> {
  claims: ReadonlyArray<RunClaim>
  /** DEV only: items of picked-up debug drops, granted through the dev endpoint (not a claim). */
  debugItems?: ReadonlyArray<DevClaimDebugItemRequest>
  /**
   * Credited without a ground pickup because the ground was full (feature 037, FR-011, FR-012);
   * never set by a pickup or the victory force-credit.
   */
  direct?: true
}

export type LootCollectedCallback = (loot: LootReport) => void

/** The stage clock's phase in a snapshot (feature 015): the arena centre is kept for a resume. */
export type SnapshotPhase =
  | { kind: "playing" }
  | { kind: "bossFight"; bossIndex: 1 | 2 | 3; arenaX: number; arenaY: number }

export interface MidRunSnapshot {
  stageId: StageId
  difficulty: Difficulty
  elapsedTime: number
  heroPosition: { x: number; y: number }
  currentHp: number
  currentXp: number
  currentLevel: number
  /**
   * Kill gold the run counts as collected: piles that reached the hero and the Gold Purse card, plus
   * the gold of kill coin piles still on the ground or flying and of the kills since the last pile
   * (feature 037 Revision 2, FR-026). A resume restores it all as counted, with no coins.
   */
  collectedGold: number
  activeUpgrades: ReadonlyArray<string>
  /** Stage time in ms, 0..stage length (feature 015). */
  stageTimeMs: number
  phase: SnapshotPhase
  /** The clock's boss index, 0..3: a resume after a dev jump keeps the passed bosses passed. */
  bossIndex: number
  /** Real boss kills, 0..3. */
  bossesKilled: number
  /** Kills of the run (display only). */
  kills: number
  /** Timeline events `[0, firedEventCount)` already fired. */
  firedEventCount: number
  /** Regular stream spawns consumed (spawned or skipped). */
  spawnedRegular: number
  /** Guaranteed featured-type entries forced so far (feature 016, research R4). */
  forcedEntryCount: number
  enemies: ReadonlyArray<EnemySnapshot>
  loot: ReadonlyArray<LootSnapshot>
  /** cardKey array for the offer that was on-screen when the snapshot was taken; null otherwise. */
  pendingLevelUpChoices: ReadonlyArray<string> | null
  /**
   * Remaining special skill cooldown in ms; the full cooldown while the Mage's Void Blink target is
   * held; missing: ready (feature 038).
   */
  specialCooldownMs?: number
  /**
   * Per active skill with a cast cooldown, the play time in ms gathered toward its next cast;
   * Golden Ward has none (feature 038).
   */
  activeCooldowns?: Partial<Record<ActiveSkillId, number>>
  /** Weapon equipped at snapshot time — used to restore the BasicAttackSystem on resume. */
  equippedWeapon?: EquippedWeaponInfo
  /** Whole-run record of loot granted mid-run. A snapshot without it has collected nothing yet. */
  collectedLoot?: RunLootSnapshot
  /** State of every random stream, so a resumed run continues the same numbers (feature 007, R3). */
  rngState: RunStreamStates
  /** Index of the next regular gear drop: the k-th drop is derived from the run seed and k. */
  nextGearDropIndex: number
  /** Index of the next mini-boss chest (feature 015). Counted apart from boss chests. */
  nextMiniChestIndex: number
  /** Index of the next boss chest. */
  nextChestIndex: number
  /** Index of the next Enhancement Stone drop (feature 011). Missing in an older save: 0. */
  nextStoneDropIndex?: number
  /** Index of the next Purity Stone drop. Counted apart from stones. Missing: 0. */
  nextPurityDropIndex?: number
  /** Index of the next scroll drop (feature 012). Counted apart from the others. Missing: 0. */
  nextScrollDropIndex?: number
}

/**
 * The run this device is playing or still has to report (feature 007, data-model.md). Written on
 * every claim and at `run:ended`, so nothing collected is lost (FR-015a). A record with status
 * "ending" is never offered for resume; its `pendingEnd` is retried with the same `requestId`.
 */
export interface ActiveRunRecordV1 {
  version: 1
  /** The account that started the run. A record of another account is ignored and deleted. */
  accountId: string
  runId: string
  seed: string
  /** The run's material factor from the server (feature 012). A record without it reads 1. */
  materialFactor?: number
  /**
   * The server's start answer loadout (feature 038); the only gear the run plays with; absent only
   * in a record written before 038.
   */
  loadout?: HeroLoadout
  /** The start answer's hero XP share, 1 down to 0.1; stored only (feature 038). */
  xpFactor?: number
  status: "running" | "ending"
  snapshot: MidRunSnapshot | null
  pendingClaims: RunClaim[]
  /**
   * Keys (`kind:index`, or `kind:index:piece` for a chest piece, feature 037) of claims the server
   * confirmed, so a re-sent claim is never merged twice.
   */
  confirmedClaimKeys: string[]
  pendingEnd: EndRunRequest | null
}

export const DEFAULT_STAGE_ID: StageId = toStageId("stage_1")
export const DEFAULT_DIFFICULTY: Difficulty = "normal"

export interface HeroProgressionEntry {
  xp: number
  level: number
  /** Unspent passive points of this hero (derived by the server, feature 014). */
  passivePoints: number
  /** Highest stage this hero has cleared, 0 = none (feature 014). */
  highestClearedStage: number
}
