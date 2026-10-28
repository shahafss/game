import { describe, expect, it } from "vitest"
import {
  applyGoldBonus,
  applyItemOptionsToStats,
  computeItemOptionTotals,
  computeRunEffects,
  effectiveSkillCooldownMs,
  hasDropOptions,
  hasOptions,
  isEnhanceable,
  lifestealHeal,
  rollFreeze,
  rollItemOptions,
} from "@/data/itemOptions.rules"
import type { ItemOptionTotals } from "@/data/itemOptions.rules"
import { ITEM_OPTIONS } from "@/data/itemOptions.config"
import { createRng, deriveSeed } from "@/data/rng"
import { createItem } from "@/data/itemFactory"
import { toItemId } from "@/types/ids"
import { BASE_CHARACTER_STATS } from "@/types/character"
import type { ItemId } from "@/types/ids"
import type { EquipSlot, Item, ItemOption, ItemOptionKind } from "@/types/item"

// Feature 011 T004: the roll, the totals and the pure effect rules (research R2, R3, R4).

const scripted = (draws: readonly number[]) => {
  let index = 0
  const used: number[] = []
  const rng = () => {
    const value = draws[index] ?? 0.5
    index++
    used.push(value)
    return value
  }
  return { rng, used, count: () => index }
}

const counting = () => {
  let count = 0
  return {
    rng: () => {
      count++
      return 0.5
    },
    count: () => count,
  }
}

const ZERO_TOTALS: ItemOptionTotals = {
  atkPct: 0,
  hpPct: 0,
  defPct: 0,
  attackSpeedPct: 0,
  moveSpeedPct: 0,
  pickupRadiusPct: 0,
  critChance: 0,
  critDmg: 0,
  lifesteal: 0,
  freezeChance: 0,
  goldBonus: 0,
  skillCooldown: 0,
}

const totalsWith = (values: Partial<ItemOptionTotals>): ItemOptionTotals => ({
  ...ZERO_TOTALS,
  ...values,
})

describe("rollItemOptions draws", () => {
  it("draws exactly 1 + 2 x count numbers", () => {
    const expectations: [number, number][] = [
      [0.1, 3],
      [0.7, 5],
      [0.95, 7],
    ]
    for (const [countDraw, expectedDraws] of expectations) {
      const stream = scripted([countDraw])
      const { options, rolls } = rollItemOptions(stream.rng)
      expect(stream.count()).toBe(expectedDraws)
      expect(rolls).toHaveLength(expectedDraws)
      expect(options).toHaveLength((expectedDraws - 1) / 2)
    }
  })

  it("maps the count draw to 1, 2 or 3 options at the 65% and 92% edges", () => {
    expect(rollItemOptions(scripted([0.64]).rng).options).toHaveLength(1)
    expect(rollItemOptions(scripted([0.65]).rng).options).toHaveLength(2)
    expect(rollItemOptions(scripted([0.91]).rng).options).toHaveLength(2)
    expect(rollItemOptions(scripted([0.92]).rng).options).toHaveLength(3)
  })

  it("picks the kind by index among the kinds not taken yet and the value on the grid", () => {
    const first = rollItemOptions(scripted([0.1, 0, 0.5]).rng)
    expect(first.options).toEqual([{ kind: "atkPct", value: 7 }])
    expect(first.rolls).toEqual([0.1, 0, 0.5])

    // Last kind, then the first kind again is not possible: draw 0 now picks the next free kind.
    const two = rollItemOptions(scripted([0.7, 0.999, 0, 0, 0.999]).rng)
    expect(two.options).toEqual([
      { kind: "skillCooldown", value: 3 },
      { kind: "atkPct", value: 10 },
    ])
    const same = rollItemOptions(scripted([0.7, 0, 0, 0, 0]).rng)
    expect(same.options.map((option) => option.kind)).toEqual(["atkPct", "hpPct"])
  })

  it("draws the value across min..max: 0 gives min, 0.999 gives max", () => {
    const low = rollItemOptions(scripted([0.1, 8 / 12 + 0.001, 0]).rng)
    expect(low.options).toEqual([{ kind: "lifesteal", value: 0.5 }])
    const high = rollItemOptions(scripted([0.1, 8 / 12 + 0.001, 0.999]).rng)
    expect(high.options).toEqual([{ kind: "lifesteal", value: 1.5 }])
  })

  it("keeps lifesteal on a 0.1 grid with one decimal and no float drift", () => {
    const lifestealIndex = ITEM_OPTIONS.findIndex((row) => row.kind === "lifesteal")
    const kindDraw = (lifestealIndex + 0.5) / ITEM_OPTIONS.length
    const seen = new Set<number>()
    for (let step = 0; step < 11; step++) {
      const valueDraw = (step + 0.5) / 11
      const { options } = rollItemOptions(scripted([0.1, kindDraw, valueDraw]).rng)
      expect(options[0].kind).toBe("lifesteal")
      const value = options[0].value
      seen.add(value)
      expect(Number(value.toFixed(1))).toBe(value)
      expect(value).toBeGreaterThanOrEqual(0.5)
      expect(value).toBeLessThanOrEqual(1.5)
    }
    expect([...seen].sort((a, b) => a - b)).toEqual([
      0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.1, 1.2, 1.3, 1.4, 1.5,
    ])
  })
})

