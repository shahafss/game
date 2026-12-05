import type { StageConfig } from "@/types/stages"
import { toStageId } from "@/types/ids"
import { DEFAULT_HEAL_SCHEDULE } from "@/data/healing.config"
import type { LookId } from "@/types/stageLooks"

// Feature 013 (research R1, FR-001..FR-003): 50 stages generated from five themes. A stage opens
// only by clearing the one before it (the server's `markStageCompleted`), so a stage has no
// unlock condition of its own.

export const STAGE_COUNT = 50
const THEME_COUNT = 5
/** Stage time of every stage: 15 minutes (feature 015, FR-002). */
export const STAGE_LENGTH_MS = 900_000
/** Bosses per stage, at a third, two thirds and the end of the stage time (FR-010). */
export const BOSS_COUNT = 3

interface StageTheme {
  name: string
  lookId: LookId
  description: string
}

const STAGE_THEMES: readonly StageTheme[] = [
  {
    name: "Sunlit Meadow",
    lookId: "sunlitMeadow",
    description: "A bright, quiet meadow. A good place to begin your legend.",
  },
  {
    name: "Autumn Forest",
    lookId: "autumnForest",
    description: "Falling leaves hide what stalks between the trees.",
  },
  {
    name: "Emerald Jungle",
    lookId: "emeraldJungle",
    description: "A steaming jungle where every vine might bite.",
  },
  {
    name: "Frostpeak Pass",
    lookId: "frostpeakPass",
    description: "A frozen mountain pass only the hardy cross.",
  },
  {
    name: "Dark Crypt",
    lookId: "darkCrypt",
    description: "The dark halls below, home of the true evil.",
  },
]

const ROMAN_NUMERALS = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"] as const

/** Stage time in ms of the stage; the same on every stage today. */
export const stageLengthMs = (_stageNumber: number): number => STAGE_LENGTH_MS

type BossTimes = readonly [number, number, number]

const bossTimesCache = new Map<number, BossTimes>()

/**
 * Boss times in ms of stage time: L/3, 2L/3 and L (the boss at the end ends the stage). The same
 * frozen tuple is returned for a stage every time, so per-frame callers allocate nothing
 * (Principle V).
 */
export const bossTimesMs = (stageNumber: number): BossTimes => {
  const cached = bossTimesCache.get(stageNumber)
  if (cached !== undefined) return cached
  const length = stageLengthMs(stageNumber)
  const times: BossTimes = Object.freeze([length / BOSS_COUNT, (2 * length) / BOSS_COUNT, length])
  bossTimesCache.set(stageNumber, times)
  return times
}

/** The number of boss times that are at or before stage time `stageTimeMs`. */
export const bossesReachedBy = (stageNumber: number, stageTimeMs: number): number => {
  const bossTimes = bossTimesMs(stageNumber)
  let reached = 0
  for (let index = 0; index < bossTimes.length; index++) {
    if (bossTimes[index] <= stageTimeMs) reached++
  }
  return reached
}

/** The stage's tier within its theme, 0..9 (tier I..X). Feature 020: the look's mood follows it. */
export const stageTierIndex = (stageNumber: number): number =>
  Math.floor((stageNumber - 1) / THEME_COUNT)

const buildStage = (stageNumber: number): StageConfig => {
  const theme = STAGE_THEMES[(stageNumber - 1) % THEME_COUNT]
  const tier = stageTierIndex(stageNumber)
  return {
    id: toStageId(`stage_${stageNumber}`),
    stageNumber,
    name: tier === 0 ? theme.name : `${theme.name} ${ROMAN_NUMERALS[tier]}`,
    description: theme.description,
    stageLengthMs: stageLengthMs(stageNumber),
    lookId: theme.lookId,
    healSchedule: DEFAULT_HEAL_SCHEDULE,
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
