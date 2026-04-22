export type StatKey =
  | "atk"
  | "hp"
  | "def"
  | "moveSpeed"
  | "attackSpeed"
  | "critChance"
  | "critDmg"
  | "pickupRadius";

export type StatBlock = Partial<Record<StatKey, number>>;

export interface CharacterStats {
  atk: number;
  hp: number;
  def: number;
  moveSpeed: number;
  attackSpeed: number;
  critChance: number;
  critDmg: number;
  pickupRadius: number;
}

export const BASE_CHARACTER_STATS: CharacterStats = {
  atk: 10,
  hp: 100,
  def: 0,
  moveSpeed: 220,
  attackSpeed: 1,
  critChance: 0.05,
  critDmg: 1.5,
  pickupRadius: 80,
};

export const STAT_KEYS: readonly StatKey[] = [
  "atk",
  "hp",
  "def",
  "moveSpeed",
  "attackSpeed",
  "critChance",
  "critDmg",
  "pickupRadius",
] as const;

export const addStatBlocks = (...blocks: StatBlock[]): StatBlock => {
  const out: StatBlock = {};
  for (const block of blocks) {
    for (const key of STAT_KEYS) {
      const value = block[key];
      if (value === undefined) continue;
      out[key] = (out[key] ?? 0) + value;
    }
  }
  return out;
};

export const applyStatBlock = (
  base: CharacterStats,
  ...mods: StatBlock[]
): CharacterStats => {
  const merged = addStatBlocks(...mods);
  return {
    atk: base.atk + (merged.atk ?? 0),
    hp: base.hp + (merged.hp ?? 0),
    def: base.def + (merged.def ?? 0),
    moveSpeed: base.moveSpeed + (merged.moveSpeed ?? 0),
    attackSpeed: base.attackSpeed + (merged.attackSpeed ?? 0),
    critChance: base.critChance + (merged.critChance ?? 0),
    critDmg: base.critDmg + (merged.critDmg ?? 0),
    pickupRadius: base.pickupRadius + (merged.pickupRadius ?? 0),
  };
};