describe("rollItemOptions distribution (SC-001)", () => {
  it("matches the approved table over 10,000 rolls", () => {
    // deriveSeed needs a 32-hex base seed; the label names the check.
    const rng = createRng(deriveSeed("0123456789abcdef0123456789abcdef", "sc001:options")).next
    const countShares = [0, 0, 0]
    const kindCounts = new Map<ItemOptionKind, number>()
    let totalOptions = 0
    const rolls = 10_000
    for (let roll = 0; roll < rolls; roll++) {
      const { options } = rollItemOptions(rng)
      countShares[options.length - 1]++
      const kinds = new Set<ItemOptionKind>()
      for (const option of options) {
        const definition = ITEM_OPTIONS.find((row) => row.kind === option.kind)
        expect(definition).toBeDefined()
        if (!definition) continue
        expect(option.value).toBeGreaterThanOrEqual(definition.min)
        expect(option.value).toBeLessThanOrEqual(definition.max)
        const steps = Math.round((option.value - definition.min) / definition.step)
        expect(Math.abs(definition.min + steps * definition.step - option.value)).toBeLessThan(1e-9)
        expect(kinds.has(option.kind)).toBe(false)
        kinds.add(option.kind)
        kindCounts.set(option.kind, (kindCounts.get(option.kind) ?? 0) + 1)
        totalOptions++
      }
    }
    expect(Math.abs((countShares[0] / rolls) * 100 - 65)).toBeLessThanOrEqual(1)
    expect(Math.abs((countShares[1] / rolls) * 100 - 27)).toBeLessThanOrEqual(1)
    expect(Math.abs((countShares[2] / rolls) * 100 - 8)).toBeLessThanOrEqual(1)
    for (const row of ITEM_OPTIONS) {
      const share = ((kindCounts.get(row.kind) ?? 0) / totalOptions) * 100
      expect(Math.abs(share - 100 / 12)).toBeLessThanOrEqual(1)
    }
  })
})

describe("isEnhanceable and hasOptions", () => {
  const make = (baseId: string): Item =>
    createItem({ id: toItemId(`id-${baseId}`), baseId, rarity: "common" })

  it("is true for the 5 class set slots and false for amulet and ring", () => {
    const slots: EquipSlot[] = ["weapon", "armor", "helmet", "gloves", "boots"]
    for (const slot of slots) {
      expect(isEnhanceable({ ...make("dex_sword"), slot })).toBe(true)
    }
    expect(isEnhanceable({ ...make("dex_sword"), slot: "amulet" })).toBe(false)
    expect(isEnhanceable({ ...make("dex_sword"), slot: "ring" })).toBe(false)
  })

  it("hasOptions is false for absent and empty, true for one or more", () => {
    const item = make("dex_sword")
    expect(hasOptions(item)).toBe(false)
    expect(hasOptions({ ...item, options: [] })).toBe(false)
    expect(hasOptions({ ...item, options: [{ kind: "atkPct", value: 5 }] })).toBe(true)
  })
})

