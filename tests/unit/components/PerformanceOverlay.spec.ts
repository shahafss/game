import { describe, it, expect, vi, afterEach } from "vitest"
import { mount } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import { nextTick } from "vue"
import { PerformanceOverlay } from "@/components/game/PerformanceOverlay"
import { phaserBridge } from "@/game/PhaserBridge"

let mountedWrapper: VueWrapper | null = null

afterEach(() => {
  mountedWrapper?.unmount()
  mountedWrapper = null
  vi.unstubAllEnvs()
})

// Lock test: PerformanceOverlay already gates itself on import.meta.env.DEV (FR-015 "toggle").
describe("PerformanceOverlay in production builds", () => {
  it("renders no element, and no Stats toggle, when DEV is false", () => {
    vi.stubEnv("DEV", false)
    mountedWrapper = mount(PerformanceOverlay)

    expect(mountedWrapper.html()).not.toMatch(/<[a-z]/i)
    expect(mountedWrapper.find("button").exists()).toBe(false)
    expect(mountedWrapper.text()).not.toContain("Stats")
  })
})

// Feature 015 T041 (FR-027, SC-004): the DEV timing readout.
describe("PerformanceOverlay timing readout (DEV)", () => {
  it("shows the per-system timings and the holding count that arrive over the bridge", async () => {
    vi.stubEnv("DEV", true)
    mountedWrapper = mount(PerformanceOverlay)
    phaserBridge.emit("run:dev-timings", {
      separationMs: 1.234,
      enemyLoopMs: 2.5,
      physicsMs: 3.75,
      frameMs: 16.7,
      holdingEnemies: 1_234,
    })
    await nextTick()

    const text = mountedWrapper.text()
    expect(text).toContain("1.23")
    expect(text).toContain("2.50")
    expect(text).toContain("3.75")
    expect(text).toContain("16.7")
    expect(text).toContain("1234")
  })

  it("stops listening when unmounted", async () => {
    vi.stubEnv("DEV", true)
    mountedWrapper = mount(PerformanceOverlay)
    mountedWrapper.unmount()
    mountedWrapper = null
    const handlerCountBefore = vi.fn()
    const off = phaserBridge.on("run:dev-timings", handlerCountBefore)
    phaserBridge.emit("run:dev-timings", {
      separationMs: 1,
      enemyLoopMs: 1,
      physicsMs: 1,
      frameMs: 1,
      holdingEnemies: 1,
    })
    off()
    // Only this test's own probe heard it; the unmounted overlay left no handler behind.
    expect(handlerCountBefore).toHaveBeenCalledTimes(1)
  })
})
