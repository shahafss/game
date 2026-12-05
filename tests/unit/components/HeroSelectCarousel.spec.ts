import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"
import { nextTick } from "vue"
import { flushPromises, mount } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import { HeroSelectCarousel } from "@/components/meta/HeroSelectCarousel"
import { clearState, useGameState } from "@/composables/useGameState"
import { useConnection } from "@/composables/useConnection"
import { usePlayerActions } from "@/composables/usePlayerActions"
import { createItem } from "@/data/itemFactory"
import { toItemId } from "@/types/ids"
import { playerMessageFor } from "@/data/playerMessages"
import { HERO_CONFIGS, xpForLevel, xpToNextLevel } from "@/data/heroes.config"
import type { ApiResult } from "@/api/client"
import type { PlayerActionResponse } from "@/types/api"
import {
  buildPlayerStateDto,
  resetPlayerState,
  seedPlayerState,
} from "../../helpers/playerStateFixture"

const sendActionMock = vi.hoisted(() => vi.fn())
const getPlayerStateMock = vi.hoisted(() => vi.fn())
vi.mock("@/api/player", () => ({ sendAction: sendActionMock, getPlayerState: getPlayerStateMock }))

// A local refusal probes GET /health to find out when the server is back; no real request is made.
vi.mock("@/api/client", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  apiRequest: vi.fn(async () => ({ ok: false, error: { kind: "unreachable" } })),
}))

let mountedWrapper: VueWrapper | null = null

