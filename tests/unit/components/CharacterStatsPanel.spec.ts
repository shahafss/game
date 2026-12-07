import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"
import { nextTick } from "vue"
import { mount } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import { CharacterStatsPanel, formatPartOf } from "@/components/meta/CharacterStatsPanel"
import { useGameState } from "@/composables/useGameState"
import { resetPlayerState, seedPlayerState } from "../../helpers/playerStateFixture"
import { formatPercent, formatSignedPercent } from "@/data/statFormat"
import { xpForLevel } from "@/data/heroes.config"
import { createItem } from "@/data/itemFactory"
import { toItemId } from "@/types/ids"
import type { Item, ItemOption } from "@/types/item"
import type * as CharacterStatsModule from "@/composables/useCharacterStats"
import { useCharacterStats } from "@/composables/useCharacterStats"
import { bandGearedPower, buildGear } from "@/data/combatBalance.rules"

// Feature 036: a test can force the total Defense or crit chance (set `forced.defense` or
// `forced.critChance`), because plain gear and levels cannot reach a value such as 147.5 or exactly
// 50%. Left null, the real composable runs untouched.
const forced = vi.hoisted(() => ({
  defense: null as number | null,
  critChance: null as number | null,
}))

vi.mock("@/composables/useCharacterStats", async (importOriginal) => {
  const actual = await importOriginal<typeof CharacterStatsModule>()
  return {
    ...actual,
    useCharacterStats: () => {
      const real = actual.useCharacterStats()
      if (forced.defense === null && forced.critChance === null) return real
      const value = { ...real.stats.value }
      if (forced.defense !== null) value.def = forced.defense
      if (forced.critChance !== null) value.critChance = forced.critChance
      return { ...real, stats: { value } as typeof real.stats }
    },
  }
})

let mountedWrapper: VueWrapper | null = null

beforeEach(() => {
  resetPlayerState()
  forced.defense = null
  forced.critChance = null
})

afterEach(() => {
  mountedWrapper?.unmount()
  mountedWrapper = null
})

const mountPanel = (): VueWrapper => {
  mountedWrapper = mount(CharacterStatsPanel)
  return mountedWrapper
}

const textOf = (wrapper: VueWrapper, testId: string): string =>
  wrapper.find(`[data-testid="${testId}"]`).text()

const existsIn = (wrapper: VueWrapper, testId: string): boolean =>
  wrapper.find(`[data-testid="${testId}"]`).exists()

describe("CharacterStatsPanel level contribution", () => {
  it("shows the Warrior level 5 contribution as its own line and the total", () => {
    seedPlayerState({ heroXp: { warrior: xpForLevel(5) } })
    const wrapper = mountPanel()

    expect(textOf(wrapper, "stat-level-hp")).toBe("+32 Lv")
    expect(textOf(wrapper, "stat-level-def")).toBe("+2 Lv")
    expect(existsIn(wrapper, "stat-level-atk")).toBe(false)
    expect(textOf(wrapper, "stat-total-hp")).toBe("192")
  })

  it("shows DEF with one decimal when it is not whole", () => {
    seedPlayerState({ heroXp: { warrior: xpForLevel(2) } })
    const wrapper = mountPanel()

    expect(textOf(wrapper, "stat-total-def")).toBe("5.5")
  })

  it("shows no level line at level 1", () => {
    const wrapper = mountPanel()

    expect(wrapper.find('[data-testid^="stat-level-"]').exists()).toBe(false)
  })

  it("does not show a passive tree line for a levelled Mage or Archer without passive nodes", () => {
    seedPlayerState({ selectedHeroId: "mage", heroXp: { mage: xpForLevel(2) } })
    const mageWrapper = mountPanel()
    expect(mageWrapper.find('[data-testid^="stat-tree-"]').exists()).toBe(false)
    mageWrapper.unmount()

    seedPlayerState({ selectedHeroId: "archer", heroXp: { archer: xpForLevel(2) } })
    const archerWrapper = mountPanel()
    expect(archerWrapper.find('[data-testid^="stat-tree-"]').exists()).toBe(false)
  })

  it("shows the passive tree line when a node is unlocked (positive control)", () => {
    seedPlayerState({ skillTree: { warrior: { vitality: 2 } } })
    const wrapper = mountPanel()

    expect(existsIn(wrapper, "stat-tree-hp")).toBe(true)
  })

  it("keeps the total element free of the bonus spans", () => {
    seedPlayerState({ heroXp: { warrior: xpForLevel(5) }, skillTree: { warrior: { vitality: 2 } } })
    const wrapper = mountPanel()

    expect(textOf(wrapper, "stat-total-hp")).toBe("202")
  })

  it("formats the Archer level 4 attack speed total", () => {
    seedPlayerState({ selectedHeroId: "archer", heroXp: { archer: xpForLevel(4) } })
    const wrapper = mountPanel()

    expect(textOf(wrapper, "stat-total-attackSpeed")).toBe("165%")
  })

  it("formats the Mage level 4 crit chance total (5% base + 10% archetype + 3% level)", () => {
    seedPlayerState({ selectedHeroId: "mage", heroXp: { mage: xpForLevel(4) } })
    const wrapper = mountPanel()

    expect(textOf(wrapper, "stat-total-critChance")).toBe("18%")
  })

  it("shows the level line on a mounted panel after XP is awarded (FR-008)", async () => {
    const wrapper = mountPanel()
    expect(existsIn(wrapper, "stat-level-hp")).toBe(false)

    seedPlayerState({ heroXp: { warrior: xpForLevel(5) } })
    await nextTick()

    expect(existsIn(wrapper, "stat-level-hp")).toBe(true)
  })
})