describe("computeItemOptionTotals", () => {
  const withOptions = (id: string, options: readonly ItemOption[]): Item => ({
    ...createItem({ id: toItemId(id), baseId: "dex_sword", rarity: "common" }),
    options,
  })

  it("sums only equipped items and ignores unequipped ones", () => {
    const worn = withOptions("worn", [
      { kind: "atkPct", value: 7 },
      { kind: "lifesteal", value: 0.8 },
    ])
    const other = withOptions("other", [{ kind: "atkPct", value: 9 }])
    const loose = withOptions("loose", [{ kind: "goldBonus", value: 12 }])
    const equipped: Partial<Record<EquipSlot, ItemId>> = {
      weapon: worn.id,
      armor: other.id,
    }
    const totals = computeItemOptionTotals([worn, other, loose], equipped)
    expect(totals.atkPct).toBe(16)
    expect(totals.lifesteal).toBe(0.8)
    expect(totals.goldBonus).toBe(0)
  })

  it("adds lifesteal without float drift and caps it at 5", () => {
    const pieces = ["weapon", "armor", "helmet", "gloves", "boots"] as const
    const items = pieces.map((_, index) =>
      withOptions(`life-${index}`, [{ kind: "lifesteal", value: 1.5 }])
    )
    const equipped: Partial<Record<EquipSlot, ItemId>> = {}
    pieces.forEach((slot, index) => {
      equipped[slot] = items[index].id
    })
    expect(computeItemOptionTotals(items, equipped).lifesteal).toBe(5)

    const first3 = computeItemOptionTotals(items.slice(0, 3), {
      weapon: items[0].id,
      armor: items[1].id,
      helmet: items[2].id,
    })
    expect(first3.lifesteal).toBe(4.5)

    const tenths = [0.1, 0.2, 0.3].map((value, index) =>
      withOptions(`tenth-${index}`, [{ kind: "lifesteal", value }])
    )
    const drift = computeItemOptionTotals(tenths, {
      weapon: tenths[0].id,
      armor: tenths[1].id,
      helmet: tenths[2].id,
    })
    expect(drift.lifesteal).toBe(0.6)
  })

  it("caps every kind at its table cap", () => {
    const pieces = ["weapon", "armor", "helmet", "gloves", "boots"] as const
    const equipped: Partial<Record<EquipSlot, ItemId>> = {}
    const items = pieces.map((slot, index) => {
      const item = withOptions(
        `max-${index}`,
        ITEM_OPTIONS.map((row) => ({ kind: row.kind, value: row.max }))
      )
      equipped[slot] = item.id
      return item
    })
    const totals = computeItemOptionTotals(items, equipped)
    for (const row of ITEM_OPTIONS) expect(totals[row.kind]).toBeLessThanOrEqual(row.cap)
  })

  it("is all zero for items without options", () => {
    const plain = createItem({ id: toItemId("plain"), baseId: "dex_sword", rarity: "common" })
    expect(computeItemOptionTotals([plain], { weapon: plain.id })).toEqual(ZERO_TOTALS)
  })
})

describe("applyItemOptionsToStats", () => {
  it("raises a stat by its percentage", () => {
    const stats = { ...BASE_CHARACTER_STATS, atk: 50 }
    expect(applyItemOptionsToStats(stats, totalsWith({ atkPct: 10 })).atk).toBe(55)
  })

  it("adds crit points as fractions and rounds to 2 decimals", () => {
    const stats = { ...BASE_CHARACTER_STATS, critChance: 0.05, critDmg: 1.5 }
    const result = applyItemOptionsToStats(stats, totalsWith({ critChance: 3, critDmg: 15 }))
    expect(result.critChance).toBe(0.08)
    expect(result.critDmg).toBe(1.65)
  })

  it("rounds a percentage result to 2 decimals", () => {
    const stats = { ...BASE_CHARACTER_STATS, hp: 133 }
    expect(applyItemOptionsToStats(stats, totalsWith({ hpPct: 7 })).hp).toBe(142.31)
  })

  it("applies each stat kind to its own stat", () => {
    const stats = {
      ...BASE_CHARACTER_STATS,
      atk: 100,
      hp: 100,
      def: 100,
      attackSpeed: 100,
      moveSpeed: 100,
      pickupRadius: 100,
    }
    const result = applyItemOptionsToStats(
      stats,
      totalsWith({
        atkPct: 1,
        hpPct: 2,
        defPct: 3,
        attackSpeedPct: 4,
        moveSpeedPct: 5,
        pickupRadiusPct: 6,
      })
    )
    expect([
      result.atk,
      result.hp,
      result.def,
      result.attackSpeed,
      result.moveSpeed,
      result.pickupRadius,
    ]).toEqual([101, 102, 103, 104, 105, 106])
  })

  it("leaves the stats exactly as they were when there are no options", () => {
    const stats = { ...BASE_CHARACTER_STATS, atk: 33.333, hp: 120.457 }
    expect(applyItemOptionsToStats(stats, ZERO_TOTALS)).toEqual(stats)
  })

  it("does not change the effect-only totals (lifesteal, freeze, gold, cooldown)", () => {
    const stats = { ...BASE_CHARACTER_STATS }
    const result = applyItemOptionsToStats(
      stats,
      totalsWith({ lifesteal: 2, freezeChance: 5, goldBonus: 10, skillCooldown: 5 })
    )
    expect(result).toEqual(stats)
  })
})

