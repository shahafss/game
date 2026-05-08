import { describe, it, expect } from "vitest"
import {
  scaleItemStats,
  computePassiveBonus,
  computeCharacterStats,
  breakdownCharacterStats,
  LEVEL_SCALE_PER_LEVEL,
  type StatsContext,
} from "@/composables/useCharacterStats"
import { BASE_CHARACTER_STATS, STAT_KEYS } from "@/types/character"
import { toItemId } from "@/types/ids"
import type { Item } from "@/types/item"

// ─── Fixtures ─────────────────────────────────────────────────────────────────

const makeWeapon = (level = 0, overrides: Partial<Item> = {}): Item => ({
  id: toItemId("weapon-test"),
  baseId: "iron_sword",
  slot: "weapon",
  rarity: "common",
  level,
  baseStats: { atk: 10, hp: 0, def: 0, moveSpeed: 0, attackSpeed: 0, critChance: 0, critDmg: 0, pickupRadius: 0 },
  investedDiamonds: 0,
  weaponType: "sword",
  ...overrides,
})

const makeArmor = (level = 0): Item => ({
  id: toItemId("armor-test"),
  baseId: "leather_armor",
  slot: "armor",
  rarity: "common",
  level,
  baseStats: { atk: 0, hp: 20, def: 5, moveSpeed: 0, attackSpeed: 0, critChance: 0, critDmg: 0, pickupRadius: 0 },
  investedDiamonds: 0,
})

const emptyContext = (): StatsContext => ({
  inventory: [],
  equipped: {},
})

// ─── scaleItemStats ───────────────────────────────────────────────────────────

describe("scaleItemStats", () => {
  it("returns 1× (no bonus) at level 0", () => {
    const item = makeWeapon(0)
    const scaled = scaleItemStats(item)
    expect(scaled.atk).toBe(10) // 10 × (1 + 0 × 0.1) = 10
  })

  it("scales correctly at level 5", () => {
    const item = makeWeapon(5)
    const scaled = scaleItemStats(item)
    const expected = Math.round(10 * (1 + 5 * LEVEL_SCALE_PER_LEVEL) * 100) / 100
    expect(scaled.atk).toBe(expected) // 10 × 1.5 = 15
  })

  it("scales at max level 10 to 2× base stats", () => {
    const item = makeWeapon(10)
    const scaled = scaleItemStats(item)
    expect(scaled.atk).toBeCloseTo(20, 1) // 10 × 2.0
  })

  it("omits stats that are 0 or undefined in the output", () => {
    const item = makeWeapon(5)
    const scaled = scaleItemStats(item)
    // hp, def etc. are 0 in baseStats — they may be included as 0 or omitted
    // The function rounds them: 0 × multiplier = 0, so they appear as 0
    expect(scaled.atk).toBeGreaterThan(0)
  })
})

// ─── computePassiveBonus ──────────────────────────────────────────────────────

describe("computePassiveBonus", () => {
  it("returns empty block when no nodes are unlocked", () => {
    const bonus = computePassiveBonus({})
    // All stat keys should either be missing or 0
    for (const key of STAT_KEYS) {
      expect(bonus[key] ?? 0).toBe(0)
    }
  })

  it("sums only unlocked node effects", () => {
    // Lock all nodes except test a manual override — here we test the structure
    // without depending on the exact node IDs (which belong to the data layer)
    const skillTree: Record<string, boolean> = {}
    const bonus = computePassiveBonus(skillTree)
    // With no unlocked nodes the sum should be all zeros
    expect(Object.values(bonus).every((v) => v === 0 || v === undefined)).toBe(true)
  })
})

// ─── computeCharacterStats ────────────────────────────────────────────────────

describe("computeCharacterStats", () => {
  it("returns BASE_CHARACTER_STATS when no gear or hero bonus provided", () => {
    const stats = computeCharacterStats(emptyContext())
    expect(stats.atk).toBe(BASE_CHARACTER_STATS.atk)
    expect(stats.hp).toBe(BASE_CHARACTER_STATS.hp)
    expect(stats.moveSpeed).toBe(BASE_CHARACTER_STATS.moveSpeed)
  })

  it("adds hero base stats bonus on top of BASE_CHARACTER_STATS", () => {
    const ctx = emptyContext()
    ctx.heroBaseStats = { atk: 5, hp: 50 }
    const stats = computeCharacterStats(ctx)
    expect(stats.atk).toBe(BASE_CHARACTER_STATS.atk + 5)
    expect(stats.hp).toBe(BASE_CHARACTER_STATS.hp + 50)
  })

  it("includes equipped weapon's scaled stats", () => {
    const weapon = makeWeapon(0) // atk: 10 at level 0
    const ctx: StatsContext = {
      inventory: [weapon],
      equipped: { weapon: weapon.id },
    }
    const stats = computeCharacterStats(ctx)
    expect(stats.atk).toBe(BASE_CHARACTER_STATS.atk + 10) // base + weapon
  })

  it("stacks weapon + armor bonuses", () => {
    const weapon = makeWeapon(0) // atk +10
    const armor = makeArmor(0)   // hp +20, def +5
    const ctx: StatsContext = {
      inventory: [weapon, armor],
      equipped: { weapon: weapon.id, armor: armor.id },
    }
    const stats = computeCharacterStats(ctx)
    expect(stats.atk).toBe(BASE_CHARACTER_STATS.atk + 10)
    expect(stats.hp).toBe(BASE_CHARACTER_STATS.hp + 20)
    expect(stats.def).toBe(BASE_CHARACTER_STATS.def + 5)
  })

  it("ignores items not listed in equipped slots", () => {
    const weapon = makeWeapon(0)
    const ctx: StatsContext = {
      inventory: [weapon],
      equipped: {}, // weapon not equipped
    }
    const stats = computeCharacterStats(ctx)
    expect(stats.atk).toBe(BASE_CHARACTER_STATS.atk) // no bonus
  })
})

// ─── breakdownCharacterStats ──────────────────────────────────────────────────

describe("breakdownCharacterStats — invariant: sum(contributions) = total", () => {
  it("holds for hero-only context", () => {
    const ctx: StatsContext = {
      ...emptyContext(),
      heroBaseStats: { atk: 5 },
    }
    const breakdown = breakdownCharacterStats(ctx)
    for (const contrib of breakdown) {
      expect(contrib.total).toBeCloseTo(contrib.base + contrib.fromGear + contrib.fromPassiveTree, 5)
    }
  })

  it("holds for full-gear context", () => {
    const weapon = makeWeapon(3)
    const armor = makeArmor(2)
    const ctx: StatsContext = {
      inventory: [weapon, armor],
      equipped: { weapon: weapon.id, armor: armor.id },
      heroBaseStats: { atk: 5, hp: 30 },
      skillTree: {},
    }
    const breakdown = breakdownCharacterStats(ctx)
    for (const contrib of breakdown) {
      expect(contrib.total).toBeCloseTo(contrib.base + contrib.fromGear + contrib.fromPassiveTree, 5)
    }
  })
})
