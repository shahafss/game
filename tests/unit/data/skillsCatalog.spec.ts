import { describe, it, expect } from "vitest"
import { FALLBACK_HEAL_SHARE } from "@/data/fallbackCards.config"
import {
  ACTIVE_SLOTS,
  CHEST_UPGRADES,
  MAX_SKILL_LEVEL,
  MEGA_OFFER_CHANCE,
  OFFER_SIZE,
  PASSIVE_SLOTS,
  SKILL_DEFINITIONS,
  getBasicCardDefinition,
  getSkillDefinitionByKey,
  isActiveSkillId,
  isBasicCardId,
} from "@/data/skills.catalog"
import type {
  ActiveCardDefinition,
  BasicCardDefinition,
  PassiveCardDefinition,
} from "@/types/skills"

// Feature 028 (T003; data-model §1): the reworked catalog. The old SKILL_CATALOG and its stat
// and weapon cards are gone (T014).
const actives = SKILL_DEFINITIONS.filter(
  (definition): definition is ActiveCardDefinition => definition.kind === "active"
)
const passives = SKILL_DEFINITIONS.filter(
  (definition): definition is PassiveCardDefinition => definition.kind === "passive"
)

const basics = SKILL_DEFINITIONS.filter(
  (definition): definition is BasicCardDefinition => definition.kind === "basic"
)