describe("CharacterStatsPanel while a run is on another device (view-only)", () => {
  it("shows the browsed hero's name and stats, not the server's hero", async () => {
    seedPlayerState({
      heroXp: { warrior: xpForLevel(5) },
      activeRunRef: { runId: "run-1", sameDevice: false, lockedItemIds: [] },
    })
    const wrapper = mountPanel()
    expect(wrapper.text()).toContain("Warrior")
    expect(existsIn(wrapper, "stat-level-hp")).toBe(true)

    useGameState().browseHero("mage")
    await nextTick()

    expect(wrapper.text()).toContain("Mage")
    // The unlevelled Mage has no level line, unlike the Warrior.
    expect(existsIn(wrapper, "stat-level-hp")).toBe(false)
  })
})

// Feature 011 T010 (FR-015): the stat rows include the options, and the effects get a list.
describe("CharacterStatsPanel item options", () => {
  const seedEnhancedWeapon = (options: ItemOption[]): void => {
    const sword = createItem({
      id: toItemId("opt-sword"),
      baseId: "dex_sword",
      rarity: "common",
      level: 0,
    })
    const enhanced: Item = { ...sword, options }
    seedPlayerState({
      selectedHeroId: "warrior",
      inventory: [enhanced],
      heroEquipment: { warrior: { weapon: enhanced.id } },
    })
  }

  it("shows the option part of a stat on its own line, and the total includes it", () => {
    seedEnhancedWeapon([{ kind: "atkPct", value: 10 }])
    const wrapper = mountPanel()

    expect(existsIn(wrapper, "stat-options-atk")).toBe(true)
    expect(textOf(wrapper, "stat-options-atk")).toMatch(/^\+\d+/)
    expect(existsIn(wrapper, "stat-options-hp")).toBe(false)
  })

  it("lists the non-zero effects in hero-effects", () => {
    seedEnhancedWeapon([
      { kind: "lifesteal", value: 0.8 },
      { kind: "freezeChance", value: 3 },
    ])
    const wrapper = mountPanel()

    const list = textOf(wrapper, "hero-effects")
    expect(list).toContain("Lifesteal 0.8%")
    expect(list).toContain("3% chance to freeze on hit")
  })

  it("shows no option line and no effects list without options", () => {
    const wrapper = mountPanel()

    expect(wrapper.find('[data-testid^="stat-options-"]').exists()).toBe(false)
    expect(existsIn(wrapper, "hero-effects")).toBe(false)
  })

  it("shows no effects list for stat-only options", () => {
    seedEnhancedWeapon([{ kind: "atkPct", value: 10 }])
    const wrapper = mountPanel()

    expect(existsIn(wrapper, "hero-effects")).toBe(false)
  })
})

