import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"
import { defineComponent, h, nextTick, onMounted, type PropType } from "vue"
import { flushPromises, mount } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import { STAGES } from "@/data/stages.config"
import { RUN_ELSEWHERE_OFFSET_VARIABLE, RUN_ELSEWHERE_TOP_INSET_VARIABLE } from "@/styles/tokens"
import type { StageId } from "@/types/ids"
import { resetPlayerState, seedPlayerState } from "../../helpers/playerStateFixture"

type ViewedHandler = (stageId: StageId) => void

// The stub plays the carousel: it shows the stage it was started at and reports it on mount, like
// the real one, and the tests report other stages through `captured`.
const captured: { onViewedStageChange: ViewedHandler | undefined } = {
  onViewedStageChange: undefined,
}
// Feature 042 Revision 1: the stub exposes the carousel's `step` handle, like the real one.
const stepMock = vi.hoisted(() => vi.fn())

vi.mock("@/components/meta/StageCarousel", () => ({
  StageCarousel: defineComponent({
    name: "StageCarouselStub",
    props: {
      initialStageId: { type: String, required: true },
      onViewedStageChange: { type: Function as PropType<ViewedHandler>, default: undefined },
    },
    setup(props, { expose }) {
      captured.onViewedStageChange = props.onViewedStageChange
      expose({ step: stepMock })
      onMounted(() => props.onViewedStageChange?.(props.initialStageId as StageId))
      return () =>
        h("div", { "data-testid": "carousel-stub", "data-initial": props.initialStageId })
    },
  }),
}))

import { StagePickerModal } from "@/components/meta/StagePickerModal"

const SECOND = STAGES[1].id
const FIRST = STAGES[0].id

let mountedWrapper: VueWrapper | null = null

beforeEach(() => {
  resetPlayerState()
  captured.onViewedStageChange = undefined
  stepMock.mockReset()
})

afterEach(() => {
  mountedWrapper?.unmount()
  mountedWrapper = null
})

const mountPicker = async (selectedStageId: StageId = FIRST): Promise<VueWrapper> => {
  mountedWrapper = mount(StagePickerModal, { props: { selectedStageId } })
  await flushPromises()
  return mountedWrapper
}

const viewStage = async (stageId: StageId): Promise<void> => {
  captured.onViewedStageChange?.(stageId)
  await nextTick()
}

const cssRulesOf = (element: Element): string => {
  const css = Array.from(document.querySelectorAll("style"))
    .map((style) => style.textContent ?? "")
    .join("\n")
  return Array.from(element.classList)
    .map((className) => css.match(new RegExp(`\\.${className}\\s*\\{[^}]*\\}`))?.[0] ?? "")
    .join("\n")
}

const press = (key: string, repeat = false): KeyboardEvent => {
  const event = new KeyboardEvent("keydown", { key, repeat, cancelable: true })
  document.dispatchEvent(event)
  return event
}

