import { describe, expect, it } from "vitest"
import { acquiredSkillsOf } from "@/components/game/acquiredSkills/acquiredSkills"
import { megaText } from "@/components/game/levelUp/cardFace"
import { SKILL_DEFINITIONS, getSkillDefinitionByKey } from "@/data/skills.catalog"
import { colors, rarityPalette } from "@/styles/tokens"

// Feature 030 Revision 1 (T022, FR-028, FR-029, FR-032, research R11, data-model section 7): the
// acquired-skill view models, built from the real catalog.

const actives = SKILL_DEFINITIONS.filter((definition) => definition.kind === "active")

const definitionOf = (key: string) => {
  const definition = getSkillDefinitionByKey(key)
  if (definition === undefined) throw new Error(`missing skill ${key}`)
  return definition
}

const repeat = (key: string, times: number): string[] => Array.from({ length: times }, () => key)

describe("acquiredSkillsOf basic-attack cards", () => {
  const basics = SKILL_DEFINITIONS.filter((definition) => definition.kind === "basic")

  it("starts at level 2 with the first pick (level 1 is free) and counts up to 4", () => {
    expect(basics).toHaveLength(3)
    for (const definition of basics) {
      for (let picks = 1; picks <= 3; picks++) {
        const [skill] = acquiredSkillsOf(repeat(definition.cardKey, picks))
        expect(skill.cardKey).toBe(definition.cardKey)
        expect(skill.kind).toBe("active")
        expect(skill.level).toBe(picks + 1)
        expect(skill.isMega).toBe(false)
        expect(skill.iconKey).toBe(definition.cardKey)
        expect(skill.name).toBe(definition.title)
        expect(skill.levelLabel).toBe(`Level ${picks + 1}`)
        expect(skill.description).toBe(definition.description)
        expect(skill.frameColor).toBe(rarityPalette[definition.rarity].fg)
      }
    }
  })

  it("is a Mega with its own name, icon and text after 4 picks, and stays 5 after more", () => {
    for (const definition of basics) {
      if (definition.kind !== "basic") continue
      for (const picks of [4, 6]) {
        const [skill] = acquiredSkillsOf(repeat(definition.cardKey, picks))
        expect(skill.level).toBe(5)
        expect(skill.isMega).toBe(true)
        expect(skill.iconKey).toBe(`${definition.cardKey}_mega`)
        expect(skill.name).toBe(definition.megaName)
        expect(skill.levelLabel).toBe("Mega")
        expect(skill.frameColor).toBe(colors.gold)
        expect(skill.description).toBe(megaText(definition))
      }
    }
  })

  it("lists the basic card with the actives, before passives, in first-seen order", () => {
    const skills = acquiredSkillsOf(["might", "fireball", "cleave", "cleave", "twin_fang"])
    expect(skills.map((skill) => [skill.cardKey, skill.kind, skill.level])).toEqual([
      ["fireball", "active", 1],
      ["cleave", "active", 3],
      ["twin_fang", "active", 1],
      ["might", "passive", 1],
    ])
  })
})

describe("acquiredSkillsOf", () => {
  it("counts picks, lists actives first, then passives, each in first-seen order", () => {
    const skills = acquiredSkillsOf(["might", "fireball", "fireball", "twin_fang"])
    expect(skills.map((skill) => [skill.cardKey, skill.kind, skill.level])).toEqual([
      ["fireball", "active", 2],
      ["twin_fang", "active", 1],
      ["might", "passive", 1],
    ])
  })

  it("makes a level 5 active a Mega with its own name, icon, label, frame and text", () => {
    const [skill] = acquiredSkillsOf([...repeat("twin_fang", 5), "swift_feet"])
    expect(skill.cardKey).toBe("twin_fang")
    expect(skill.isMega).toBe(true)
    expect(skill.iconKey).toBe("twin_fang_mega")
    expect(skill.name).toBe("Blade Fury")
    expect(skill.levelLabel).toBe("Mega")
    expect(skill.frameColor).toBe(colors.gold)
    expect(skill.description).toBe("7 fast daggers that pierce 2 enemies.")
  })

  it("gives every active its Mega name at level 5", () => {
    expect(actives).toHaveLength(6)
    for (const definition of actives) {
      const [skill] = acquiredSkillsOf(repeat(definition.cardKey, 5))
      expect(skill.isMega, definition.cardKey).toBe(true)
      expect(skill.name).toBe(definition.megaName)
      expect(skill.iconKey).toBe(`${definition.cardKey}_mega`)
    }
  })

  it("shows an active below level 5 with its catalog look", () => {
    const [skill] = acquiredSkillsOf(repeat("fireball", 4))
    const definition = definitionOf("fireball")
    expect(skill.isMega).toBe(false)
    expect(skill.iconKey).toBe("fireball")
    expect(skill.name).toBe(definition.title)
    expect(skill.levelLabel).toBe("Level 4")
    expect(skill.description).toBe(definition.description)
    expect(skill.frameColor).toBe(rarityPalette[definition.rarity].fg)
  })

  it("caps the level at 5", () => {
    const [skill] = acquiredSkillsOf(repeat("fireball", 7))
    expect(skill.level).toBe(5)
    expect(skill.isMega).toBe(true)
  })

  it("skips unknown keys and fallback rewards", () => {
    expect(acquiredSkillsOf(["nope", "fallback_heal", "fallback_gold", "old_key"])).toEqual([])
  })

  it("never makes a passive a Mega", () => {
    const [skill] = acquiredSkillsOf(repeat("might", 5))
    const definition = definitionOf("might")
    expect(skill.isMega).toBe(false)
    expect(skill.levelLabel).toBe("Level 5")
    expect(skill.iconKey).toBe("might")
    expect(skill.description).toBe(definition.description)
    expect(skill.frameColor).toBe(rarityPalette[definition.rarity].fg)
  })

  it("returns an empty list for no keys", () => {
    expect(acquiredSkillsOf([])).toEqual([])
  })
})
