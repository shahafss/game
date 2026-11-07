import { describe, expect, it } from "vitest"
import { canOffer, nextCardFor, rollChestUpgrades, rollOffer } from "@/data/skillOffers.rules"
import type { RunSkillLevels } from "@/data/skillOffers.rules"
import { getSkillDefinitionByKey } from "@/data/skills.catalog"
import type { ActiveCardDefinition } from "@/types/skills"
import type { Rng } from "@/data/rng"

// Feature 028 T004 (FR-001-FR-005, FR-021; research R2).

const ACTIVES = ["twin_fang", "fireball", "shuriken", "toxic_pool", "wind_boomerang", "golden_ward"]
const PASSIVES = ["might", "haste", "swift_feet", "vitality", "critical_eye", "deadly_strikes"]

const definitionOf = (cardKey: string) => {
  const definition = getSkillDefinitionByKey(cardKey)
  if (!definition) throw new Error(`unknown key ${cardKey}`)
  return definition
}

const scripted = (values: number[]): { rng: Rng; draws: () => number } => {
  let index = 0
  return {
    rng: () => {
      const value = values[index] ?? 0
      index++
      return value
    },
    draws: () => index,
  }
}

const levelsOf = (keys: string[], level = 1): RunSkillLevels =>
  Object.fromEntries(keys.map((key) => [key, level]))

describe("canOffer", () => {
  it("is false at level 5", () => {
    expect(canOffer({ might: 5 }, definitionOf("might"))).toBe(false)
  })

  it("is false for a not-owned active when 6 actives are owned, and for passives alike", () => {
    expect(canOffer(levelsOf(ACTIVES), definitionOf("twin_fang"))).toBe(true)
    const sixOwned = levelsOf(PASSIVES)
    expect(canOffer(sixOwned, definitionOf("focus"))).toBe(false)
    expect(canOffer(sixOwned, definitionOf("might"))).toBe(true)
    // The active slots are independent of the passive slots.
    expect(canOffer(sixOwned, definitionOf("twin_fang"))).toBe(true)
  })

  it("the active-slot limit: false for a 7th active, true while a slot is free", () => {
    // The catalog has exactly 6 actives, so the 7th is made up
    const extraActive = {
      ...definitionOf("twin_fang"),
      cardKey: "test_active",
    } as unknown as ActiveCardDefinition

    expect(canOffer(levelsOf(ACTIVES), extraActive)).toBe(false)
    expect(canOffer(levelsOf(ACTIVES.slice(0, 5)), extraActive)).toBe(true)
  })

  it("is false for an active at level 4 without its pair, true with the pair at level 1", () => {
    expect(canOffer({ fireball: 4 }, definitionOf("fireball"))).toBe(false)
    expect(canOffer({ fireball: 4, might: 1 }, definitionOf("fireball"))).toBe(true)
  })

  it("is true for a not-owned skill with a free slot", () => {
    expect(canOffer({}, definitionOf("fireball"))).toBe(true)
    expect(canOffer({}, definitionOf("focus"))).toBe(true)
  })

  it("is never true for a fallback", () => {
    expect(canOffer({}, definitionOf("fallback_heal"))).toBe(false)
  })
})

describe("rollOffer", () => {
  it("returns 3 distinct keys and draws exactly one rng() per sampled card", () => {
    const { rng, draws } = scripted([0.1, 0.1, 0.1])
    const offer = rollOffer({}, rng, 3)
    expect(offer).toHaveLength(3)
    expect(new Set(offer).size).toBe(3)
    expect(draws()).toBe(3)
  })

  it("respects the weights and the catalog order", () => {
    // Weights are 10 each for the first 12 skills, then Focus 8: total 128.
    const { rng } = scripted([0, 0.999, 0])
    const offer = rollOffer({}, rng, 3)
    expect(offer[0]).toBe("twin_fang")
    expect(offer[1]).toBe("focus")
    expect(offer[2]).toBe("fireball")
  })

  it("picks by cumulative weight", () => {
    // 0.5 of 128 = 64: past the first six actives (60), inside the seventh skill (might).
    const { rng } = scripted([0.5])
    expect(rollOffer({}, rng, 1)[0]).toBe("might")
  })

  it("fills missing places with heal, gold, heal", () => {
    // Only Focus can be offered: 6 actives and 6 passives owned, all at level 5 except focus.
    // 5 passives at 5 plus Focus at 1: Focus is the only offerable skill (the passive slots are full).
    const levels: RunSkillLevels = {
      ...levelsOf(ACTIVES, 5),
      ...levelsOf(PASSIVES.slice(0, 5), 5),
      focus: 1,
    }
    expect(rollOffer(levels, scripted([0]).rng, 3)).toEqual([
      "focus",
      "fallback_heal",
      "fallback_gold",
    ])
  })

  it("is [heal, gold, heal] when nothing is offerable", () => {
    const levels: RunSkillLevels = {
      ...levelsOf(ACTIVES, 5),
      ...levelsOf(PASSIVES.slice(0, 5), 5),
      focus: 5,
    }
    const { rng, draws } = scripted([])
    expect(rollOffer(levels, rng, 3)).toEqual(["fallback_heal", "fallback_gold", "fallback_heal"])
    expect(draws()).toBe(0)
  })
})

describe("rollChestUpgrades", () => {
  it("returns only owned keys, distinct", () => {
    const levels = { fireball: 2, might: 1, focus: 3, haste: 1 }
    const { rng } = scripted([0.1, 0.5, 0.9])
    const upgrades = rollChestUpgrades(levels, rng, 3)
    expect(new Set(upgrades).size).toBe(3)
    for (const key of upgrades) expect(Object.keys(levels)).toContain(key)
  })

  it("respects the pairing for a Mega", () => {
    // fireball at 4 without might cannot be upgraded; only haste is offerable.
    const levels = { fireball: 4, haste: 1 }
    const upgrades = rollChestUpgrades(levels, scripted([0, 0, 0]).rng, 3)
    expect(upgrades).toEqual(["haste", "fallback_heal", "fallback_gold"])
  })

  it("fills the missing places with fallback keys", () => {
    expect(rollChestUpgrades({}, scripted([]).rng, 3)).toEqual([
      "fallback_heal",
      "fallback_gold",
      "fallback_heal",
    ])
  })
})

describe("nextCardFor", () => {
  it("gives level 1 and the plain title for a not-owned skill", () => {
    const card = nextCardFor({}, "fireball")
    expect(card).toMatchObject({ level: 1, title: "Fireball", isMega: false, rarity: "epic" })
  })

  it("gives level 3 and 'Title Lv.3' for a skill owned at 2", () => {
    const card = nextCardFor({ might: 2 }, "might")
    expect(card).toMatchObject({ level: 3, title: "Might Lv.3", isMega: false })
    expect(card?.description).toContain("+18%")
  })

  it("gives the Mega for an active at 4", () => {
    const card = nextCardFor({ fireball: 4, might: 1 }, "fireball")
    expect(card).toMatchObject({
      level: 5,
      isMega: true,
      title: "Meteor Strike",
      rarity: "legendary",
    })
  })

  it("gives a fallback its title and description, no level", () => {
    const card = nextCardFor({}, "fallback_gold")
    expect(card).toMatchObject({
      title: "Gold Purse",
      level: null,
      isMega: false,
      kind: "fallback",
    })
    expect(card?.description).toBe(definitionOf("fallback_gold").description)
  })

  it("is null for an unknown key", () => {
    expect(nextCardFor({}, "nope")).toBeNull()
  })
})
