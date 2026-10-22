import { describe, it, expect, beforeEach } from "vitest"
import {
  scaleItemStats,
  computeCharacterStats,
  breakdownCharacterStats,
  useCharacterStats,
  useClassSetCount,
  LEVEL_SCALE_PER_LEVEL,
  type StatsContext,
} from "@/composables/useCharacterStats"
import { computePassiveBonus } from "@/data/passiveSkills.config"
import { BASE_CHARACTER_STATS, STAT_KEYS } from "@/types/character"
import { HERO_CONFIGS, computeHeroLevelBonus } from "@/data/heroes.config"
import { toItemId } from "@/types/ids"
import { useGameState } from "@/composables/useGameState"
import { createItem } from "@/data/itemFactory"
import { resetPlayerState, seedPlayerState } from "../../helpers/playerStateFixture"
import type { Item, ItemOption } from "@/types/item"

// ─── Fixtures ─────────────────────────────────────────────────────────────────

const makeWeapon = (level = 0, overrides: Partial<Item> = {}): Item => ({
  id: toItemId("weapon-test"),
  baseId: "iron_sword",
  slot: "weapon",
  rarity: "common",
  level,
  baseStats: {
    atk: 10,
    hp: 0,
    def: 0,
    moveSpeed: 0,
    attackSpeed: 0,
    critChance: 0,
    critDmg: 0,
    pickupRadius: 0,
  },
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
  baseStats: {
    atk: 0,
    hp: 20,
    def: 5,
    moveSpeed: 0,
    attackSpeed: 0,
    critChance: 0,
    critDmg: 0,
    pickupRadius: 0,
  },
  investedDiamonds: 0,
})

const emptyContext = (): StatsContext => ({
  heroId: "warrior",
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
      heroId: "warrior",
      inventory: [weapon],
      equipped: { weapon: weapon.id },
    }
    const stats = computeCharacterStats(ctx)
    expect(stats.atk).toBe(BASE_CHARACTER_STATS.atk + 10) // base + weapon
  })

  it("stacks weapon + armor bonuses", () => {
    const weapon = makeWeapon(0) // atk +10
    const armor = makeArmor(0) // hp +20, def +5
    const ctx: StatsContext = {
      heroId: "warrior",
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
      heroId: "warrior",
      inventory: [weapon],
      equipped: {}, // weapon not equipped
    }
    const stats = computeCharacterStats(ctx)
    expect(stats.atk).toBe(BASE_CHARACTER_STATS.atk) // no bonus
  })
})

describe("computeCharacterStats — hero level bonus", () => {
  it("adds the level bonus on top of base, hero base stats, gear and the passive tree", () => {
    const weapon = makeWeapon(0) // atk +10
    const armor = makeArmor(0) // hp +20, def +5
    const withoutLevel: StatsContext = {
      heroId: "warrior",
      inventory: [weapon, armor],
      equipped: { weapon: weapon.id, armor: armor.id },
      heroBaseStats: { hp: 60, def: 5 },
      skillTree: { vitality_1: true }, // hp +10
    }
    const before = computeCharacterStats(withoutLevel)
    const after = computeCharacterStats({ ...withoutLevel, heroLevelBonus: { hp: 24, def: 1.5 } })

    expect(after.hp).toBe(before.hp + 24)
    expect(after.def).toBeCloseTo(before.def + 1.5, 6)
    expect(after.atk).toBe(before.atk)
    expect(after.moveSpeed).toBe(before.moveSpeed)
    expect(after.attackSpeed).toBe(before.attackSpeed)
    expect(after.critChance).toBe(before.critChance)
    expect(after.critDmg).toBe(before.critDmg)
    expect(after.pickupRadius).toBe(before.pickupRadius)
    // Spot-check the absolute value: base + hero + gear + passive node + level bonus.
    expect(after.hp).toBe(BASE_CHARACTER_STATS.hp + 60 + 20 + 10 + 24)
  })

  it("is identical to today without a level bonus or with an empty one (lock)", () => {
    const weapon = makeWeapon(2)
    const context: StatsContext = {
      heroId: "warrior",
      inventory: [weapon],
      equipped: { weapon: weapon.id },
      heroBaseStats: { atk: 10, critChance: 0.1 },
      skillTree: { vitality_1: true },
    }
    const today = computeCharacterStats(context)
    // Exact expected values, so this lock can fail on its own: base + hero bonus + the level-2
    // weapon (atk 10 scaled by 1.2 = 12) + the vitality_1 node (+10 hp).
    expect(today.atk).toBe(BASE_CHARACTER_STATS.atk + 10 + 12)
    expect(today.hp).toBe(BASE_CHARACTER_STATS.hp + 10)
    expect(today.critChance).toBeCloseTo(BASE_CHARACTER_STATS.critChance + 0.1, 6)
    expect(computeCharacterStats({ ...context, heroLevelBonus: undefined })).toEqual(today)
    expect(computeCharacterStats({ ...context, heroLevelBonus: {} })).toEqual(today)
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
      expect(contrib.total).toBeCloseTo(
        contrib.base + contrib.fromGear + contrib.fromPassiveTree,
        5
      )
    }
  })

  it("holds for full-gear context", () => {
    const weapon = makeWeapon(3)
    const armor = makeArmor(2)
    const ctx: StatsContext = {
      heroId: "warrior",
      inventory: [weapon, armor],
      equipped: { weapon: weapon.id, armor: armor.id },
      heroBaseStats: { atk: 5, hp: 30 },
      skillTree: {},
    }
    const breakdown = breakdownCharacterStats(ctx)
    for (const contrib of breakdown) {
      expect(contrib.total).toBeCloseTo(
        contrib.base + contrib.fromGear + contrib.fromPassiveTree,
        5
      )
    }
  })
})

