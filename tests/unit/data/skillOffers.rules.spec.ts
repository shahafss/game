import { describe, expect, it } from "vitest"
import {
  canOffer,
  cardLevelOf,
  nextCardFor,
  rollChestUpgrades,
  rollOffer,
} from "@/data/skillOffers.rules"
import type { RunSkillLevels } from "@/data/skillOffers.rules"
import {
  MEGA_OFFER_CHANCE,
  getBasicCardDefinition,
  getSkillDefinitionByKey,
  isBasicCardId,
} from "@/data/skills.catalog"
import type { ActiveCardDefinition, BasicCardId } from "@/types/skills"
import type { Rng } from "@/data/rng"

// Feature 028 T004 (FR-001-FR-005, FR-021; research R2). Feature 040 (T005): every rule takes the
// run's basic-attack card key as one more input; the feature 028 tests pass null (a run without
// one), which must give the same results as before.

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
    expect(canOffer({ might: 5 }, definitionOf("might"), null)).toBe(false)
  })

  it("is false for a not-owned active when 6 actives are owned, and for passives alike", () => {
    expect(canOffer(levelsOf(ACTIVES), definitionOf("twin_fang"), null)).toBe(true)
    const sixOwned = levelsOf(PASSIVES)
    expect(canOffer(sixOwned, definitionOf("focus"), null)).toBe(false)
    expect(canOffer(sixOwned, definitionOf("might"), null)).toBe(true)
    // The active slots are independent of the passive slots.
    expect(canOffer(sixOwned, definitionOf("twin_fang"), null)).toBe(true)
  })

  it("the active-slot limit: false for a 7th active, true while a slot is free", () => {
    // The catalog has exactly 6 actives, so the 7th is made up
    const extraActive = {
      ...definitionOf("twin_fang"),
      cardKey: "test_active",
    } as unknown as ActiveCardDefinition

    expect(canOffer(levelsOf(ACTIVES), extraActive, null)).toBe(false)
    expect(canOffer(levelsOf(ACTIVES.slice(0, 5)), extraActive, null)).toBe(true)
  })

  it("is false for an active at level 4 without its pair, true with the pair at level 1", () => {
    expect(canOffer({ fireball: 4 }, definitionOf("fireball"), null)).toBe(false)
    expect(canOffer({ fireball: 4, might: 1 }, definitionOf("fireball"), null)).toBe(true)
  })

  it("is true for a not-owned skill with a free slot", () => {
    expect(canOffer({}, definitionOf("fireball"), null)).toBe(true)
    expect(canOffer({}, definitionOf("focus"), null)).toBe(true)
  })

  it("is never true for a fallback", () => {
    expect(canOffer({}, definitionOf("fallback_heal"), null)).toBe(false)
  })
})

