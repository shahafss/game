import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"
import { nextTick } from "vue"
import { mount } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import { HeroSelectCarousel } from "@/components/meta/HeroSelectCarousel"
import { clearState, useGameState } from "@/composables/useGameState"
import { usePlayerActions } from "@/composables/usePlayerActions"
import { playerMessageFor } from "@/data/playerMessages"
import { HERO_CONFIGS } from "@/data/heroes.config"
import type { ApiResult } from "@/api/client"
import type { PlayerActionResponse } from "@/types/api"
import { buildPlayerStateDto, resetPlayerState, seedPlayerState } from "../../helpers/playerStateFixture"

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
  vi.useRealTimers()
})

const mountCarousel = (): VueWrapper => {
  mountedWrapper = mount(HeroSelectCarousel)
  return mountedWrapper
}

// The carousel renders every hero three times (loop illusion); all copies carry identical
// content, so the first match of a test id is enough.
const textOf = (wrapper: VueWrapper, testId: string): string =>
  wrapper.findAll(`[data-testid="${testId}"]`)[0]?.text() ?? ""

const existsIn = (wrapper: VueWrapper, testId: string): boolean =>
  wrapper.find(`[data-testid="${testId}"]`).exists()

// Stat chips were removed from the carousel cards (user decision 2026-10-12): stats live in the
// Character tab. These helpers assert that no stat markup is left on any card.
const hasNoStatChips = (wrapper: VueWrapper): boolean =>
  !wrapper.find('[data-testid^="hero-stat-"]').exists()

const STAT_TEXT_FRAGMENTS = ["HP +", "DEF +", "ATK +", "CRIT", "SPD +", "ASPD"]

const hasNoStatText = (wrapper: VueWrapper): boolean =>
  STAT_TEXT_FRAGMENTS.every((fragment) => !wrapper.text().includes(fragment))

const ratioOf = (wrapper: VueWrapper, testId: string): string | undefined =>
  wrapper.findAll(`[data-testid="${testId}"]`)[0]?.attributes("data-ratio")

describe("HeroSelectCarousel at level 1", () => {
  it("shows Lv.1 and an empty XP bar for a hero without XP", () => {
    const wrapper = mountCarousel()

    expect(textOf(wrapper, "hero-level-warrior")).toBe("Lv.1")
    expect(ratioOf(wrapper, "hero-xp-fill-warrior")).toBe("0")
  })

  it("shows no stat chips on any hero card", () => {
    const wrapper = mountCarousel()

    expect(hasNoStatChips(wrapper)).toBe(true)
  })

  it("still shows each hero's special skill name", () => {
    const wrapper = mountCarousel()

    for (const hero of HERO_CONFIGS) {
      expect(wrapper.text(), `${hero.id} special skill`).toContain(hero.specialSkill.name)
    }
  })

  it("shows no MAX label below the cap", () => {
    const wrapper = mountCarousel()

    expect(wrapper.find('[data-testid^="hero-xp-max-"]').exists()).toBe(false)
  })
})

describe("HeroSelectCarousel with hero XP", () => {
  it("shows no stat chips for the Archer at level 2", () => {
    seedPlayerState({ heroXp: { archer: 1000 } })
    const wrapper = mountCarousel()

    expect(hasNoStatChips(wrapper)).toBe(true)
  })

  it("shows the Warrior at level 4 without stat chips", () => {
    seedPlayerState({ heroXp: { warrior: 3000 } })
    const wrapper = mountCarousel()

    expect(textOf(wrapper, "hero-level-warrior")).toBe("Lv.4")
    expect(hasNoStatChips(wrapper)).toBe(true)
    expect(hasNoStatText(wrapper)).toBe(true)
  })

  it("shows the Mage at level 3 with the XP ratio and no stat chips", () => {
    seedPlayerState({ heroXp: { mage: 2400 } })
    const wrapper = mountCarousel()

    expect(textOf(wrapper, "hero-level-mage")).toBe("Lv.3")
    expect(ratioOf(wrapper, "hero-xp-fill-mage")).toBe("0.4")
    expect(hasNoStatChips(wrapper)).toBe(true)
    expect(hasNoStatText(wrapper)).toBe(true)
  })

  it("shows a full bar and the MAX label at the cap", () => {
    seedPlayerState({ heroXp: { archer: 60000 } })
    const wrapper = mountCarousel()

    expect(textOf(wrapper, "hero-level-archer")).toBe("Lv.50")
    expect(textOf(wrapper, "hero-xp-max-archer")).toBe("MAX")
    expect(ratioOf(wrapper, "hero-xp-fill-archer")).toBe("1")
    expect(hasNoStatChips(wrapper)).toBe(true)
    expect(existsIn(wrapper, "hero-xp-max-warrior")).toBe(false)
  })

  it("updates the badge without remounting when XP is awarded (FR-008)", async () => {
    const wrapper = mountCarousel()
    expect(textOf(wrapper, "hero-level-warrior")).toBe("Lv.1")

    seedPlayerState({ heroXp: { warrior: 1000 } })
    await nextTick()

    expect(textOf(wrapper, "hero-level-warrior")).toBe("Lv.2")
  })
})

