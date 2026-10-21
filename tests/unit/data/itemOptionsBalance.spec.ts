import { describe, expect, it } from "vitest"
import { ITEM_OPTIONS, OPTION_COUNT_CHANCES } from "@/data/itemOptions.config"
import { computeItemOptionTotals } from "@/data/itemOptions.rules"
import { CLASS_SET_TIERS } from "@/data/classSet.rules"
import { createItem } from "@/data/itemFactory"
import { toItemId } from "@/types/ids"
import type { ItemId } from "@/types/ids"
import type { EquipSlot, ItemOptionKind } from "@/types/item"

// Feature 011 T004: balance check (FR-016, SC-004, research R15).

const SET_PIECES = 5
const expectedOptionsPerItem = OPTION_COUNT_CHANCES.reduce(
  (total, chance, index) => total + chance * (index + 1),
  0
)
const expectedOptionsPerSet = expectedOptionsPerItem * SET_PIECES
const timesPerKind = expectedOptionsPerSet / ITEM_OPTIONS.length

const expectedTotal = (kind: ItemOptionKind): number => {
  const row = ITEM_OPTIONS.find((candidate) => candidate.kind === kind)
  if (!row) throw new Error(`Unknown kind ${kind}`)
  return timesPerKind * ((row.min + row.max) / 2)
}

describe("expected option counts", () => {
  it("is 1.43 options per item and 7.15 per 5-piece set", () => {
    expect(expectedOptionsPerItem).toBeCloseTo(1.43, 5)
    expect(expectedOptionsPerSet).toBeCloseTo(7.15, 5)
  })

  it("is about 0.596 of each kind per set", () => {
    expect(timesPerKind).toBeCloseTo(0.596, 3)
  })
})

describe("expected totals of a fully enhanced set (FR-016)", () => {
  it("matches the stat figures within 0.1", () => {
    expect(expectedTotal("atkPct")).toBeCloseTo(4.2, 1)
    expect(expectedTotal("hpPct")).toBeCloseTo(4.2, 1)
    expect(expectedTotal("defPct")).toBeCloseTo(4.2, 1)
    expect(expectedTotal("attackSpeedPct")).toBeCloseTo(2.4, 1)
    expect(expectedTotal("moveSpeedPct")).toBeCloseTo(2.1, 1)
    expect(expectedTotal("pickupRadiusPct")).toBeCloseTo(6.0, 1)
  })

  it("matches the effect figures within 0.1", () => {
    expect(expectedTotal("critChance")).toBeCloseTo(1.2, 1)
    expect(expectedTotal("critDmg")).toBeCloseTo(6.0, 1)
    expect(expectedTotal("lifesteal")).toBeCloseTo(0.6, 1)
    expect(expectedTotal("freezeChance")).toBeCloseTo(2.1, 1)
    expect(expectedTotal("goldBonus")).toBeCloseTo(6.0, 1)
    expect(expectedTotal("skillCooldown")).toBeCloseTo(3.3, 1)
  })

  it("keeps every stat total at or below the class set's 16% of total stats (SC-004)", () => {
    const classSetPercent = 16
    const fullSetBonus = CLASS_SET_TIERS[0].bonus
    expect(fullSetBonus).toBe(0.3)
    for (const row of ITEM_OPTIONS.filter((candidate) => candidate.group === "stat")) {
      expect(expectedTotal(row.kind)).toBeLessThanOrEqual(classSetPercent)
    }
  })
})

describe("worst case", () => {
  it("never exceeds the cap when all 5 items carry the same kind at its maximum", () => {
    const slots: EquipSlot[] = ["weapon", "armor", "helmet", "gloves", "boots"]
    for (const row of ITEM_OPTIONS) {
      const equipped: Partial<Record<EquipSlot, ItemId>> = {}
      const items = slots.map((slot, index) => {
        const item = {
          ...createItem({
            id: toItemId(`${row.kind}-${index}`),
            baseId: "dex_sword",
            rarity: "common",
          }),
          options: [{ kind: row.kind, value: row.max }],
        }
        equipped[slot] = item.id
        return item
      })
      const totals = computeItemOptionTotals(items, equipped)
      expect(totals[row.kind]).toBeLessThanOrEqual(row.cap)
    }
  })
})
