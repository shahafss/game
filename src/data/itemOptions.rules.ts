// Item option rules (feature 011, research R2, R3, R4). Pure: the client, the server and the run
// all use these functions, so a hero's stats and effects agree everywhere.
import type { ItemId } from "@/types/ids"
import type { CharacterStats, RunEffects } from "@/types/character"
import type { EquipSlot, Item, ItemOption, ItemOptionKind } from "@/types/item"
import type { Rng } from "@/data/rng"
import { ENHANCEABLE_SLOTS, ITEM_OPTIONS, OPTION_COUNT_CHANCES } from "@/data/itemOptions.config"

/** The summed value of each option kind over a hero's equipped items, each at most its cap. */
export type ItemOptionTotals = Record<ItemOptionKind, number>

const PERCENT = 100
const EFFECT_DECIMALS = 4
const STAT_DECIMALS = 2

const decimalsOf = (step: number): number => (String(step).split(".")[1] ?? "").length

const roundTo = (value: number, decimals: number): number => {
  const factor = 10 ** decimals
  return Math.round(value * factor) / factor
}

/** True for the slots a stone can enhance (weapon, armor, helmet, gloves, boots). */
export const isEnhanceable = (item: Item): boolean => ENHANCEABLE_SLOTS.includes(item.slot)

/** True when the item carries at least one stone option (drop options are not counted). */
export const hasOptions = (item: Item): boolean => (item.options?.length ?? 0) > 0

/** True when the item carries at least one drop option (feature 014). */
export const hasDropOptions = (item: Item): boolean => (item.dropOptions?.length ?? 0) > 0

/** The number of options for a count draw: 1, 2 or 3 at 65%, 27% and 8%. */
const optionCountFor = (draw: number): number => {
  let threshold = 0
  for (let index = 0; index < OPTION_COUNT_CHANCES.length; index++) {
    threshold = roundTo(threshold + OPTION_COUNT_CHANCES[index], 10)
    if (draw < threshold) return index + 1
  }
  return OPTION_COUNT_CHANCES.length
}

/** A uniform pick of a position in `size` from a draw in [0, 1). */
const pickIndex = (draw: number, size: number): number =>
  Math.min(size - 1, Math.floor(draw * size))

/**
 * Rolls the options of one enhancement: one draw for the count, then for each option one draw for
 * the kind (uniform over the kinds not taken yet, so never twice) and one for the value (uniform
 * over the grid from min to max). Draws exactly `1 + 2 x count` numbers; `rolls` lists them in
 * order so the server can record them. `excludedKinds` are left out of the kind pool before the first
 * kind draw (feature 014: a stone never rolls a kind the item's drop options have); the number of
 * draws does not change.
 */
export const rollItemOptions = (
  rng: Rng,
  excludedKinds: readonly ItemOptionKind[] = []
): { options: ItemOption[]; rolls: number[] } => {
  const rolls: number[] = []
  const draw = (): number => {
    const value = rng()
    rolls.push(value)
    return value
  }
  const count = optionCountFor(draw())
  const remaining = ITEM_OPTIONS.filter((definition) => !excludedKinds.includes(definition.kind))
  const options: ItemOption[] = []
  for (let slot = 0; slot < count; slot++) {
    const [definition] = remaining.splice(pickIndex(draw(), remaining.length), 1)
    const gridSize = Math.round((definition.max - definition.min) / definition.step) + 1
    const gridIndex = pickIndex(draw(), gridSize)
    const value = roundTo(definition.min + gridIndex * definition.step, decimalsOf(definition.step))
    options.push({ kind: definition.kind, value })
  }
  return { options, rolls }
}

const emptyTotals = (): ItemOptionTotals => {
  const totals = {} as ItemOptionTotals
  for (const definition of ITEM_OPTIONS) totals[definition.kind] = 0
  return totals
}

/** Sums the stone and drop options of the equipped items per kind and caps each kind. Unequipped items add nothing. */
export const computeItemOptionTotals = (
  inventory: readonly Item[],
  equipped: Partial<Record<EquipSlot, ItemId>>
): ItemOptionTotals => {
  const totals = emptyTotals()
  const wornIds = new Set<ItemId>()
  for (const itemId of Object.values(equipped)) {
    if (itemId) wornIds.add(itemId)
  }
  for (const item of inventory) {
    if (!wornIds.has(item.id)) continue
    for (const option of [...(item.options ?? []), ...(item.dropOptions ?? [])]) {
      totals[option.kind] += option.value
    }
  }
  for (const definition of ITEM_OPTIONS) {
    const sum = roundTo(totals[definition.kind], decimalsOf(definition.step))
    totals[definition.kind] = Math.min(sum, definition.cap)
  }
  return totals
}

/**
 * Applies the stat options last: percent options multiply their stat, crit points add as
 * fractions. A stat an option changed is rounded to 2 decimals; the others stay as they were.
 */
export const applyItemOptionsToStats = (
  stats: CharacterStats,
  totals: ItemOptionTotals
): CharacterStats => {
  const scaled = (value: number, percent: number): number =>
    percent === 0 ? value : roundTo(value * (1 + percent / PERCENT), STAT_DECIMALS)
  const added = (value: number, points: number): number =>
    points === 0 ? value : roundTo(value + points / PERCENT, STAT_DECIMALS)
  return {
    atk: scaled(stats.atk, totals.atkPct),
    hp: scaled(stats.hp, totals.hpPct),
    def: scaled(stats.def, totals.defPct),
    moveSpeed: scaled(stats.moveSpeed, totals.moveSpeedPct),
    attackSpeed: scaled(stats.attackSpeed, totals.attackSpeedPct),
    critChance: added(stats.critChance, totals.critChance),
    critDmg: added(stats.critDmg, totals.critDmg),
    pickupRadius: scaled(stats.pickupRadius, totals.pickupRadiusPct),
  }
}

/** The run effects (as fractions) for a hero's option totals. */
export const computeRunEffects = (totals: ItemOptionTotals): RunEffects => ({
  lifesteal: roundTo(totals.lifesteal / PERCENT, EFFECT_DECIMALS),
  freezeChance: roundTo(totals.freezeChance / PERCENT, EFFECT_DECIMALS),
  goldBonus: roundTo(totals.goldBonus / PERCENT, EFFECT_DECIMALS),
  skillCooldownReduction: roundTo(totals.skillCooldown / PERCENT, EFFECT_DECIMALS),
})

/** The heal for a hit: the damage dealt times the lifesteal fraction, unrounded. */
export const lifestealHeal = (damageDealt: number, lifesteal: number): number =>
  damageDealt * lifesteal

/** Whether a hit freezes. Draws nothing when there is no chance, so other streams stay put. */
export const rollFreeze = (rng: Rng, chance: number): boolean => {
  if (chance <= 0) return false
  return rng() < chance
}

/** The special skill's cooldown after the reduction. */
export const effectiveSkillCooldownMs = (baseMs: number, reduction: number): number =>
  Math.round(baseMs * (1 - reduction))

/** Gold after the more-gold bonus, rounded. */
export const applyGoldBonus = (gold: number, bonus: number): number =>
  Math.round(gold * (1 + bonus))
