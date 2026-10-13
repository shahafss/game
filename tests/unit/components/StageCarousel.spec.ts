import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"
import { nextTick } from "vue"
import { mount, flushPromises } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import { StageCarousel } from "@/components/meta/StageCarousel"
import { resetProgress, unlockStage, useGameState } from "@/composables/useGameState"
import { STAGES } from "@/data/stages.config"

const CARD_WIDTH = 300
const TRACK_WIDTH = 300

let mountedWrapper: VueWrapper | null = null

beforeEach(async () => {
  await resetProgress()
  vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame"] })
})

afterEach(() => {
  mountedWrapper?.unmount()
  mountedWrapper = null
  vi.useRealTimers()
})

const mountCarousel = async (
  onViewedStageChange: (stageId: string) => void
): Promise<VueWrapper> => {
  mountedWrapper = mount(StageCarousel, { props: { onViewedStageChange } })
  await flushPromises()
  return mountedWrapper
}

/** Gives the track and its cards a fixed layout (happy-dom has none) and scrolls to a card. */
const scrollToCardIndex = async (wrapper: VueWrapper, cardIndex: number): Promise<void> => {
  const track = wrapper.get('[data-component="scroll-track"]').element as HTMLElement
  Object.defineProperty(track, "clientWidth", { value: TRACK_WIDTH, configurable: true })
  Array.from(track.children).forEach((child, index) => {
    Object.defineProperty(child, "offsetLeft", { value: index * CARD_WIDTH, configurable: true })
    Object.defineProperty(child, "offsetWidth", { value: CARD_WIDTH, configurable: true })
  })
  track.scrollLeft = cardIndex * CARD_WIDTH
  await wrapper.get('[data-component="scroll-track"]').trigger("scroll")
  vi.advanceTimersToNextFrame()
  await nextTick()
}

describe("StageCarousel viewed stage", () => {
  it("reports the last unlocked stage once on mount", async () => {
    const onViewedStageChange = vi.fn()

    await mountCarousel(onViewedStageChange)

    expect(onViewedStageChange).toHaveBeenCalledTimes(1)
    expect(onViewedStageChange).toHaveBeenCalledWith(STAGES[0].id)
  })

  it("reports a locked stage when the track scrolls to it", async () => {
    const onViewedStageChange = vi.fn()
    const wrapper = await mountCarousel(onViewedStageChange)

    await scrollToCardIndex(wrapper, 1)

    expect(onViewedStageChange).toHaveBeenLastCalledWith(STAGES[1].id)
    expect(onViewedStageChange).toHaveBeenCalledTimes(2)
  })

  it("does not change the selected stage when a locked card is shown", async () => {
    const game = useGameState()
    const selectedBefore = game.state.selectedStage
    const wrapper = await mountCarousel(vi.fn())

    await scrollToCardIndex(wrapper, 1)

    expect(game.state.selectedStage).toBe(selectedBefore)
  })

  it("reports an unlocked stage and selects it when scrolled back", async () => {
    unlockStage(STAGES[1].id)
    const onViewedStageChange = vi.fn()
    const wrapper = await mountCarousel(onViewedStageChange)

    await scrollToCardIndex(wrapper, 0)

    expect(onViewedStageChange).toHaveBeenLastCalledWith(STAGES[0].id)
    expect(useGameState().state.selectedStage).toBe(STAGES[0].id)
  })
})