describe("run effects", () => {
  it("computeRunEffects turns percent totals into fractions", () => {
    expect(
      computeRunEffects(
        totalsWith({ lifesteal: 0.8, freezeChance: 15, goldBonus: 40, skillCooldown: 25 })
      )
    ).toEqual({
      lifesteal: 0.008,
      freezeChance: 0.15,
      goldBonus: 0.4,
      skillCooldownReduction: 0.25,
    })
  })

  it("lifestealHeal is damage x lifesteal, unrounded", () => {
    expect(lifestealHeal(200, 0.01)).toBe(2)
    expect(lifestealHeal(30, 0.01)).toBeCloseTo(0.3, 10)
    expect(lifestealHeal(30, 0)).toBe(0)
  })

  it("rollFreeze draws nothing when the chance is 0, and compares the roll otherwise", () => {
    const none = counting()
    expect(rollFreeze(none.rng, 0)).toBe(false)
    expect(none.count()).toBe(0)

    const low = scripted([0.1])
    expect(rollFreeze(low.rng, 0.15)).toBe(true)
    expect(low.count()).toBe(1)
    expect(rollFreeze(scripted([0.15]).rng, 0.15)).toBe(false)
    expect(rollFreeze(scripted([0.2]).rng, 0.15)).toBe(false)
  })

  it("effectiveSkillCooldownMs shortens the cooldown and rounds", () => {
    expect(effectiveSkillCooldownMs(5000, 0.25)).toBe(3750)
    expect(effectiveSkillCooldownMs(5000, 0)).toBe(5000)
    expect(effectiveSkillCooldownMs(3333, 0.25)).toBe(2500)
  })

  it("applyGoldBonus multiplies and rounds", () => {
    expect(applyGoldBonus(101, 0.4)).toBe(141)
    expect(applyGoldBonus(100, 0)).toBe(100)
  })
})

// Feature 014 T002 (research R1-R3; FR-002-FR-004): drop options are a second, permanent group.
describe("drop options (feature 014)", () => {
  const SEED = "0123456789abcdef0123456789abcdef"

  it("rollItemOptions never returns an excluded kind and still draws 1 + 2 x count numbers", () => {
    const excluded: ItemOptionKind[] = ["atkPct", "hpPct", "defPct"]
    for (let index = 0; index < 10_000; index++) {
      const next = createRng(deriveSeed(SEED, String(index))).next
      let drawn = 0
      const counting = () => {
        drawn++
        return next()
      }
      const { options } = rollItemOptions(counting, excluded)
      expect(drawn).toBe(1 + 2 * options.length)
      for (const option of options) expect(excluded).not.toContain(option.kind)
    }
  })

  it("with no exclusions rolls what it rolled before (guarding)", () => {
    for (let index = 0; index < 200; index++) {
      const first = rollItemOptions(createRng(deriveSeed(SEED, String(index))).next)
      const second = rollItemOptions(createRng(deriveSeed(SEED, String(index))).next, [])
      expect(second).toEqual(first)
    }
  })

  it("hasDropOptions is true only for a non-empty dropOptions", () => {
    const item = createItem({ id: toItemId("drop"), baseId: "dex_sword", rarity: "common" })
    expect(hasDropOptions(item)).toBe(false)
    expect(hasDropOptions({ ...item, dropOptions: [] })).toBe(false)
    expect(hasDropOptions({ ...item, dropOptions: [{ kind: "atkPct", value: 5 }] })).toBe(true)
  })

  it("hasOptions ignores dropOptions", () => {
    const item = createItem({ id: toItemId("drop"), baseId: "dex_sword", rarity: "common" })
    expect(hasOptions({ ...item, dropOptions: [{ kind: "atkPct", value: 5 }] })).toBe(false)
  })

  it("totals sum options and dropOptions of worn items, then cap the sum", () => {
    const base = createItem({ id: toItemId("worn"), baseId: "dex_sword", rarity: "common" })
    const worn: Item = {
      ...base,
      options: [{ kind: "atkPct", value: 15 }],
      dropOptions: [{ kind: "hpPct", value: 20 }],
    }
    const second: Item = {
      ...base,
      id: toItemId("worn-2"),
      slot: "armor",
      dropOptions: [{ kind: "atkPct", value: 20 }],
    }
    const loose: Item = {
      ...base,
      id: toItemId("loose"),
      dropOptions: [{ kind: "goldBonus", value: 12 }],
    }
    const totals = computeItemOptionTotals([worn, second, loose], {
      weapon: worn.id,
      armor: second.id,
    })
    expect(totals.atkPct).toBe(30) // drop 20 + stone 15 = 35, capped at 30
    expect(totals.hpPct).toBe(20)
    expect(totals.goldBonus).toBe(0)
  })
})
