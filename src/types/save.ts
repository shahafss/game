import type { Item, EquipSlot } from "@/types/item";
import type { ItemId } from "@/types/ids";

export const SAVE_VERSION = 1 as const;

export interface SaveFileV1 {
  version: typeof SAVE_VERSION;
  gold: number;
  diamonds: number;
  inventory: Item[];
  equipped: Partial<Record<EquipSlot, ItemId>>;
  skillTree: Record<string, number>;
  highestWave: number;
  updatedAt: number;
}

export type SaveFile = SaveFileV1;

export const createEmptySave = (): SaveFileV1 => ({
  version: SAVE_VERSION,
  gold: 0,
  diamonds: 0,
  inventory: [],
  equipped: {},
  skillTree: {},
  highestWave: 0,
  updatedAt: Date.now(),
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
