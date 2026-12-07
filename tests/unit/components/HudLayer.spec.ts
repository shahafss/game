import { describe, it, expect, vi, afterEach } from "vitest"
import { mount } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import { nextTick } from "vue"
import { HudLayer } from "@/components/game/HudLayer"
import { DevControls } from "@/components/game/DevControls"
import { phaserBridge } from "@/game/PhaserBridge"
import { spyOnBridge } from "tests/helpers/bridgeHelpers"
import { formatStageTime } from "@/data/stageClock.rules"
import type * as StageClockRules from "@/data/stageClock.rules"
import type { BridgeEventMap } from "@/types/events"

// The timer text is built in the render function, so the number of calls counts the renders.
vi.mock("@/data/stageClock.rules", async (importOriginal) => {
  const original = await importOriginal<typeof StageClockRules>()
  return { ...original, formatStageTime: vi.fn(original.formatStageTime) }
})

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

// Feature 032 (FR-004, research R3): the cooldown circle starts at 12 o'clock and clears clockwise.
describe("HudLayer cooldown circle (feature 032)", () => {
  /** The inline background of the cooldown overlay, the first element inside the button. */
  const overlayBackground = (wrapper: VueWrapper): string => {
    const overlay = wrapper.get(SPECIAL_BUTTON_SELECTOR).element.querySelector("div")
    expect(overlay).not.toBeNull()
    return (overlay as HTMLElement).style.backgroundImage
  }

  it("clears a quarter clockwise from 12 o'clock when a quarter of the cooldown has passed", async () => {
    const wrapper = await mountRunningHud()
    phaserBridge.emit("run:special-cooldown", { remainingMs: 7500, cooldownMs: 10_000 })
    await nextTick()

    expect(overlayBackground(wrapper)).toBe(
      "conic-gradient(from 0deg at center, transparent 90deg, rgba(0,0,0,0.75) 90deg)"
    )
  })

  it("is fully dark when the cooldown has just started", async () => {
    const wrapper = await mountRunningHud()
    phaserBridge.emit("run:special-cooldown", { remainingMs: 10_000, cooldownMs: 10_000 })
    await nextTick()

    expect(overlayBackground(wrapper)).toBe(
      "conic-gradient(from 0deg at center, transparent 0deg, rgba(0,0,0,0.75) 0deg)"
    )
  })
})

// Feature 031 US5 removes the DEV STATS panel and the Skill Bar.
describe("HudLayer removed panels (feature 031)", () => {
  it("shows no DEV STATS panel with DEV true", async () => {
    vi.stubEnv("DEV", true)
    const wrapper = await mountRunningHud()

    expect(wrapper.text()).not.toContain("DEV STATS")
  })

  it("flashes the screen on a Mega and removes the flash after its duration (FR-015)", async () => {
    vi.useFakeTimers()
    const wrapper = await mountRunningHud()
    expect(wrapper.find('[data-testid="hud-mega-flash"]').exists()).toBe(false)

    phaserBridge.emit("run:skill-mega", { weaponId: "twin_fang" })
    await nextTick()
    expect(wrapper.find('[data-testid="hud-mega-flash"]').exists()).toBe(true)

    vi.advanceTimersByTime(1_800)
    await nextTick()
    expect(wrapper.find('[data-testid="hud-mega-flash"]').exists()).toBe(false)
  })
})