// Feature 035 (FR-009): attack speed and crit damage read as percentages, like the item tooltip.
describe("CharacterStatsPanel percent stats", () => {
  const equipDexSword = (): void => {
    const sword = createItem({
      id: toItemId("pct-sword"),
      baseId: "dex_sword",
      rarity: "common",
      level: 0,
    })
    seedPlayerState({
      selectedHeroId: "warrior",
      inventory: [sword],
      heroEquipment: { warrior: { weapon: sword.id } },
    })
  }

  it("shows the attack speed total and its level part as percentages", () => {
    seedPlayerState({ selectedHeroId: "archer", heroXp: { archer: xpForLevel(4) } })
    const wrapper = mountPanel()

    expect(textOf(wrapper, "stat-total-attackSpeed")).toBe("165%")
    expect(textOf(wrapper, "stat-level-attackSpeed")).toBe("+15% Lv")
  })

  it("shows the gear part of attack speed as a signed percentage", () => {
    equipDexSword()
    const wrapper = mountPanel()

    expect(textOf(wrapper, "stat-gear-attackSpeed")).toBe("+25%")
    expect(textOf(wrapper, "stat-total-attackSpeed")).toBe("125%")
  })

  it("shows the tree part of attack speed as a signed percentage with its mark", () => {
    seedPlayerState({ selectedHeroId: "archer", skillTree: { archer: { rapid_fire: 2 } } })
    const wrapper = mountPanel()

    expect(textOf(wrapper, "stat-tree-attackSpeed")).toBe("+6%✦")
  })

  it("shows the option part of attack speed as a signed percentage with its mark", () => {
    const sword = createItem({
      id: toItemId("pct-opt-sword"),
      baseId: "dex_sword",
      rarity: "common",
      level: 0,
    })
    const enhanced: Item = { ...sword, options: [{ kind: "attackSpeedPct", value: 10 }] }
    seedPlayerState({
      selectedHeroId: "warrior",
      inventory: [enhanced],
      heroEquipment: { warrior: { weapon: enhanced.id } },
    })
    const wrapper = mountPanel()

    expect(textOf(wrapper, "stat-options-attackSpeed")).toBe("+13%✧")
  })

  it("shows the crit damage total and level part as percentages", () => {
    seedPlayerState({ selectedHeroId: "mage", heroXp: { mage: xpForLevel(4) } })
    const wrapper = mountPanel()

    expect(textOf(wrapper, "stat-level-critDmg")).toBe("+15% Lv")
    expect(textOf(wrapper, "stat-total-critDmg")).toBe("215%")
  })

  it("keeps the other rows in their old format, totals and parts", () => {
    equipDexSword()
    const wrapper = mountPanel()

    expect(textOf(wrapper, "stat-total-atk")).toBe("22")
    expect(textOf(wrapper, "stat-total-hp")).toBe("160")
    expect(textOf(wrapper, "stat-total-def")).toBe("5")
    expect(textOf(wrapper, "stat-total-moveSpeed")).toBe("220")
    expect(textOf(wrapper, "stat-total-critChance")).toBe("5%")
    expect(textOf(wrapper, "stat-total-pickupRadius")).toBe("80")
    expect(textOf(wrapper, "stat-gear-atk")).toBe("+12")
  })

  it("shows a crit chance part as a rounded percentage", () => {
    seedPlayerState({ selectedHeroId: "mage", heroXp: { mage: xpForLevel(4) } })
    const wrapper = mountPanel()

    expect(textOf(wrapper, "stat-level-critChance")).toBe("+3% Lv")
  })

  // No player state produces a negative part today, so the part formatter is tested directly.
  it("formats a negative part with a minus sign", () => {
    const attackSpeedRow = { key: "attackSpeed" } as const
    expect(
      formatPartOf(
        {
          ...attackSpeedRow,
          label: "",
          icon: "",
          format: formatPercent,
          formatPart: formatSignedPercent,
        },
        -0.05
      )
    ).toBe("-5%")
    expect(formatPartOf({ key: "atk", label: "", icon: "", format: (v) => v.toFixed(0) }, -5)).toBe(
      "-5"
    )
  })
})

// Feature 036 (FR-004): Defense now cuts damage taken, so the panel says by how much. The text sits
// outside stat-total-def, which gear-slots.cy.ts parses as a number.
describe("CharacterStatsPanel damage taken reduction", () => {
  const MINUS = "\u2212"

  it("shows -21% damage taken for Defense 27 and keeps the total unchanged", () => {
    seedPlayerState({ heroXp: { warrior: xpForLevel(45) } }) // 5 + 44 * 0.5 = 27
    const wrapper = mountPanel()

    expect(textOf(wrapper, "stat-total-def")).toBe("27")
    expect(textOf(wrapper, "stat-def-reduction")).toBe(`${MINUS}21% damage taken`)
  })

  it("shows -60% damage taken for Defense 147.5", () => {
    forced.defense = 147.5
    const wrapper = mountPanel()

    expect(textOf(wrapper, "stat-total-def")).toBe("147.5")
    expect(textOf(wrapper, "stat-def-reduction")).toBe(`${MINUS}60% damage taken`)
  })

  it("shows nothing for Defense 0", () => {
    seedPlayerState({ selectedHeroId: "mage" })
    const wrapper = mountPanel()

    expect(textOf(wrapper, "stat-total-def")).toBe("0")
    expect(existsIn(wrapper, "stat-def-reduction")).toBe(false)
  })
})

