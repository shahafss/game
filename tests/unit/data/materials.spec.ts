import { describe, expect, it } from "vitest"
import {
  MATERIAL_IDS,
  MATERIAL_STACK_SIZE,
  MATERIALS,
  SCROLL_RANK_BY_RARITY,
} from "@/data/materials.config"
import { addMaterials, scrollMaterialFor, toMaterialStacks } from "@/data/materials.rules"
import { RARITIES } from "@/types/item"
import type { MaterialCounts } from "@/types/material"

// Feature 012 T003 (research R1, R2; FR-001, FR-009).
describe("MATERIALS", () => {
  it("lists the six ids in display order", () => {
    expect(MATERIAL_IDS).toEqual([
      "scroll_low",
      "scroll_medium",
      "scroll_high",
      "scroll_highest",
      "enhancement_stone",
      "purity_stone",
    ])
    expect(MATERIALS.map((material) => material.id)).toEqual([...MATERIAL_IDS])
  })

  it("gives every row its texts; scrolls have a rank and stones do not", () => {
    for (const material of MATERIALS) {
      expect(material.name.length, material.id).toBeGreaterThan(0)
      // Feature 025: drawn art replaces the emoji, so a definition has no icon field
      expect("icon" in material, material.id).toBe(false)
      expect(material.description.length, material.id).toBeGreaterThan(0)
      expect(material.uses.length, material.id).toBeGreaterThan(0)
      expect(material.sources.length, material.id).toBeGreaterThan(0)
      if (material.kind === "scroll") {
        expect(material.rank, material.id).toBeDefined()
        expect(material.id).toBe(`scroll_${material.rank}`)
      } else {
        expect(material.rank, material.id).toBeUndefined()
      }
    }
    expect(MATERIALS.filter((material) => material.kind === "scroll")).toHaveLength(4)
  })
})

describe("scroll rank by rarity (FR-001)", () => {
  it("maps the five rarities to the four ranks", () => {
    expect(SCROLL_RANK_BY_RARITY).toEqual({
      common: "low",
      uncommon: "low",
      rare: "medium",
      epic: "high",
      legendary: "highest",
    })
  })

  it("scrollMaterialFor gives the matching material for every rarity", () => {
    const expected = {
      common: "scroll_low",
      uncommon: "scroll_low",
      rare: "scroll_medium",
      epic: "scroll_high",
      legendary: "scroll_highest",
    }
    for (const rarity of RARITIES) {
      expect(scrollMaterialFor(rarity), rarity).toBe(expected[rarity])
    }
  })
})

describe("toMaterialStacks (FR-009)", () => {
  const counts = (stacks: ReturnType<typeof toMaterialStacks>): number[] =>
    stacks.map((stack) => stack.count)

  it("has a stack size of 5", () => {
    expect(MATERIAL_STACK_SIZE).toBe(5)
  })

  it("makes no stack from nothing or zero", () => {
    expect(toMaterialStacks({})).toEqual([])
    expect(toMaterialStacks({ scroll_low: 0 })).toEqual([])
  })

  it("chunks a count into fives with one partial stack last", () => {
    expect(counts(toMaterialStacks({ scroll_low: 12 }))).toEqual([5, 5, 2])
    expect(counts(toMaterialStacks({ scroll_low: 5 }))).toEqual([5])
    expect(counts(toMaterialStacks({ scroll_low: 1 }))).toEqual([1])
    expect(counts(toMaterialStacks({ scroll_low: 13 }))).toEqual([5, 5, 3])
  })

  it("orders by MATERIALS whatever the key order of the input", () => {
    const input: MaterialCounts = {
      purity_stone: 1,
      scroll_highest: 2,
      enhancement_stone: 6,
      scroll_low: 1,
      scroll_high: 1,
      scroll_medium: 1,
    }
    expect(toMaterialStacks(input).map((stack) => stack.material)).toEqual([
      "scroll_low",
      "scroll_medium",
      "scroll_high",
      "scroll_highest",
      "enhancement_stone",
      "enhancement_stone",
      "purity_stone",
    ])
  })

  it("gives unique, stable keys", () => {
    const stacks = toMaterialStacks({ scroll_low: 12, scroll_medium: 6 })
    expect(stacks.map((stack) => stack.key)).toEqual([
      "scroll_low#0",
      "scroll_low#1",
      "scroll_low#2",
      "scroll_medium#0",
      "scroll_medium#1",
    ])
    expect(new Set(stacks.map((stack) => stack.key)).size).toBe(stacks.length)
    // the same input gives the same keys
    expect(toMaterialStacks({ scroll_medium: 6, scroll_low: 12 })).toEqual(stacks)
  })

  it("has at most one partial stack per material, always last", () => {
    for (const count of [0, 1, 4, 5, 6, 9, 10, 11, 23]) {
      const stacks = toMaterialStacks({ enhancement_stone: count })
      const partials = stacks.filter((stack) => stack.count < MATERIAL_STACK_SIZE)
      expect(partials.length).toBeLessThanOrEqual(1)
      if (partials.length === 1) expect(stacks[stacks.length - 1]).toBe(partials[0])
      expect(stacks.reduce((sum, stack) => sum + stack.count, 0)).toBe(count)
    }
  })
})

describe("addMaterials", () => {
  it("sums counts and drops zero keys", () => {
    expect(addMaterials({ scroll_low: 2, purity_stone: 1 }, { scroll_low: 3 })).toEqual({
      scroll_low: 5,
      purity_stone: 1,
    })
    expect(addMaterials({ scroll_low: 2 }, { scroll_low: -2 })).toEqual({})
    expect(addMaterials({}, {})).toEqual({})
  })

  it("does not change its inputs", () => {
    const first: MaterialCounts = { scroll_low: 1 }
    const second: MaterialCounts = { scroll_low: 1 }
    addMaterials(first, second)
    expect(first).toEqual({ scroll_low: 1 })
    expect(second).toEqual({ scroll_low: 1 })
  })
})