// Feature 032 (FR-005, research R4.2, data-model "Mega flash queue"): Megas that arrive during a
// flash play one after another, each for the full 1,800 ms, and none plays after the run ends.
describe("HudLayer Mega flash queue (feature 032)", () => {
  const FLASH_SELECTOR = '[data-testid="hud-mega-flash"]'
  const FLASH_MS = 1_800

  const RUN_ENDED: BridgeEventMap["run:ended"] = {
    stageTimeMs: 60_000,
    bossesKilled: 0,
    kills: 0,
    rewards: { currency: {}, items: [], xp: 0 },
    outcome: "death",
    stageId: null,
    killGold: 0,
    deathAnimMs: 0,
  }

  const emitMega = async (weaponId: string): Promise<void> => {
    phaserBridge.emit("run:skill-mega", { weaponId })
    await nextTick()
  }

  const advance = async (ms: number): Promise<void> => {
    vi.advanceTimersByTime(ms)
    await nextTick()
  }

  it("plays two Megas 100 ms apart one after another, each for the full duration", async () => {
    vi.useFakeTimers()
    const wrapper = await mountRunningHud()

    await emitMega("twin_fang")
    const firstFlash = wrapper.get(FLASH_SELECTOR).element
    await advance(100)
    await emitMega("fireball")
    // The second Mega waits: the first flash is still the same element.
    expect(wrapper.get(FLASH_SELECTOR).element).toBe(firstFlash)

    // The first flash ends at 1,800 ms and the second starts as a new element (a new key).
    await advance(FLASH_MS - 100)
    const secondFlash = wrapper.get(FLASH_SELECTOR).element
    expect(secondFlash).not.toBe(firstFlash)

    await advance(FLASH_MS - 1)
    expect(wrapper.get(FLASH_SELECTOR).element).toBe(secondFlash)

    await advance(1)
    expect(wrapper.find(FLASH_SELECTOR).exists()).toBe(false)
  })

  it("stops the flash at once on run:ended and plays no queued Mega", async () => {
    vi.useFakeTimers()
    const wrapper = await mountRunningHud()
    await emitMega("twin_fang")
    await emitMega("fireball")

    phaserBridge.emit("run:ended", RUN_ENDED)
    await nextTick()
    expect(wrapper.find(FLASH_SELECTOR).exists()).toBe(false)

    await advance(FLASH_MS * 3)
    expect(wrapper.find(FLASH_SELECTOR).exists()).toBe(false)
  })

  it("stops the flash at once on run:started and plays no queued Mega", async () => {
    vi.useFakeTimers()
    const wrapper = await mountRunningHud()
    await emitMega("twin_fang")
    await emitMega("fireball")

    phaserBridge.emit("run:started", {})
    await nextTick()
    expect(wrapper.find(FLASH_SELECTOR).exists()).toBe(false)

    await advance(FLASH_MS * 3)
    expect(wrapper.find(FLASH_SELECTOR).exists()).toBe(false)
  })

  it("after run:started, a new Mega plays its full duration (no stale timer cuts it short)", async () => {
    vi.useFakeTimers()
    const wrapper = await mountRunningHud()
    await emitMega("twin_fang")
    await emitMega("fireball")
    await advance(1_000)

    phaserBridge.emit("run:started", {})
    await nextTick()
    await emitMega("shuriken")

    await advance(FLASH_MS - 1)
    expect(wrapper.find(FLASH_SELECTOR).exists()).toBe(true)
    await advance(1)
    expect(wrapper.find(FLASH_SELECTOR).exists()).toBe(false)
  })
})

