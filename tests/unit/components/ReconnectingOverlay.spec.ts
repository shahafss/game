import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { nextTick } from "vue"
import { mount } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import { ReconnectingOverlay } from "@/components/game/ReconnectingOverlay"
import { useRunSession } from "@/composables/useRunSession"
import { RECONNECTING_TEXT } from "@/data/playerMessages"

// Feature 007 T041 (spec Story 3, contracts/client-state.md "ReconnectingOverlay"): during a run
// that lost its connection the player sees that the game is reconnecting, with no way to unpause.

let wrapper: VueWrapper | null = null

beforeEach(() => {
  useRunSession().resetRunState()
})

afterEach(() => {
  wrapper?.unmount()
  wrapper = null
  useRunSession().resetRunState()
})

describe("ReconnectingOverlay", () => {
  it("shows nothing while the connection is fine", () => {
    wrapper = mount(ReconnectingOverlay)

    expect(wrapper.find('[data-testid="reconnecting-overlay"]').exists()).toBe(false)
  })

  it("shows the reconnecting text while the run's connection is lost", async () => {
    wrapper = mount(ReconnectingOverlay)

    useRunSession().setConnectionLost(true)
    await nextTick()

    const overlay = wrapper.find('[data-testid="reconnecting-overlay"]')
    expect(overlay.exists()).toBe(true)
    expect(overlay.text()).toContain(RECONNECTING_TEXT.title)
    expect(overlay.text()).toContain(RECONNECTING_TEXT.body)
  })

  it("has no control that could unpause the run", async () => {
    wrapper = mount(ReconnectingOverlay)
    useRunSession().setConnectionLost(true)
    await nextTick()

    expect(wrapper.findAll("button")).toHaveLength(0)
    expect(wrapper.findAll("a")).toHaveLength(0)
    expect(wrapper.find('[role="button"]').exists()).toBe(false)
  })

  it("goes away when the connection is back", async () => {
    wrapper = mount(ReconnectingOverlay)
    useRunSession().setConnectionLost(true)
    await nextTick()

    useRunSession().setConnectionLost(false)
    await nextTick()

    expect(wrapper.find('[data-testid="reconnecting-overlay"]').exists()).toBe(false)
  })

  it("is cleared when the run session is reset", async () => {
    wrapper = mount(ReconnectingOverlay)
    useRunSession().setConnectionLost(true)
    await nextTick()

    useRunSession().endRun()
    await nextTick()

    expect(wrapper.find('[data-testid="reconnecting-overlay"]').exists()).toBe(false)
  })

  // Feature 033 (research R5, contract C6): no code change; a forced end of a run whose connection
  // was lost (a failed restart, a run ended elsewhere) leaves no overlay over the lobby.
  it("is gone when a live run whose connection was lost ends (feature 033)", async () => {
    wrapper = mount(ReconnectingOverlay)
    useRunSession().startRun()
    useRunSession().setConnectionLost(true)
    await nextTick()
    expect(wrapper.find('[data-testid="reconnecting-overlay"]').exists()).toBe(true)

    useRunSession().endRun()
    await nextTick()

    expect(wrapper.find('[data-testid="reconnecting-overlay"]').exists()).toBe(false)
  })
})
