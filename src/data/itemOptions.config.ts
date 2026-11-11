// Item option table (feature 011, FR-004, research R1). Pure: the server rolls and caps options
// with the same table the Blacksmith shows.
import type { EquipSlot, ItemOption, ItemOptionKind } from "@/types/item"
import { CLASS_SLOTS } from "@/data/items.catalog"

export interface ItemOptionDefinition {
  kind: ItemOptionKind
  /** "stat" options raise the hero's stats; "effect" options act in the run. */
  group: "stat" | "effect"
  /** Smallest and largest rollable value, in the units the player reads (percent, or points). */
  min: number
  max: number
  /** Distance between two rollable values. */
  step: number
  /** The most all of a hero's gear can give together. */
  cap: number
  label: string
}

/** Every option has the same weight. The order is the order of the kind draw. */
export const ITEM_OPTIONS: readonly ItemOptionDefinition[] = [
  { kind: "atkPct", group: "stat", min: 4, max: 10, step: 1, cap: 30, label: "Attack" },
  { kind: "hpPct", group: "stat", min: 4, max: 10, step: 1, cap: 30, label: "Max HP" },
  { kind: "defPct", group: "stat", min: 4, max: 10, step: 1, cap: 30, label: "Defense" },
  {
    kind: "attackSpeedPct",
    group: "stat",
    min: 2,
    max: 6,
    step: 1,
    cap: 20,
    label: "Attack speed",
  },
  { kind: "moveSpeedPct", group: "stat", min: 2, max: 5, step: 1, cap: 15, label: "Move speed" },
  {
    kind: "pickupRadiusPct",
    group: "stat",
    min: 5,
    max: 15,
    step: 1,
    cap: 40,
    label: "Pickup radius",
  },
  {
    kind: "critChance",
    group: "effect",
    min: 1,
    max: 3,
    step: 1,
    cap: 10,
    label: "Crit chance (points)",
  },
  {
    kind: "critDmg",
    group: "effect",
    min: 5,
    max: 15,
    step: 1,
    cap: 50,
    label: "Crit damage (points)",
  },
  {
    kind: "lifesteal",
    group: "effect",
    min: 0.5,
    max: 1.5,
    step: 0.1,
    cap: 5,
    label: "Lifesteal (% of damage dealt)",
  },
  {
    kind: "freezeChance",
    group: "effect",
    min: 2,
    max: 5,
    step: 1,
    cap: 15,
    label: "Freeze on hit (% chance, 1.5 s, bosses immune)",
  },
  {
    kind: "goldBonus",
    group: "effect",
    min: 5,
    max: 15,
    step: 1,
    cap: 40,
    label: "More gold (% of run gold)",
  },
  {
    kind: "skillCooldown",
    group: "effect",
    min: 3,
    max: 8,
    step: 1,
    cap: 25,
    label: "Skill cooldown (% shorter)",
  },
]

/** The chance that a boss chest's gear item on an enhanceable slot comes with drop options (feature 014). */
export const DROP_OPTION_CHANCE = 0.03

/** Chances of getting 1, 2 or 3 options from one stone. Sums to 1. */
export const OPTION_COUNT_CHANCES: readonly number[] = [0.65, 0.27, 0.08]

/** The slots an item can be enhanced in: the class slots (feature 031). Amulet and ring never. */
export const ENHANCEABLE_SLOTS: readonly EquipSlot[] = CLASS_SLOTS

/** How long a freeze lasts (FR-012). */
export const FREEZE_DURATION_MS = 1500

const MINUS_SIGN = "−"

const OPTION_LINES: Record<ItemOptionKind, (value: number) => string> = {
  atkPct: (value) => `+${value}% Attack`,
  hpPct: (value) => `+${value}% Max HP`,
  defPct: (value) => `+${value}% Defense`,
  attackSpeedPct: (value) => `+${value}% Attack speed`,
  moveSpeedPct: (value) => `+${value}% Move speed`,
  pickupRadiusPct: (value) => `+${value}% Pickup radius`,
  critChance: (value) => `+${value} Crit chance`,
  critDmg: (value) => `+${value} Crit damage`,
  lifesteal: (value) => `Lifesteal ${value}%`,
  freezeChance: (value) => `${value}% chance to freeze on hit`,
  goldBonus: (value) => `+${value}% gold`,
  skillCooldown: (value) => `${MINUS_SIGN}${value}% skill cooldown`,
}

/** The player-facing line for one option, for example "+7% Attack". */
export const formatItemOption = (option: ItemOption): string =>
  OPTION_LINES[option.kind](option.value)
