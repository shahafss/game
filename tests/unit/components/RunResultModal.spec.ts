import { describe, it, expect, beforeEach, afterEach } from "vitest"
import { nextTick } from "vue"
import { mount } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import { RunResultModal } from "@/components/game/RunResultModal"
import { addHeroXp, resetProgress, useGameState } from "@/composables/useGameState"
import { phaserBridge } from "@/game/PhaserBridge"

let mountedWrapper: VueWrapper | null = null

beforeEach(async () => {
  await resetProgress()
})

afterEach(() => {
  mountedWrapper?.unmount()
  mountedWrapper = null
})

/**
 * Mounts the modal, then emulates `RunScene.endRun()`: the XP is awarded to the selected hero
 * first, and only then `run:ended` is emitted with the same amount in `rewards.xp`.
 */
const endRunWithXp = async (startingXp: number, awardedXp: number): Promise<VueWrapper> => {
  addHeroXp(useGameState().state.selectedHeroId, startingXp)
  mountedWrapper = mount(RunResultModal)
  addHeroXp(useGameState().state.selectedHeroId, awardedXp)
  phaserBridge.emit("run:ended", {
    survivedWaves: 3,
    victory: false,
    stageId: null,
    rewards: { currency: {}, items: [], xp: awardedXp },
  })
  await nextTick()
  return mountedWrapper
}

describe("RunResultModal level-up", () => {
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
})
