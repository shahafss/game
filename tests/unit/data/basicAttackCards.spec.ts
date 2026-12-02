import { describe, expect, it } from "vitest"
import {
  ARROW_HOMING_DELAY_MS,
  ARROW_HOMING_TURN_GROWTH_DEG_PER_S2,
  ARROW_HOMING_TURN_START_DEG_PER_S,
  ARROW_LANE_MIN_TARGET_PX,
  ARROW_LANE_SPACING_PX,
  ARROW_SIDE_STEP_DEG,
  BOW_SHAPES,
  HERO_ARROW_OFFSET_PX,
  MAX_BOW_ARROWS,
  MAX_PUSH_CHANCE,
  STAFF_SHAPES,
  SWORD_SHAPES,
  TRINITY_SLASHES,
  basicCardFor,
  runBasicCardKey,
  shapeLevel,
  swordSlashPoolSizes,
} from "@/data/basicAttackCards.config"
import * as basicAttackCards from "@/data/basicAttackCards.config"
import { BASIC_ATTACK_CONFIG } from "@/data/basicAttack.config"
import { INFERNO_EMBER_POOL_SIZE, INFERNO_SHADOW_POOL_SIZE } from "@/data/effectArt.config"
import { BASE_POWER, heroCombatStats, heroStats } from "@/data/combatBalance.rules"
import type { WeaponType } from "@/types/item"

// Feature 040 T003 (data-model §3, research R5 and R9, spec FR-016, SC-003).