describe("rollOffer", () => {
  it("returns 3 distinct keys and draws exactly one rng() per sampled card", () => {
    const { rng, draws } = scripted([0.1, 0.1, 0.1])
    const offer = rollOffer({}, rng, null, 3)
    expect(offer).toHaveLength(3)
    expect(new Set(offer).size).toBe(3)
    expect(draws()).toBe(3)
  })

  it("respects the weights and the catalog order", () => {
    // Weights are 10 each for the first 12 skills, then Focus 8: total 128.
    const { rng } = scripted([0, 0.999, 0])
    const offer = rollOffer({}, rng, null, 3)
    expect(offer[0]).toBe("twin_fang")
    expect(offer[1]).toBe("focus")
    expect(offer[2]).toBe("fireball")
  })

  it("picks by cumulative weight", () => {
    // 0.5 of 128 = 64: past the first six actives (60), inside the seventh skill (might).
    const { rng } = scripted([0.5])
    expect(rollOffer({}, rng, null, 1)[0]).toBe("might")
  })

  it("fills missing places with heal, gold, heal", () => {
    // Only Focus can be offered: 6 actives and 6 passives owned, all at level 5 except focus.
    // 5 passives at 5 plus Focus at 1: Focus is the only offerable skill (the passive slots are full).
    const levels: RunSkillLevels = {
      ...levelsOf(ACTIVES, 5),
      ...levelsOf(PASSIVES.slice(0, 5), 5),
      focus: 1,
    }
    expect(rollOffer(levels, scripted([0]).rng, null, 3)).toEqual([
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
    expect(rollOffer(levels, rng, null, 3)).toEqual(["fallback_heal", "fallback_gold", "fallback_heal"])
    expect(draws()).toBe(0)
  })
})

describe("rollChestUpgrades", () => {
  it("returns only owned keys, distinct", () => {
    const levels = { fireball: 2, might: 1, focus: 3, haste: 1 }
    const { rng } = scripted([0.1, 0.5, 0.9])
    const upgrades = rollChestUpgrades(levels, rng, null, 3)
    expect(new Set(upgrades).size).toBe(3)
    for (const key of upgrades) expect(Object.keys(levels)).toContain(key)
  })

  it("respects the pairing for a Mega", () => {
    // fireball at 4 without might cannot be upgraded; only haste is offerable.
    const levels = { fireball: 4, haste: 1 }
    const upgrades = rollChestUpgrades(levels, scripted([0, 0, 0]).rng, null, 3)
    expect(upgrades).toEqual(["haste", "fallback_heal", "fallback_gold"])
  })

  it("fills the missing places with fallback keys", () => {
    expect(rollChestUpgrades({}, scripted([]).rng, null, 3)).toEqual([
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


// ─── Feature 040 T005 (data-model §5, contracts/basic-attack-rules.md "Offer rules") ─────────────

const BASIC_KEYS: readonly BasicCardId[] = ["cleave", "multishot", "chain_lightning"]

/** The same Park-Miller stream the feature 028 tests use, from any seed. */
const seededRng = (seed: number): Rng => {
  let state = seed
  return () => {
    state = (state * 16807) % 2147483647
    return state / 2147483647
  }
}

describe("cardLevelOf (feature 040)", () => {
  it("is 1 for a basic card not picked yet (the plain attack), its stored level once picked", () => {
    const chain = getBasicCardDefinition("chain_lightning")
    expect(cardLevelOf({}, chain)).toBe(1)
    expect(cardLevelOf({ chain_lightning: 3 }, chain)).toBe(3)
  })

  it("is 0 for an active or a passive not owned, its stored level once owned", () => {
    expect(cardLevelOf({}, definitionOf("fireball"))).toBe(0)
    expect(cardLevelOf({ fireball: 2 }, definitionOf("fireball"))).toBe(2)
    expect(cardLevelOf({}, definitionOf("might"))).toBe(0)
    expect(cardLevelOf({ might: 4 }, definitionOf("might"))).toBe(4)
  })
})

describe("canOffer with a basic-attack card (feature 040)", () => {
  it("hero filter: only the run's own card is offerable; with null none is", () => {
    for (const runCard of BASIC_KEYS) {
      for (const key of BASIC_KEYS) {
        expect(canOffer({}, definitionOf(key), runCard)).toBe(key === runCard)
      }
    }
    for (const key of BASIC_KEYS) expect(canOffer({}, definitionOf(key), null)).toBe(false)
  })

  it("slot: level 2 needs a free active slot (6 actives owned: no, 5: yes)", () => {
    const cleave = definitionOf("cleave")
    expect(canOffer(levelsOf(ACTIVES), cleave, "cleave")).toBe(false)
    expect(canOffer(levelsOf(ACTIVES.slice(0, 5)), cleave, "cleave")).toBe(true)
    // The passive slots do not count.
    expect(canOffer(levelsOf(PASSIVES), cleave, "cleave")).toBe(true)
  })

  it("an owned basic card takes an active slot: no 6th active next to 5 actives and the card", () => {
    const fiveActivesAndCard: RunSkillLevels = { ...levelsOf(ACTIVES.slice(0, 5)), cleave: 2 }
    expect(canOffer(fiveActivesAndCard, definitionOf("golden_ward"), "cleave")).toBe(false)
    expect(canOffer(levelsOf(ACTIVES.slice(0, 5)), definitionOf("golden_ward"), "cleave")).toBe(
      true
    )
    // The owned card itself still levels up with every slot full.
    expect(canOffer(fiveActivesAndCard, definitionOf("cleave"), "cleave")).toBe(true)
  })

  it("Mega: level 5 needs Haste at level 1 or more", () => {
    const multishot = definitionOf("multishot")
    expect(canOffer({ multishot: 4 }, multishot, "multishot")).toBe(false)
    expect(canOffer({ multishot: 4, haste: 1 }, multishot, "multishot")).toBe(true)
    // Levels 3 and 4 need nothing.
    expect(canOffer({ multishot: 2 }, multishot, "multishot")).toBe(true)
    expect(canOffer({ multishot: 3 }, multishot, "multishot")).toBe(true)
  })

  it("max: a card at level 5 is never offered", () => {
    const chain = definitionOf("chain_lightning")
    expect(canOffer({ chain_lightning: 5, haste: 3 }, chain, "chain_lightning")).toBe(false)
  })
})

describe("rollOffer and rollChestUpgrades with a basic-attack card (feature 040)", () => {
  it("weight: 15 in the same draw, after the actives and before the passives (catalog order)", () => {
    // 6 actives (60) + Chain Lightning (15) + 6 passives at 10 + Focus 8 = 143.
    expect(rollOffer({}, scripted([60.5 / 143]).rng, "chain_lightning", 1)).toEqual([
      "chain_lightning",
    ])
    expect(rollOffer({}, scripted([59.5 / 143]).rng, "chain_lightning", 1)).toEqual([
      "golden_ward",
    ])
    expect(rollOffer({}, scripted([75.5 / 143]).rng, "chain_lightning", 1)).toEqual(["might"])
  })

  it("draws exactly one rng() per sampled card with the card in the pool", () => {
    const { rng, draws } = scripted([0.45, 0.45, 0.45])
    const offer = rollOffer({}, rng, "cleave", 3)
    expect(offer).toHaveLength(3)
    expect(new Set(offer).size).toBe(3)
    expect(draws()).toBe(3)
  })

  it("fallbacks: they fill only the places the card cannot", () => {
    // Everything maxed except the card at 4 with Haste: the Mega is the only offerable card.
    // Feature 040 Revision 2 (FR-005a): it is now offered through the Mega rule (a Mega draw, then
    // one draw for the Mega; the script's 0s), always, since no non-Mega card is left.
    const levels: RunSkillLevels = {
      ...levelsOf(ACTIVES.slice(0, 5), 5),
      ...levelsOf([...PASSIVES, "focus"], 5),
      cleave: 4,
    }
    expect(rollOffer(levels, scripted([0]).rng, "cleave", 3)).toEqual([
      "cleave",
      "fallback_heal",
      "fallback_gold",
    ])
  })

  it("chest: never the card at level 1, the owned card at 2..4, level 4 only with Haste", () => {
    const rng = seededRng(7)
    for (let round = 0; round < 100; round++) {
      expect(rollChestUpgrades({ twin_fang: 2 }, rng, "multishot")).not.toContain("multishot")
    }
    expect(rollChestUpgrades({ multishot: 2 }, scripted([0]).rng, "multishot", 3)).toEqual([
      "multishot",
      "fallback_heal",
      "fallback_gold",
    ])
    expect(rollChestUpgrades({ multishot: 3 }, scripted([0]).rng, "multishot", 1)).toEqual([
      "multishot",
    ])
    expect(rollChestUpgrades({ multishot: 4 }, scripted([]).rng, "multishot", 1)).toEqual([
      "fallback_heal",
    ])
    expect(rollChestUpgrades({ multishot: 4, haste: 5 }, scripted([0]).rng, "multishot", 1)).toEqual([
      "multishot",
    ])
    expect(rollChestUpgrades({ multishot: 5, haste: 5 }, scripted([]).rng, "multishot", 1)).toEqual([
      "fallback_heal",
    ])
  })

  it("with null no basic card is ever offered or chest-upgraded, even one in the levels", () => {
    const rng = seededRng(11)
    for (let round = 0; round < 200; round++) {
      const offer = rollOffer({}, rng, null)
      const chest = rollChestUpgrades({ twin_fang: 2, might: 2, cleave: 2 }, rng, null)
      for (const key of [...offer, ...chest]) expect(isBasicCardId(key)).toBe(false)
    }
  })

  // Regression: recorded from the rules before feature 040 with this exact rng sequence. A run
  // without a basic card (null) must draw the same cards in the same order.
  // Feature 040 Revision 2 (FR-005a, research R22): the second state (Fireball at 4 with Might)
  // and the fourth (Golden Ward at 4 with Vitality) now hold a Mega candidate, so each of their
  // offers makes the Mega draw first and puts Meteor Strike / Divine Halo first in most offers.
  // The first state's eight results (no candidate) are still the pre-feature 040 ones; everything
  // after them was re-recorded, because the extra draws move the shared stream (the third state
  // has no candidate but reads the stream after the second's). Chest rules are unchanged. The
  // no-candidate case keeps its own pre-Revision 2 recording in the Revision 2 tests below.
  it("with null, offers and chest rolls equal the recorded results for the same rng sequence", () => {
    const states: RunSkillLevels[] = [
      {},
      { twin_fang: 2, fireball: 4, might: 1, focus: 3, haste: 1 },
      {
        twin_fang: 5,
        fireball: 5,
        shuriken: 5,
        toxic_pool: 4,
        wind_boomerang: 2,
        swift_feet: 1,
        vitality: 2,
      },
      {
        might: 1,
        haste: 1,
        swift_feet: 1,
        vitality: 1,
        critical_eye: 1,
        deadly_strikes: 1,
        golden_ward: 4,
      },
    ]
    const expected = [
      "twin_fang,wind_boomerang,toxic_pool",
      "fallback_heal,fallback_gold,fallback_heal",
      "wind_boomerang,toxic_pool,critical_eye",
      "fallback_heal,fallback_gold,fallback_heal",
      "deadly_strikes,fireball,shuriken",
      "fallback_heal,fallback_gold,fallback_heal",
      "wind_boomerang,golden_ward,critical_eye",
      "fallback_heal,fallback_gold,fallback_heal",
      // Re-recorded at feature 040 Revision 2 from here on (see above).
      "fireball,shuriken,wind_boomerang",
      "focus,fireball,might",
      "fireball,might,swift_feet",
      "fireball,focus,twin_fang",
      "fireball,swift_feet,twin_fang",
      "fireball,might,haste",
      "might,shuriken,wind_boomerang",
      "fireball,haste,might",
      "deadly_strikes,might,focus",
      "wind_boomerang,swift_feet,vitality",
      "might,swift_feet,focus",
      "swift_feet,vitality,wind_boomerang",
      "swift_feet,focus,might",
      "swift_feet,wind_boomerang,vitality",
      "haste,swift_feet,golden_ward",
      "wind_boomerang,vitality,swift_feet",
      "golden_ward,swift_feet,haste",
      "deadly_strikes,critical_eye,golden_ward",
      "golden_ward,haste,fireball",
      "vitality,swift_feet,golden_ward",
      "golden_ward,fireball,twin_fang",
      "vitality,swift_feet,critical_eye",
      "golden_ward,twin_fang,deadly_strikes",
      "swift_feet,might,haste",
    ]
    const rng = seededRng(40)
    const rolled: string[] = []
    for (const levels of states) {
      for (let round = 0; round < 4; round++) {
        rolled.push(rollOffer(levels, rng, null).join(","))
        rolled.push(rollChestUpgrades(levels, rng, null).join(","))
      }
    }
    expect(rolled).toEqual(expected)
  })
})

describe("nextCardFor with a basic-attack card (feature 040)", () => {
  it("first offer: level 2, '<title> Lv.2', the level 2 text, shown as an active", () => {
    const chain = getBasicCardDefinition("chain_lightning")
    expect(nextCardFor({}, "chain_lightning")).toEqual({
      cardKey: "chain_lightning",
      kind: "active",
      title: "Chain Lightning Lv.2",
      description: chain.levelDescriptions[1],
      rarity: "epic",
      level: 2,
      maxLevel: 5,
      isMega: false,
    })
  })

  it("an owned card gives the next level", () => {
    const card = nextCardFor({ cleave: 3 }, "cleave")
    expect(card).toMatchObject({ level: 4, title: "Cleave Lv.4", isMega: false, kind: "active" })
    expect(card?.description).toBe(getBasicCardDefinition("cleave").levelDescriptions[3])
  })

  it("level 5 is the Mega: its Mega name, legendary, isMega", () => {
    const card = nextCardFor({ multishot: 4, haste: 1 }, "multishot")
    expect(card).toMatchObject({
      level: 5,
      isMega: true,
      title: "Hunter's Volley",
      rarity: "legendary",
      kind: "active",
    })
    expect(card?.description).toBe(getBasicCardDefinition("multishot").levelDescriptions[4])
  })
})

// SC-002: whatever the draws, a run offers only its hero's card, first at level 2, never its Mega
// without Haste, and never its level 2 without a free active slot.
describe("1,000 seeded offers per hero (feature 040, SC-002)", () => {
  const ownedActiveSlots = (levels: RunSkillLevels): number =>
    [...ACTIVES, ...BASIC_KEYS].filter((key) => levels[key] !== undefined).length

  /** A pick, as the director applies it: +1 level, from base 1 for a basic card. */
  const afterPick = (levels: RunSkillLevels, cardKey: string): RunSkillLevels => {
    const definition = definitionOf(cardKey)
    if (definition.kind === "fallback") return levels
    return { ...levels, [cardKey]: Math.min(cardLevelOf(levels, definition) + 1, 5) }
  }

  it.each(BASIC_KEYS.map((key, index) => [key, index + 3] as const))(
    "%s: only that card, Lv.2 first, Mega only with Haste",
    (runCard, seed) => {
      const rng = seededRng(seed)
      let levels: RunSkillLevels = {}
      const seen = { firstOffers: 0, megaOffers: 0, waitsForHaste: 0 }
      // Feature 040 Revision 2 (FR-005a): whenever a card is at 4 with its pair, offers also make
      // the Mega draw, so the stream (and the runs) differ from before; the rules checked are the
      // same.
      for (let offerIndex = 0; offerIndex < 1000; offerIndex++) {
        // A new run every 30 offers.
        if (offerIndex % 30 === 0) levels = {}
        const offer = rollOffer(levels, rng, runCard)
        for (const key of offer) if (isBasicCardId(key)) expect(key).toBe(runCard)

        const owned = levels[runCard] !== undefined
        const level = cardLevelOf(levels, definitionOf(runCard))
        // Rarely reached here (the card is taken early); the slot rule has its own tests above.
        if (!owned && ownedActiveSlots(levels) >= 6) expect(offer).not.toContain(runCard)
        if (level === 4 && levels.haste === undefined) {
          expect(offer).not.toContain(runCard)
          seen.waitsForHaste++
        }
        if (offer.includes(runCard)) {
          const view = nextCardFor(levels, runCard)
          if (!owned) {
            expect(view?.level).toBe(2)
            seen.firstOffers++
          }
          if (view?.level === 5) {
            expect(levels.haste ?? 0).toBeGreaterThanOrEqual(1)
            seen.megaOffers++
          }
        }
        if (!owned) expect(rollChestUpgrades(levels, rng, runCard)).not.toContain(runCard)

        // Take the card whenever it is offered (so its later levels are reached), else any card.
        const picked = offer.includes(runCard) ? runCard : offer[Math.floor(rng() * offer.length)]
        levels = afterPick(levels, picked)
      }
      // Every rule above was actually exercised.
      expect(seen.firstOffers).toBeGreaterThan(0)
      expect(seen.megaOffers).toBeGreaterThan(0)
      expect(seen.waitsForHaste).toBeGreaterThan(0)
    }
  )
})

// ─── Feature 040 Revision 2 T028 (FR-005a, SC-002; research R22) ──────────────────────────────────
// A ready Mega (an active or the run's basic-attack card at level 4 with its pair owned) is put
// first in MEGA_OFFER_CHANCE of the offers, by one more draw on the offer's own stream; the other
// offers leave every Mega out. Without a candidate the roll is exactly the pre-Revision 2 one.

/** A scripted stream that also counts its draws. */
const countingSeededRng = (seed: number): { rng: Rng; draws: () => number } => {
  const next = seededRng(seed)
  let count = 0
  return {
    rng: () => {
      count++
      return next()
    },
    draws: () => count,
  }
}

const megaKeysOf = (levels: RunSkillLevels, offer: readonly string[]): string[] =>
  offer.filter((key) => nextCardFor(levels, key)?.isMega === true)

/** Everything maxed except the given levels: no card but those can be offered. */
const onlyThese = (levels: RunSkillLevels): RunSkillLevels => ({
  ...levelsOf(ACTIVES, 5),
  ...levelsOf([...PASSIVES, "focus"], 5),
  ...levels,
})

describe("rollOffer: a ready Mega first, MEGA_OFFER_CHANCE of the time (feature 040 Revision 2)", () => {
  // Regression: recorded from the rules before Revision 2 with this exact rng sequence. None of
  // these states has a Mega candidate (a card at 4 without its pair, or another hero's card at 4
  // with Haste), so the offers, the chest rolls and the number of draws must be unchanged.
  it("with no Mega candidate the results and the draws are the pre-Revision 2 ones", () => {
    const states: Array<[RunSkillLevels, BasicCardId | null]> = [
      [{}, "cleave"],
      [{ cleave: 3, fireball: 4, haste: 1 }, "cleave"],
      [{ multishot: 4, fireball: 2, might: 1 }, "multishot"],
      [{ twin_fang: 4, toxic_pool: 4, might: 2, haste: 1, vitality: 1 }, "chain_lightning"],
      [{ chain_lightning: 4, golden_ward: 4, critical_eye: 1, might: 3 }, "chain_lightning"],
      [{ cleave: 4, haste: 1, fireball: 3 }, "multishot"],
      [{ twin_fang: 4, wind_boomerang: 3, haste: 2, focus: 4 }, null],
    ]
    const expected = [
      "twin_fang,might,deadly_strikes",
      "fallback_heal,fallback_gold,fallback_heal",
      "toxic_pool,cleave,swift_feet",
      "fallback_heal,fallback_gold,fallback_heal",
      "wind_boomerang,cleave,toxic_pool",
      "fallback_heal,fallback_gold,fallback_heal",
      "swift_feet,focus,wind_boomerang",
      "cleave,haste,fallback_heal",
      "golden_ward,toxic_pool,vitality",
      "cleave,haste,fallback_heal",
      "cleave,critical_eye,golden_ward",
      "cleave,haste,fallback_heal",
      "wind_boomerang,haste,toxic_pool",
      "might,fireball,fallback_heal",
      "haste,toxic_pool,shuriken",
      "might,fireball,fallback_heal",
      "toxic_pool,twin_fang,vitality",
      "fireball,might,fallback_heal",
      "wind_boomerang,haste,vitality",
      "might,haste,vitality",
      "golden_ward,vitality,chain_lightning",
      "haste,might,vitality",
      "deadly_strikes,swift_feet,focus",
      "vitality,might,haste",
      "swift_feet,twin_fang,vitality",
      "critical_eye,might,fallback_heal",
      "twin_fang,wind_boomerang,focus",
      "critical_eye,might,fallback_heal",
      "critical_eye,fireball,might",
      "might,critical_eye,fallback_heal",
      "golden_ward,multishot,toxic_pool",
      "haste,fireball,fallback_heal",
      "multishot,critical_eye,golden_ward",
      "fireball,haste,fallback_heal",
      "shuriken,critical_eye,twin_fang",
      "fireball,haste,fallback_heal",
      "vitality,deadly_strikes,toxic_pool",
      "haste,focus,wind_boomerang",
      "deadly_strikes,haste,focus",
      "focus,haste,wind_boomerang",
      "haste,swift_feet,fireball",
      "focus,wind_boomerang,haste",
    ]
    const { rng, draws } = countingSeededRng(2026)
    const rolled: string[] = []
    for (const [levels, runCard] of states) {
      for (let round = 0; round < 3; round++) {
        rolled.push(rollOffer(levels, rng, runCard).join(","))
        rolled.push(rollChestUpgrades(levels, rng, runCard).join(","))
      }
    }
    expect(rolled).toEqual(expected)
    expect(draws()).toBe(105)
  })

  it("a card at level 4 without its pair is no candidate: one draw per card, no Mega", () => {
    // Fireball's pair is Might; Golden Ward's is Vitality (Might does not count for it).
    const skill = scripted([0.5, 0.5, 0.5])
    expect(rollOffer({ fireball: 4 }, skill.rng, null)).toEqual(["might", "haste", "golden_ward"])
    expect(skill.draws()).toBe(3)

    const wrongPair = scripted([0, 0, 0])
    expect(rollOffer({ golden_ward: 4, might: 2 }, wrongPair.rng, null)).toEqual([
      "twin_fang",
      "fireball",
      "shuriken",
    ])
    expect(wrongPair.draws()).toBe(3)

    // The basic-attack card at 4 needs Haste.
    const basic = scripted([0, 0, 0])
    expect(rollOffer({ multishot: 4 }, basic.rng, "multishot")).toEqual([
      "twin_fang",
      "fireball",
      "shuriken",
    ])
    expect(basic.draws()).toBe(3)
  })

  it("one candidate, a draw below the chance: the Mega first, the rest from the non-Mega cards", () => {
    const levels: RunSkillLevels = { fireball: 4, might: 1 }
    const { rng, draws } = scripted([MEGA_OFFER_CHANCE - 0.01, 0, 0, 0])
    const offer = rollOffer(levels, rng, null)
    // The Mega draw, one draw for the Mega, one per other card.
    expect(offer).toEqual(["fireball", "twin_fang", "shuriken"])
    expect(draws()).toBe(4)
    expect(nextCardFor(levels, offer[0])).toMatchObject({ isMega: true, title: "Meteor Strike" })
  })

  it("one candidate, a draw at or above the chance: no Mega in any slot", () => {
    const levels: RunSkillLevels = { fireball: 4, might: 1 }
    for (const megaDraw of [MEGA_OFFER_CHANCE, 0.999999]) {
      const { rng, draws } = scripted([megaDraw, 0, 0, 0])
      expect(rollOffer(levels, rng, null)).toEqual(["twin_fang", "shuriken", "toxic_pool"])
      expect(draws()).toBe(4)
    }
    // Even draws that would land on Fireball in the full pool never reach it: 0.1 of the full
    // pool (128) is 12.8, inside Fireball (10..20); in the non-Mega pool it is Shuriken.
    const { rng } = scripted([0.9, 0.1, 0.1, 0.1])
    expect(rollOffer(levels, rng, null)).not.toContain("fireball")
  })

  it("with no non-Mega card offerable, the Mega is offered whatever the draw (not all fallbacks)", () => {
    for (const megaDraw of [0, MEGA_OFFER_CHANCE, 0.999999]) {
      const skill = scripted([megaDraw, 0])
      expect(rollOffer(onlyThese({ fireball: 4 }), skill.rng, null)).toEqual([
        "fireball",
        "fallback_heal",
        "fallback_gold",
      ])
      // The Mega draw is still made, then one draw for the Mega.
      expect(skill.draws()).toBe(2)

      const basic = scripted([megaDraw, 0])
      expect(rollOffer(onlyThese({ golden_ward: 5, cleave: 4 }), basic.rng, "cleave")).toEqual([
        "cleave",
        "fallback_heal",
        "fallback_gold",
      ])
    }
  })

  it("with two candidates the Mega is picked by weight, and never two Megas", () => {
    // Fireball (weight 10) and Cleave (15), catalog order: a Mega draw below 10/25 is Fireball.
    const levels: RunSkillLevels = { fireball: 4, might: 1, cleave: 4, haste: 1 }
    const skillMega = scripted([0, 9.9 / 25, 0, 0])
    expect(rollOffer(levels, skillMega.rng, "cleave")).toEqual(["fireball", "twin_fang", "shuriken"])
    const basicMega = scripted([0, 10.1 / 25, 0, 0])
    expect(rollOffer(levels, basicMega.rng, "cleave")).toEqual(["cleave", "twin_fang", "shuriken"])

    // The other candidate is left out of the remaining slots too, even when nothing else is left.
    const nothingElse = scripted([0, 0])
    const offer = rollOffer(onlyThese({ fireball: 4, cleave: 4 }), nothingElse.rng, "cleave")
    expect(offer).toEqual(["fireball", "fallback_heal", "fallback_gold"])
  })

  it("a skill Mega and the basic-attack Mega both count as candidates", () => {
    // Skill Mega: Golden Ward at 4 with Vitality.
    const skill = scripted([0.5, 0, 0, 0])
    expect(rollOffer({ golden_ward: 4, vitality: 1 }, skill.rng, null)[0]).toBe("golden_ward")
    expect(skill.draws()).toBe(4)
    // Basic-attack Mega: the run's card at 4 with Haste.
    const basic = scripted([0.5, 0, 0, 0])
    expect(rollOffer({ multishot: 4, haste: 1 }, basic.rng, "multishot")).toEqual([
      "multishot",
      "twin_fang",
      "fireball",
    ])
    expect(basic.draws()).toBe(4)
    const left = scripted([0.9, 0, 0, 0])
    expect(rollOffer({ multishot: 4, haste: 1 }, left.rng, "multishot")).not.toContain("multishot")
  })

  it("with size 1 the offer is the Mega or one non-Mega card", () => {
    const levels: RunSkillLevels = { fireball: 4, might: 1 }
    expect(rollOffer(levels, scripted([0, 0]).rng, null, 1)).toEqual(["fireball"])
    expect(rollOffer(levels, scripted([0.9, 0]).rng, null, 1)).toEqual(["twin_fang"])
  })

  it("chests are unchanged: no Mega draw, one draw per card, today's weighted order", () => {
    // 0.9 of Fireball 10 + Might 10 + Focus 8 (28) is 25.2: Focus, then Fireball, then Might.
    const { rng, draws } = scripted([0.9, 0, 0])
    expect(rollChestUpgrades({ fireball: 4, might: 1, focus: 2 }, rng, null)).toEqual([
      "focus",
      "fireball",
      "might",
    ])
    expect(draws()).toBe(3)
  })

  // SC-002 (Revision 2): over 1,000 seeded offers with a Mega candidate (and other cards left to
  // offer), 80% ± 3% contain a Mega, always in the first slot and never two.
  it("1,000 seeded offers with a candidate: MEGA_OFFER_CHANCE ± 3% have a Mega, first, never two", () => {
    const states: Array<[RunSkillLevels, BasicCardId | null]> = [
      [{ fireball: 4, might: 1 }, null],
      [{ multishot: 4, haste: 2, twin_fang: 2 }, "multishot"],
      [{ fireball: 4, might: 1, cleave: 4, haste: 1 }, "cleave"],
      [{ golden_ward: 4, vitality: 3, shuriken: 4, critical_eye: 1, focus: 2 }, "chain_lightning"],
      [{ ...levelsOf(ACTIVES.slice(0, 5), 5), chain_lightning: 4, haste: 1 }, "chain_lightning"],
    ]
    const rng = seededRng(28)
    let withMega = 0
    for (let offerIndex = 0; offerIndex < 1000; offerIndex++) {
      const [levels, runCard] = states[offerIndex % states.length]
      const offer = rollOffer(levels, rng, runCard)
      const megas = megaKeysOf(levels, offer)
      expect(megas.length).toBeLessThanOrEqual(1)
      if (megas.length === 1) {
        expect(offer[0]).toBe(megas[0])
        withMega++
      }
    }
    expect(withMega / 1000).toBeGreaterThanOrEqual(MEGA_OFFER_CHANCE - 0.03)
    expect(withMega / 1000).toBeLessThanOrEqual(MEGA_OFFER_CHANCE + 0.03)
  })
})