// ─── Selecting a hero is a server action (T024, T025) ─────────────────────────

const answer = (heroId: string): ApiResult<PlayerActionResponse> => ({
  ok: true,
  data: { state: buildPlayerStateDto({ selectedHeroId: heroId }), result: { kind: "ok" } },
})

const deferred = () => {
  let resolve: (value: ApiResult<PlayerActionResponse>) => void = () => undefined
  const promise = new Promise<ApiResult<PlayerActionResponse>>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

/** The card of a hero in the middle copy of the looped strip (where the strip rests). */
const middleCard = (wrapper: VueWrapper, heroId: string) =>
  wrapper.findAll(`[data-testid="hero-card-${heroId}"]`)[1]

const centerHeroId = (wrapper: VueWrapper): string | undefined =>
  HERO_CONFIGS.find((hero) =>
    wrapper
      .findAll(`[data-testid="hero-card-${hero.id}"]`)
      .some((card) => card.attributes("aria-pressed") === "true")
  )?.id

/** Ends the strip's transition and its settle frames, so the next swipe is accepted. */
const finishTransition = async (wrapper: VueWrapper): Promise<void> => {
  await wrapper.get('[data-component="carousel-strip"]').trigger("transitionend")
  await nextTick()
  vi.advanceTimersToNextFrame()
  vi.advanceTimersToNextFrame()
  await nextTick()
}

describe("HeroSelectCarousel selection", () => {
  it("selects the tapped hero on the server and shows it at once", async () => {
    const reply = deferred()
    sendActionMock.mockReturnValue(reply.promise)
    const wrapper = mountCarousel()

    await middleCard(wrapper, "mage").trigger("click")

    expect(useGameState().state.selectedHeroId).toBe("mage")
    expect(centerHeroId(wrapper)).toBe("mage")
    expect(sendActionMock.mock.calls[0][1]).toEqual({ type: "selectHero", heroId: "mage" })
    reply.resolve(answer("mage"))
  })

  it("goes back to the server's hero and shows the refusal text when the server refuses", async () => {
    sendActionMock.mockResolvedValue({
      ok: false,
      error: { kind: "api", status: 400, body: { code: "INVALID_ACTION", message: "raw" } },
    })
    const wrapper = mountCarousel()

    await middleCard(wrapper, "mage").trigger("click")
    await vi.waitFor(() => expect(wrapper.find('[data-testid="action-notice-hero"]').exists()).toBe(true))

    expect(wrapper.get('[data-testid="action-notice-hero"]').text()).toBe(
      playerMessageFor("INVALID_ACTION")
    )
    expect(useGameState().state.selectedHeroId).toBe("warrior")
    expect(centerHeroId(wrapper)).toBe("warrior")
  })

  it("sends at most two requests when swiping through five heroes, and ends on the last one shown", async () => {
    vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame"] })
    const first = deferred()
    sendActionMock.mockReturnValueOnce(first.promise).mockResolvedValue(answer("archer"))
    const wrapper = mountCarousel()

    for (const heroId of ["mage", "archer", "warrior", "mage", "archer"]) {
      await middleCard(wrapper, heroId).trigger("click")
      await finishTransition(wrapper)
    }
    expect(sendActionMock).toHaveBeenCalledTimes(1)
    first.resolve(answer("mage"))
    await vi.waitFor(() => expect(sendActionMock).toHaveBeenCalledTimes(2))
    await usePlayerActions().settleSelections()

    expect(sendActionMock.mock.calls.map(([, action]) => action)).toEqual([
      { type: "selectHero", heroId: "mage" },
      { type: "selectHero", heroId: "archer" },
    ])
    expect(useGameState().state.selectedHeroId).toBe("archer")
    expect(centerHeroId(wrapper)).toBe("archer")
  })

  it("shows the pending state of the hero request", async () => {
    const reply = deferred()
    sendActionMock.mockReturnValue(reply.promise)
    const wrapper = mountCarousel()

    await middleCard(wrapper, "mage").trigger("click")
    expect(wrapper.get('[data-component="hero-select-carousel"]').attributes("data-pending")).toBe(
      "true"
    )

    reply.resolve(answer("mage"))
    await vi.waitFor(() =>
      expect(
        wrapper.get('[data-component="hero-select-carousel"]').attributes("data-pending")
      ).toBe("false")
    )
  })
})

describe("HeroSelectCarousel hydration (R7)", () => {
  it("jumps to the server's hero when the state arrives and sends no action", async () => {
    clearState()
    const wrapper = mountCarousel()
    expect(centerHeroId(wrapper)).toBe("warrior")

    seedPlayerState({ selectedHeroId: "mage" })
    await nextTick()
    await nextTick()

    expect(centerHeroId(wrapper)).toBe("mage")
    expect(useGameState().state.selectedHeroId).toBe("mage")
    expect(sendActionMock).not.toHaveBeenCalled()
  })

  it("follows a later change of the server's hero without sending anything", async () => {
    const wrapper = mountCarousel()

    seedPlayerState({ selectedHeroId: "archer" })
    await nextTick()
    await nextTick()

    expect(centerHeroId(wrapper)).toBe("archer")
    expect(sendActionMock).not.toHaveBeenCalled()
  })
})
