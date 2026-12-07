import { describe, expect, it } from "vitest"
import { cardFace, megaText } from "@/components/game/levelUp/cardFace"
import type { CardFace } from "@/components/game/levelUp/cardFace"
import { SKILL_DEFINITIONS, getSkillDefinitionByKey } from "@/data/skills.catalog"
import { nextCardFor } from "@/data/skillOffers.rules"
import { toSkillCardId } from "@/types/ids"
import type {
  ActiveSkillId,
  BasicCardId,
  PassiveSkillId,
  RunBuild,
  SkillCard,
} from "@/types/skills"
import { colors, rarityPalette } from "@/styles/tokens"

// Feature 030 (T005, research R2, data-model.md section 4): the pure view model of one card,
// built from the real catalog.

const EMPTY_BUILD: RunBuild = { actives: [], passives: [], basicCardKey: null }

/** The card a pick gives when the skill is at `level - 1` (what the director sends). */
const cardAt = (cardKey: string, level: number): SkillCard => {
  const view = nextCardFor(level > 1 ? { [cardKey]: level - 1 } : {}, cardKey)
  const definition = getSkillDefinitionByKey(cardKey)
  if (!view || !definition) throw new Error(`unknown card ${cardKey}`)
  return {
    id: toSkillCardId(`${cardKey}-${level}`),
    cardKey,
    title: view.title,
    description: view.description,
    rarity: view.rarity,
    effect: { kind: "fallback", reward: "heal" },
    weight: 0,
    level: view.level ?? 1,
    maxLevel: view.level === null ? 1 : view.maxLevel,
    isMega: view.isMega,
    skillKind: view.kind,
  }
}

const actives = SKILL_DEFINITIONS.filter((definition) => definition.kind === "active")
const passives = SKILL_DEFINITIONS.filter((definition) => definition.kind === "passive")
const fallbacks = SKILL_DEFINITIONS.filter((definition) => definition.kind === "fallback")

const buildWith = (activeKeys: string[], passiveKeys: string[]): RunBuild => ({
  actives: activeKeys.map((cardKey) => ({ cardKey: cardKey as ActiveSkillId, level: 1 })),
  passives: passiveKeys.map((cardKey) => ({ cardKey: cardKey as PassiveSkillId, level: 1 })),
  basicCardKey: null,
})

describe("cardFace name and look", () => {
  it("uses the catalog title without Lv. for every active and passive at levels 1-5", () => {
    for (const definition of [...actives, ...passives]) {
      for (let level = 1; level <= 5; level++) {
        const face = cardFace(cardAt(definition.cardKey, level), EMPTY_BUILD, "offer")
        const isMega = definition.kind === "active" && level === 5
        expect(face.name).toBe(isMega ? definition.megaName : definition.title)
        expect(face.name).not.toContain("Lv.")
        expect(face.look).toBe(isMega ? "mega" : "skill")
      }
    }
  })

  it("names both fallbacks by title and gives them the fallback look", () => {
    for (const definition of fallbacks) {
      const face = cardFace(cardAt(definition.cardKey, 1), EMPTY_BUILD, "offer")
      expect(face.name).toBe(definition.title)
      expect(face.look).toBe("fallback")
      expect(face.iconKey).toBe(definition.cardKey)
      expect(face.subLine).toBeNull()
    }
  })

  it("derives the Mega face for all 6 Megas", () => {
    expect(actives).toHaveLength(6)
    for (const definition of actives) {
      if (definition.kind !== "active") continue
      const card = cardAt(definition.cardKey, 5)
      const face = cardFace(card, EMPTY_BUILD, "offer")
      expect(face.look).toBe("mega")
      expect(face.name).toBe(definition.megaName)
      expect(face.subLine).toBe(`${definition.title} evolves`)
      expect(face.iconKey).toBe(`${definition.cardKey}_mega`)
      expect(face.text.startsWith("MEGA")).toBe(false)
      expect(card.description.startsWith(`MEGA ${definition.megaName}: `)).toBe(true)
      const stripped = card.description.slice(`MEGA ${definition.megaName}: `.length)
      expect(face.text).toBe(stripped.charAt(0).toUpperCase() + stripped.slice(1))
      expect(face.frameColor).toBe(colors.gold)
    }
  })

  it("strips the MEGA prefix literally for Venom Bloom", () => {
    const definition = actives.find(
      (entry) => entry.kind === "active" && entry.megaName === "Venom Bloom"
    )
    if (!definition || definition.kind !== "active") throw new Error("Venom Bloom not found")
    const face = cardFace(cardAt(definition.cardKey, 5), EMPTY_BUILD, "offer")
    expect(face.text.startsWith("Pools twice as big")).toBe(true)
  })

  it("keeps the icon key and text of a normal card, with no sub-line", () => {
    const card = cardAt("fireball", 2)
    const face = cardFace(card, EMPTY_BUILD, "offer")
    expect(face.iconKey).toBe("fireball")
    expect(face.text).toBe(card.description)
    expect(face.subLine).toBeNull()
  })

  it("colours the frame by rarity for a non-Mega", () => {
    for (const key of ["fireball", "might", "focus", "fallback_heal"]) {
      const card = cardAt(key, 1)
      expect(cardFace(card, EMPTY_BUILD, "offer").frameColor).toBe(rarityPalette[card.rarity].fg)
    }
  })
})

