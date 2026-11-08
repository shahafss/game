import { describe, expect, it } from "vitest"
import {
  ACTIVE_COOLDOWN_FLOOR,
  activeCooldownFactor,
  applyRunPassives,
  runPassiveTotals,
} from "@/data/runStats.rules"
import type { RunSkillLevels } from "@/data/skillOffers.rules"
import type { CharacterStats } from "@/types/character"

// Feature 028 T005 (FR-014-FR-017; research R3).

const PERMANENT: CharacterStats = {
  atk: 100,
  hp: 200,
  def: 7,
  moveSpeed: 200,
  attackSpeed: 1.5,
  critChance: 0.1,
  critDmg: 1.5,
  pickupRadius: 80,
}

describe("applyRunPassives", () => {
  it("Might at 2 raises atk 100 to 112", () => {
    expect(applyRunPassives(PERMANENT, { might: 2 }).atk).toBeCloseTo(112, 9)
  })

  it("Vitality at 1 raises hp 200 to 220", () => {
    expect(applyRunPassives(PERMANENT, { vitality: 1 }).hp).toBe(220)
  })

  it("Critical Eye at 2 raises crit 0.1 to 0.16", () => {
    expect(applyRunPassives(PERMANENT, { critical_eye: 2 }).critChance).toBeCloseTo(0.16, 9)
  })

  it("Deadly Strikes at 3 raises crit damage 1.5 to 2.1", () => {
    expect(applyRunPassives(PERMANENT, { deadly_strikes: 3 }).critDmg).toBeCloseTo(2.1, 9)
  })

  it("Haste only changes attackSpeed", () => {
    const stats = applyRunPassives(PERMANENT, { haste: 2 })
    expect(stats.attackSpeed).toBeCloseTo(1.65, 9)
    expect({ ...stats, attackSpeed: PERMANENT.attackSpeed }).toEqual(PERMANENT)
  })

  it("never changes pickupRadius or def", () => {
    const everything: RunSkillLevels = {
      might: 5,
      haste: 5,
      swift_feet: 5,
      vitality: 5,
      critical_eye: 5,
      deadly_strikes: 5,
      focus: 5,
    }
    const stats = applyRunPassives(PERMANENT, everything)
    expect(stats.pickupRadius).toBe(PERMANENT.pickupRadius)
    expect(stats.def).toBe(PERMANENT.def)
  })

  it("ignores actives and unknown keys", () => {
    expect(applyRunPassives(PERMANENT, { fireball: 3, nope: 2 })).toEqual(PERMANENT)
  })

  it("gives deep-equal stats for every order of the same picks (SC-003)", () => {
    const picks = ["might", "might", "haste", "critical_eye", "vitality", "might", "deadly_strikes"]
    const build = (order: string[]): RunSkillLevels => {
      const levels: Record<string, number> = {}
      for (const key of order) levels[key] = (levels[key] ?? 0) + 1
      return levels
    }
    const expected = applyRunPassives(PERMANENT, build(picks))
    const shuffles = [
      [...picks].reverse(),
      [...picks.slice(3), ...picks.slice(0, 3)],
      [picks[4], picks[0], picks[6], picks[2], picks[1], picks[5], picks[3]],
    ]
    for (const order of shuffles) {
      expect(applyRunPassives(PERMANENT, build(order))).toEqual(expected)
    }
  })
})

describe("runPassiveTotals", () => {
  it("sums perLevel x level per stat", () => {
    const totals = runPassiveTotals({ might: 3, focus: 2 })
    expect(totals.atk).toBeCloseTo(0.18, 9)
    expect(totals.activeCooldown).toBeCloseTo(0.12, 9)
    expect(totals.hp).toBe(0)
  })
})

describe("activeCooldownFactor", () => {
  it("is 1 without Focus", () => {
    expect(activeCooldownFactor({ might: 5 })).toBe(1)
  })

  it("is 0.7 at Focus 5", () => {
    expect(activeCooldownFactor({ focus: 5 })).toBeCloseTo(0.7, 9)
  })

  it("never goes below the floor", () => {
    expect(ACTIVE_COOLDOWN_FLOOR).toBe(0.5)
    expect(activeCooldownFactor({ focus: 100 })).toBe(0.5)
  })
})