describe("HudLayer stage timer (feature 015)", () => {
  const TIMER_SELECTOR = '[data-testid="hud-timer"]'

  const emitClock = async (
    stageTimeMs: number,
    display: "playing" | "bossWarning" | "bossFight",
    bossIndex = 1
  ): Promise<void> => {
    phaserBridge.emit("run:stage-clock", { stageTimeMs, display, bossIndex })
    await nextTick()
  }

  it("shows the stage time as mm:ss", async () => {
    const wrapper = await mountRunningHud()
    await emitClock(65_000, "playing")

    expect(wrapper.get(TIMER_SELECTOR).text()).toBe("01:05")
  })

  it("shows the boss warning next to the time", async () => {
    const wrapper = await mountRunningHud()
    await emitClock(295_000, "bossWarning")

    expect(wrapper.get(TIMER_SELECTOR).text()).toContain("04:55")
    expect(wrapper.get(TIMER_SELECTOR).text()).toContain("⚠ BOSS")
  })

  it("shows BOSS k/3 during a boss fight", async () => {
    const wrapper = await mountRunningHud()
    await emitClock(600_000, "bossFight", 2)

    expect(wrapper.get(TIMER_SELECTOR).text()).toContain("BOSS 2/3")
  })

  it("does not re-render for an identical event", async () => {
    const wrapper = await mountRunningHud()
    await emitClock(65_000, "playing")
    const timer = wrapper.get(TIMER_SELECTOR).element
    const before = timer.innerHTML
    const textNode = timer.firstChild
    const renderCount = vi.mocked(formatStageTime).mock.calls.length
    expect(renderCount).toBeGreaterThan(0)
    await emitClock(65_000, "playing")

    expect(vi.mocked(formatStageTime).mock.calls.length).toBe(renderCount)
    expect(timer.innerHTML).toBe(before)
    expect(timer.firstChild).toBe(textNode)
  })

  it("renders no wave text and no break banner", async () => {
    const wrapper = await mountRunningHud()
    await emitClock(10_000, "playing")

    expect(wrapper.text()).not.toMatch(/wave/i)
    expect(wrapper.text()).not.toMatch(/get ready/i)
  })

  it("resets the timer to 00:00 on a fresh run start", async () => {
    const wrapper = await mountRunningHud()
    await emitClock(65_000, "playing")
    phaserBridge.emit("run:started", {})
    await nextTick()

    expect(wrapper.get(TIMER_SELECTOR).text()).toBe("00:00")
  })

  it("keeps the timer on a resume", async () => {
    const wrapper = await mountRunningHud()
    await emitClock(65_000, "playing")
    phaserBridge.emit("run:started", { isResume: true })
    await nextTick()

    expect(wrapper.get(TIMER_SELECTOR).text()).toBe("01:05")
  })
})

describe("HudLayer kill and gold counters (feature 015 T027)", () => {
  const KILLS_SELECTOR = '[data-testid="hud-kills"]'
  const GOLD_SELECTOR = '[data-testid="hud-gold"]'

  const emitCounters = async (kills: number, killGold: number): Promise<void> => {
    phaserBridge.emit("run:run-counters", { kills, killGold })
    await nextTick()
  }

  it("shows the kills and the gold of the event", async () => {
    const wrapper = await mountRunningHud()
    await emitCounters(42, 1250)

    expect(wrapper.get(KILLS_SELECTOR).text()).toContain("42")
    expect(wrapper.get(GOLD_SELECTOR).text()).toContain("1250")
  })

  it("starts at zero", async () => {
    const wrapper = await mountRunningHud()

    expect(wrapper.get(KILLS_SELECTOR).text()).toContain("0")
    expect(wrapper.get(GOLD_SELECTOR).text()).toContain("0")
  })

  it("does not re-render for an unchanged event", async () => {
    const wrapper = await mountRunningHud()
    await emitCounters(7, 30)
    const kills = wrapper.get(KILLS_SELECTOR).element
    const textNode = kills.firstChild
    const html = kills.innerHTML
    // Every render builds the timer text, so the call count is the render count.
    const renderCount = vi.mocked(formatStageTime).mock.calls.length
    expect(renderCount).toBeGreaterThan(0)
    await emitCounters(7, 30)

    expect(vi.mocked(formatStageTime).mock.calls.length).toBe(renderCount)
    expect(kills.firstChild).toBe(textNode)
    expect(kills.innerHTML).toBe(html)
  })

  it("renders again when a value changes (the control for the render count)", async () => {
    await mountRunningHud()
    await emitCounters(7, 30)
    const renderCount = vi.mocked(formatStageTime).mock.calls.length
    await emitCounters(8, 30)
    expect(vi.mocked(formatStageTime).mock.calls.length).toBeGreaterThan(renderCount)
  })

  it("keeps the XP bar outside the max-width block so it spans the safe area (FR-030)", async () => {
    const wrapper = await mountRunningHud()
    const xpBar = wrapper.get('[data-testid="hud-xp-bar"]').element
    const timer = wrapper.get('[data-testid="hud-timer"]').element
    const rowBlock = timer.parentElement?.parentElement
    expect(rowBlock).toBeTruthy()
    expect(rowBlock?.contains(xpBar)).toBe(false)
  })

  it("resets on a fresh run start and keeps the values on a resume", async () => {
    const wrapper = await mountRunningHud()
    await emitCounters(9, 99)
    phaserBridge.emit("run:started", { isResume: true })
    await nextTick()
    expect(wrapper.get(KILLS_SELECTOR).text()).toContain("9")

    phaserBridge.emit("run:started", {})
    await nextTick()
    expect(wrapper.get(KILLS_SELECTOR).text()).toContain("0")
    expect(wrapper.get(GOLD_SELECTOR).text()).toContain("0")
  })
})