describe("cardFace pips", () => {
  const states = (face: CardFace): string[] => (face.pips ?? []).map((pip) => pip)

  it("has 5 pips: filled below level-1, offered at level-1, empty after", () => {
    for (const definition of [...actives, ...passives]) {
      for (let level = 1; level <= 5; level++) {
        const face = cardFace(cardAt(definition.cardKey, level), EMPTY_BUILD, "offer")
        expect(states(face)).toHaveLength(5)
        expect(states(face)).toEqual(
          Array.from({ length: 5 }, (_unused, index) =>
            index < level - 1 ? "filled" : index === level - 1 ? "offered" : "empty"
          )
        )
      }
    }
  })

  it("marks the new pip gained in chest mode", () => {
    const face = cardFace(cardAt("fireball", 3), EMPTY_BUILD, "chest")
    expect(states(face)).toEqual(["filled", "filled", "gained", "empty", "empty"])
  })

  it("has no pips for a fallback and a reward footer", () => {
    for (const definition of fallbacks) {
      const face = cardFace(cardAt(definition.cardKey, 1), EMPTY_BUILD, "offer")
      expect(face.pips).toBeNull()
      expect(face.footer).toBe("reward")
    }
  })

  it("has a pips footer for skills", () => {
    expect(cardFace(cardAt("might", 1), EMPTY_BUILD, "offer").footer).toBe("pips")
    expect(cardFace(cardAt("twin_fang", 5), EMPTY_BUILD, "offer").footer).toBe("pips")
  })
})

describe("cardFace isNew", () => {
  it("is true only for a non-fallback at level 1", () => {
    expect(cardFace(cardAt("might", 1), EMPTY_BUILD, "offer").isNew).toBe(true)
    expect(cardFace(cardAt("fireball", 1), EMPTY_BUILD, "offer").isNew).toBe(true)
    expect(cardFace(cardAt("might", 2), EMPTY_BUILD, "offer").isNew).toBe(false)
    expect(cardFace(cardAt("fireball", 5), EMPTY_BUILD, "offer").isNew).toBe(false)
    for (const definition of fallbacks) {
      expect(cardFace(cardAt(definition.cardKey, 1), EMPTY_BUILD, "offer").isNew).toBe(false)
    }
  })
})

const basics = SKILL_DEFINITIONS.filter((definition) => definition.kind === "basic")