describe("SKILL_DEFINITIONS (feature 028)", () => {
  // Feature 040 adds the three basic-attack cards: 15 -> 18 definitions.
  it("holds 6 actives, 3 basic cards, 7 passives and 2 fallbacks", () => {
    expect(actives).toHaveLength(6)
    expect(basics).toHaveLength(3)
    expect(passives).toHaveLength(7)
    expect(SKILL_DEFINITIONS.filter((definition) => definition.kind === "fallback")).toHaveLength(2)
    expect(SKILL_DEFINITIONS).toHaveLength(18)
  })

  it("has the constants", () => {
    expect(MAX_SKILL_LEVEL).toBe(5)
    expect(ACTIVE_SLOTS).toBe(6)
    expect(PASSIVE_SLOTS).toBe(6)
    expect(OFFER_SIZE).toBe(3)
    expect(CHEST_UPGRADES).toBe(3)
  })

  // Feature 040 Revision 2 (FR-005a, research R22): the share of offers that show a ready Mega.
  it("MEGA_OFFER_CHANCE is a chance in 0..1, 0.8 by default", () => {
    expect(MEGA_OFFER_CHANCE).toBeGreaterThanOrEqual(0)
    expect(MEGA_OFFER_CHANCE).toBeLessThanOrEqual(1)
    expect(MEGA_OFFER_CHANCE).toBe(0.8)
  })

  it.each([
    ["twin_fang", "Twin Fang", "Blade Fury", "swift_feet"],
    ["fireball", "Fireball", "Meteor Strike", "might"],
    ["shuriken", "Shuriken", "Storm Star", "critical_eye"],
    ["toxic_pool", "Toxic Pool", "Venom Bloom", "deadly_strikes"],
    ["wind_boomerang", "Wind Boomerang", "Typhoon", "haste"],
    ["golden_ward", "Golden Ward", "Divine Halo", "vitality"],
  ])("active %s has title %s, Mega %s and pair %s, epic, weight 10", (key, title, mega, pair) => {
    const definition = actives.find((entry) => entry.cardKey === key)
    expect(definition?.title).toBe(title)
    expect(definition?.megaName).toBe(mega)
    expect(definition?.pairKey).toBe(pair)
    expect(definition?.rarity).toBe("epic")
    expect(definition?.weight).toBe(10)
  })

  it.each([
    ["might", "Might", "atk", 0.06, "fireball", "common", 10],
    ["haste", "Haste", "attackSpeed", 0.05, "wind_boomerang", "uncommon", 10],
    ["swift_feet", "Swift Feet", "moveSpeed", 0.06, "twin_fang", "common", 10],
    ["vitality", "Vitality", "hp", 0.1, "golden_ward", "common", 10],
    ["critical_eye", "Critical Eye", "critChance", 0.03, "shuriken", "rare", 10],
    ["deadly_strikes", "Deadly Strikes", "critDmg", 0.2, "toxic_pool", "rare", 10],
    ["focus", "Focus", "activeCooldown", 0.06, null, "rare", 8],
  ])("passive %s has the table values", (key, title, stat, perLevel, pair, rarity, weight) => {
    const definition = passives.find((entry) => entry.cardKey === key)
    expect(definition?.title).toBe(title)
    expect(definition?.stat).toBe(stat)
    expect(definition?.perLevel).toBe(perLevel)
    expect(definition?.pairKey).toBe(pair)
    expect(definition?.rarity).toBe(rarity)
    expect(definition?.weight).toBe(weight)
  })

  it("pairs every active with a passive that names it back (Focus has no pair)", () => {
    for (const active of actives) {
      const pair = passives.find((entry) => entry.cardKey === active.pairKey)
      expect(pair, active.cardKey).toBeDefined()
      expect(pair?.pairKey).toBe(active.cardKey)
    }
    expect(passives.find((entry) => entry.cardKey === "focus")?.pairKey).toBeNull()
    expect(passives.filter((entry) => entry.pairKey !== null)).toHaveLength(6)
  })

  it("gives every active and passive 5 level texts and a one-line description", () => {
    for (const definition of [...actives, ...passives]) {
      expect(definition.levelDescriptions, definition.cardKey).toHaveLength(5)
      for (const text of definition.levelDescriptions) expect(text.length).toBeGreaterThan(0)
      expect(definition.description.length).toBeGreaterThan(0)
      expect(definition.description).not.toContain("\n")
    }
  })

  it("describes Golden Ward as running sparks that hit, with no push, +1 spark per level and a dark Divine Halo", () => {
    const ward = actives.find((entry) => entry.cardKey === "golden_ward")
    expect(ward?.description).toBe("Energy sparks circle you and hit everything they touch.")
    expect(ward?.levelDescriptions).toEqual([
      "2 energy sparks circle you and hit what they touch.",
      "+1 spark, faster.",
      "+1 spark, faster.",
      "+1 spark, faster.",
      "MEGA Divine Halo: a dark energy ring that hurts all it touches, and its faster sparks hit too.",
    ])
    const texts = [ward?.description ?? "", ...(ward?.levelDescriptions ?? [])].join(" ")
    expect(texts.toLowerCase()).not.toContain("push")
    expect(texts.toLowerCase()).not.toContain("orbs")
  })

  it("names the Mega at level 5 of every active", () => {
    for (const active of actives) {
      expect(active.levelDescriptions[4]).toContain(active.megaName)
    }
  })

  it("describes the Typhoon (Wind Boomerang's Mega) as whirlwinds, not crescents", () => {
    const wind = actives.find((entry) => entry.cardKey === "wind_boomerang")
    expect(wind?.megaName).toBe("Typhoon")
    expect(wind?.levelDescriptions[4]).toBe(
      "MEGA Typhoon: whirlwinds spin out from you and shred all around them."
    )
    expect(wind?.levelDescriptions[4]).not.toContain("crescent")
    expect(wind?.description).toBe(
      "A crescent that flies out and comes back, hitting on both passes."
    )
  })

  it("says what Venom Bloom's Mega gives: twice-as-large pools and the death bloom", () => {
    const toxic = actives.find((entry) => entry.cardKey === "toxic_pool")
    expect(toxic?.levelDescriptions[4]).toBe(
      "MEGA Venom Bloom: pools twice as big, and poisoned enemies leave a new pool when they die."
    )
  })

  it("names the running total in passive texts", () => {
    const might = passives.find((entry) => entry.cardKey === "might")
    expect(might?.levelDescriptions[0]).toBe("+6% attack.")
    expect(might?.levelDescriptions[2]).toBe("+6% attack (+18% total).")
    const eye = passives.find((entry) => entry.cardKey === "critical_eye")
    expect(eye?.levelDescriptions[4]).toBe("+3% crit chance (+15% total).")
    const deadly = passives.find((entry) => entry.cardKey === "deadly_strikes")
    expect(deadly?.levelDescriptions[2]).toBe("+0.2× crit damage (+0.6× total).")
    const focus = passives.find((entry) => entry.cardKey === "focus")
    expect(focus?.levelDescriptions[2]).toBe("−6% active skill cooldown (−18% total).")
    const haste = passives.find((entry) => entry.cardKey === "haste")
    expect(haste?.levelDescriptions[1]).toBe("+5% basic attack speed (+10% total).")
  })

  it("builds every passive text from its perLevel (a changed perLevel changes the text)", () => {
    for (const entry of passives) {
      const total = (level: number): string => {
        if (entry.stat === "critDmg") return `+${(entry.perLevel * level).toFixed(1)}×`
        const percent = Math.round(entry.perLevel * 100 * level)
        return entry.stat === "activeCooldown" ? `−${percent}%` : `+${percent}%`
      }
      entry.levelDescriptions.forEach((text, index) => {
        const level = index + 1
        expect(text, `${entry.cardKey} level ${level}`).toContain(total(level))
      })
      expect(entry.description, entry.cardKey).toContain(total(1))
    }
  })

  it("builds the heal fallback text from FALLBACK_HEAL_SHARE", () => {
    expect(getSkillDefinitionByKey("fallback_heal")?.description).toBe(
      `Restore ${Math.round(FALLBACK_HEAL_SHARE * 100)}% of your max HP.`
    )
  })

  it("has the two fallback cards", () => {
    expect(getSkillDefinitionByKey("fallback_heal")?.kind).toBe("fallback")
    expect(getSkillDefinitionByKey("fallback_gold")?.kind).toBe("fallback")
  })

  it("finds every key and nothing else", () => {
    for (const definition of SKILL_DEFINITIONS) {
      expect(getSkillDefinitionByKey(definition.cardKey)).toBe(definition)
    }
    expect(getSkillDefinitionByKey("arcane_orb")).toBeUndefined()
    expect(new Set(SKILL_DEFINITIONS.map((entry) => entry.cardKey)).size).toBe(18)
  })

  it("has none of the old cards (feature 028: the old catalog is removed)", () => {
    for (const oldKey of [
      "sharper_strikes",
      "iron_skin",
      "rapid_fire",
      "prismatic_surge",
      "arcane_orb",
    ]) {
      expect(getSkillDefinitionByKey(oldKey)).toBeUndefined()
    }
  })
})