describe("HudLayer XP bar (feature 015 T028)", () => {
  const BAR_SELECTOR = '[data-testid="hud-xp-bar"]'

  it("is the first element of the top block and shows Lv.N inside the bar", async () => {
    const wrapper = await mountRunningHud()
    phaserBridge.emit("run:xp-changed", { xp: 5, needed: 20, level: 7 })
    await nextTick()

    const bar = wrapper.get(BAR_SELECTOR)
    expect(bar.text()).toContain("Lv.7")
    const topBlock = bar.element.parentElement
    expect(topBlock?.firstElementChild).toBe(bar.element)
  })

  it("fills the bar to the XP ratio and no longer renders the old XP row", async () => {
    const wrapper = await mountRunningHud()
    phaserBridge.emit("run:xp-changed", { xp: 5, needed: 20, level: 2 })
    await nextTick()

    const fill = wrapper.get('[data-testid="hud-xp-fill"]').element as HTMLElement
    expect(fill.style.width).toBe("25%")
    expect(wrapper.text()).not.toContain("5 / 20")
  })

  it("flashes once on a level-up offer and clears the flash after 250 ms", async () => {
    vi.useFakeTimers()
    const wrapper = await mountRunningHud()
    expect(wrapper.get(BAR_SELECTOR).attributes("data-flashing")).toBe("false")

    phaserBridge.emit("run:levelup-offer", {
      cards: [],
      build: { actives: [], passives: [], basicCardKey: null },
    })
    await nextTick()
    expect(wrapper.get(BAR_SELECTOR).attributes("data-flashing")).toBe("true")

    vi.advanceTimersByTime(249)
    await nextTick()
    expect(wrapper.get(BAR_SELECTOR).attributes("data-flashing")).toBe("true")

    vi.advanceTimersByTime(1)
    await nextTick()
    expect(wrapper.get(BAR_SELECTOR).attributes("data-flashing")).toBe("false")
  })

  it("lays the timer, kills, gold and pause button out in one row below the bar", async () => {
    const wrapper = await mountRunningHud()
    const row = wrapper.get('[data-testid="hud-timer"]').element.parentElement
    expect(row?.querySelector('[data-testid="hud-kills"]')).not.toBeNull()
    expect(row?.querySelector('[data-testid="hud-gold"]')).not.toBeNull()
    expect(row?.querySelector('[data-testid="hud-pause"]')).not.toBeNull()
  })
})

describe("HudLayer dev controls stage", () => {
  it("gives the dev controls the stage of the run being played, not the selected stage", async () => {
    const wrapper = await mountRunningHud()
    phaserBridge.emit("run:started", { stageNumber: 7 })
    await nextTick()

    expect(wrapper.findComponent(DevControls).props("stageNumber")).toBe(7)
  })
})