describe("cardFace pairs", () => {
  it("shows an active's passive and a passive's active, with owned from the build", () => {
    for (const definition of actives) {
      if (definition.kind !== "active" || !definition.pairKey) continue
      const passive = getSkillDefinitionByKey(definition.pairKey)
      const notOwned = cardFace(cardAt(definition.cardKey, 2), EMPTY_BUILD, "offer").pairs
      expect(notOwned).toEqual([
        { iconKey: definition.pairKey, name: passive?.title, owned: false },
      ])
      const owned = cardFace(
        cardAt(definition.cardKey, 2),
        buildWith([], [definition.pairKey]),
        "offer"
      ).pairs
      expect(owned[0]?.owned).toBe(true)
    }
    for (const definition of passives) {
      if (definition.kind !== "passive" || !definition.pairKey) continue
      if (definition.cardKey === "haste") continue
      const active = getSkillDefinitionByKey(definition.pairKey)
      expect(cardFace(cardAt(definition.cardKey, 1), EMPTY_BUILD, "offer").pairs).toEqual([
        { iconKey: definition.pairKey, name: active?.title, owned: false },
      ])
      expect(
        cardFace(cardAt(definition.cardKey, 1), buildWith([definition.pairKey], []), "offer")
          .pairs[0]?.owned
      ).toBe(true)
    }
  })

  it("covers all 6 actives and the 6 paired passives", () => {
    const withPair = [...actives, ...passives].filter((definition) => definition.pairKey)
    expect(withPair).toHaveLength(12)
  })

  it("is empty for Focus and both fallbacks", () => {
    expect(cardFace(cardAt("focus", 1), EMPTY_BUILD, "offer").pairs).toEqual([])
    for (const definition of fallbacks) {
      expect(cardFace(cardAt(definition.cardKey, 1), EMPTY_BUILD, "offer").pairs).toEqual([])
    }
  })

  it("keeps the pair on a Mega card", () => {
    const face = cardFace(cardAt("fireball", 5), buildWith([], ["might"]), "offer")
    expect(face.pairs).toEqual([{ iconKey: "might", name: "Might", owned: true }])
  })

  it("pairs each basic card with Haste", () => {
    expect(basics).toHaveLength(3)
    for (const definition of basics) {
      expect(cardFace(cardAt(definition.cardKey, 2), EMPTY_BUILD, "offer").pairs).toEqual([
        { iconKey: "haste", name: "Haste", owned: false },
      ])
      expect(
        cardFace(cardAt(definition.cardKey, 2), buildWith([], ["haste"]), "offer").pairs[0]?.owned
      ).toBe(true)
    }
  })

  it("shows Wind Boomerang and the run's basic card on Haste, for each hero", () => {
    for (const definition of basics) {
      const build: RunBuild = { ...EMPTY_BUILD, basicCardKey: definition.cardKey as BasicCardId }
      expect(cardFace(cardAt("haste", 1), build, "offer").pairs).toEqual([
        { iconKey: "wind_boomerang", name: "Wind Boomerang", owned: false },
        { iconKey: definition.cardKey, name: definition.title, owned: false },
      ])
    }
  })

  it("marks the basic partner of Haste owned once the card is in the build's actives", () => {
    const build: RunBuild = {
      actives: [{ cardKey: "cleave", level: 2 }],
      passives: [],
      basicCardKey: "cleave",
    }
    const pairs = cardFace(cardAt("haste", 2), build, "offer").pairs
    expect(pairs.map((pair) => pair.owned)).toEqual([false, true])
  })

  it("shows only Wind Boomerang on Haste when the run has no basic card", () => {
    expect(cardFace(cardAt("haste", 1), EMPTY_BUILD, "offer").pairs).toEqual([
      { iconKey: "wind_boomerang", name: "Wind Boomerang", owned: false },
    ])
  })
})

