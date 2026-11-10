import { afterEach, describe, expect, it, vi } from "vitest"
import { mount } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import { nextTick } from "vue"
import { DevCombatPanel } from "@/components/game/DevCombatPanel"
import { PerformanceOverlay } from "@/components/game/PerformanceOverlay"
import { phaserBridge } from "@/game/PhaserBridge"

// Feature 016 T028 and T030 (research R13; contracts/bridge-ui.md; FR-029, FR-030): the dev Performance
// overlay combat lines, and their absence from a production build.

let mounted: VueWrapper | null = null

afterEach(() => {
  mounted?.unmount()
  mounted = null
  vi.unstubAllEnvs()
})

const emitCombat = async (payload: {
  ttkMsByType: Record<string, number>
  killsPerMinute: number
  damageTakenPerMinute: number
  boltsAlive: number
}): Promise<void> => {
  phaserBridge.emit("run:dev-combat", payload)
  await nextTick()
}

describe("DevCombatPanel", () => {
  it("shows a TTK line per type present, kills/min, damage taken/min and the bolts", async () => {
    mounted = mount(DevCombatPanel)

    await emitCombat({
      ttkMsByType: { grunt: 1_500, shaman: 4_250 },
      killsPerMinute: 42,
      damageTakenPerMinute: 135,
      boltsAlive: 17,
    })

    const text = mounted.text()
    expect(text).toContain("TTK grunt 1.5")
    expect(text).toContain("TTK shaman 4.3")
    expect(text).not.toContain("TTK runner")
    expect(mounted.get('[data-testid="dev-combat-kpm"]').text()).toContain("42")
    expect(mounted.get('[data-testid="dev-combat-kpm"]').text()).toContain("kills/min")
    expect(mounted.get('[data-testid="dev-combat-dpm"]').text()).toContain("135")
    expect(mounted.get('[data-testid="dev-combat-bolts"]').text()).toContain("bolts 17/200")
  })

  it("renders the lines with zeros before the first event", () => {
    mounted = mount(DevCombatPanel)
    expect(mounted.get('[data-testid="dev-combat-bolts"]').text()).toContain("bolts 0/200")
    expect(mounted.get('[data-testid="dev-combat-kpm"]').text()).toContain("0")
  })

  it("updates when a newer event arrives and drops a type that has no kill any more", async () => {
    mounted = mount(DevCombatPanel)
    await emitCombat({
      ttkMsByType: { grunt: 1_000 },
      killsPerMinute: 1,
      damageTakenPerMinute: 0,
      boltsAlive: 0,
    })
    await emitCombat({
      ttkMsByType: { brute: 2_000 },
      killsPerMinute: 2,
      damageTakenPerMinute: 0,
      boltsAlive: 5,
    })

    expect(mounted.text()).not.toContain("TTK grunt")
    expect(mounted.text()).toContain("TTK brute 2.0")
    expect(mounted.get('[data-testid="dev-combat-bolts"]').text()).toContain("bolts 5/200")
  })

  it("unsubscribes from run:dev-combat on unmount", () => {
    const live = new Set<number>()
    let nextId = 0
    const originalOn = phaserBridge.on.bind(phaserBridge)
    const onSpy = vi
      .spyOn(phaserBridge, "on")
      .mockImplementation(((event: never, handler: never) => {
        const id = nextId++
        live.add(id)
        const unsubscribe = originalOn(event, handler)
        return () => {
          live.delete(id)
          unsubscribe()
        }
      }) as typeof phaserBridge.on)
    try {
      mounted = mount(DevCombatPanel)
      expect(live.size).toBeGreaterThan(0)
      mounted.unmount()
      mounted = null
      expect(live.size).toBe(0)
    } finally {
      onSpy.mockRestore()
    }
  })
})

// T030 (FR-030, US5 AS4): the panel hangs under a plain `import.meta.env.DEV &&`, so production
// renders none of it. There is no bundle scan (CI builds and tests in separate jobs).
describe("DevCombatPanel mount in PerformanceOverlay", () => {
  it("renders the combat lines under DEV", () => {
    vi.stubEnv("DEV", true)
    mounted = mount(PerformanceOverlay)
    expect(mounted.find('[data-testid="dev-combat-bolts"]').exists()).toBe(true)
    expect(mounted.find('[data-testid="dev-combat-kpm"]').exists()).toBe(true)
  })

  it("renders no combat element when DEV is false", async () => {
    // Mounted under DEV (the overlay's `enabled` flag is read once at setup), then DEV is turned
    // off and the overlay is toggled with the backtick key, so the render function runs again and
    // only the `import.meta.env.DEV &&` guard keeps the combat lines out.
    vi.stubEnv("DEV", true)
    mounted = mount(PerformanceOverlay)
    expect(mounted.find('[data-testid="dev-combat-bolts"]').exists()).toBe(true)

    vi.stubEnv("DEV", false)
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "`" }))
    await nextTick()
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "`" }))
    await nextTick()

    // An unguarded row is on screen, so the absence below is not just a hidden overlay.
    expect(mounted.text()).toContain("FPS")
    expect(mounted.find('[data-testid="dev-combat-bolts"]').exists()).toBe(false)
    expect(mounted.find('[data-testid="dev-combat-kpm"]').exists()).toBe(false)
  })
})
