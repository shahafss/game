import type { Item, EquipSlot } from "@/types/item"
import type { ItemId, StageId } from "@/types/ids"
import type { Difficulty } from "@/types/stages"
import type { EquippedWeaponInfo } from "@/types/events"
import type { EnemyArchetype } from "@/data/waves.config"
import { toStageId } from "@/types/ids"
import { DEFAULT_HERO_ID, heroLevelFromXp } from "@/data/heroes.config"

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

export interface GearLootSnapshot {
  type: "gear"
  /** Full item preserved so restoration is byte-for-byte identical. */
  item: Item
  x: number
  y: number
}

export interface ChestLootSnapshot {
  type: "chest"
  x: number
  y: number
}

export type LootSnapshot = XpLootSnapshot | GearLootSnapshot | ChestLootSnapshot

/** Loot granted mid-run (gear picked up, chest gold and diamonds), recorded for the whole run. */
export interface RunLootSnapshot {
  /** ReadonlyArray like the other snapshot arrays: the saved run is read through a readonly state. */
  items: ReadonlyArray<Item>
  gold: number
  diamonds: number
}

/** Reports loot that was just granted; the payload has the ledger's shape. */
export type LootCollectedCallback = (loot: RunLootSnapshot) => void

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
  enemies: ReadonlyArray<EnemySnapshot>
  loot: ReadonlyArray<LootSnapshot>
  /** cardKey array for the offer that was on-screen when the snapshot was taken; null otherwise. */
  pendingLevelUpChoices: ReadonlyArray<string> | null
  /** Weapon equipped at snapshot time — used to restore the BasicAttackSystem on resume. */
  equippedWeapon?: EquippedWeaponInfo
  /** Whole-run record of loot granted mid-run. Missing in pre-005 saves (normalized). */
  collectedLoot?: RunLootSnapshot
}

export const SAVE_VERSION = 1 as const

export const DEFAULT_STAGE_ID: StageId = toStageId("stage_1")
export const DEFAULT_DIFFICULTY: Difficulty = "normal"

export interface HeroProgressionEntry {
  xp: number
  level: number
}

export interface SaveFileV1 {
  version: typeof SAVE_VERSION
  gold: number
  diamonds: number
  /** Points earned from run completions; spent on the passive skill tree. */
  passivePoints: number
  inventory: Item[]
  /** heroId → slot → itemId. Each hero has its own independent loadout. */
  heroEquipment: Record<string, Partial<Record<EquipSlot, ItemId>>>
  selectedHeroId: string
  /** heroId → { xp, level } */
  heroProgression: Record<string, HeroProgressionEntry>
  /** heroId → nodeId → unlocked */
  skillTree: Record<string, Record<string, boolean>>
  highestWave: number
  updatedAt: number
  unlockedStages: StageId[]
  selectedStage: StageId
  selectedDifficulty: Difficulty
  /** Persisted mid-run state. Non-null while a run is in progress. */
  activeRun: MidRunSnapshot | null
}

export type SaveFile = SaveFileV1

export const createEmptySave = (): SaveFileV1 => ({
  version: SAVE_VERSION,
  gold: 0,
  diamonds: 0,
  passivePoints: 0,
  inventory: [],
  heroEquipment: {},
  selectedHeroId: DEFAULT_HERO_ID,
  heroProgression: {},
  skillTree: {},
  highestWave: 0,
  updatedAt: Date.now(),
  unlockedStages: [DEFAULT_STAGE_ID],
  selectedStage: DEFAULT_STAGE_ID,
  selectedDifficulty: DEFAULT_DIFFICULTY,
  activeRun: null,
})

export const isSaveFileV1 = (value: unknown): value is SaveFileV1 => {
  if (typeof value !== "object" || value === null) return false
  const candidate = value as Partial<SaveFileV1>
  return (
    candidate.version === SAVE_VERSION &&
    typeof candidate.gold === "number" &&
    typeof candidate.diamonds === "number" &&
    Array.isArray(candidate.inventory) &&
    typeof candidate.selectedHeroId === "string" &&
    typeof candidate.heroProgression === "object" &&
    candidate.heroProgression !== null &&
    typeof candidate.skillTree === "object" &&
    candidate.skillTree !== null &&
    typeof candidate.highestWave === "number"
  )
}

/**
 * Rebuild every hero progression entry from its XP: the stored level is never trusted and is
 * re-derived (1-based). Corrupt data loads as XP 0 and never throws, because a throw would make
 * loadSave fall back to an empty save and the next save would wipe the player's progress.
 */
const normalizeHeroProgression = (raw: unknown): Record<string, HeroProgressionEntry> => {
  const normalized: Record<string, HeroProgressionEntry> = {}
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return normalized
  for (const [heroId, entry] of Object.entries(raw)) {
    const storedXp =
      typeof entry === "object" && entry !== null ? (entry as { xp?: unknown }).xp : undefined
    const xp =
      typeof storedXp === "number" && Number.isFinite(storedXp) && storedXp >= 0 ? storedXp : 0
    normalized[heroId] = { xp, level: heroLevelFromXp(xp) }
  }
  return normalized
}

const toNonNegativeNumber = (value: unknown): number =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : 0

/** A missing or malformed record becomes empty; bad numbers become 0. Never throws. */
const normalizeCollectedLoot = (raw: unknown): RunLootSnapshot => {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return { items: [], gold: 0, diamonds: 0 }
  }
  const candidate = raw as { items?: unknown; gold?: unknown; diamonds?: unknown }
  return {
    items: Array.isArray(candidate.items) ? (candidate.items as Item[]) : [],
    gold: toNonNegativeNumber(candidate.gold),
    diamonds: toNonNegativeNumber(candidate.diamonds),
  }
}

/** Fill in defaults for fields added after initial V1 release. */
export const normalizeSave = (save: Partial<SaveFileV1>): SaveFileV1 => ({
  ...createEmptySave(),
  ...save,
  heroEquipment: save.heroEquipment ?? {},
  passivePoints: save.passivePoints ?? 0,
  selectedHeroId: save.selectedHeroId ?? DEFAULT_HERO_ID,
  heroProgression: normalizeHeroProgression(save.heroProgression),
  skillTree:
    typeof save.skillTree === "object" && save.skillTree !== null
      ? (save.skillTree as Record<string, Record<string, boolean>>)
      : {},
  unlockedStages:
    Array.isArray(save.unlockedStages) && save.unlockedStages.length > 0
      ? save.unlockedStages
      : [DEFAULT_STAGE_ID],
  selectedStage: save.selectedStage ?? DEFAULT_STAGE_ID,
  selectedDifficulty: save.selectedDifficulty ?? DEFAULT_DIFFICULTY,
  activeRun: save.activeRun
    ? {
        ...save.activeRun,
        enemies: save.activeRun.enemies ?? [],
        loot: save.activeRun.loot ?? [],
        pendingLevelUpChoices: save.activeRun.pendingLevelUpChoices ?? null,
        collectedLoot: normalizeCollectedLoot(save.activeRun.collectedLoot),
      }
    : null,
})
