import type { StageConfig } from "@/types/stages"
import { toStageId } from "@/types/ids"

// Feature 013 (research R1, FR-001..FR-003): 50 stages generated from five themes. A stage opens
// only by clearing the one before it (the server's `markStageCompleted`), so a stage has no
// unlock condition of its own.

export const STAGE_COUNT = 50
const THEME_COUNT = 5
const STAGES_PER_WAVE_BLOCK = 10
const BASE_WAVE_COUNT = 10
const WAVES_PER_BLOCK = 5

interface StageTheme {
  name: string
  background: string
  description: string
}

const STAGE_THEMES: readonly StageTheme[] = [
  {
    name: "Cursed Crypt",
    background: "bg_crypt",
    description: "The entrance to the undead halls. A good place to begin your legend.",
  },
  {
    name: "Ashen Forest",
    background: "bg_forest",
    description: "A smouldering woodland haunted by wraiths.",
  },
  {
    name: "Sunken Citadel",
    background: "bg_citadel",
    description: "Flooded ruins teeming with aquatic horrors.",
  },
  {
    name: "Volcanic Wastes",
    background: "bg_volcano",
    description: "A scorched hellscape where only veterans survive.",
  },
  {
    name: "Abyssal Throne",
    background: "bg_abyss",
    description: "The heart of darkness, home of the true evil.",
  },
]

const ROMAN_NUMERALS = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"] as const

/** 10 waves on stages 1-10, then 15, 20, 25 and 30 per block of ten stages. */
export const waveCountForStage = (stageNumber: number): number =>
  BASE_WAVE_COUNT + WAVES_PER_BLOCK * Math.floor((stageNumber - 1) / STAGES_PER_WAVE_BLOCK)

const buildStage = (stageNumber: number): StageConfig => {
  const theme = STAGE_THEMES[(stageNumber - 1) % THEME_COUNT]
  const tier = Math.floor((stageNumber - 1) / THEME_COUNT)
  return {
    id: toStageId(`stage_${stageNumber}`),
    stageNumber,
    name: tier === 0 ? theme.name : `${theme.name} ${ROMAN_NUMERALS[tier]}`,
    description: theme.description,
    waveCount: waveCountForStage(stageNumber),
    background: theme.background,
  }
}

export const STAGES: StageConfig[] = Array.from({ length: STAGE_COUNT }, (_, index) =>
  buildStage(index + 1)
)

// A Map, so ids like "constructor" are unknown (a plain object lookup would find them).
export const STAGES_BY_ID: ReadonlyMap<string, StageConfig> = new Map(
  STAGES.map((stage) => [stage.id as string, stage])
)

export const getStageById = (id: string): StageConfig | undefined => STAGES_BY_ID.get(id)

/** The stage's 1-based number (feature 011, research R5). Throws for an unknown id. */
export const stageNumberOf = (stageId: string): number => {
  const stage = STAGES_BY_ID.get(stageId)
  if (!stage) throw new Error(`Unknown stage ${stageId}`)
  return stage.stageNumber
}