describe("cardFace basic cards", () => {
  it("uses the Mega look, sub-line, icon and text at level 5", () => {
    for (const definition of basics) {
      if (definition.kind !== "basic") continue
      const face = cardFace(cardAt(definition.cardKey, 5), EMPTY_BUILD, "offer")
      expect(face.look).toBe("mega")
      expect(face.name).toBe(definition.megaName)
      expect(face.subLine).toBe(`${definition.title} evolves`)
      expect(face.iconKey).toBe(`${definition.cardKey}_mega`)
      expect(face.frameColor).toBe(colors.gold)
      expect(face.text).toBe(megaText(definition))
      expect(face.text).not.toMatch(/^MEGA/)
    }
  })

  it("is never new (its first offer is level 2) and has pips", () => {
    for (const definition of basics) {
      const face = cardFace(cardAt(definition.cardKey, 2), EMPTY_BUILD, "offer")
      expect(face.isNew).toBe(false)
      expect(face.look).toBe("skill")
      expect(face.pips).toEqual(["filled", "offered", "empty", "empty", "empty"])
    }
  })

  it("needs Haste at level 4 unless the build owns it", () => {
    for (const definition of basics) {
      expect(cardFace(cardAt(definition.cardKey, 4), EMPTY_BUILD, "offer").megaNeeds).toBe("Haste")
      expect(
        cardFace(cardAt(definition.cardKey, 4), buildWith([], ["haste"]), "offer").megaNeeds
      ).toBeNull()
      expect(cardFace(cardAt(definition.cardKey, 3), EMPTY_BUILD, "offer").megaNeeds).toBeNull()
    }
  })
})

describe("cardFace megaNeeds", () => {
  it("names the passive for an active at level 4 whose passive is not owned", () => {
    for (const definition of actives) {
      if (definition.kind !== "active" || !definition.pairKey) continue
      const passive = getSkillDefinitionByKey(definition.pairKey)
      expect(cardFace(cardAt(definition.cardKey, 4), EMPTY_BUILD, "offer").megaNeeds).toBe(
        passive?.title
      )
    }
  })

  it("is null at level 4 when the passive is owned", () => {
    expect(cardFace(cardAt("fireball", 4), buildWith([], ["might"]), "offer").megaNeeds).toBeNull()
  })

  it("is null at levels 1-3 and 5 and for passives", () => {
    for (const level of [1, 2, 3, 5]) {
      expect(cardFace(cardAt("fireball", level), EMPTY_BUILD, "offer").megaNeeds).toBeNull()
    }
    for (let level = 1; level <= 5; level++) {
      expect(cardFace(cardAt("might", level), EMPTY_BUILD, "offer").megaNeeds).toBeNull()
    }
    expect(cardFace(cardAt("fallback_gold", 1), EMPTY_BUILD, "offer").megaNeeds).toBeNull()
  })
})

describe("cardFace Mega text", () => {
  it("never starts lowercase and has no MEGA prefix for all 6 Megas", () => {
    expect(actives).toHaveLength(6)
    for (const definition of actives) {
      const face = cardFace(cardAt(definition.cardKey, 5), EMPTY_BUILD, "offer")
      // A text that opens with a digit stays as it is; no Mega text may open lowercase
      expect(face.text.charAt(0), definition.cardKey).toMatch(/[A-Z0-9]/)
      expect(face.text).not.toMatch(/^MEGA/)
    }
  })
})

describe("megaText", () => {
  it("equals the text of the Mega card face for every active", () => {
    for (const definition of actives) {
      const face = cardFace(cardAt(definition.cardKey, 5), EMPTY_BUILD, "offer")
      expect(megaText(definition), definition.cardKey).toBe(face.text)
    }
  })

  it("strips the MEGA prefix of Blade Fury", () => {
    const definition = getSkillDefinitionByKey("twin_fang")
    if (definition?.kind !== "active") throw new Error("twin_fang must be an active")
    expect(megaText(definition)).toBe("7 fast daggers that pierce 2 enemies.")
  })
})