describe("shape tables", () => {
  // Feature 040 Revision 1 (FR-012a, research R16): a look name replaces the purple tint; only
  // level 5 (Void Storm) has the "void" look, the other rows keep today's cyan ("plain").
  it("Mage rows: 1x1, 1x2, 1x3, 2x3, 3x4 (the void look at level 5 only)", () => {
    expect(STAFF_SHAPES.map((row) => [row.bolts, row.hitsPerBolt])).toEqual([
      [1, 1],
      [1, 2],
      [1, 3],
      [2, 3],
      [3, 4],
    ])
    expect(STAFF_SHAPES.map((row) => row.look)).toEqual([
      "plain",
      "plain",
      "plain",
      "plain",
      "void",
    ])
  })

  it("Mage rows carry no tint any more (feature 040 Revision 1)", () => {
    for (const row of STAFF_SHAPES) expect("tint" in row).toBe(false)
  })

  // Feature 040 Revision 1 (FR-015a, research R17): a look name replaces the golden tint; only
  // level 5 (Hunter's Volley) has the "volley" look (gold comet + sparkles).
  it("Archer rows: arrows / pierce 1/0, 2/0, 3/0, 3/1, 5/3 (the volley look at level 5 only)", () => {
    expect(BOW_SHAPES.map((row) => [row.arrows, row.piercing])).toEqual([
      [1, 0],
      [2, 0],
      [3, 0],
      [3, 1],
      [5, 3],
    ])
    expect(BOW_SHAPES.map((row) => row.look)).toEqual([
      "plain",
      "plain",
      "plain",
      "plain",
      "volley",
    ])
  })

  it("Archer rows carry no tint any more (feature 040 Revision 1)", () => {
    for (const row of BOW_SHAPES) expect("tint" in row).toBe(false)
  })

  // Feature 040 Revision 1 (FR-017a, FR-017b, research R18): the Warrior was unbeatable at levels 4
  // and 5, so the reach stays at most x1.15 (was x1.35 at level 4 and x1.5 at level 5) and a
  // push chance per enemy hit replaces the push distance (was 24/24/24/36/48 px on every hit; the
  // distance is now always the sword's 24 px).
  it("Warrior rows: arc, reach, back slash, push chance (research R18)", () => {
    expect(
      SWORD_SHAPES.map((row) => [row.arcDeg, row.reachScale, row.backSlash, row.pushChance])
    ).toEqual([
      [90, 1.0, false, 0.3],
      [130, 1.15, false, 0.35],
      [130, 1.15, true, 0.4],
      [130, 1.15, true, 0.45],
      [360, 1.15, false, 0.5],
    ])
  })

  // Feature 040 Revision 2 (FR-019a, research R20): a look name per row; only level 5 (Trinity
  // Slash) has the "inferno" look, the other rows keep today's orange fire slash ("plain").
  it("Warrior rows: the inferno look at level 5 only (feature 040 Revision 2)", () => {
    expect(SWORD_SHAPES.map((row) => row.look)).toEqual([
      "plain",
      "plain",
      "plain",
      "plain",
      "inferno",
    ])
  })

  it("Warrior rows carry no push distance any more (feature 040 Revision 1)", () => {
    for (const row of SWORD_SHAPES) expect("knockbackPx" in row).toBe(false)
  })

  it("Warrior reach never exceeds x1.15 (FR-017a)", () => {
    for (const row of SWORD_SHAPES) expect(row.reachScale).toBeLessThanOrEqual(1.15)
  })

  it("Warrior push chances rise by level and stay within MAX_PUSH_CHANCE = 0.5 (FR-017b)", () => {
    expect(MAX_PUSH_CHANCE).toBe(0.5)
    SWORD_SHAPES.forEach((row, index) => {
      expect(row.pushChance, `level ${index + 1}`).toBeGreaterThan(0)
      expect(row.pushChance, `level ${index + 1}`).toBeLessThanOrEqual(MAX_PUSH_CHANCE)
      if (index > 0) {
        expect(row.pushChance, `level ${index + 1}`).toBeGreaterThan(
          SWORD_SHAPES[index - 1].pushChance
        )
      }
    })
    expect(SWORD_SHAPES[SWORD_SHAPES.length - 1].pushChance).toBe(MAX_PUSH_CHANCE)
  })

  it("level 1 rows equal today's attack", () => {
    // Feature 040 Revision 1: the plain look instead of a null tint
    expect(STAFF_SHAPES[0]).toEqual({ bolts: 1, hitsPerBolt: 1, look: "plain" })
    expect(BOW_SHAPES[0]).toEqual({ arrows: 1, piercing: 0, look: "plain" })
    expect(SWORD_SHAPES[0].arcDeg).toBe(BASIC_ATTACK_CONFIG.sword.arcDeg)
    expect(SWORD_SHAPES[0].reachScale).toBe(1)
    // Feature 040 Revision 2: today's orange fire slash
    expect(SWORD_SHAPES[0].look).toBe("plain")
    // Feature 040 Revision 1 (FR-017b): the plain sword now pushes by chance too (was every hit,
    // by the sword's knockback); the distance stays the sword's own 24 px.
    expect(SWORD_SHAPES[0].pushChance).toBe(0.3)
    expect(BASIC_ATTACK_CONFIG.sword.knockback).toBe(24)
  })

  it("the tables and their rows are frozen", () => {
    for (const table of [STAFF_SHAPES, BOW_SHAPES, SWORD_SHAPES]) {
      expect(Object.isFrozen(table)).toBe(true)
      for (const row of table) expect(Object.isFrozen(row)).toBe(true)
    }
  })

  // Feature 040 Revision 1 (research R16, R17): VOID_STORM_TINT and HUNTERS_VOLLEY_TINT are gone
  // (the void look recolours the frames, see effectRecolour.rules.spec.ts; the volley look's
  // colours are in effectArt.config.ts, see effectArtConfig.spec.ts).
  it("has the constants of the design and no tints", () => {
    expect("VOID_STORM_TINT" in basicAttackCards).toBe(false)
    expect("HUNTERS_VOLLEY_TINT" in basicAttackCards).toBe(false)
    // Feature 040 Revision 2 (FR-015b, research R21): side arrows spread 16° apart (was 14°)
    expect(ARROW_SIDE_STEP_DEG).toBe(16)
    expect(TRINITY_SLASHES).toBe(3)
  })

  // Feature 040 Revision 2 (FR-015b, research R21): a volley's arrows leave side by side in lanes
  // 24 px apart; a lane point closer than 24 px to its own target keeps arrow 0's angle; without a
  // bow start point an arrow leaves 18 px ahead of its start (the value ProjectileAttack had).
  it("has the volley lane constants", () => {
    expect(ARROW_LANE_SPACING_PX).toBe(24)
    expect(ARROW_LANE_MIN_TARGET_PX).toBe(24)
    expect(HERO_ARROW_OFFSET_PX).toBe(18)
  })

  // Feature 040 Revision 2 (FR-001a, research R19): the Warrior Mega is "Trinity Slash", so the code
  // name follows (was WHIRLWIND_SLASHES); the old name is replaced, not kept beside it.
  it("names the Warrior Mega's slash count TRINITY_SLASHES (was WHIRLWIND_SLASHES)", () => {
    expect(TRINITY_SLASHES).toBe(3)
    expect("WHIRLWIND_SLASHES" in basicAttackCards).toBe(false)
  })

  // Feature 040 Revision 3 (FR-015c, FR-015d, research R23): a volley arrow flies straight for the
  // delay (the fan shows), then turns toward its locked target at a rate that starts at 300°/s and
  // grows by 1200°/s every second. Start values; the reach simulation in
  // basicAttackTargeting.spec.ts is the contract they must meet.
  it("has the locked-arrow homing values", () => {
    expect(ARROW_HOMING_DELAY_MS).toBe(100)
    expect(ARROW_HOMING_TURN_START_DEG_PER_S).toBe(300)
    expect(ARROW_HOMING_TURN_GROWTH_DEG_PER_S2).toBe(1200)
  })

  it("MAX_BOW_ARROWS covers every row", () => {
    for (const row of BOW_SHAPES) expect(MAX_BOW_ARROWS).toBeGreaterThanOrEqual(row.arrows)
  })
})