describe("StagePickerModal", () => {
  it("is a modal dialog with a title and starts at the selected stage", async () => {
    const wrapper = await mountPicker(SECOND)
    const root = wrapper.get('[data-testid="stage-picker"]')

    expect(root.attributes("role")).toBe("dialog")
    expect(root.attributes("aria-modal")).toBe("true")
    expect(root.attributes("aria-label")).toBe("Choose a stage")
    expect(wrapper.text()).toContain("Choose Stage")
    expect(wrapper.get('[data-testid="carousel-stub"]').attributes("data-initial")).toBe(SECOND)
  })

  it("closes from the X button", async () => {
    const wrapper = await mountPicker()
    const close = wrapper.get('[data-testid="stage-picker-close"]')

    expect(close.attributes("aria-label")).toBe("Close")
    expect(close.text()).toBe("✕")
    await close.trigger("click")

    expect(wrapper.emitted("close")).toHaveLength(1)
  })

  it("closes on Escape, ignores a repeated Escape, and drops the listener on unmount", async () => {
    const onClose = vi.fn()
    mountedWrapper = mount(StagePickerModal, { props: { selectedStageId: FIRST, onClose } })
    await flushPromises()

    const escape = press("Escape")
    expect(escape.defaultPrevented).toBe(true)
    expect(onClose).toHaveBeenCalledTimes(1)

    press("Escape", true)
    press("Enter")
    expect(onClose).toHaveBeenCalledTimes(1)

    mountedWrapper.unmount()
    mountedWrapper = null
    press("Escape")
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  // Feature 042 Revision 1 (FR-007d, research R11): with no arrow buttons, the keys move the
  // carousel one stage per press, and a held key repeats.
  it("sends ArrowLeft and ArrowRight to the carousel as one step each, repeats included", async () => {
    mountedWrapper = mount(StagePickerModal, { props: { selectedStageId: FIRST } })
    await flushPromises()

    const right = press("ArrowRight")
    const left = press("ArrowLeft")
    press("ArrowRight", true)
    press("ArrowRight", true)

    expect(stepMock.mock.calls).toEqual([[1], [-1], [1], [1]])
    expect(right.defaultPrevented).toBe(true)
    expect(left.defaultPrevented).toBe(true)
    expect(mountedWrapper.emitted("close")).toBeUndefined()

    press("ArrowUp")
    press("Enter")
    expect(stepMock).toHaveBeenCalledTimes(4)

    mountedWrapper.unmount()
    mountedWrapper = null
    press("ArrowRight")
    expect(stepMock).toHaveBeenCalledTimes(4)
  })

  // Feature 042 T020a: with Cmd, Alt or Ctrl held the arrows belong to the browser (Cmd+← is Back).
  it("ignores arrow keys with Cmd, Alt or Ctrl held", async () => {
    await mountPicker()

    for (const modifier of ["metaKey", "altKey", "ctrlKey"]) {
      for (const key of ["ArrowLeft", "ArrowRight"]) {
        const event = new KeyboardEvent("keydown", { key, [modifier]: true, cancelable: true })
        document.dispatchEvent(event)
        expect(event.defaultPrevented).toBe(false)
      }
    }

    expect(stepMock).not.toHaveBeenCalled()
  })

  // Feature 042 T020a: the short stage card sits in the middle of the picker, not at its top.
  // Auto margins centre it and still let a tall card scroll from its top.
  it("centres the carousel vertically in its body", async () => {
    const wrapper = await mountPicker()
    const slot = wrapper.get('[data-testid="carousel-stub"]').element.parentElement
    const body = slot?.parentElement
    if (!slot || !body) throw new Error("the carousel has no slot and body around it")

    const slotRules = cssRulesOf(slot)
    expect(slotRules).toContain("margin-top:auto")
    expect(slotRules).toContain("margin-bottom:auto")
    const bodyRules = cssRulesOf(body)
    expect(bodyRules).toContain("display:flex")
    expect(bodyRules).toContain("flex-direction:column")
  })

  it("emits select with the stage in view", async () => {
    seedPlayerState({ unlockedStages: [FIRST, SECOND] })
    const wrapper = await mountPicker(FIRST)

    await viewStage(SECOND)
    await wrapper.get('[data-testid="stage-picker-select"]').trigger("click")

    expect(wrapper.emitted("select")).toEqual([[SECOND]])
  })

  it("has a Select button and no Cancel button", async () => {
    const wrapper = await mountPicker()

    expect(wrapper.get('[data-testid="stage-picker-select"]').text()).toBe("Select")
    const labels = wrapper.findAll("button").map((button) => button.text())
    expect(labels).not.toContain("Cancel")
  })

  it("disables Select on a locked stage in view and sends nothing", async () => {
    const wrapper = await mountPicker(FIRST)
    const select = wrapper.get('[data-testid="stage-picker-select"]')
    expect(select.attributes("disabled")).toBeUndefined()

    await viewStage(SECOND)
    expect(select.attributes("disabled")).toBeDefined()
    await select.trigger("click")
    expect(wrapper.emitted("select")).toBeUndefined()

    seedPlayerState({ unlockedStages: [FIRST, SECOND] })
    await nextTick()
    expect(select.attributes("disabled")).toBeUndefined()
  })

  it("disables Select while a run is on another device, and enables it again after", async () => {
    seedPlayerState({
      activeRunRef: { runId: "other-run", sameDevice: false, lockedItemIds: [] },
    })
    const wrapper = await mountPicker(FIRST)
    const select = wrapper.get('[data-testid="stage-picker-select"]')

    expect(select.attributes("disabled")).toBeDefined()

    seedPlayerState({ activeRunRef: null })
    await nextTick()
    expect(select.attributes("disabled")).toBeUndefined()
  })

  it("does nothing on a tap outside the panel", async () => {
    const wrapper = await mountPicker()

    await wrapper.get('[data-testid="stage-picker"]').trigger("click")

    expect(wrapper.emitted("close")).toBeUndefined()
    expect(wrapper.emitted("select")).toBeUndefined()
  })

  // Feature 042 review: the run-elsewhere banner is fixed at the top above the picker's layer, so
  // the picker starts below it and leaves the top inset to it, or the X button is covered.
  it("starts below the run-elsewhere banner and leaves it the top inset", async () => {
    const wrapper = await mountPicker()
    const className = wrapper.get('[data-testid="stage-picker"]').classes()[0]
    const css = Array.from(document.querySelectorAll("style"))
      .map((style) => style.textContent ?? "")
      .join("\n")
    const rule = css.match(new RegExp(`\\.${className}\\s*\\{[^}]*\\}`))?.[0] ?? ""

    expect(rule).toContain(`top:var(${RUN_ELSEWHERE_OFFSET_VARIABLE}`)
    expect(rule).toContain(`var(${RUN_ELSEWHERE_TOP_INSET_VARIABLE}`)
  })

  it("stays on the stage in view when the selected stage changes while open", async () => {
    const THIRD = STAGES[2].id
    seedPlayerState({ unlockedStages: [FIRST, SECOND, THIRD] })
    const wrapper = await mountPicker(FIRST)
    await viewStage(SECOND)

    seedPlayerState({ unlockedStages: [FIRST, SECOND, THIRD], selectedStageId: THIRD })
    await wrapper.setProps({ selectedStageId: THIRD })
    await nextTick()
    await wrapper.get('[data-testid="stage-picker-select"]').trigger("click")

    expect(wrapper.get('[data-testid="carousel-stub"]').attributes("data-initial")).toBe(FIRST)
    expect(wrapper.emitted("select")).toEqual([[SECOND]])
  })
})