describe("isActiveSkillId (feature 028)", () => {
  it("accepts the six active ids and nothing else", () => {
    for (const id of [
      "twin_fang",
      "fireball",
      "shuriken",
      "toxic_pool",
      "wind_boomerang",
      "golden_ward",
    ]) {
      expect(isActiveSkillId(id)).toBe(true)
    }
    for (const id of ["arcane_orb", "might", "fallback_heal", "", "sharper_strikes"]) {
      expect(isActiveSkillId(id)).toBe(false)
    }
  })
})

describe("basic-attack cards (feature 040, data-model §2)", () => {
  it("has one card per hero with unique keys", () => {
    expect(basics.map((entry) => entry.heroId).sort()).toEqual(["archer", "mage", "warrior"])
    expect(basics.map((entry) => entry.cardKey).sort()).toEqual([
      "chain_lightning",
      "cleave",
      "multishot",
    ])
    expect(new Set(basics.map((entry) => entry.cardKey)).size).toBe(3)
  })

  it("matches each hero to its card and Mega name", () => {
    // Feature 040 Revision 2 (FR-001a, research R19): the Warrior Mega is a triple slash, not a
    // spin, so it is "Trinity Slash" (was "Whirlwind")
    expect(getBasicCardDefinition("cleave")).toMatchObject({
      heroId: "warrior",
      title: "Cleave",
      megaName: "Trinity Slash",
    })
    expect(getBasicCardDefinition("multishot")).toMatchObject({
      heroId: "archer",
      title: "Multishot",
      megaName: "Hunter's Volley",
    })
    expect(getBasicCardDefinition("chain_lightning")).toMatchObject({
      heroId: "mage",
      title: "Chain Lightning",
      megaName: "Void Storm",
    })
  })

  it("is epic, weight 15 and pairs with haste; haste keeps wind_boomerang", () => {
    for (const entry of basics) {
      expect(entry.rarity).toBe("epic")
      expect(entry.weight).toBe(15)
      expect(entry.pairKey).toBe("haste")
      expect(entry.levelDescriptions).toHaveLength(5)
      expect(entry.levelDescriptions[4].startsWith(`MEGA ${entry.megaName}: `)).toBe(true)
    }
    const haste = getSkillDefinitionByKey("haste")
    expect(haste?.kind === "passive" && haste.pairKey).toBe("wind_boomerang")
  })

  // Feature 040 Revision 1 (FR-017a, FR-017b, research R18): level 4 no longer reaches farther or
  // pushes harder, it pushes more often (was "Longer reach and a harder push."); the other levels'
  // texts still hold.
  // Feature 040 Revision 2 (FR-001a, research R19): the level-5 text names "Trinity Slash" and its
  // three slashes (was "MEGA Whirlwind: spin and hit everything around you.").
  it("Cleave's level texts match the Revision 2 sword (level 4 pushes more often, Trinity Slash)", () => {
    expect(getBasicCardDefinition("cleave")?.levelDescriptions).toEqual([
      "Your sword swings in front of you.",
      "A wider, longer swing.",
      "Also slash behind you.",
      "Hits push enemies back more often.",
      "MEGA Trinity Slash: three slashes hit everything around you.",
    ])
  })

  // Feature 040 Revision 2 (FR-001a): the old Mega name is gone from every text the player sees
  // (Typhoon's "whirlwinds" describe wind, not the Warrior Mega, so the check is case-sensitive).
  it('no card text says the old Warrior Mega name "Whirlwind"', () => {
    for (const definition of SKILL_DEFINITIONS) {
      const texts = [
        definition.title,
        definition.description,
        ...("megaName" in definition ? [definition.megaName] : []),
        ...("levelDescriptions" in definition ? definition.levelDescriptions : []),
      ]
      for (const text of texts) expect(text, definition.cardKey).not.toContain("Whirlwind")
    }
  })

  it("sits between the actives and the passives", () => {
    const kinds = SKILL_DEFINITIONS.map((entry) => entry.kind)
    expect(kinds.indexOf("basic")).toBe(kinds.lastIndexOf("active") + 1)
    expect(kinds.lastIndexOf("basic")).toBe(kinds.indexOf("passive") - 1)
  })

  it("isBasicCardId accepts the three keys; isActiveSkillId rejects them", () => {
    for (const key of ["cleave", "multishot", "chain_lightning"]) {
      expect(isBasicCardId(key)).toBe(true)
      expect(isActiveSkillId(key)).toBe(false)
    }
    for (const key of ["twin_fang", "haste", "fallback_heal", ""]) {
      expect(isBasicCardId(key)).toBe(false)
    }
  })
})
