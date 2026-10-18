import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { nextTick } from "vue"
import { mount } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import { HeroEnvironment } from "@/components/meta/HeroEnvironment"
import { clearState, useGameState } from "@/composables/useGameState"
import { resetPlayerState, seedPlayerState } from "../../helpers/playerStateFixture"

// Feature 007 T025 (R7): the hero background only reads the state. When the player state arrives
// (hydration) it corrects the front layer silently and sends no action.

const sendActionMock = vi.hoisted(() => vi.fn())
vi.mock("@/api/player", () => ({ sendAction: sendActionMock, getPlayerState: vi.fn() }))

let mountedWrapper: VueWrapper | null = null

beforeEach(() => {
  sendActionMock.mockReset()
  resetPlayerState()
})

afterEach(() => {
  mountedWrapper?.unmount()
  mountedWrapper = null
})

describe("HeroEnvironment hydration", () => {
  it("shows the server's hero when the state arrives, without a slide and without any action", async () => {
    clearState()
    mountedWrapper = mount(HeroEnvironment)
    const layerA = mountedWrapper.get('[data-layer="a"]')
    const layerB = mountedWrapper.get('[data-layer="b"]')
    const classBefore = layerA.attributes("class")

    seedPlayerState({ selectedHeroId: "mage" })
    await nextTick()
    await nextTick()

    expect(useGameState().state.selectedHeroId).toBe("mage")
    expect(layerA.attributes("class")).not.toBe(classBefore)
    // No transition started: the incoming layer is still parked off screen.
    expect(layerA.attributes("style")).toContain("transition: none")
    expect(layerB.attributes("style")).toContain("translate3d(100%")
    expect(sendActionMock).not.toHaveBeenCalled()
  })

  it("slides to a hero chosen after hydration", async () => {
    seedPlayerState()
    mountedWrapper = mount(HeroEnvironment)

    seedPlayerState({ selectedHeroId: "archer" })
    await nextTick()
    await nextTick()

    const layerB = mountedWrapper.get('[data-layer="b"]')
    expect(layerB.attributes("style")).not.toContain("translate3d(100%")
    expect(sendActionMock).not.toHaveBeenCalled()
  })
})

describe("HeroEnvironment while a run is on another device (view-only)", () => {
  it("slides to the browsed hero", async () => {
    seedPlayerState({ activeRunRef: { runId: "run-1", sameDevice: false, lockedItemIds: [] } })
    mountedWrapper = mount(HeroEnvironment)

    useGameState().browseHero("archer")
    await nextTick()
    await nextTick()

    const layerB = mountedWrapper.get('[data-layer="b"]')
    expect(layerB.attributes("style")).not.toContain("translate3d(100%")
    expect(useGameState().state.selectedHeroId).toBe("warrior")
  })
})
