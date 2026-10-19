import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { Mock } from "vitest"
import { flushPromises, mount } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import { clearState } from "@/composables/useGameState"
import { RUN_ACTIVE_TEXTS, RUN_ELSEWHERE_TEXTS } from "@/data/playerMessages"
import { RUN_ELSEWHERE_OFFSET_VARIABLE, RUN_ELSEWHERE_TOP_INSET_VARIABLE } from "@/styles/tokens"
import { seedPlayerState } from "../../helpers/playerStateFixture"

// Feature 007 T083 run (b) (FR-014b, R17): the view-only banner. It decides nothing about the run
// itself: confirming calls abandonOtherDeviceRun(), which owns the request.

const runSyncMock = vi.hoisted(() => ({ abandonOtherDeviceRun: vi.fn() }))
vi.mock("@/composables/useRunSync", () => ({ useRunSync: () => runSyncMock }))

import { RunElsewhereNotice } from "@/components/meta/RunElsewhereNotice"

const OFFSET_VARIABLE = RUN_ELSEWHERE_OFFSET_VARIABLE
const TOP_INSET_VARIABLE = RUN_ELSEWHERE_TOP_INSET_VARIABLE
const readRootVariable = (name: string): string => document.documentElement.style.getPropertyValue(name)
const NOTICE = '[data-testid="run-elsewhere-notice"]'

let mountedWrapper: VueWrapper | null = null

const seedElsewhere = (sameDevice = false): void => {
  seedPlayerState({ activeRunRef: { runId: "other-run", sameDevice, lockedItemIds: [] } })
}

const mountNotice = () => {
  mountedWrapper = mount(RunElsewhereNotice, { attachTo: document.body })
  return mountedWrapper
}

const openConfirmation = async (wrapper: VueWrapper) => {
  await wrapper.get('[data-testid="run-elsewhere-abandon"]').trigger("click")
}

beforeEach(() => {
  clearState()
  runSyncMock.abandonOtherDeviceRun.mockReset()
  runSyncMock.abandonOtherDeviceRun.mockResolvedValue({ ok: true })
})

afterEach(() => {
  mountedWrapper?.unmount()
  mountedWrapper = null
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  document.documentElement.style.removeProperty(OFFSET_VARIABLE)
  document.documentElement.style.removeProperty(TOP_INSET_VARIABLE)
})

describe("RunElsewhereNotice visibility", () => {
  it("shows nothing without an active run", async () => {
    seedPlayerState({ activeRunRef: null })
    const wrapper = mountNotice()

    expect(wrapper.find(NOTICE).exists()).toBe(false)
  })

  it("shows nothing for a run on this device (that case has its own dialog)", async () => {
    seedElsewhere(true)
    const wrapper = mountNotice()

    expect(wrapper.find(NOTICE).exists()).toBe(false)
  })

  it("shows the accepted texts while the run is on another device, and goes when it ends", async () => {
    seedElsewhere()
    const wrapper = mountNotice()

    const notice = wrapper.get(NOTICE)
    expect(notice.text()).toContain("Run in progress on another device")
    expect(notice.text()).toContain(
      "You can look around, but changes are paused until that run ends."
    )
    expect(wrapper.get('[data-testid="run-elsewhere-abandon"]').text()).toBe("Abandon run")

    seedPlayerState({ activeRunRef: null })
    await flushPromises()
    expect(wrapper.find(NOTICE).exists()).toBe(false)
  })
})

