import type { StageConfig } from "@/types/stages"
import { toStageId } from "@/types/ids"

export const STAGES: StageConfig[] = [
  {
    id: toStageId("stage_1"),
    name: "Cursed Crypt",
    description: "The entrance to the undead halls. A good place to begin your legend.",
    waveCount: 10,
    background: "bg_crypt",
    unlockCondition: null,
  },
  {
    id: toStageId("stage_2"),
    name: "Ashen Forest",
    description: "A smouldering woodland haunted by wraiths. Survive 10 waves first.",
    waveCount: 15,
    background: "bg_forest",
    unlockCondition: { highestWave: 10 },
  },
  {
    id: toStageId("stage_3"),
    name: "Sunken Citadel",
    description: "Flooded ruins teeming with aquatic horrors. Reach wave 20 to unlock.",
    waveCount: 20,
    background: "bg_citadel",
    unlockCondition: { highestWave: 20 },
  },
  {
    id: toStageId("stage_4"),
    name: "Volcanic Wastes",
    description: "A scorched hellscape. Only veterans of the Sunken Citadel dare enter.",
    waveCount: 25,
    background: "bg_volcano",
    unlockCondition: { stageId: toStageId("stage_3") },
  },
  {
    id: toStageId("stage_5"),
    name: "Abyssal Throne",
    description: "The heart of darkness. Complete the Volcanic Wastes to face the true evil.",
    waveCount: 30,
    background: "bg_abyss",
    unlockCondition: { stageId: toStageId("stage_4") },
  },
]

export const STAGES_BY_ID: Record<string, StageConfig> = Object.fromEntries(
  STAGES.map((s) => [s.id, s])
)

export const getStageById = (id: string): StageConfig | undefined => STAGES_BY_ID[id]

/** The stage's 1-based position in `STAGES` (feature 011, research R5). */
export const stageNumberOf = (stageId: string): number => {
  const index = STAGES.findIndex((stage) => stage.id === stageId)
  if (index === -1) throw new Error(`Unknown stage ${stageId}`)
  return index + 1
}
