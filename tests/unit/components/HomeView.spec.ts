import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"
import { defineComponent, nextTick, type PropType } from "vue"
import { mount } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import { resetProgress, unlockStage } from "@/composables/useGameState"
import { STAGES } from "@/data/stages.config"
import { spyOnBridge } from "../../helpers/bridgeHelpers"
import type { StageId } from "@/types/ids"

type ViewedHandler = (stageId: StageId) => void

// The stub exposes the prop HomeView passes, so tests can play the carousel.
const captured: { onViewedStageChange: ViewedHandler | undefined } = {
  onViewedStageChange: undefined,
}

vi.mock("@/components/meta/StageCarousel", () => ({
  StageCarousel: defineComponent({
    name: "StageCarouselStub",
    props: {
      onViewedStageChange: {
        type: Function as PropType<ViewedHandler>,
        default: undefined,
      },
    },
    setup(props) {
      captured.onViewedStageChange = props.onViewedStageChange
      return () => null
    },
  }),
}))

vi.mock("@/components/meta/HeroSelectCarousel", () => ({
  HeroSelectCarousel: defineComponent({
    name: "HeroSelectCarouselStub",
    setup: () => () => null,
  }),
}))

import { HomeView } from "@/components/meta/HomeView"

const LOCKED_STAGE_ID = STAGES[1].id
const FIRST_STAGE_ID = STAGES[0].id

let mountedWrapper: VueWrapper | null = null

beforeEach(async () => {
  await resetProgress()
  captured.onViewedStageChange = undefined
})

afterEach(() => {
  mountedWrapper?.unmount()
  mountedWrapper = null
})

const viewStage = async (stageId: StageId): Promise<void> => {
  captured.onViewedStageChange?.(stageId)
  await nextTick()
}

describe("HomeView START button", () => {
  it("is disabled and starts nothing while a locked stage is viewed", async () => {
    const startRunSpy = spyOnBridge("cmd:start-run")
    mountedWrapper = mount(HomeView)

    await viewStage(LOCKED_STAGE_ID)
    const button = mountedWrapper.get('[data-testid="start-battle"]')
    await button.trigger("click")

    expect(button.attributes("disabled")).toBeDefined()
    expect(startRunSpy).not.toHaveBeenCalled()
  })

  it("is disabled before the carousel reports a viewed stage", () => {
    mountedWrapper = mount(HomeView)

    expect(mountedWrapper.get('[data-testid="start-battle"]').attributes("disabled")).toBeDefined()
  })

  it("is enabled on an unlocked stage and starts the viewed stage", async () => {
    const startRunSpy = spyOnBridge("cmd:start-run")
    mountedWrapper = mount(HomeView)

    await viewStage(FIRST_STAGE_ID)
    const button = mountedWrapper.get('[data-testid="start-battle"]')
    await button.trigger("click")

    expect(button.attributes("disabled")).toBeUndefined()
    expect(startRunSpy).toHaveBeenCalledTimes(1)
    expect(startRunSpy.mock.calls[0][0].stageId).toBe(FIRST_STAGE_ID)
  })

  it("is re-enabled reactively when the viewed stage gets unlocked", async () => {
    const startRunSpy = spyOnBridge("cmd:start-run")
    mountedWrapper = mount(HomeView)
    await viewStage(LOCKED_STAGE_ID)
    const button = mountedWrapper.get('[data-testid="start-battle"]')
    expect(button.attributes("disabled")).toBeDefined()

    unlockStage(LOCKED_STAGE_ID)
    await nextTick()

    expect(button.attributes("disabled")).toBeUndefined()

    // FR-017: the run uses the stage on screen, not the saved selectedStage (still stage_1).
    await button.trigger("click")

    expect(startRunSpy).toHaveBeenCalledTimes(1)
    expect(startRunSpy.mock.calls[0][0].stageId).toBe(LOCKED_STAGE_ID)
  })
})