// Feature 036 T013 (FR-014, FR-015; research R5): the Crit Chance total shows the chance the hero
// fights with, at most 50%, marked `max` when capped; the parts stay the raw sources and the crit
// damage is unchanged. The stats sent to start a run stay uncapped.
describe("CharacterStatsPanel crit chance cap", () => {
  // The balance model's Mage geared for stage 10: level 15, the stage's full set at +0, 14 tree
  // points along the damage order (crit chance 67%, crit damage 296%).
  const seedGearedMage = (): void => {
    const power = bandGearedPower(10, 15)
    const gear = buildGear("mage", power.gear)
    seedPlayerState({
      selectedHeroId: "mage",
      heroXp: { mage: xpForLevel(power.level) },
      skillTree: { mage: { vitality: 4, strength: 5, precision: 5 } },
      inventory: gear,
      heroEquipment: { mage: Object.fromEntries(gear.map((item) => [item.slot, item.id])) },
    })
  }

  /** The number in a part text such as "+12%", "+3% Lv" or "+6%✦" (0 when the part is hidden). */
  const partPercent = (wrapper: VueWrapper, testId: string): number =>
    existsIn(wrapper, testId) ? Number(/[+-]?\d+/.exec(textOf(wrapper, testId))?.[0] ?? 0) : 0

  it("shows 50% marked max for a 67% / 296% Mage, raw parts, and 296% crit damage", () => {
    seedGearedMage()
    const { stats } = useCharacterStats()
    expect(stats.value.critChance).toBeCloseTo(0.67, 9)
    expect(stats.value.critDmg).toBeCloseTo(2.96, 9)

    const wrapper = mountPanel()

    expect(textOf(wrapper, "stat-total-critChance")).toBe("50%")
    expect(textOf(wrapper, "stat-crit-max")).toBe("max")
    expect(textOf(wrapper, "stat-total-critDmg")).toBe("296%")
    // The parts are the raw sources: with the 5% base they add up to the uncapped 67%, not to 50%
    const parts = ["gear", "level", "tree", "options"].map((source) =>
      partPercent(wrapper, `stat-${source}-critChance`)
    )
    expect(parts[0]).toBeGreaterThan(0)
    expect(parts[1]).toBeGreaterThan(0)
    expect(Math.abs(5 + parts.reduce((sum, part) => sum + part, 0) - 67)).toBeLessThanOrEqual(1)
  })

  it("keeps the stats from useCharacterStats uncapped (FR-015)", () => {
    seedGearedMage()
    mountPanel()

    expect(useCharacterStats().stats.value.critChance).toBeCloseTo(0.67, 9)
  })

  it("shows 40% and no marker under the cap", () => {
    forced.critChance = 0.4
    const wrapper = mountPanel()

    expect(textOf(wrapper, "stat-total-critChance")).toBe("40%")
    expect(existsIn(wrapper, "stat-crit-max")).toBe(false)
  })

  it("shows 50% and no marker at exactly 50%", () => {
    forced.critChance = 0.5
    const wrapper = mountPanel()

    expect(textOf(wrapper, "stat-total-critChance")).toBe("50%")
    expect(existsIn(wrapper, "stat-crit-max")).toBe(false)
  })

  it("shows the marker only on the Crit Chance row", () => {
    forced.critChance = 1.04
    const wrapper = mountPanel()

    expect(textOf(wrapper, "stat-total-critChance")).toBe("50%")
    expect(wrapper.findAll('[data-testid="stat-crit-max"]')).toHaveLength(1)
    expect(textOf(wrapper, "stat-total-critDmg")).not.toContain("max")
  })
})

// Feature 044 T024 (contracts/tutorial-ui.md U4a)
describe("CharacterStatsPanel tutorial markers", () => {
  it("has each target exactly once", async () => {
    mountedWrapper = mountPanel()
    expect(
      mountedWrapper.findAll('[data-tutorial-target="characterStats"]'),
      "characterStats"
    ).toHaveLength(1)
  })
})
