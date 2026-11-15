import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { nextTick } from "vue"
import { mount } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import { JoystickOverlay } from "@/components/game/JoystickOverlay"
import { useRunSession } from "@/composables/useRunSession"
import { phaserBridge } from "@/game/PhaserBridge"
import { spyOnBridge } from "tests/helpers/bridgeHelpers"

// Feature 033 (FR-007, research R3, contract C4): the touch joystick steers only in a live,
// unpaused run. Before this the lobby, the pause menu and the result screen all started one.

let wrapper: VueWrapper | null = null

const touchAt = (x: number, y: number, pointerId = 1): void => {
  document.body.dispatchEvent(
    new PointerEvent("pointerdown", {
      pointerType: "touch",
      pointerId,
      clientX: x,
      clientY: y,
      bubbles: true,
    })
  )
}

const isRingShown = (): boolean => wrapper?.find("div").exists() ?? false

const setEnabled = async (enabled: boolean): Promise<void> => {
  phaserBridge.emit("run:joystick-enabled", { enabled })
  await nextTick()
}

beforeEach(() => {
  useRunSession().resetRunState()
  wrapper = mount(JoystickOverlay)
})

afterEach(() => {
  wrapper?.unmount()
  wrapper = null
  useRunSession().resetRunState()
})

describe("JoystickOverlay gating (feature 033)", () => {
  it("is inert at mount, even in a run (no run:joystick-enabled yet)", async () => {
    const applySpy = spyOnBridge("cmd:apply-joystick")
    useRunSession().startRun()

    touchAt(100, 100)
    await nextTick()

    expect(isRingShown()).toBe(false)
    expect(applySpy).not.toHaveBeenCalled()
  })

  it("is inert when the scene says enabled but the game is not in a run", async () => {
    const applySpy = spyOnBridge("cmd:apply-joystick")
    await setEnabled(true)

    touchAt(100, 100)
    await nextTick()

    expect(isRingShown()).toBe(false)
    expect(applySpy).not.toHaveBeenCalled()
  })

  it("is inert after the scene sends enabled false", async () => {
    useRunSession().startRun()
    await setEnabled(true)
    await setEnabled(false)
    const applySpy = spyOnBridge("cmd:apply-joystick")

    touchAt(100, 100)
    await nextTick()

    expect(isRingShown()).toBe(false)
    expect(applySpy).not.toHaveBeenCalled()
  })

  it("steers with enabled true in a run", async () => {
    useRunSession().startRun()
    await setEnabled(true)
    const applySpy = spyOnBridge("cmd:apply-joystick")

    touchAt(100, 100)
    document.body.dispatchEvent(
      new PointerEvent("pointermove", {
        pointerType: "touch",
        pointerId: 1,
        clientX: 140,
        clientY: 100,
        bubbles: true,
      })
    )
    await nextTick()

    expect(isRingShown()).toBe(true)
    const lastVector = applySpy.mock.calls.at(-1)?.[0]
    expect(lastVector?.x).toBeGreaterThan(0)
  })

  it("resets a live joystick (one zero vector, ring hidden) when enabled turns false", async () => {
    useRunSession().startRun()
    await setEnabled(true)
    touchAt(100, 100)
    await nextTick()
    expect(isRingShown()).toBe(true)
    const applySpy = spyOnBridge("cmd:apply-joystick")

    await setEnabled(false)

    expect(isRingShown()).toBe(false)
    expect(applySpy).toHaveBeenCalledTimes(1)
    expect(applySpy).toHaveBeenCalledWith({ x: 0, y: 0 })
  })

  it("ignores a touch that began while disabled, even after the scene enables the joystick", async () => {
    useRunSession().startRun()
    await setEnabled(false)
    touchAt(100, 100, 7)
    await setEnabled(true)
    const applySpy = spyOnBridge("cmd:apply-joystick")

    document.body.dispatchEvent(
      new PointerEvent("pointermove", {
        pointerType: "touch",
        pointerId: 7,
        clientX: 160,
        clientY: 100,
        bubbles: true,
      })
    )
    await nextTick()

    expect(isRingShown()).toBe(false)
    expect(applySpy).not.toHaveBeenCalled()
  })
})