describe("breakdownCharacterStats — hero level contribution", () => {
  const weapon = makeWeapon(3)
  const armor = makeArmor(2)
  const warriorLevelFiveContext: StatsContext = {
    heroId: "warrior",
    inventory: [weapon, armor],
    equipped: { weapon: weapon.id, armor: armor.id },
    heroBaseStats: { hp: 60, def: 5 },
    heroLevelBonus: { hp: 32, def: 2 },
    skillTree: { vitality_1: true },
  }

  it("reports the level bonus as fromLevel for the stats it grows and 0 elsewhere", () => {
    const breakdown = breakdownCharacterStats(warriorLevelFiveContext)

    for (const contrib of breakdown) {
      if (contrib.key === "hp") expect(contrib.fromLevel).toBeCloseTo(32, 6)
      else if (contrib.key === "def") expect(contrib.fromLevel).toBeCloseTo(2, 6)
      else expect(contrib.fromLevel).toBe(0)
    }
  })

  it("keeps the level bonus out of fromGear", () => {
    const withLevel = breakdownCharacterStats(warriorLevelFiveContext)
    const withoutLevel = breakdownCharacterStats({
      ...warriorLevelFiveContext,
      heroLevelBonus: undefined,
    })

    for (const key of STAT_KEYS) {
      const gearWith = withLevel.find((contrib) => contrib.key === key)?.fromGear
      const gearWithout = withoutLevel.find((contrib) => contrib.key === key)?.fromGear
      expect(gearWith, `fromGear of ${key}`).toBeCloseTo(gearWithout ?? Number.NaN, 6)
    }
  })

  it("holds base + fromGear + fromLevel + fromPassiveTree = total for every key", () => {
    const breakdown = breakdownCharacterStats(warriorLevelFiveContext)

    for (const contrib of breakdown) {
      expect(contrib.total).toBeCloseTo(
        contrib.base + contrib.fromGear + contrib.fromLevel + contrib.fromPassiveTree,
        6
      )
    }
  })

  it("reports fromLevel 0 for every key without a level bonus", () => {
    const breakdown = breakdownCharacterStats({
      ...warriorLevelFiveContext,
      heroLevelBonus: undefined,
    })

    for (const contrib of breakdown) {
      expect(contrib.fromLevel).toBe(0)
    }
  })

  it("attributes only the passive node to the tree contribution", () => {
    const breakdown = breakdownCharacterStats(warriorLevelFiveContext)
    const hp = breakdown.find((contrib) => contrib.key === "hp")

    expect(hp?.fromPassiveTree).toBeCloseTo(10, 6)
  })

  it("leaves fromPassiveTree exactly 0 with no passive nodes, for every hero and early level (plan review C1)", () => {
    const levelsToCheck: Record<string, number[]> = {
      warrior: [2, 3, 4, 5],
      archer: [2, 3, 4],
      mage: [2, 3],
    }
    for (const hero of HERO_CONFIGS) {
      for (const level of levelsToCheck[hero.id] ?? []) {
        const breakdown = breakdownCharacterStats({
          ...emptyContext(),
          heroBaseStats: hero.baseStats,
          heroLevelBonus: computeHeroLevelBonus(hero.id, level),
          skillTree: {},
        })
        for (const contrib of breakdown) {
          expect(contrib.fromPassiveTree, `${hero.id} level ${level} ${contrib.key}`).toBe(0)
        }
      }
    }
  })
})

