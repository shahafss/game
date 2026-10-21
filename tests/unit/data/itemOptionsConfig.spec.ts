import { describe, expect, it } from "vitest"
import {
  ENHANCEABLE_SLOTS,
  FREEZE_DURATION_MS,
  ITEM_OPTIONS,
  OPTION_COUNT_CHANCES,
  formatItemOption,
} from "@/data/itemOptions.config"
import { CLASS_SET_SLOTS } from "@/data/classSet.rules"
import type { ItemOptionKind } from "@/types/item"

// Feature 011 T004: the option table (spec FR-004, data-model.md "The option table").

type Row = [ItemOptionKind, "stat" | "effect", number, number, number, number]

const EXPECTED_TABLE: readonly Row[] = [
  ["atkPct", "stat", 4, 10, 1, 30],
  ["hpPct", "stat", 4, 10, 1, 30],
  ["defPct", "stat", 4, 10, 1, 30],
  ["attackSpeedPct", "stat", 2, 6, 1, 20],
  ["moveSpeedPct", "stat", 2, 5, 1, 15],
  ["pickupRadiusPct", "stat", 5, 15, 1, 40],
  ["critChance", "effect", 1, 3, 1, 10],
  ["critDmg", "effect", 5, 15, 1, 50],
  ["lifesteal", "effect", 0.5, 1.5, 0.1, 5],
  ["freezeChance", "effect", 2, 5, 1, 15],
  ["goldBonus", "effect", 5, 15, 1, 40],
  ["skillCooldown", "effect", 3, 8, 1, 25],
]

describe("ITEM_OPTIONS", () => {
  it("has exactly the 12 approved rows, in order", () => {
    expect(ITEM_OPTIONS).toHaveLength(EXPECTED_TABLE.length)
    EXPECTED_TABLE.forEach(([kind, group, min, max, step, cap], index) => {
      const row = ITEM_OPTIONS[index]
      expect(row.kind).toBe(kind)
      expect(row.group).toBe(group)
      expect(row.min).toBe(min)
      expect(row.max).toBe(max)
      expect(row.step).toBe(step)
      expect(row.cap).toBe(cap)
    })
  })

  it("has a non-empty label on every row and no duplicate kind", () => {
    for (const row of ITEM_OPTIONS) expect(row.label.length).toBeGreaterThan(0)
    expect(new Set(ITEM_OPTIONS.map((row) => row.kind)).size).toBe(ITEM_OPTIONS.length)
  })
})

describe("option counts, slots and freeze", () => {
  it("OPTION_COUNT_CHANCES is 65/27/8 and sums to 1", () => {
    expect(OPTION_COUNT_CHANCES).toEqual([0.65, 0.27, 0.08])
    const sum = OPTION_COUNT_CHANCES.reduce((total, chance) => total + chance, 0)
    expect(sum).toBeCloseTo(1, 10)
  })

  it("ENHANCEABLE_SLOTS is weapon, armor, helmet, gloves, boots (the class set slots)", () => {
    expect([...ENHANCEABLE_SLOTS]).toEqual(["weapon", "armor", "helmet", "gloves", "boots"])
    expect(ENHANCEABLE_SLOTS).toEqual(CLASS_SET_SLOTS)
  })

  it("a freeze lasts 1.5 s (FR-012)", () => {
    expect(FREEZE_DURATION_MS).toBe(1500)
  })
})

describe("formatItemOption", () => {
  it("writes the player-facing line for each unit style", () => {
    expect(formatItemOption({ kind: "atkPct", value: 7 })).toBe("+7% Attack")
    expect(formatItemOption({ kind: "critChance", value: 2 })).toBe("+2 Crit chance")
    expect(formatItemOption({ kind: "lifesteal", value: 0.8 })).toBe("Lifesteal 0.8%")
    expect(formatItemOption({ kind: "freezeChance", value: 3 })).toBe("3% chance to freeze on hit")
    expect(formatItemOption({ kind: "goldBonus", value: 12 })).toBe("+12% gold")
    expect(formatItemOption({ kind: "skillCooldown", value: 5 })).toBe("−5% skill cooldown")
  })

  it("has a line for every kind in the table", () => {
    for (const row of ITEM_OPTIONS) {
      const line = formatItemOption({ kind: row.kind, value: row.min })
      expect(line).toContain(String(row.min))
    }
  })
})
