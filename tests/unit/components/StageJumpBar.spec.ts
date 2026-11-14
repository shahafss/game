import { afterEach, describe, expect, it } from "vitest"
import { mount } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import { StageJumpBar } from "@/components/meta/StageJumpBar"
import type { StageBlock } from "@/types/stages"
import { toStageId } from "@/types/ids"

// Feature 013 T011 (FR-018, contracts/stage-select-ui.md "Jump bar").

const FRONTIER = toStageId("stage_21")
const BLOCKS: StageBlock[] = [
  { label: "1–10", firstStageId: toStageId("stage_1"), hasUnlocked: true },
  { label: "11–20", firstStageId: toStageId("stage_11"), hasUnlocked: true },
  { label: "21–30", firstStageId: toStageId("stage_21"), hasUnlocked: true },
  { label: "31–40", firstStageId: toStageId("stage_31"), hasUnlocked: false },
  { label: "41–50", firstStageId: toStageId("stage_41"), hasUnlocked: false },
]

let mountedWrapper: VueWrapper | null = null

afterEach(() => {
  mountedWrapper?.unmount()
  mountedWrapper = null
})

const mountBar = (viewedStageId = toStageId("stage_1")): VueWrapper => {
  mountedWrapper = mount(StageJumpBar, {
    props: { frontierStageId: FRONTIER, blocks: BLOCKS, viewedStageId },
  })
  return mountedWrapper
}

describe("StageJumpBar", () => {
  it("renders the Frontier chip and five block chips with their test ids", () => {
    const wrapper = mountBar()

    const testIds = wrapper.findAll("button").map((button) => button.attributes("data-testid"))
    expect(testIds).toEqual([
      "stage-jump-frontier",
      "stage-jump-1",
      "stage-jump-11",
      "stage-jump-21",
      "stage-jump-31",
      "stage-jump-41",
    ])
    expect(wrapper.findAll("button").map((button) => button.text())).toEqual([
      "Frontier",
      "1–10",
      "11–20",
      "21–30",
      "31–40",
      "41–50",
    ])
  })

  it("dims a block with no unlocked stage but keeps it tappable", async () => {
    const wrapper = mountBar()
    const lockedChip = wrapper.get('[data-testid="stage-jump-41"]')

    expect(lockedChip.attributes("data-dimmed")).toBe("true")
    expect(lockedChip.attributes("aria-disabled")).toBeUndefined()
    expect(lockedChip.attributes("disabled")).toBeUndefined()
    expect(wrapper.get('[data-testid="stage-jump-11"]').attributes("data-dimmed")).toBe("false")

    await lockedChip.trigger("click")
    expect(wrapper.emitted("jump")).toEqual([[toStageId("stage_41")]])
  })

  it("emits jump with the frontier stage for Frontier and the first stage for a block", async () => {
    const wrapper = mountBar()

    await wrapper.get('[data-testid="stage-jump-frontier"]').trigger("click")
    await wrapper.get('[data-testid="stage-jump-11"]').trigger("click")

    expect(wrapper.emitted("jump")).toEqual([[FRONTIER], [toStageId("stage_11")]])
  })

  it("highlights the block that holds the viewed stage", () => {
    const wrapper = mountBar(toStageId("stage_27"))

    const activeIds = wrapper
      .findAll("button")
      .filter((button) => button.attributes("data-active") === "true")
      .map((button) => button.attributes("data-testid"))
    expect(activeIds).toEqual(["stage-jump-21"])
  })

  it("highlights the first block for stage 10 and the next for stage 11", async () => {
    const wrapper = mountBar(toStageId("stage_10"))
    expect(wrapper.get('[data-testid="stage-jump-1"]').attributes("data-active")).toBe("true")

    await wrapper.setProps({ viewedStageId: toStageId("stage_11") })

    expect(wrapper.get('[data-testid="stage-jump-1"]').attributes("data-active")).toBe("false")
    expect(wrapper.get('[data-testid="stage-jump-11"]').attributes("data-active")).toBe("true")
  })

  // Feature 032 T012 (FR-010): the Frontier chip is active while the frontier stage is in view.
  it("marks the Frontier chip active when the frontier stage is viewed", () => {
    const wrapper = mountBar(FRONTIER)
    const frontierChip = wrapper.get('[data-testid="stage-jump-frontier"]')
    const blockChip = wrapper.get('[data-testid="stage-jump-21"]')

    expect(frontierChip.attributes("data-active")).toBe("true")
    expect(frontierChip.classes()).toEqual(blockChip.classes())
  })

  it("leaves the Frontier chip inactive when another stage is viewed", () => {
    const wrapper = mountBar(toStageId("stage_3"))
    const frontierChip = wrapper.get('[data-testid="stage-jump-frontier"]')

    expect(frontierChip.attributes("data-active")).toBe("false")
    expect(frontierChip.classes()).toEqual(wrapper.get('[data-testid="stage-jump-11"]').classes())
    expect(frontierChip.classes()).not.toEqual(wrapper.get('[data-testid="stage-jump-1"]').classes())
  })

  it("marks the Frontier chip active when the frontier is stage 1 and stage 1 is viewed", () => {
    mountedWrapper = mount(StageJumpBar, {
      props: {
        frontierStageId: toStageId("stage_1"),
        blocks: BLOCKS,
        viewedStageId: toStageId("stage_1"),
      },
    })

    expect(mountedWrapper.get('[data-testid="stage-jump-frontier"]').attributes("data-active")).toBe(
      "true"
    )
  })
})