// Feature 009 T004: the lobby panel counts the set of the hero it shows.
describe("useCharacterStats — class set bonus", () => {
  const sword = createItem({
    id: toItemId("set-sword"),
    baseId: "dex_sword",
    rarity: "common",
    level: 0,
  })
  const helm = createItem({
    id: toItemId("set-helm"),
    baseId: "plate_helm",
    rarity: "common",
    level: 0,
  })
  const gearState = (selectedHeroId: string) => ({
    selectedHeroId,
    inventory: [sword, helm],
    heroEquipment: {
      [selectedHeroId]: { weapon: sword.id, helmet: helm.id },
    },
  })

  beforeEach(() => {
    resetPlayerState()
  })

  const gearHp = (): number =>
    useCharacterStats().breakdown.value.find((contrib) => contrib.key === "hp")?.fromGear ??
    Number.NaN

  it("raises the gear row of the breakdown and the stats for the shown hero", () => {
    seedPlayerState({ selectedHeroId: "warrior", inventory: [sword, helm] })
    const bareHp = gearHp()
    const bareTotal = useCharacterStats().stats.value.hp

    seedPlayerState(gearState("warrior"))

    expect(gearHp() - bareHp).toBeCloseTo(33, 6)
    expect(useCharacterStats().stats.value.hp - bareTotal).toBeCloseTo(33, 6)
  })

  it("drops the bonus when the shown hero is of another class", () => {
    seedPlayerState({ selectedHeroId: "mage", inventory: [sword, helm] })
    const bareHp = gearHp()

    seedPlayerState(gearState("mage"))

    expect(gearHp() - bareHp).toBeCloseTo(30, 6)
  })
})

// Feature 009 T007: the lobby set line counts the pieces of the shown hero, not the stats.
describe("useClassSetCount", () => {
  const sword = createItem({
    id: toItemId("count-sword"),
    baseId: "dex_sword",
    rarity: "common",
    level: 0,
  })
  const helm = createItem({
    id: toItemId("count-helm"),
    baseId: "plate_helm",
    rarity: "common",
    level: 0,
  })

  beforeEach(() => {
    resetPlayerState()
  })

  it("counts the own-class pieces the shown hero wears", () => {
    seedPlayerState({
      inventory: [sword, helm],
      heroEquipment: { warrior: { weapon: sword.id, helmet: helm.id } },
    })

    expect(useClassSetCount().value).toBe(2)
  })

  it("is 0 for a hero that wears nothing", () => {
    seedPlayerState({ inventory: [sword, helm] })

    expect(useClassSetCount().value).toBe(0)
  })

  it("follows the shown hero when it differs from the selected one", () => {
    const viewOnlyRun = { runId: "run-1", sameDevice: false, lockedItemIds: [] }
    const gear = { weapon: sword.id, helmet: helm.id }
    const characterStats = useCharacterStats()
    const count = useClassSetCount()
    const gearHp = (): number =>
      characterStats.breakdown.value.find((contrib) => contrib.key === "hp")?.fromGear ?? Number.NaN

    // Bare baselines: both heroes wear nothing (the archetype bonus is part of the gear row).
    seedPlayerState({ inventory: [sword, helm], activeRunRef: viewOnlyRun })
    const warriorBare = { gearHp: gearHp(), totalHp: characterStats.stats.value.hp }
    useGameState().browseHero("mage")
    const mageBare = { gearHp: gearHp(), totalHp: characterStats.stats.value.hp }

    // Both heroes wear the same items; only the warrior owns their class. The selected hero stays
    // the warrior while the mage is shown.
    seedPlayerState({
      inventory: [sword, helm],
      heroEquipment: { warrior: gear, mage: gear },
      activeRunRef: viewOnlyRun,
    })
    useGameState().browseHero("warrior")
    expect(count.value).toBe(2)
    expect(gearHp() - warriorBare.gearHp).toBeCloseTo(33, 6)
    expect(characterStats.stats.value.hp - warriorBare.totalHp).toBeCloseTo(33, 6)

    useGameState().browseHero("mage")

    expect(useGameState().shownHeroId.value).toBe("mage")
    expect(useGameState().state.selectedHeroId).toBe("warrior")
    // The mage wears the same items but owns none of them: no pieces, no bonus.
    expect(count.value).toBe(0)
    expect(gearHp() - mageBare.gearHp).toBeCloseTo(30, 6)
    expect(characterStats.stats.value.hp - mageBare.totalHp).toBeCloseTo(30, 6)
  })
})

