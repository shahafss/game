import type { Item } from "@/types/item"
import type { StageId } from "@/types/ids"
import type { Difficulty } from "@/types/stages"
import type { EquippedWeaponInfo } from "@/types/events"
import type { EnemyArchetype } from "@/data/waves.config"
import type { RunStreamStates } from "@/data/runRandom"
import type { MaterialCounts } from "@/types/material"
import type { DevClaimDebugItemRequest, EndRunRequest, RunClaim } from "@/types/api"
import { toStageId } from "@/types/ids"

export interface EnemySnapshot {
  archetypeId: EnemyArchetype
  isElite: boolean
  x: number
  y: number
  hp: number
}

export interface XpLootSnapshot {
  type: "xp"
  value: number
  x: number
  y: number
}

/**
 * What kind of drop a ground item is. `gear`, `elite`, `stone`, `purity` and `scroll` drops are
 * claimed on pickup (a `stone`, `purity` or `scroll` drop carries no item: it is an Enhancement
 * Stone, a Purity Stone (feature 011) or an upgrade scroll whose rank is derived on pickup from
 * the run seed and the drop's index (feature 012)); a
 * `chestSpill` is visual only (its chest claim already granted it) and is pulled to the hero. A
 * `debug` drop (DEV only, an explicit item) sends no run claim and has no index in the run's
 * sequence: picking it up reports it in `debugItems` instead.
 */
export type GearDropKind =
  | "gear"
  | "elite"
  | "stone"
  | "purity"
  | "scroll"
  | "chestSpill"
  | "debug"

/** The drop kinds that carry a stone instead of an item. */
export type StoneDropKind = "stone" | "purity"

/** Which stone a `stone` or `purity` drop holds (saved in the snapshot). */
export type StoneMaterial = "enhancementStone" | "purityStone"

/** Names a drop for the server (feature 007, R3): its kind, its index within the kind, its wave. */
export interface GearDropIdentity {
  dropKind: GearDropKind
  /** Index of the drop within its kind; for a chest spill, the index of the chest it came from. */
  dropIndex: number
  /** The wave the drop was created in (not the wave it is picked up in). */
  wave: number
}

/** Names a boss chest for the server: its index and the wave the boss died in. */
export interface ChestIdentity {
  chestIndex: number
  wave: number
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
  wave: number
  x: number
  y: number
}

/** A scroll on the ground (feature 012): no item and no rank, which comes from the index on pickup. */
export interface ScrollLootSnapshot {
  type: "scroll"
  /** Index within the run's scroll drops. */
  dropIndex: number
  wave: number
  x: number
  y: number
}

export type LootSnapshot =
  | XpLootSnapshot
  | GearLootSnapshot
  | ChestLootSnapshot
  | StoneLootSnapshot
  | ScrollLootSnapshot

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
 * asked to grant. A chest spill picked up later has no claim (the chest claim covered it).
 */
export interface LootReport extends Omit<RunLootSnapshot, "enhancementStones" | "purityStones"> {
  claims: ReadonlyArray<RunClaim>
  /** DEV only: items of picked-up debug drops, granted through the dev endpoint (not a claim). */
  debugItems?: ReadonlyArray<DevClaimDebugItemRequest>
}

export type LootCollectedCallback = (loot: LootReport) => void

export interface MidRunSnapshot {
  stageId: StageId
  difficulty: Difficulty
  elapsedTime: number
  heroPosition: { x: number; y: number }
  currentHp: number
  currentXp: number
  currentLevel: number
  collectedGold: number
  activeUpgrades: ReadonlyArray<string>
  currentWave: number
  /**
   * How many enemies of the current wave had spawned (feature 013). A resume spawns the rest.
   * Missing in an older snapshot: the resume waits for the restored enemies, as before.
   */
  spawnedThisWave?: number
  enemies: ReadonlyArray<EnemySnapshot>
  loot: ReadonlyArray<LootSnapshot>
  /** cardKey array for the offer that was on-screen when the snapshot was taken; null otherwise. */
  pendingLevelUpChoices: ReadonlyArray<string> | null
  /** Weapon equipped at snapshot time — used to restore the BasicAttackSystem on resume. */
  equippedWeapon?: EquippedWeaponInfo
  /** Whole-run record of loot granted mid-run. A snapshot without it has collected nothing yet. */
  collectedLoot?: RunLootSnapshot
  /** State of every random stream, so a resumed run continues the same numbers (feature 007, R3). */
  rngState: RunStreamStates
  /** Index of the next regular gear drop: the k-th drop is derived from the run seed and k. */
  nextGearDropIndex: number
  /** Index of the next elite drop. Counted apart from regular drops. */
  nextEliteDropIndex: number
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
  status: "running" | "ending"
  snapshot: MidRunSnapshot | null
  pendingClaims: RunClaim[]
  /** Keys (`kind:index`) of claims the server confirmed, so a re-sent claim is never merged twice. */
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
