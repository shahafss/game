import { describe, it, expect, vi, afterEach } from "vitest"
import { mount } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import { nextTick } from "vue"
import { HudLayer } from "@/components/game/HudLayer"
import { phaserBridge } from "@/game/PhaserBridge"
import { spyOnBridge } from "tests/helpers/bridgeHelpers"
import { BASE_CHARACTER_STATS } from "@/types/character"

const SPECIAL_BUTTON_SELECTOR = '[data-testid="hud-special"]'
const COOLDOWN_MS = 5000

let mountedWrapper: VueWrapper | null = null

/** Mounts the HUD and starts a run so the special skill button is rendered. */
const mountRunningHud = async () => {
  mountedWrapper = mount(HudLayer)
  phaserBridge.emit("run:started", {})
  await nextTick()
  return mountedWrapper
}

const emitCooldown = async (remainingMs: number): Promise<void> => {
  phaserBridge.emit("run:special-cooldown", { remainingMs, cooldownMs: COOLDOWN_MS })
  await nextTick()
}

afterEach(() => {
  mountedWrapper?.unmount()
  mountedWrapper = null
  vi.useRealTimers()
  vi.unstubAllEnvs()
})

describe("HudLayer special skill button", () => {
  it("(a) shows the seconds left and is not ready while the game reports a cooldown", async () => {
    const wrapper = await mountRunningHud()
    await emitCooldown(2500)

    const button = wrapper.get(SPECIAL_BUTTON_SELECTOR)
    expect(button.text()).toContain("3s")
    expect(button.html()).toContain("conic-gradient")
  })

  it("(b) sends no command when pressed while cooling down", async () => {
    const wrapper = await mountRunningHud()
    await emitCooldown(2500)
    const commandSpy = spyOnBridge("cmd:use-special-skill")

    await wrapper.get(SPECIAL_BUTTON_SELECTOR).trigger("pointerdown", { pointerType: "touch" })

    expect(commandSpy).not.toHaveBeenCalled()
  })

  it("(c) is ready at remainingMs 0 and sends exactly one command on pointerdown", async () => {
    const wrapper = await mountRunningHud()
    await emitCooldown(2500)
    await emitCooldown(0)
    const commandSpy = spyOnBridge("cmd:use-special-skill")

    const button = wrapper.get(SPECIAL_BUTTON_SELECTOR)
    expect(button.text()).not.toMatch(/\d+s/)
    expect(button.html()).not.toContain("conic-gradient")

    await button.trigger("pointerdown", { pointerType: "touch" })

    expect(commandSpy).toHaveBeenCalledTimes(1)
  })

  it("(d) keeps no timer of its own: the cooldown only changes with game events", async () => {
    vi.useFakeTimers()
    const wrapper = await mountRunningHud()
    await emitCooldown(2500)

    vi.advanceTimersByTime(10_000)
    await nextTick()

    const button = wrapper.get(SPECIAL_BUTTON_SELECTOR)
    expect(button.text()).toContain("3s")
    expect(button.html()).toContain("conic-gradient")
  })

  it("does not start a local cooldown after a press (the game is the authority)", async () => {
    const wrapper = await mountRunningHud()
    const commandSpy = spyOnBridge("cmd:use-special-skill")
    const button = wrapper.get(SPECIAL_BUTTON_SELECTOR)

    await button.trigger("pointerdown", { pointerType: "touch" })

    expect(commandSpy).toHaveBeenCalledTimes(1)
    // No run:special-cooldown arrived, so the button still shows ready.
    expect(button.html()).not.toContain("conic-gradient")
  })
})

describe("HudLayer developer stats panel", () => {
  it("does not render DEV STATS when DEV is false (FR-015)", async () => {
    vi.stubEnv("DEV", false)
    const wrapper = await mountRunningHud()

    expect(wrapper.text()).not.toContain("DEV STATS")
  })

  it("renders DEV STATS when DEV is true", async () => {
    vi.stubEnv("DEV", true)
    const wrapper = await mountRunningHud()

    expect(wrapper.text()).toContain("DEV STATS")
  })

  it("shows live run stats over gear stats and falls back to gear stats after the run", async () => {
    vi.stubEnv("DEV", true)
    const wrapper = await mountRunningHud()
    const readAtkPill = (): string => {
      const label = wrapper.findAll("span").find((span) => span.text() === "ATK")
      return label?.element.nextElementSibling?.textContent ?? ""
    }

    const gearOnlyAtk = readAtkPill()
    expect(gearOnlyAtk).not.toBe("")
    expect(gearOnlyAtk).not.toBe("987")

    phaserBridge.emit("run:stats-changed", { stats: { ...BASE_CHARACTER_STATS, atk: 987 } })
    await nextTick()
    expect(readAtkPill()).toBe("987")

    phaserBridge.emit("run:ended", {
      survivedWaves: 1,
      rewards: { currency: {}, items: [], xp: 0 },
      victory: false,
      stageId: null,
      killGold: 0,
    })
    await nextTick()
    expect(readAtkPill()).toBe(gearOnlyAtk)
  })
})