// Feature 040 Revision 2 (FR-019a, research R20 "Pools", Principle V): the Trinity Slash embers and
// ground shadows are fixed pools made with the slash system, only on a Cleave run: 12 embers for
// each of the 12 slashes of the slash pool and one shadow per slash; any other run makes none.
describe("swordSlashPoolSizes", () => {
  it("gives a Cleave run 144 embers and 12 shadows, the effect art's pool sizes", () => {
    expect(swordSlashPoolSizes("cleave")).toEqual({ embers: 144, shadows: 12 })
    expect(swordSlashPoolSizes("cleave")).toEqual({
      embers: INFERNO_EMBER_POOL_SIZE,
      shadows: INFERNO_SHADOW_POOL_SIZE,
    })
  })

  it.each(["multishot", "chain_lightning", null] as const)(
    "gives a %s run no embers and no shadows",
    (cardKey) => {
      expect(swordSlashPoolSizes(cardKey)).toEqual({ embers: 0, shadows: 0 })
    }
  )

  it("returns the same frozen sizes on every call (nothing made per run)", () => {
    expect(swordSlashPoolSizes("cleave")).toBe(swordSlashPoolSizes("cleave"))
    expect(swordSlashPoolSizes(null)).toBe(swordSlashPoolSizes("multishot"))
    expect(Object.isFrozen(swordSlashPoolSizes("cleave"))).toBe(true)
    expect(Object.isFrozen(swordSlashPoolSizes(null))).toBe(true)
  })
})

describe("shapeLevel", () => {
  it("clamps to 1..5 and maps a non-finite level to 1", () => {
    expect(shapeLevel(0)).toBe(1)
    expect(shapeLevel(-3)).toBe(1)
    expect(shapeLevel(1)).toBe(1)
    expect(shapeLevel(3)).toBe(3)
    expect(shapeLevel(5)).toBe(5)
    expect(shapeLevel(9)).toBe(5)
    expect(shapeLevel(Number.NaN)).toBe(1)
    expect(shapeLevel(Number.POSITIVE_INFINITY)).toBe(1)
    expect(shapeLevel(Number.NEGATIVE_INFINITY)).toBe(1)
  })
})

describe("basicCardFor", () => {
  const weapons: WeaponType[] = ["sword", "bow", "staff", "none"]
  const expected: Record<string, Record<WeaponType, string | null>> = {
    warrior: { sword: "cleave", bow: null, staff: null, none: null },
    archer: { sword: null, bow: "multishot", staff: null, none: null },
    mage: { sword: null, bow: null, staff: "chain_lightning", none: null },
  }

  it.each(Object.keys(expected))("%s only gets its card with its class weapon", (heroId) => {
    for (const weapon of weapons) {
      expect(basicCardFor(heroId, weapon), `${heroId} + ${weapon}`).toBe(expected[heroId][weapon])
    }
  })

  it("gives null for an unknown hero", () => {
    for (const weapon of weapons) expect(basicCardFor("rogue", weapon)).toBeNull()
  })
})

describe("runBasicCardKey", () => {
  it("prefers the resume weapon: a saved bow with no start weapon gives multishot", () => {
    expect(runBasicCardKey("archer", "bow", null)).toBe("multishot")
  })

  it("the resume weapon wins over the start weapon", () => {
    expect(runBasicCardKey("archer", "none", "bow")).toBeNull()
    expect(runBasicCardKey("archer", "bow", "none")).toBe("multishot")
  })

  it("falls back to the start weapon, then to fists", () => {
    expect(runBasicCardKey("mage", null, "staff")).toBe("chain_lightning")
    expect(runBasicCardKey("warrior", null, null)).toBeNull()
  })
})

describe("Archer base attack (FR-016, SC-003)", () => {
  it("the bow fires every 1600 ms for 1.9x damage", () => {
    expect(BASIC_ATTACK_CONFIG.bow.cooldownMs).toBe(1600)
    expect(BASIC_ATTACK_CONFIG.bow.damageMultiplier).toBe(1.9)
  })

  const damagePerSecond = (heroId: "warrior" | "archer" | "mage"): number => {
    const stats = heroCombatStats(heroId, BASE_POWER)
    return stats.expectedHit * stats.attacksPerSecond
  }

  it("a level-1 Archer with its common class weapon has the lowest single-target damage per second", () => {
    expect(damagePerSecond("archer")).toBeLessThan(damagePerSecond("warrior"))
    expect(damagePerSecond("archer")).toBeLessThan(damagePerSecond("mage"))
  })

  it("its rise over the old bow (1000 ms, x1.0) is at most 25%", () => {
    const { atk, attackSpeed, critChance, critDmg } = heroStats("archer", BASE_POWER)
    const critBonus = 1 + Math.min(critChance, 0.5) * (critDmg - 1)
    const oldHit = Math.round(atk * 1.0)
    const oldDamagePerSecond = oldHit * critBonus * ((attackSpeed * 1000) / 1000)
    expect(damagePerSecond("archer") / oldDamagePerSecond).toBeLessThanOrEqual(1.25)
    expect(damagePerSecond("archer")).toBeGreaterThan(oldDamagePerSecond)
  })
})
