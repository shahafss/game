import { describe, it, expect, afterEach, vi } from "vitest"
import { mount } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import { nextTick } from "vue"
import { DevControls } from "@/components/game/DevControls"
import { phaserBridge } from "@/game/PhaserBridge"
import { spyOnBridge } from "tests/helpers/bridgeHelpers"
import { ENEMY_CAP } from "@/data/crowd.config"
import { LOOT_SHOWCASE_RADIUS_PX } from "@/data/lootShowcase.rules"
import { RARITIES } from "@/types/item"
import type { BridgeEventMap } from "@/types/events"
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

  // feature 021 T019: the obstacle outline toggle (DEV panel only)
  it("sends the obstacle outline toggle with the new visibility and shows ON", async () => {
    const panel = await mountPanel()
    const outlineSpy = spyOnBridge("cmd:debug-obstacle-outlines")
    const button = panel.get('[data-testid="dev-obstacle-outlines"]')
    expect(button.text()).not.toContain("ON")

    await button.trigger("click")
    expect(outlineSpy).toHaveBeenLastCalledWith({ visible: true })
    expect(button.text()).toContain("ON")

    await button.trigger("click")
    expect(outlineSpy).toHaveBeenLastCalledWith({ visible: false })
    expect(outlineSpy).toHaveBeenCalledTimes(2)
    expect(button.text()).not.toContain("ON")
  })

  // feature 017: US5 death (T028): a button next to Invulnerable sets the hero's HP to 0
  it("sends the kill hero command from a button next to Invulnerable", async () => {
    const panel = await mountPanel()
    const killSpy = spyOnBridge("cmd:debug-kill-hero")
    const button = panel.get('[data-testid="dev-kill-hero"]')
    const invulnerable = panel.get('[data-testid="dev-invulnerable"]')
    expect(button.text()).toContain("Kill hero")
    expect(invulnerable.element.nextElementSibling).toBe(button.element)

    await button.trigger("click")

    expect(killSpy).toHaveBeenCalledTimes(1)
    expect(killSpy).toHaveBeenCalledWith({})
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

  it("disables Force and Clear while paused and sends nothing", async () => {
    const panel = await mountPanel()
    phaserBridge.emit("run:paused", {})
    await nextTick()
    const overrideSpy = spyOnBridge("cmd:debug-feature-override")

    const force = panel.get('[data-testid="dev-force-type"]')
    const clear = panel.get('[data-testid="dev-clear-force"]')
    expect(force.attributes("disabled")).toBeDefined()
    expect(clear.attributes("disabled")).toBeDefined()
    await force.trigger("click")
    await clear.trigger("click")
    expect(overrideSpy).not.toHaveBeenCalled()
    expect(force.text()).toBe("Force type")

    phaserBridge.emit("run:resumed", {})
    await nextTick()
    expect(panel.get('[data-testid="dev-force-type"]').attributes("disabled")).toBeUndefined()
    expect(panel.get('[data-testid="dev-clear-force"]').attributes("disabled")).toBeUndefined()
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

  // A new run builds new obstacles with the outlines off, so the shown state resets too.
  it("resets the shown outline state on run:started", async () => {
    const panel = await mountPanel()
    await panel.get('[data-testid="dev-obstacle-outlines"]').trigger("click")

    phaserBridge.emit("run:started", {})
    await nextTick()

    expect(panel.get('[data-testid="dev-obstacle-outlines"]').text()).not.toContain("ON")
  })

  // ─── Feature 016 T028 (research R13; contracts/bridge-ui.md; FR-027, FR-028) ───────────────────

  const TYPE_ORDER = [
    "grunt",
    "runner",
    "brute",
    "swarmer",
    "shaman",
    "bomber",
    "shieldbearer",
    "splitter",
    "splitterCopy",
  ] as const

  /** Presses the type button until it shows `typeName`. */
  const selectType = async (panel: VueWrapper, typeName: string): Promise<void> => {
    const cycle = panel.get('[data-testid="dev-type-cycle"]')
    for (let press = 0; press < TYPE_ORDER.length && !cycle.text().includes(typeName); press++) {
      await cycle.trigger("click")
    }
    expect(cycle.text()).toContain(typeName)
  }

  it("starts on grunt and cycles the types in the contract order, then wraps", async () => {
    const panel = await mountPanel()
    const cycle = panel.get('[data-testid="dev-type-cycle"]')
    const shown: string[] = [cycle.text()]

    for (let press = 0; press < TYPE_ORDER.length; press++) {
      await cycle.trigger("click")
      shown.push(cycle.text())
    }

    expect(shown).toEqual([...TYPE_ORDER, "grunt"].map((typeName) => `Type: ${typeName}`))
  })

  it("sends x1, x10 and x50 with the selected type", async () => {
    const panel = await mountPanel()
    await selectType(panel, "shaman")
    const spawnSpy = spyOnBridge("cmd:debug-spawn-type")

    await panel.get('[data-testid="dev-spawn-1"]').trigger("click")
    await panel.get('[data-testid="dev-spawn-10"]').trigger("click")
    await panel.get('[data-testid="dev-spawn-50"]').trigger("click")

    expect(spawnSpy.mock.calls.map(([payload]) => payload)).toEqual([
      { archetype: "shaman", count: 1 },
      { archetype: "shaman", count: 10 },
      { archetype: "shaman", count: 50 },
    ])
  })

  it("can spawn a splitter copy", async () => {
    const panel = await mountPanel()
    await selectType(panel, "splitterCopy")
    const spawnSpy = spyOnBridge("cmd:debug-spawn-type")

    await panel.get('[data-testid="dev-spawn-10"]').trigger("click")

    expect(spawnSpy).toHaveBeenCalledWith({ archetype: "splitterCopy", count: 10 })
  })

  it("forces the selected type, shows it, and clears it", async () => {
    const panel = await mountPanel()
    await selectType(panel, "bomber")
    const overrideSpy = spyOnBridge("cmd:debug-feature-override")
    const force = panel.get('[data-testid="dev-force-type"]')
    expect(force.text()).not.toContain("Forced")

    await force.trigger("click")
    expect(overrideSpy).toHaveBeenLastCalledWith({ archetype: "bomber" })
    expect(force.text()).toContain("Forced: bomber")

    await panel.get('[data-testid="dev-clear-force"]').trigger("click")
    expect(overrideSpy).toHaveBeenLastCalledWith({ archetype: null })
    expect(force.text()).not.toContain("Forced")
  })

  it("disables Force type for a splitter copy and sends nothing", async () => {
    const panel = await mountPanel()
    await selectType(panel, "splitterCopy")
    const overrideSpy = spyOnBridge("cmd:debug-feature-override")
    const force = panel.get('[data-testid="dev-force-type"]')

    expect(force.attributes("disabled")).toBeDefined()
    await force.trigger("click")

    expect(overrideSpy).not.toHaveBeenCalled()
  })

  it("forgets the forced type on run:started, without sending a command", async () => {
    const panel = await mountPanel()
    await selectType(panel, "swarmer")
    await panel.get('[data-testid="dev-force-type"]').trigger("click")
    expect(panel.get('[data-testid="dev-force-type"]').text()).toContain("Forced: swarmer")
    const overrideSpy = spyOnBridge("cmd:debug-feature-override")

    phaserBridge.emit("run:started", {})
    await nextTick()

    expect(panel.get('[data-testid="dev-force-type"]').text()).not.toContain("Forced")
    expect(overrideSpy).not.toHaveBeenCalled()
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

// Feature 025 T029: one button drops one of every drop look around the hero (client-only).
describe("DevControls loot showcase", () => {
  const readCommands = (spy: { mock: { calls: unknown[][] } }) =>
    spy.mock.calls.map(([payload]) => payload as BridgeEventMap["cmd:debug-spawn-loot"])

  it("emits one gear drop per rarity (plate_helm) and one drop per stone and scroll rank, on the ring", async () => {
    const panel = await mountPanel()
    const lootSpy = spyOnBridge("cmd:debug-spawn-loot")

    await panel.get('[data-testid="dev-spawn-showcase"]').trigger("click")

    const commands = readCommands(lootSpy)
    expect(commands).toHaveLength(11)
    const gear = commands.filter((command) => command.kind === "gear")
    expect(gear.map((command) => [command.item?.baseId, command.item?.rarity])).toEqual(
      RARITIES.map((rarity) => ["plate_helm", rarity])
    )
    expect(new Set(gear.map((command) => command.item?.id)).size).toBe(5)
    expect(
      commands.filter((command) => command.kind === "material").map((command) => command.material)
    ).toEqual([
      "enhancement_stone",
      "purity_stone",
      "scroll_low",
      "scroll_medium",
      "scroll_high",
      "scroll_highest",
    ])
    for (const command of commands) {
      expect(Math.hypot(command.dx, command.dy)).toBeCloseTo(LOOT_SHOWCASE_RADIUS_PX, 5)
    }
  })

  it("is disabled while paused and sends nothing", async () => {
    const panel = await mountPanel()
    phaserBridge.emit("run:paused", {})
    await nextTick()
    const button = panel.get('[data-testid="dev-spawn-showcase"]')
    expect(button.attributes("disabled")).toBeDefined()
    const lootSpy = spyOnBridge("cmd:debug-spawn-loot")

    await button.trigger("click")

    expect(lootSpy).not.toHaveBeenCalled()
  })
})

// Feature 037 Revision 2 T021 (research R16; FR-028): one button drops a boss chest beside the hero,
// outside the pickup radius, so the player walks onto it. The panel is mounted only in DEV.
describe("DevControls spawn chest", () => {
  it("shows Spawn chest right after Loot showcase, in the same style", async () => {
    const panel = await mountPanel()

    const button = panel.get('[data-testid="dev-spawn-chest"]')
    const showcase = panel.get('[data-testid="dev-spawn-showcase"]')

    expect(button.text()).toBe("Spawn chest")
    expect(showcase.element.nextElementSibling).toBe(button.element)
    expect(button.classes()).toEqual(showcase.classes())
    expect(button.attributes("disabled")).toBeUndefined()
  })

  it("emits one boss chest 120 px to the right of the hero", async () => {
    const panel = await mountPanel()
    const lootSpy = spyOnBridge("cmd:debug-spawn-loot")

    await panel.get('[data-testid="dev-spawn-chest"]').trigger("click")

    expect(lootSpy).toHaveBeenCalledTimes(1)
    expect(lootSpy).toHaveBeenCalledWith({ kind: "chest", dx: 120, dy: 0 })
  })

  it("is disabled while paused and sends nothing, like the showcase", async () => {
    const panel = await mountPanel()
    phaserBridge.emit("run:paused", {})
    await nextTick()
    const button = panel.get('[data-testid="dev-spawn-chest"]')
    expect(button.attributes("disabled")).toBeDefined()
    const lootSpy = spyOnBridge("cmd:debug-spawn-loot")

    await button.trigger("click")

    expect(lootSpy).not.toHaveBeenCalled()
    phaserBridge.emit("run:resumed", {})
    await nextTick()
    expect(panel.get('[data-testid="dev-spawn-chest"]').attributes("disabled")).toBeUndefined()
  })
})