describe("RunElsewhereNotice abandon flow", () => {
  it("opens the confirmation with the accepted text and the unsaved-loot warning, sending nothing yet", async () => {
    seedElsewhere()
    const wrapper = mountNotice()

    expect(wrapper.find('[data-testid="run-elsewhere-confirm"]').exists()).toBe(false)
    await openConfirmation(wrapper)

    const dialog = wrapper.get('[data-testid="run-elsewhere-confirm"]')
    expect(dialog.attributes("role")).toBe("alertdialog")
    expect(dialog.text()).toContain("Abandon the run on your other device?")
    expect(dialog.text()).toContain(RUN_ACTIVE_TEXTS.warning)
    expect(dialog.text()).toContain("hasn't been saved yet will be lost")
    expect(wrapper.get('[data-testid="run-elsewhere-confirm-abandon"]').text()).toBe("Abandon run")
    expect(wrapper.get('[data-testid="run-elsewhere-confirm-cancel"]').text()).toBe("Cancel")
    expect(runSyncMock.abandonOtherDeviceRun).not.toHaveBeenCalled()
  })

  it("Cancel closes the confirmation and does nothing else", async () => {
    seedElsewhere()
    const wrapper = mountNotice()
    await openConfirmation(wrapper)

    await wrapper.get('[data-testid="run-elsewhere-confirm-cancel"]').trigger("click")

    expect(wrapper.find('[data-testid="run-elsewhere-confirm"]').exists()).toBe(false)
    expect(wrapper.find(NOTICE).exists()).toBe(true)
    expect(runSyncMock.abandonOtherDeviceRun).not.toHaveBeenCalled()
  })

  it("confirming calls abandonOtherDeviceRun once and closes the confirmation", async () => {
    seedElsewhere()
    const wrapper = mountNotice()
    await openConfirmation(wrapper)

    await wrapper.get('[data-testid="run-elsewhere-confirm-abandon"]').trigger("click")
    await flushPromises()

    expect(runSyncMock.abandonOtherDeviceRun).toHaveBeenCalledTimes(1)
    expect(wrapper.find('[data-testid="run-elsewhere-confirm"]').exists()).toBe(false)
  })

  it("shows the failure message and keeps the notice, so the player can try again", async () => {
    seedElsewhere()
    runSyncMock.abandonOtherDeviceRun.mockResolvedValueOnce({
      ok: false,
      message: RUN_ELSEWHERE_TEXTS.abandonFailed,
    })
    const wrapper = mountNotice()
    await openConfirmation(wrapper)

    await wrapper.get('[data-testid="run-elsewhere-confirm-abandon"]').trigger("click")
    await flushPromises()

    expect(wrapper.get('[data-testid="run-elsewhere-error"]').text()).toBe(
      "Couldn't abandon the run. Try again."
    )
    expect(wrapper.find(NOTICE).exists()).toBe(true)

    // A later attempt starts clean
    await wrapper.get('[data-testid="run-elsewhere-confirm-cancel"]').trigger("click")
    expect(wrapper.find('[data-testid="run-elsewhere-error"]').exists()).toBe(false)
  })

  it("disables Abandon and Cancel while the request is in flight, and sends it only once (FR-028)", async () => {
    seedElsewhere()
    let finish: (outcome: { ok: true }) => void = () => undefined
    runSyncMock.abandonOtherDeviceRun.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve
      })
    )
    const wrapper = mountNotice()
    await openConfirmation(wrapper)

    await wrapper.get('[data-testid="run-elsewhere-confirm-abandon"]').trigger("click")

    const confirmButton = wrapper.get('[data-testid="run-elsewhere-confirm-abandon"]')
    expect(confirmButton.attributes("disabled")).toBeDefined()
    expect(
      wrapper.get('[data-testid="run-elsewhere-confirm-cancel"]').attributes("disabled")
    ).toBeDefined()
    await confirmButton.trigger("click")
    expect(runSyncMock.abandonOtherDeviceRun).toHaveBeenCalledTimes(1)

    finish({ ok: true })
    await flushPromises()
    expect(wrapper.find('[data-testid="run-elsewhere-confirm"]').exists()).toBe(false)
  })
})

describe("RunElsewhereNotice top offset", () => {
  const stubResizeObserver = () => {
    const state: {
      callback: () => void
      observed: Element[]
      disconnect: Mock<() => void>
    } = { callback: () => undefined, observed: [], disconnect: vi.fn() }
    class FakeResizeObserver {
      constructor(callback: () => void) {
        state.callback = callback
      }
      observe(target: Element): void {
        state.observed.push(target)
      }
      unobserve(): void {}
      disconnect(): void {
        state.disconnect()
      }
    }
    vi.stubGlobal("ResizeObserver", FakeResizeObserver)
    return state
  }

  it("sets the shared offset to the measured banner height and follows resizes", async () => {
    const observer = stubResizeObserver()
    let height = 64
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(() => height)
    seedElsewhere()
    mountNotice()
    await flushPromises()

    expect(document.documentElement.style.getPropertyValue(OFFSET_VARIABLE)).toBe("64px")
    expect(observer.observed).toHaveLength(1)

    height = 96
    observer.callback()
    expect(document.documentElement.style.getPropertyValue(OFFSET_VARIABLE)).toBe("96px")
  })

  it("sets no offset while the notice is hidden, and removes it when the run ends", async () => {
    stubResizeObserver()
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(64)
    seedPlayerState({ activeRunRef: null })
    mountNotice()
    await flushPromises()
    expect(readRootVariable(OFFSET_VARIABLE)).toBe("")
    expect(readRootVariable(TOP_INSET_VARIABLE)).toBe("")

    seedElsewhere()
    await flushPromises()
    expect(readRootVariable(OFFSET_VARIABLE)).toBe("64px")
    expect(readRootVariable(TOP_INSET_VARIABLE)).toBe("0px")

    seedPlayerState({ activeRunRef: null })
    await flushPromises()
    expect(readRootVariable(OFFSET_VARIABLE)).toBe("")
    expect(readRootVariable(TOP_INSET_VARIABLE)).toBe("")
  })

  it("disconnects the observer and removes the offset on unmount", async () => {
    const observer = stubResizeObserver()
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(64)
    seedElsewhere()
    const wrapper = mountNotice()
    await flushPromises()
    expect(readRootVariable(OFFSET_VARIABLE)).toBe("64px")
    expect(readRootVariable(TOP_INSET_VARIABLE)).toBe("0px")

    wrapper.unmount()
    mountedWrapper = null

    expect(observer.disconnect).toHaveBeenCalled()
    expect(readRootVariable(OFFSET_VARIABLE)).toBe("")
    expect(readRootVariable(TOP_INSET_VARIABLE)).toBe("")
  })
})
