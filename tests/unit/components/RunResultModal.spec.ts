// Every installGameplaySync() in this file MUST be disposed in afterEach: tests/setup.ts's
// phaserBridge.clear() removes the bridge handlers but not the module's install state, so a
// missing dispose makes the next test's install a silent no-op.

import { describe, it, expect, beforeEach, afterEach } from "vitest"
import { nextTick } from "vue"
import { mount } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import { RunResultModal } from "@/components/game/RunResultModal"
import { installGameplaySync } from "@/composables/useGameplaySync"
import { addHeroXp, resetProgress, useGameState } from "@/composables/useGameState"
import { ITEM_CATALOG } from "@/data/items.catalog"
import { createItem } from "@/data/itemFactory"
import { phaserBridge } from "@/game/PhaserBridge"
import type { BridgeEventMap } from "@/types/events"

let mountedWrapper: VueWrapper | null = null

beforeEach(async () => {
  await resetProgress()
})

afterEach(() => {
  mountedWrapper?.unmount()
  mountedWrapper = null
})

const makeRunEnded = (
  awardedXp: number,
  overrides: Partial<BridgeEventMap["run:ended"]> = {}
): BridgeEventMap["run:ended"] => ({
  survivedWaves: 3,
  victory: false,
  stageId: null,
  killGold: 0,
  rewards: { currency: {}, items: [], xp: awardedXp },
  ...overrides,
})

describe("RunResultModal level-up", () => {
  let disposeSync: () => void = () => {}

  beforeEach(() => {
    disposeSync = installGameplaySync()
  })

  afterEach(() => {
    disposeSync()
  })

  /**
   * Sets the starting XP, mounts the modal and emits only `run:ended`. The award now comes from
   * useGameplaySync, so the test no longer pre-applies XP (feature 004: the old ordering
   * dependency is gone).
   */
  const endRunWithXp = async (startingXp: number, awardedXp: number): Promise<VueWrapper> => {
    addHeroXp(useGameState().state.selectedHeroId, startingXp)
    mountedWrapper = mount(RunResultModal)
    phaserBridge.emit("run:ended", makeRunEnded(awardedXp))
    await nextTick()
    return mountedWrapper
  }

  it("shows Level up! with the new level when a run raises the level", async () => {
    const wrapper = await endRunWithXp(1900, 200)

    expect(wrapper.get('[data-testid="run-result-level-up"]').text()).toContain("Level up!")
    expect(wrapper.get('[data-testid="run-result-new-level"]').text()).toBe("Lv.3")
  })

  it("shows one level-up element with the final level when several levels are gained", async () => {
    const wrapper = await endRunWithXp(0, 2500)

    expect(wrapper.findAll('[data-testid="run-result-level-up"]')).toHaveLength(1)
    expect(wrapper.get('[data-testid="run-result-new-level"]').text()).toBe("Lv.3")
  })

  it("shows no level-up when the level stays the same", async () => {
    const wrapper = await endRunWithXp(100, 50)

    expect(wrapper.find('[data-testid="run-result-modal"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="run-result-level-up"]').exists()).toBe(false)
  })

  it("shows no level-up at the level cap", async () => {
    const wrapper = await endRunWithXp(49500, 600)

    expect(wrapper.find('[data-testid="run-result-modal"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="run-result-level-up"]').exists()).toBe(false)
  })

  it("shows when lastRunResult changes", async () => {
    mountedWrapper = mount(RunResultModal)

    phaserBridge.emit("run:ended", makeRunEnded(50))
    await nextTick()
    expect(mountedWrapper.find('[data-testid="run-result-modal"]').exists()).toBe(true)

    await mountedWrapper.get('[data-testid="run-result-return"]').trigger("click")
    expect(mountedWrapper.find('[data-testid="run-result-modal"]').exists()).toBe(false)

    phaserBridge.emit("run:ended", makeRunEnded(50))
    await nextTick()
    expect(mountedWrapper.find('[data-testid="run-result-modal"]').exists()).toBe(true)
  })
})

describe("RunResultModal is display-only", () => {
  it("writes nothing and stays hidden on run:ended when no sync is installed", async () => {
    const game = useGameState()
    const xpBefore = game.state.heroProgression[game.state.selectedHeroId]?.xp ?? 0
    mountedWrapper = mount(RunResultModal)

    phaserBridge.emit("run:ended", makeRunEnded(200, { survivedWaves: 6 }))
    await nextTick()

    expect(game.state.heroProgression[game.state.selectedHeroId]?.xp ?? 0).toBe(xpBefore)
    expect(game.state.highestWave).toBe(0)
    expect(game.state.passivePoints).toBe(0)
    expect(mountedWrapper.find('[data-testid="run-result-modal"]').exists()).toBe(false)
  })
})

describe("RunResultModal keeps a long loot list on screen", () => {
  const MANY_ITEMS = 20
  let disposeSync: () => void = () => {}

  beforeEach(() => {
    disposeSync = installGameplaySync()
  })

  afterEach(() => {
    disposeSync()
  })

  const endRunWithManyItems = async (): Promise<VueWrapper> => {
    const items = Array.from({ length: MANY_ITEMS }, (_, index) =>
      createItem({
        baseId: Object.keys(ITEM_CATALOG)[index % Object.keys(ITEM_CATALOG).length],
        rarity: "common",
      })
    )
    mountedWrapper = mount(RunResultModal, { attachTo: document.body })
    phaserBridge.emit(
      "run:ended",
      makeRunEnded(0, { victory: true, rewards: { currency: {}, items, xp: 0 } })
    )
    await nextTick()
    return mountedWrapper
  }

  it("scrolls the items grid inside a capped height", async () => {
    const wrapper = await endRunWithManyItems()
    const itemsGrid = wrapper.get('[data-testid="run-result-items"]').element
    const gridStyle = window.getComputedStyle(itemsGrid)

    expect(itemsGrid.children).toHaveLength(MANY_ITEMS)
    expect(gridStyle.overflowY).toBe("auto")
    expect(gridStyle.maxHeight).not.toBe("")
    expect(gridStyle.maxHeight).not.toBe("none")
  })

  it("lets the panel scroll instead of overflowing above the overlay", async () => {
    const wrapper = await endRunWithManyItems()
    const panelStyle = window.getComputedStyle(
      wrapper.get('[data-testid="run-result-modal"]').element.firstElementChild as Element
    )

    expect(panelStyle.margin).toBe("auto")
  })
})
