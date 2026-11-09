import { describe, it, expect, vi, afterEach } from "vitest"
import { mount } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import { nextTick } from "vue"
import { HudLayer } from "@/components/game/HudLayer"
import { DevControls } from "@/components/game/DevControls"
import { phaserBridge } from "@/game/PhaserBridge"
import { spyOnBridge } from "tests/helpers/bridgeHelpers"
import { BASE_CHARACTER_STATS } from "@/types/character"
import { MAX_SKILL_LEVEL } from "@/data/skills.catalog"
import { formatStageTime } from "@/data/stageClock.rules"
import type * as StageClockRules from "@/data/stageClock.rules"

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
      stageTimeMs: 1_000,
      bossesKilled: 0,
      kills: 0,
      rewards: { currency: {}, items: [], xp: 0 },
      victory: false,
      stageId: null,
      killGold: 0,
      // feature 017: US5 death (T027): the payload carries the delay before the result screen
      deathAnimMs: 0,
    })
    await nextTick()
    expect(readAtkPill()).toBe(gearOnlyAtk)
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

    phaserBridge.emit("run:levelup-offer", { cards: [], build: { actives: [], passives: [] } })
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

// Feature 028 (T014): the skill bar names an active by its definition's title (the old catalog is
// gone); an id without a definition falls back to the id itself.
describe("HudLayer skill bar labels (feature 028)", () => {
  it("shows the definition's title for an active skill", async () => {
    const wrapper = await mountRunningHud()
    phaserBridge.emit("run:weapons-changed", {
      weapons: [
        { weaponId: "wind_boomerang", level: 2, isMega: false },
        { weaponId: "twin_fang", level: 5, isMega: true },
      ],
    })
    await nextTick()

    expect(wrapper.text()).toContain("Wind Boomerang")
    // Feature 028 (T025): a level 5 active is labelled by its Mega name, not its title.
    expect(wrapper.text()).toContain("Blade Fury")
    expect(wrapper.text()).not.toContain("Twin Fang")
    expect(wrapper.text()).toContain("MEGA")
  })

  it("draws MAX_SKILL_LEVEL (5) pips per skill, filled up to its level", async () => {
    const wrapper = await mountRunningHud()
    phaserBridge.emit("run:weapons-changed", {
      weapons: [{ weaponId: "wind_boomerang", level: 2, isMega: false }],
    })
    await nextTick()

    const pips = wrapper.findAll('[data-testid="hud-skill-pip"]')
    expect(pips).toHaveLength(MAX_SKILL_LEVEL)
    expect(pips.filter((pip) => pip.attributes("data-filled") === "true")).toHaveLength(2)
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