beforeEach(async () => {
  sendActionMock.mockReset()
  getPlayerStateMock.mockReset()
  // Coming back online refreshes the state (FR-018); let that settle before the test starts.
  getPlayerStateMock.mockResolvedValue({ ok: true, data: buildPlayerStateDto() })
  useConnection().reportResult({ ok: true, data: {} })
  await new Promise((resolve) => setTimeout(resolve, 0))
  getPlayerStateMock.mockReset()
  getPlayerStateMock.mockResolvedValue({ ok: false, error: { kind: "unreachable" } })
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

// Feature 017 T026 (FR-027): each card shows its hero's portrait with that hero's own equipment;
// the glyph portraits are gone.
describe("HeroSelectCarousel portraits", () => {
  const dexSword = createItem({ id: toItemId("c-sword"), baseId: "dex_sword", rarity: "common" })
  const dexStaff = createItem({ id: toItemId("c-staff"), baseId: "dex_staff", rarity: "epic" })

  const portraitKeys = (wrapper: VueWrapper, heroId: string): string[] =>
    wrapper
      .findAll(`[data-testid="hero-portrait-${heroId}"]`)
      .map((portrait) => portrait.attributes("data-look-key") ?? "")

  it("holds one portrait per card, three copies per hero", () => {
    const wrapper = mountCarousel()
    for (const hero of HERO_CONFIGS) {
      expect(wrapper.findAll(`[data-testid="hero-portrait-${hero.id}"]`)).toHaveLength(3)
    }
  })

  it("shows each hero's own equipment in its portrait", () => {
    seedPlayerState({
      inventory: [dexSword, dexStaff],
      heroEquipment: { warrior: { weapon: dexSword.id }, mage: { weapon: dexStaff.id } },
    })
    const wrapper = mountCarousel()

    expect(new Set(portraitKeys(wrapper, "warrior"))).toEqual(
      new Set(["sword|none|none|none|none"])
    )
    expect(new Set(portraitKeys(wrapper, "mage"))).toEqual(new Set(["staff|none|none|none|none"]))
    expect(new Set(portraitKeys(wrapper, "archer"))).toEqual(new Set(["none|none|none|none|none"]))
  })

  it("has no glyph portraits left", () => {
    const wrapper = mountCarousel()
    for (const glyph of ["⚔", "◆", "⟹"]) expect(wrapper.text()).not.toContain(glyph)
  })
})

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
    seedPlayerState({ heroXp: { archer: xpForLevel(2) } })
    const wrapper = mountCarousel()

    expect(hasNoStatChips(wrapper)).toBe(true)
  })

  it("shows the Warrior at level 4 without stat chips", () => {
    seedPlayerState({ heroXp: { warrior: xpForLevel(4) } })
    const wrapper = mountCarousel()

    expect(textOf(wrapper, "hero-level-warrior")).toBe("Lv.4")
    expect(hasNoStatChips(wrapper)).toBe(true)
    expect(hasNoStatText(wrapper)).toBe(true)
  })

  it("shows the Mage at level 3 with the XP ratio and no stat chips", () => {
    seedPlayerState({ heroXp: { mage: xpForLevel(3) + xpToNextLevel(3) * 0.4 } })
    const wrapper = mountCarousel()

    expect(textOf(wrapper, "hero-level-mage")).toBe("Lv.3")
    expect(Number(ratioOf(wrapper, "hero-xp-fill-mage"))).toBeCloseTo(0.4, 2)
    expect(hasNoStatChips(wrapper)).toBe(true)
    expect(hasNoStatText(wrapper)).toBe(true)
  })

  it("shows a full bar and the MAX label at the cap", () => {
    seedPlayerState({ heroXp: { archer: xpForLevel(50) } })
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

    seedPlayerState({ heroXp: { warrior: xpForLevel(2) } })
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
    await vi.waitFor(() =>
      expect(wrapper.find('[data-testid="action-notice-hero"]').exists()).toBe(true)
    )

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

// ─── View-only and local refusals (T083 (c), research R17) ───────────────────

const RUN_ON_OTHER_DEVICE = { runId: "run-1", sameDevice: false, lockedItemIds: [] }

describe("HeroSelectCarousel while a run is on another device (view-only)", () => {
  // User decision 2026-10-18 ("Browsing is silent"): the carousel does not call selectHero while
  // view-only, so no notice shows in the hero scope; the banner is the only notice.
  it("moves on a tap, sends no selection and shows no notice", async () => {
    seedPlayerState({ activeRunRef: RUN_ON_OTHER_DEVICE })
    const wrapper = mountCarousel()

    await middleCard(wrapper, "mage").trigger("click")
    await flushPromises()

    expect(centerHeroId(wrapper)).toBe("mage")
    expect(sendActionMock).not.toHaveBeenCalled()
    // selectHero would have set the run-elsewhere notice in the hero scope; it was never called.
    expect(usePlayerActions().noticeFor("hero")).toBeNull()
    expect(wrapper.find('[data-testid="action-notice-hero"]').exists()).toBe(false)
    expect(useGameState().state.selectedHeroId).toBe("warrior")
  })

  it("returns to the server's hero when the run on the other device is gone", async () => {
    seedPlayerState({ activeRunRef: RUN_ON_OTHER_DEVICE })
    const wrapper = mountCarousel()
    await middleCard(wrapper, "mage").trigger("click")
    await flushPromises()
    expect(centerHeroId(wrapper)).toBe("mage")

    seedPlayerState({ activeRunRef: null })
    await flushPromises()

    expect(centerHeroId(wrapper)).toBe("warrior")
    expect(sendActionMock).not.toHaveBeenCalled()
  })

  it("sets the browsed hero as the displayed hero and sends nothing", async () => {
    seedPlayerState({ activeRunRef: RUN_ON_OTHER_DEVICE })
    const wrapper = mountCarousel()

    await middleCard(wrapper, "mage").trigger("click")
    await flushPromises()

    expect(useGameState().shownHeroId.value).toBe("mage")
    expect(useGameState().state.selectedHeroId).toBe("warrior")
    expect(sendActionMock).not.toHaveBeenCalled()
  })

  it("starts a remounted carousel on the browsed hero", async () => {
    seedPlayerState({ activeRunRef: RUN_ON_OTHER_DEVICE })
    const first = mountCarousel()
    await middleCard(first, "mage").trigger("click")
    await flushPromises()
    first.unmount()

    const remounted = mountCarousel()

    expect(centerHeroId(remounted)).toBe("mage")
  })

  // User decision A: selection changes are ignored while view-only (no watch-driven move).
  it("ignores a selection change from the server while view-only", async () => {
    seedPlayerState({ activeRunRef: RUN_ON_OTHER_DEVICE })
    const wrapper = mountCarousel()
    await middleCard(wrapper, "mage").trigger("click")
    await flushPromises()

    seedPlayerState({ activeRunRef: RUN_ON_OTHER_DEVICE, selectedHeroId: "archer" })
    await flushPromises()

    expect(centerHeroId(wrapper)).toBe("mage")
  })

  it("ignores the outcome of a selection that was in flight when view-only began", async () => {
    const reply = deferred()
    sendActionMock.mockReturnValue(reply.promise)
    const wrapper = mountCarousel()
    await middleCard(wrapper, "mage").trigger("click")

    seedPlayerState({ activeRunRef: RUN_ON_OTHER_DEVICE })
    reply.resolve({
      ok: false,
      error: { kind: "api", status: 400, body: { code: "INVALID_ACTION", message: "raw" } },
    })
    await flushPromises()

    expect(centerHeroId(wrapper)).toBe("mage")
  })
})

describe("HeroSelectCarousel snap-back after a refused selection", () => {
  // The strip moves at once on a tap. Refusals that never reach the server (nothing changed in the
  // state, so no state watch fires) must still put it back on the server's hero.
  it("goes back to the server's hero when the connection is down", async () => {
    useConnection().reportResult({ ok: false, error: { kind: "unreachable" } })
    const wrapper = mountCarousel()

    await middleCard(wrapper, "mage").trigger("click")
    await flushPromises()

    expect(sendActionMock).not.toHaveBeenCalled()
    expect(centerHeroId(wrapper)).toBe("warrior")
    expect(useGameState().state.selectedHeroId).toBe("warrior")
  })

  it("goes back to the server's hero when the state has not loaded yet", async () => {
    clearState()
    const wrapper = mountCarousel()

    await middleCard(wrapper, "mage").trigger("click")
    await flushPromises()

    expect(sendActionMock).not.toHaveBeenCalled()
    expect(centerHeroId(wrapper)).toBe("warrior")
  })

  it("goes back to the hero the state shows when the account changed while the request was out", async () => {
    const reply = deferred()
    sendActionMock.mockReturnValue(reply.promise)
    const wrapper = mountCarousel()
    await middleCard(wrapper, "mage").trigger("click")

    // The account changes while the request is in flight (a stale answer). The state is not ready
    // again yet, so the state watches do not move the strip: only the snap-back after the stale
    // outcome can put it back on the blank state's hero.
    clearState()
    reply.resolve(answer("mage"))
    await flushPromises()

    expect(useGameState().state.selectedHeroId).toBe("warrior")
    expect(centerHeroId(wrapper)).toBe("warrior")
  })

  // The strip goes forward and back inside one task, so the browser starts no transition and sends
  // no `transitionend`; the carousel must not wait for one, or every later tap is ignored.
  it("accepts the next tap after a local refusal whose transition never ended", async () => {
    useConnection().reportResult({ ok: false, error: { kind: "unreachable" } })
    const wrapper = mountCarousel()
    await middleCard(wrapper, "mage").trigger("click")
    await flushPromises()
    expect(centerHeroId(wrapper)).toBe("warrior")

    // No transitionend is dispatched. The connection comes back.
    getPlayerStateMock.mockResolvedValue({ ok: true, data: buildPlayerStateDto() })
    useConnection().reportResult({ ok: true, data: {} })
    await flushPromises()
    sendActionMock.mockResolvedValue(answer("archer"))
    await middleCard(wrapper, "archer").trigger("click")
    await flushPromises()

    expect(sendActionMock).toHaveBeenCalledTimes(1)
    expect(sendActionMock.mock.calls[0][1]).toEqual({ type: "selectHero", heroId: "archer" })
    expect(centerHeroId(wrapper)).toBe("archer")
  })

  it("a queued tap replaces a refused one: the strip ends on the last tap", async () => {
    vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame"] })
    const first = deferred()
    sendActionMock.mockReturnValueOnce(first.promise).mockResolvedValue(answer("archer"))
    const wrapper = mountCarousel()

    await middleCard(wrapper, "mage").trigger("click")
    await finishTransition(wrapper)
    await middleCard(wrapper, "archer").trigger("click")
    await finishTransition(wrapper)
    // The first request is refused, the queued second one then goes out and succeeds.
    first.resolve({
      ok: false,
      error: { kind: "api", status: 400, body: { code: "INVALID_ACTION", message: "raw" } },
    })
    await vi.waitFor(() => expect(sendActionMock).toHaveBeenCalledTimes(2))
    await usePlayerActions().settleSelections()
    await flushPromises()

    expect(centerHeroId(wrapper)).toBe("archer")
    expect(useGameState().state.selectedHeroId).toBe("archer")
  })

  // (lock) The server-refusal snap-back already works through finishSelectionIntent({ restore });
  // this keeps it from regressing when local refusals are added.
  it("(lock) goes back to the server's hero when the server refuses, with the refusal text", async () => {
    sendActionMock.mockResolvedValue({
      ok: false,
      error: { kind: "api", status: 400, body: { code: "INVALID_ACTION", message: "raw" } },
    })
    const wrapper = mountCarousel()

    await middleCard(wrapper, "archer").trigger("click")
    await vi.waitFor(() =>
      expect(wrapper.find('[data-testid="action-notice-hero"]').exists()).toBe(true)
    )
    await flushPromises()

    expect(centerHeroId(wrapper)).toBe("warrior")
    expect(useGameState().state.selectedHeroId).toBe("warrior")
  })
})

// Feature 042 T011 (research R4): half-width slots with the neighbours peeking, and a horizontal
// swipe on the carousel (the carousel had only taps on side cards before).
describe("HeroSelectCarousel strip geometry", () => {
  it("centres the shown hero from the slot fraction, not from one third", () => {
    const wrapper = mountCarousel()
    // Index 3 (warrior in the middle copy of three heroes) at a slot fraction of 0.5:
    // (0.5 - 3.5 * 0.5) / (9 * 0.5) = -27.78 %.
    const expectedPct = -27.78

    const transform = wrapper.get('[data-component="carousel-strip"]').attributes("style") ?? ""
    const match = /translateX\((-?[\d.]+)%\)/.exec(transform)
    expect(Number(match?.[1])).toBeCloseTo(expectedPct, 1)
  })
})

describe("HeroSelectCarousel swipe", () => {
  const SWIPE_PX = 60

  const swipe = async (
    wrapper: VueWrapper,
    deltaX: number,
    deltaY = 0,
    onCard?: ReturnType<typeof middleCard>
  ): Promise<void> => {
    const target = onCard ?? wrapper.get('[data-component="hero-select-carousel"]')
    await target.trigger("pointerdown", {
      clientX: 200,
      clientY: 300,
      pointerId: 1,
      isPrimary: true,
      pointerType: "touch",
    })
    await target.trigger("pointerup", {
      clientX: 200 + deltaX,
      clientY: 300 + deltaY,
      pointerId: 1,
    })
  }

  it("ignores a pointer that is not the primary one or not the left mouse button", async () => {
    const wrapper = mountCarousel()
    const carousel = wrapper.get('[data-component="hero-select-carousel"]')

    await carousel.trigger("pointerdown", {
      clientX: 200,
      clientY: 300,
      pointerId: 2,
      isPrimary: false,
    })
    await carousel.trigger("pointerup", { clientX: 200 - SWIPE_PX, clientY: 300, pointerId: 2 })
    await carousel.trigger("pointerdown", {
      clientX: 200,
      clientY: 300,
      pointerId: 1,
      isPrimary: true,
      pointerType: "mouse",
      button: 2,
    })
    await carousel.trigger("pointerup", { clientX: 200 - SWIPE_PX, clientY: 300, pointerId: 1 })

    expect(sendActionMock).not.toHaveBeenCalled()
    expect(centerHeroId(wrapper)).toBe("warrior")
  })

  it("selects the next hero on a left swipe and the previous one on a right swipe", async () => {
    vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame"] })
    sendActionMock.mockImplementation(async (_key: string, action: { heroId: string }) =>
      answer(action.heroId)
    )
    const wrapper = mountCarousel()

    await swipe(wrapper, -SWIPE_PX)
    await usePlayerActions().settleSelections()
    expect(centerHeroId(wrapper)).toBe("mage")
    await finishTransition(wrapper)

    await swipe(wrapper, SWIPE_PX)
    await usePlayerActions().settleSelections()
    expect(centerHeroId(wrapper)).toBe("warrior")
    expect(sendActionMock.mock.calls.map(([, action]) => action)).toEqual([
      { type: "selectHero", heroId: "mage" },
      { type: "selectHero", heroId: "warrior" },
    ])
  })

  it("does not swipe on a vertical drag, a short move or a tap", async () => {
    const wrapper = mountCarousel()

    await swipe(wrapper, -39, 0)
    await swipe(wrapper, -SWIPE_PX, SWIPE_PX * 2)
    await swipe(wrapper, 0, 0)

    expect(sendActionMock).not.toHaveBeenCalled()
    expect(centerHeroId(wrapper)).toBe("warrior")
  })

  it("moves exactly one hero when a swipe starts and ends on the same side card", async () => {
    sendActionMock.mockImplementation(async (_key: string, action: { heroId: string }) =>
      answer(action.heroId)
    )
    const wrapper = mountCarousel()
    const sideCard = middleCard(wrapper, "mage")

    // A right swipe on the mage card moves to the archer. The browser then sends the mage card's
    // click; the strip is still moving, so goToIndex ignores it (the isAnimating guard).
    await swipe(wrapper, SWIPE_PX, 0, sideCard)
    await sideCard.trigger("click")
    await usePlayerActions().settleSelections()

    expect(sendActionMock).toHaveBeenCalledTimes(1)
    expect(centerHeroId(wrapper)).toBe("archer")
  })

  it("browses without sending while the run is on another device", async () => {
    seedPlayerState({ activeRunRef: RUN_ON_OTHER_DEVICE })
    const wrapper = mountCarousel()

    await swipe(wrapper, -SWIPE_PX)
    await flushPromises()

    expect(useGameState().shownHeroId.value).toBe("mage")
    expect(useGameState().state.selectedHeroId).toBe("warrior")
    expect(sendActionMock).not.toHaveBeenCalled()
  })
})
