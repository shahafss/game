import { describe, it, expect, beforeEach, afterEach } from "vitest"
import { nextTick } from "vue"
import { mount } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import { CharacterStatsPanel } from "@/components/meta/CharacterStatsPanel"
import { useGameState } from "@/composables/useGameState"
import { resetPlayerState, seedPlayerState } from "../../helpers/playerStateFixture"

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
    seedPlayerState({ heroXp: { warrior: 4000 } })
    const wrapper = mountPanel()

    expect(textOf(wrapper, "stat-level-hp")).toBe("+32 Lv")
    expect(textOf(wrapper, "stat-level-def")).toBe("+2 Lv")
    expect(existsIn(wrapper, "stat-level-atk")).toBe(false)
    expect(textOf(wrapper, "stat-total-hp")).toBe("192")
  })

  it("shows DEF with one decimal when it is not whole", () => {
    seedPlayerState({ heroXp: { warrior: 1000 } })
    const wrapper = mountPanel()

    expect(textOf(wrapper, "stat-total-def")).toBe("5.5")
  })

  it("shows no level line at level 1", () => {
    const wrapper = mountPanel()

    expect(wrapper.find('[data-testid^="stat-level-"]').exists()).toBe(false)
  })

  it("does not show a passive tree line for a levelled Mage or Archer without passive nodes", () => {
    seedPlayerState({ selectedHeroId: "mage", heroXp: { mage: 1000 } })
    const mageWrapper = mountPanel()
    expect(mageWrapper.find('[data-testid^="stat-tree-"]').exists()).toBe(false)
    mageWrapper.unmount()

    seedPlayerState({ selectedHeroId: "archer", heroXp: { archer: 1000 } })
    const archerWrapper = mountPanel()
    expect(archerWrapper.find('[data-testid^="stat-tree-"]').exists()).toBe(false)
  })

  it("shows the passive tree line when a node is unlocked (positive control)", () => {
    seedPlayerState({ skillTree: { warrior: { vitality_1: true } } })
    const wrapper = mountPanel()

    expect(existsIn(wrapper, "stat-tree-hp")).toBe(true)
  })

  it("keeps the total element free of the bonus spans", () => {
    seedPlayerState({ heroXp: { warrior: 4000 }, skillTree: { warrior: { vitality_1: true } } })
    const wrapper = mountPanel()

    expect(textOf(wrapper, "stat-total-hp")).toBe("202")
  })

  it("formats the Archer level 4 attack speed total", () => {
    seedPlayerState({ selectedHeroId: "archer", heroXp: { archer: 3000 } })
    const wrapper = mountPanel()

    expect(textOf(wrapper, "stat-total-attackSpeed")).toBe("1.65x")
  })

  it("formats the Mage level 4 crit chance total (5% base + 10% archetype + 3% level)", () => {
    seedPlayerState({ selectedHeroId: "mage", heroXp: { mage: 3000 } })
    const wrapper = mountPanel()

    expect(textOf(wrapper, "stat-total-critChance")).toBe("18%")
  })

  it("shows the level line on a mounted panel after XP is awarded (FR-008)", async () => {
    const wrapper = mountPanel()
    expect(existsIn(wrapper, "stat-level-hp")).toBe(false)

    seedPlayerState({ heroXp: { warrior: 4000 } })
    await nextTick()

    expect(existsIn(wrapper, "stat-level-hp")).toBe(true)
  })
})

describe("CharacterStatsPanel while a run is on another device (view-only)", () => {
  it("shows the browsed hero's name and stats, not the server's hero", async () => {
    seedPlayerState({
      heroXp: { warrior: 4000 },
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
