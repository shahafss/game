import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { nextTick } from "vue"
import { mount } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import { PauseOverlay } from "@/components/game/PauseOverlay"
import { phaserBridge } from "@/game/PhaserBridge"
import { resetPlayerState } from "../../helpers/playerStateFixture"

// Phaser ignores keys while the run scene is paused, so Escape on the Pause screen is handled by
// the overlay itself: it emits cmd:resume and marks the event handled so Phaser does not see it.

const restartRunMock = vi.hoisted(() => vi.fn())
vi.mock("@/composables/useRunSync", () => ({ restartRun: restartRunMock }))

let mountedWrapper: VueWrapper | null = null
let unsubscribeResume: (() => void) | null = null
let resumeSpy = vi.fn()

const pressKey = (key: string, init: KeyboardEventInit = {}): KeyboardEvent => {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init })
  document.body.dispatchEvent(event)
  return event
}

const mountOverlay = (): VueWrapper => {
  mountedWrapper = mount(PauseOverlay)
  return mountedWrapper
}

const showPause = async (): Promise<void> => {
  phaserBridge.emit("run:paused", {})
  await nextTick()
}

beforeEach(() => {
  resetPlayerState()
  resumeSpy = vi.fn()
  unsubscribeResume = phaserBridge.on("cmd:resume", resumeSpy)
})

afterEach(() => {
  mountedWrapper?.unmount()
  mountedWrapper = null
  unsubscribeResume?.()
  unsubscribeResume = null
})

describe("PauseOverlay Escape key", () => {
  it("emits cmd:resume once when Escape is pressed on the Pause screen", async () => {
    mountOverlay()
    await showPause()

    pressKey("Escape")

    expect(resumeSpy).toHaveBeenCalledTimes(1)
    expect(resumeSpy).toHaveBeenCalledWith({})
  })

  it("marks the Escape event handled so Phaser does not pause the resumed run again", async () => {
    mountOverlay()
    await showPause()

    const event = pressKey("Escape")

    expect(event.defaultPrevented).toBe(true)
  })

  it("ignores a held Escape (key repeat), so holding it does not flip pause and resume", async () => {
    mountOverlay()
    await showPause()

    const event = pressKey("Escape", { repeat: true })

    expect(resumeSpy).not.toHaveBeenCalled()
    expect(event.defaultPrevented).toBe(false)
  })

  it("does nothing while the Pause screen is hidden", () => {
    mountOverlay()

    const event = pressKey("Escape")

    expect(resumeSpy).not.toHaveBeenCalled()
    expect(event.defaultPrevented).toBe(false)
  })

  it("does nothing once the run has resumed", async () => {
    mountOverlay()
    await showPause()
    phaserBridge.emit("run:resumed", {})
    await nextTick()

    pressKey("Escape")

    expect(resumeSpy).not.toHaveBeenCalled()
  })

  it("ignores other keys on the Pause screen", async () => {
    mountOverlay()
    await showPause()

    const event = pressKey("Enter")

    expect(resumeSpy).not.toHaveBeenCalled()
    expect(event.defaultPrevented).toBe(false)
  })

  it("resumes in one press while a Skills Acquired tooltip is open", async () => {
    const wrapper = mountOverlay()
    phaserBridge.emit("run:levelup-applied", { cardKey: "fireball" })
    await showPause()
    const icon = wrapper.find("[data-acquired-icon]")
    expect(icon.exists()).toBe(true)
    await icon.trigger("click")

    pressKey("Escape")

    expect(resumeSpy).toHaveBeenCalledTimes(1)
  })

  it("closes only the Surrender confirmation, and does not resume, when it is open (feature 032)", async () => {
    const wrapper = mountOverlay()
    await showPause()
    await wrapper.get('[data-testid="pause-surrender"]').trigger("click")
    expect(wrapper.find('[data-testid="pause-surrender-confirm"]').exists()).toBe(true)

    const event = pressKey("Escape")
    await nextTick()

    expect(resumeSpy).not.toHaveBeenCalled()
    expect(event.defaultPrevented).toBe(true)
    expect(wrapper.find('[data-testid="pause-surrender-confirm"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="pause-surrender"]').exists()).toBe(true)
  })

  it("resumes on Escape once the Surrender confirmation has been closed (feature 032)", async () => {
    const wrapper = mountOverlay()
    await showPause()
    await wrapper.get('[data-testid="pause-surrender"]').trigger("click")
    pressKey("Escape")
    await nextTick()

    pressKey("Escape")

    expect(resumeSpy).toHaveBeenCalledTimes(1)
  })

  it("removes its key listener on unmount", async () => {
    const removeSpy = vi.spyOn(document, "removeEventListener")
    mountOverlay()
    await showPause()

    mountedWrapper?.unmount()
    mountedWrapper = null
    pressKey("Escape")

    expect(resumeSpy).not.toHaveBeenCalled()
    expect(removeSpy).toHaveBeenCalledWith("keydown", expect.any(Function))
    removeSpy.mockRestore()
  })
})
