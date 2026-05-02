import type { Item, EquipSlot } from "@/types/item"
import type { ItemId, StageId } from "@/types/ids"
import type { Difficulty } from "@/types/stages"
import { toStageId } from "@/types/ids"
import { DEFAULT_HERO_ID } from "@/data/heroes.config"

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

/** Fill in defaults for fields added after initial V1 release. */
export const normalizeSave = (save: Partial<SaveFileV1>): SaveFileV1 => ({
  ...createEmptySave(),
  ...save,
  heroEquipment: save.heroEquipment ?? {},
  passivePoints: save.passivePoints ?? 0,
  selectedHeroId: save.selectedHeroId ?? DEFAULT_HERO_ID,
  heroProgression: save.heroProgression ?? {},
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
})
