import { describe, it, expect, beforeEach, afterEach } from "vitest"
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

let mountedWrapper: VueWrapper | null = null

beforeEach(() => {
  resetPlayerState()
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
