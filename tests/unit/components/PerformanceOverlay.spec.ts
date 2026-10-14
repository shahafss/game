import { describe, it, expect, vi, afterEach } from "vitest"
import { mount } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import { PerformanceOverlay } from "@/components/game/PerformanceOverlay"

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
