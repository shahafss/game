import { describe, it, expect, afterEach, vi } from "vitest"
import { mount } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import { nextTick } from "vue"
import { DevControls } from "@/components/game/DevControls"
import { phaserBridge } from "@/game/PhaserBridge"
import { spyOnBridge } from "tests/helpers/bridgeHelpers"
import { ENEMY_CAP } from "@/data/crowd.config"
import { minuteJumpTarget, nextBossJumpTarget } from "@/data/stageClock.rules"

// Feature 015 T032 (research R14; contracts/bridge-ui.md "Dev controls panel"; FR-047a).

const STAGE_NUMBER = 1
let mounted: VueWrapper | null = null

const mountPanel = async (expanded = true): Promise<VueWrapper> => {
  mounted = mount(DevControls, { props: { stageNumber: STAGE_NUMBER } })
  phaserBridge.emit("run:started", {})
  if (expanded) await mounted.get('[data-testid="dev-controls-toggle"]').trigger("click")
  await nextTick()
  return mounted
}

const emitClock = async (
  stageTimeMs: number,
  display: "playing" | "bossWarning" | "bossFight" = "playing"
): Promise<void> => {
  phaserBridge.emit("run:stage-clock", { stageTimeMs, display, bossIndex: 1 })
  await nextTick()
}

afterEach(() => {
  mounted?.unmount()
  mounted = null
})

describe("DevControls", () => {
  it("is collapsed to one DEV button by default", async () => {
    const panel = await mountPanel(false)
    expect(panel.find('[data-testid="dev-controls-toggle"]').exists()).toBe(true)
    expect(panel.find('[data-testid="dev-jump-minute"]').exists()).toBe(false)
  })

  it("sends the jump targets from the rules", async () => {
    const panel = await mountPanel()
    await emitClock(120_000)
    const jumpSpy = spyOnBridge("cmd:debug-jump-to-time")

    await panel.get('[data-testid="dev-jump-minute"]').trigger("click")
    await panel.get('[data-testid="dev-jump-boss"]').trigger("click")

    expect(jumpSpy).toHaveBeenNthCalledWith(1, { stageTimeMs: minuteJumpTarget(STAGE_NUMBER, 120_000) })
    expect(jumpSpy).toHaveBeenNthCalledWith(2, { stageTimeMs: nextBossJumpTarget(STAGE_NUMBER, 120_000) })
    expect(nextBossJumpTarget(STAGE_NUMBER, 120_000)).toBe(290_000)
  })

  it("disables a jump whose target rule returns null", async () => {
    const panel = await mountPanel()
    await emitClock(295_000, "bossWarning")
    expect(panel.get('[data-testid="dev-jump-boss"]').attributes("disabled")).toBeDefined()
    expect(panel.get('[data-testid="dev-jump-minute"]').attributes("disabled")).toBeUndefined()

    const jumpSpy = spyOnBridge("cmd:debug-jump-to-time")
    await panel.get('[data-testid="dev-jump-boss"]').trigger("click")
    expect(jumpSpy).not.toHaveBeenCalled()
  })

  it("disables both jumps in a boss fight and while paused", async () => {
    const panel = await mountPanel()
    await emitClock(300_000, "bossFight")
    expect(panel.get('[data-testid="dev-jump-minute"]').attributes("disabled")).toBeDefined()
    expect(panel.get('[data-testid="dev-jump-boss"]').attributes("disabled")).toBeDefined()

    await emitClock(120_000)
    expect(panel.get('[data-testid="dev-jump-minute"]').attributes("disabled")).toBeUndefined()
    phaserBridge.emit("run:paused", {})
    await nextTick()
    expect(panel.get('[data-testid="dev-jump-minute"]').attributes("disabled")).toBeDefined()
    phaserBridge.emit("run:resumed", {})
    await nextTick()
    expect(panel.get('[data-testid="dev-jump-minute"]').attributes("disabled")).toBeUndefined()
  })

  it("cycles the speed 1 -> 2 -> 4 -> 1 and shows it", async () => {
    const panel = await mountPanel()
    const speedSpy = spyOnBridge("cmd:debug-set-speed")
    const button = panel.get('[data-testid="dev-speed"]')
    expect(button.text()).toContain("×1")

    await button.trigger("click")
    await button.trigger("click")
    await button.trigger("click")

    expect(speedSpy.mock.calls.map(([payload]) => payload.speed)).toEqual([2, 4, 1])
    expect(button.text()).toContain("×1")
  })

  it("sends the invulnerable command and shows ON", async () => {
    const panel = await mountPanel()
    const invulnerableSpy = spyOnBridge("cmd:debug-invulnerable")
    const button = panel.get('[data-testid="dev-invulnerable"]')
    expect(button.text()).not.toContain("ON")

    await button.trigger("click")

    expect(invulnerableSpy).toHaveBeenCalledTimes(1)
    expect(button.text()).toContain("ON")
  })

  it("sends the spawn crowd command with ENEMY_CAP", async () => {
    const panel = await mountPanel()
    const crowdSpy = spyOnBridge("cmd:debug-spawn-crowd")

    await panel.get('[data-testid="dev-spawn-crowd"]').trigger("click")

    expect(crowdSpy).toHaveBeenCalledTimes(1)
    expect(crowdSpy).toHaveBeenCalledWith({ count: ENEMY_CAP })
  })

  it("keeps spawn crowd available in a boss fight but disables it while paused", async () => {
    const panel = await mountPanel()
    await emitClock(300_000, "bossFight")
    expect(panel.get('[data-testid="dev-spawn-crowd"]').attributes("disabled")).toBeUndefined()

    phaserBridge.emit("run:paused", {})
    await nextTick()
    const button = panel.get('[data-testid="dev-spawn-crowd"]')
    expect(button.attributes("disabled")).toBeDefined()
    const crowdSpy = spyOnBridge("cmd:debug-spawn-crowd")
    await button.trigger("click")
    expect(crowdSpy).not.toHaveBeenCalled()

    phaserBridge.emit("run:resumed", {})
    await nextTick()
    expect(panel.get('[data-testid="dev-spawn-crowd"]').attributes("disabled")).toBeUndefined()
  })

  it("resets the shown speed and invulnerable flag on run:started", async () => {
    const panel = await mountPanel()
    await panel.get('[data-testid="dev-speed"]').trigger("click")
    await panel.get('[data-testid="dev-invulnerable"]').trigger("click")

    phaserBridge.emit("run:started", {})
    await nextTick()

    expect(panel.get('[data-testid="dev-speed"]').text()).toContain("×1")
    expect(panel.get('[data-testid="dev-invulnerable"]').text()).not.toContain("ON")
  })

  it("removes every bridge listener on unmount", () => {
    const live = new Set<number>()
    let nextId = 0
    const originalOn = phaserBridge.on.bind(phaserBridge)
    const onSpy = vi.spyOn(phaserBridge, "on").mockImplementation(((event: never, handler: never) => {
      const id = nextId++
      live.add(id)
      const unsubscribe = originalOn(event, handler)
      return () => {
        live.delete(id)
        unsubscribe()
      }
    }) as typeof phaserBridge.on)
    try {
      mounted = mount(DevControls, { props: { stageNumber: STAGE_NUMBER } })
      expect(live.size).toBeGreaterThan(0)
      mounted.unmount()
      mounted = null
      expect(live.size).toBe(0)
    } finally {
      onSpy.mockRestore()
    }
  })
})
