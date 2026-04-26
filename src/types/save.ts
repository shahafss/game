import type { Item, EquipSlot } from "@/types/item";
import type { ItemId, StageId } from "@/types/ids";
import type { Difficulty } from "@/types/stages";
import { toStageId } from "@/types/ids";

export const SAVE_VERSION = 1 as const;

export const DEFAULT_STAGE_ID: StageId = toStageId("stage_1");
export const DEFAULT_DIFFICULTY: Difficulty = "normal";

export interface SaveFileV1 {
  version: typeof SAVE_VERSION;
  gold: number;
  diamonds: number;
  /** Points earned from run completions; spent on the passive skill tree. */
  passivePoints: number;
  inventory: Item[];
  equipped: Partial<Record<EquipSlot, ItemId>>;
  /** nodeId → unlocked (boolean). Legacy numeric values are migrated on load. */
  skillTree: Record<string, boolean>;
  highestWave: number;
  updatedAt: number;
  unlockedStages: StageId[];
  selectedStage: StageId;
  selectedDifficulty: Difficulty;
}

export type SaveFile = SaveFileV1;

export const createEmptySave = (): SaveFileV1 => ({
  version: SAVE_VERSION,
  gold: 0,
  diamonds: 0,
  passivePoints: 0,
  inventory: [],
  equipped: {},
  skillTree: {},
  highestWave: 0,
  updatedAt: Date.now(),
  unlockedStages: [DEFAULT_STAGE_ID],
  selectedStage: DEFAULT_STAGE_ID,
  selectedDifficulty: DEFAULT_DIFFICULTY,
});

export const isSaveFileV1 = (value: unknown): value is SaveFileV1 => {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Partial<SaveFileV1>;
  return (
    candidate.version === SAVE_VERSION &&
    typeof candidate.gold === "number" &&
    typeof candidate.diamonds === "number" &&
    Array.isArray(candidate.inventory) &&
    typeof candidate.equipped === "object" &&
    candidate.equipped !== null &&
    typeof candidate.skillTree === "object" &&
    candidate.skillTree !== null &&
    typeof candidate.highestWave === "number"
  );
};

/** Fill in defaults for fields added after initial V1 release. */
export const normalizeSave = (save: Partial<SaveFileV1>): SaveFileV1 => ({
  ...createEmptySave(),
  ...save,
  passivePoints: save.passivePoints ?? 0,
  unlockedStages:
    Array.isArray(save.unlockedStages) && save.unlockedStages.length > 0
      ? save.unlockedStages
      : [DEFAULT_STAGE_ID],
  selectedStage: save.selectedStage ?? DEFAULT_STAGE_ID,
  selectedDifficulty: save.selectedDifficulty ?? DEFAULT_DIFFICULTY,
  // Migrate legacy numeric skill tree values to boolean
  skillTree: save.skillTree
    ? Object.fromEntries(
        Object.entries(save.skillTree).map(([k, v]) => [k, Boolean(v)]),
      )
    : {},
});