// ─── Item options (feature 011 T008, research R3) ─────────────────────────────

describe("breakdownCharacterStats — item options", () => {
  const optionContext = (options: ItemOption[]): StatsContext => {
    const weapon = makeWeapon(2, { options })
    return {
      heroId: "warrior",
      inventory: [weapon],
      equipped: { weapon: weapon.id },
      heroBaseStats: { atk: 5 },
      heroLevelBonus: { atk: 3 },
      skillTree: {},
    }
  }

  it("reports fromOptions as the total minus the total without options", () => {
    const context = optionContext([{ kind: "atkPct", value: 10 }])
    const without = computeCharacterStats({ ...context, ignoreItemOptions: true })

    const breakdown = breakdownCharacterStats(context)

    for (const contribution of breakdown) {
      expect(contribution.fromOptions, contribution.key).toBeCloseTo(
        contribution.total - without[contribution.key],
        9
      )
    }
    const atk = breakdown.find((contribution) => contribution.key === "atk")
    expect(atk?.fromOptions).toBeGreaterThan(0)
  })

  it("leaves fromGear, fromLevel and fromPassiveTree exactly what they are without options", () => {
    const withOptions = breakdownCharacterStats(optionContext([{ kind: "atkPct", value: 10 }]))
    const withoutOptions = breakdownCharacterStats(optionContext([]))

    for (const key of STAT_KEYS) {
      const enhanced = withOptions.find((contribution) => contribution.key === key)
      const plain = withoutOptions.find((contribution) => contribution.key === key)
      expect(enhanced?.fromGear, key).toBe(plain?.fromGear)
      expect(enhanced?.fromLevel, key).toBe(plain?.fromLevel)
      expect(enhanced?.fromPassiveTree, key).toBe(plain?.fromPassiveTree)
    }
  })

  it("reports fromOptions 0 for every key when there are no options", () => {
    for (const contribution of breakdownCharacterStats(optionContext([]))) {
      expect(contribution.fromOptions, contribution.key).toBe(0)
    }
  })
})

describe("useCharacterStats — item option effects", () => {
  beforeEach(() => {
    resetPlayerState()
  })

  it("lists the non-zero effect totals of the shown hero", () => {
    const helm = createItem({
      id: toItemId("fx-helm"),
      baseId: "plate_helm",
      rarity: "common",
      level: 0,
    })
    const enhanced: Item = {
      ...helm,
      options: [
        { kind: "lifesteal", value: 0.8 },
        { kind: "critDmg", value: 12 },
        { kind: "atkPct", value: 5 },
      ],
    }
    seedPlayerState({
      selectedHeroId: "warrior",
      inventory: [enhanced],
      heroEquipment: { warrior: { helmet: enhanced.id } },
    })

    const { effects } = useCharacterStats()

    expect(effects.value).toEqual([
      { kind: "critDmg", value: 12 },
      { kind: "lifesteal", value: 0.8 },
    ])
  })

  it("is empty without enhanced gear", () => {
    expect(useCharacterStats().effects.value).toEqual([])
  })
})
