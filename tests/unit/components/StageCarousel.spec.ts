import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"
import { nextTick } from "vue"
import { mount, flushPromises } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import { StageCarousel } from "@/components/meta/StageCarousel"
import { useConnection } from "@/composables/useConnection"
import { usePlayerActions } from "@/composables/usePlayerActions"
import { clearState, useGameState } from "@/composables/useGameState"
import { playerMessageFor } from "@/data/playerMessages"
import { STAGES } from "@/data/stages.config"
import type { ApiResult } from "@/api/client"
import type { PlayerActionResponse } from "@/types/api"
import type { StageId } from "@/types/ids"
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

const answer = (
  overrides: Parameters<typeof buildPlayerStateDto>[0]
): ApiResult<PlayerActionResponse> => ({
  ok: true,
  data: { state: buildPlayerStateDto(overrides), result: { kind: "ok" } },
})

const CARD_WIDTH = 300
const TRACK_WIDTH = 300

/** A little longer than the carousel's settle delay (about 150 ms without scroll events). */
const SETTLE_MS = 200
/** Scroll events of one gesture come far closer together than the settle delay. */
const SCROLL_EVENT_GAP_MS = 50

let mountedWrapper: VueWrapper | null = null
// Several tests replace scrollTo to watch the carousel's own scrolling. It is restored after each
// test, so the mock never leaks into later ones.
const originalScrollTo = HTMLElement.prototype.scrollTo

const mockScrollTo = (scrollTo: ReturnType<typeof vi.fn> = vi.fn()): ReturnType<typeof vi.fn> => {
  HTMLElement.prototype.scrollTo = scrollTo as unknown as typeof HTMLElement.prototype.scrollTo
  return scrollTo
}

beforeEach(async () => {
  sendActionMock.mockReset()
  getPlayerStateMock.mockReset()
  // Coming back online refreshes the state (FR-018); let that settle before the test starts.
  getPlayerStateMock.mockResolvedValue({ ok: true, data: buildPlayerStateDto() })
  useConnection().reportResult({ ok: true, data: {} })
  await flushPromises()
  getPlayerStateMock.mockReset()
  getPlayerStateMock.mockResolvedValue({ ok: false, error: { kind: "unreachable" } })
  resetPlayerState()
  vi.useFakeTimers({
    toFake: ["requestAnimationFrame", "cancelAnimationFrame", "setTimeout", "clearTimeout"],
  })
})

afterEach(() => {
  mountedWrapper?.unmount()
  mountedWrapper = null
  HTMLElement.prototype.scrollTo = originalScrollTo
  vi.useRealTimers()
})

/** Lets the scroll settle: no scroll events for longer than the settle delay. */
const letScrollSettle = async (): Promise<void> => {
  vi.advanceTimersByTime(SETTLE_MS)
  await flushPromises()
}

const mountCarousel = async (
  onViewedStageChange: (stageId: string) => void
): Promise<VueWrapper> => {
  mountedWrapper = mount(StageCarousel, { props: { onViewedStageChange } })
  await flushPromises()
  return mountedWrapper
}

/** Gives the track and its cards a fixed layout (happy-dom has none) and scrolls to a card. */
const scrollToCardIndex = async (wrapper: VueWrapper, cardIndex: number): Promise<void> => {
  const track = wrapper.get('[data-component="scroll-track"]').element as HTMLElement
  Object.defineProperty(track, "clientWidth", { value: TRACK_WIDTH, configurable: true })
  Array.from(track.children).forEach((child, index) => {
    Object.defineProperty(child, "offsetLeft", { value: index * CARD_WIDTH, configurable: true })
    Object.defineProperty(child, "offsetWidth", { value: CARD_WIDTH, configurable: true })
  })
  track.scrollLeft = cardIndex * CARD_WIDTH
  await wrapper.get('[data-component="scroll-track"]').trigger("scroll")
  vi.advanceTimersToNextFrame()
  await nextTick()
}

describe("StageCarousel viewed stage", () => {
  // T070 (spec Clarifications): the carousel shows the player's selected stage. It used to jump to
  // the last unlocked stage and select it, which sent a request on every mount.
  it("reports the selected stage once on mount", async () => {
    seedPlayerState({ selectedStageId: STAGES[1].id, unlockedStages: [STAGES[0].id, STAGES[1].id] })
    const onViewedStageChange = vi.fn()

    await mountCarousel(onViewedStageChange)

    expect(onViewedStageChange).toHaveBeenCalledTimes(1)
    expect(onViewedStageChange).toHaveBeenCalledWith(STAGES[1].id)
  })

  it("shows the selected stage, not the last unlocked one, and sends nothing on mount", async () => {
    seedPlayerState({ unlockedStages: [STAGES[0].id, STAGES[1].id] })
    const onViewedStageChange = vi.fn()

    await mountCarousel(onViewedStageChange)

    expect(onViewedStageChange).toHaveBeenCalledWith(STAGES[0].id)
    expect(useGameState().state.selectedStage).toBe(STAGES[0].id)
    expect(sendActionMock).not.toHaveBeenCalled()
  })

  it("scrolls to the selected stage when the state arrives after mount, without a request", async () => {
    clearState()
    const scrollTo = mockScrollTo()
    const onViewedStageChange = vi.fn()
    await mountCarousel(onViewedStageChange)
    scrollTo.mockClear()
    onViewedStageChange.mockClear()

    seedPlayerState({
      selectedStageId: STAGES[1].id,
      unlockedStages: [STAGES[0].id, STAGES[1].id],
    })
    await flushPromises()

    expect(onViewedStageChange).toHaveBeenLastCalledWith(STAGES[1].id)
    expect(scrollTo).toHaveBeenCalled()
    expect(sendActionMock).not.toHaveBeenCalled()
  })

  // The browser fires scroll events while a smooth scroll runs. The first ones find the starting
  // card closest. A request goes out only when the scroll has settled, and a settle on the card
  // that is already selected sends nothing, so the carousel's own scroll never sends (T072).
  it("sends nothing while its own scroll to the selected stage passes other cards", async () => {
    clearState()
    mockScrollTo()
    const onViewedStageChange = vi.fn()
    const wrapper = await mountCarousel(onViewedStageChange)

    seedPlayerState({
      selectedStageId: STAGES[2].id,
      unlockedStages: [STAGES[0].id, STAGES[1].id, STAGES[2].id],
    })
    await flushPromises()
    // The scroll events of the animation: the starting card, one in between, then the target.
    await scrollToCardIndex(wrapper, 0)
    vi.advanceTimersByTime(SCROLL_EVENT_GAP_MS)
    await scrollToCardIndex(wrapper, 1)
    vi.advanceTimersByTime(SCROLL_EVENT_GAP_MS)
    await scrollToCardIndex(wrapper, 2)
    await flushPromises()
    expect(sendActionMock).not.toHaveBeenCalled()
    // Settled on the card that is already selected: still nothing to send.
    await letScrollSettle()

    expect(sendActionMock).not.toHaveBeenCalled()
    expect(useGameState().state.selectedStage).toBe(STAGES[2].id)
    expect(onViewedStageChange).toHaveBeenLastCalledWith(STAGES[2].id)
  })

  // C1 (batch 6 review): the lobby is busy right when the state arrives. A smooth scroll raises its
  // first scroll event at the starting card; if the main thread then stalls for longer than the
  // settle delay, the carousel would settle on (and select) the starting card. The carousel's own
  // jump to the selection is therefore instant: the browser lands on the target in one step.
  it("jumps instantly to the selection when the state arrives, and sends nothing after a stall", async () => {
    clearState()
    const wrapper = await mountCarousel(vi.fn())
    const track = wrapper.get('[data-component="scroll-track"]').element as HTMLElement
    Object.defineProperty(track, "clientWidth", { value: TRACK_WIDTH, configurable: true })
    Array.from(track.children).forEach((child, index) => {
      Object.defineProperty(child, "offsetLeft", { value: index * CARD_WIDTH, configurable: true })
      Object.defineProperty(child, "offsetWidth", { value: CARD_WIDTH, configurable: true })
    })
    // A browser model: an instant scroll lands on the target at once; a smooth one starts with an
    // event at the card it leaves.
    const scrollTo = mockScrollTo(
      vi.fn((options: ScrollToOptions) => {
        if (options.behavior === "instant") track.scrollLeft = options.left ?? 0
        track.dispatchEvent(new Event("scroll"))
      })
    )

    seedPlayerState({
      selectedStageId: STAGES[2].id,
      unlockedStages: [STAGES[0].id, STAGES[1].id, STAGES[2].id],
    })
    await flushPromises()
    vi.advanceTimersToNextFrame()
    // The main thread stalls: nothing more arrives for longer than the settle delay.
    vi.advanceTimersByTime(300)
    await flushPromises()

    expect(scrollTo).toHaveBeenCalledWith(expect.objectContaining({ behavior: "instant" }))
    expect(sendActionMock).not.toHaveBeenCalled()
    expect(useGameState().state.selectedStage).toBe(STAGES[2].id)
  })

  it("sends exactly one request for the player's own scroll that settles on another card", async () => {
    clearState()
    mockScrollTo()
    const wrapper = await mountCarousel(vi.fn())
    seedPlayerState({
      selectedStageId: STAGES[2].id,
      unlockedStages: [STAGES[0].id, STAGES[1].id, STAGES[2].id],
    })
    await flushPromises()
    await scrollToCardIndex(wrapper, 2)
    sendActionMock.mockResolvedValue(
      answer({
        unlockedStages: [STAGES[0].id, STAGES[1].id, STAGES[2].id],
        selectedStageId: STAGES[0].id,
      })
    )

    await scrollToCardIndex(wrapper, 0)
    // Still scrolling: nothing is sent before the scroll settles.
    expect(sendActionMock).not.toHaveBeenCalled()
    await letScrollSettle()

    expect(sendActionMock).toHaveBeenCalledTimes(1)
    expect(sendActionMock.mock.calls[0][1]).toEqual({
      type: "selectStage",
      stageId: STAGES[0].id,
    })
  })

  it("sends one selectStage, for the last card, when a swipe passes several cards", async () => {
    const allUnlocked = [STAGES[0].id, STAGES[1].id, STAGES[2].id]
    seedPlayerState({ unlockedStages: allUnlocked, selectedStageId: STAGES[0].id })
    sendActionMock.mockResolvedValue(
      answer({ unlockedStages: allUnlocked, selectedStageId: STAGES[2].id })
    )
    const onViewedStageChange = vi.fn()
    const wrapper = await mountCarousel(onViewedStageChange)

    await scrollToCardIndex(wrapper, 1)
    vi.advanceTimersByTime(SCROLL_EVENT_GAP_MS)
    await scrollToCardIndex(wrapper, 2)
    // The viewed stage follows every scroll event; the request waits for the settle.
    expect(onViewedStageChange).toHaveBeenLastCalledWith(STAGES[2].id)
    expect(sendActionMock).not.toHaveBeenCalled()
    await letScrollSettle()

    expect(sendActionMock).toHaveBeenCalledTimes(1)
    expect(sendActionMock.mock.calls[0][1]).toEqual({
      type: "selectStage",
      stageId: STAGES[2].id,
    })
  })

  it("settles at once on scrollend, without waiting for the delay", async () => {
    seedPlayerState({ unlockedStages: [STAGES[0].id, STAGES[1].id] })
    sendActionMock.mockResolvedValue(
      answer({ unlockedStages: [STAGES[0].id, STAGES[1].id], selectedStageId: STAGES[1].id })
    )
    const wrapper = await mountCarousel(vi.fn())

    await scrollToCardIndex(wrapper, 1)
    expect(sendActionMock).not.toHaveBeenCalled()
    await wrapper.get('[data-component="scroll-track"]').trigger("scrollend")
    await flushPromises()

    expect(sendActionMock).toHaveBeenCalledTimes(1)
    // The delay passing afterwards sends nothing more.
    await letScrollSettle()
    expect(sendActionMock).toHaveBeenCalledTimes(1)
  })

  it("sends nothing when the carousel is removed before the scroll settles", async () => {
    seedPlayerState({ unlockedStages: [STAGES[0].id, STAGES[1].id] })
    const wrapper = await mountCarousel(vi.fn())

    await scrollToCardIndex(wrapper, 1)
    wrapper.unmount()
    mountedWrapper = null
    await letScrollSettle()

    expect(sendActionMock).not.toHaveBeenCalled()
  })

  it("sends exactly one selectStage for a tap on a stage dot that scrolls to an unlocked stage", async () => {
    seedPlayerState({ unlockedStages: [STAGES[0].id, STAGES[1].id] })
    sendActionMock.mockResolvedValue(
      answer({ unlockedStages: [STAGES[0].id, STAGES[1].id], selectedStageId: STAGES[1].id })
    )
    const scrollTo = mockScrollTo()
    const wrapper = await mountCarousel(vi.fn())

    await wrapper.get('[aria-label="Go to stage 2"]').trigger("click")
    expect(scrollTo).toHaveBeenCalled()
    expect(sendActionMock).not.toHaveBeenCalled()
    await scrollToCardIndex(wrapper, 1)
    await letScrollSettle()

    expect(sendActionMock).toHaveBeenCalledTimes(1)
    expect(sendActionMock.mock.calls[0][1]).toEqual({
      type: "selectStage",
      stageId: STAGES[1].id,
    })
  })

  it("reports a locked stage when the track scrolls to it", async () => {
    const onViewedStageChange = vi.fn()
    const wrapper = await mountCarousel(onViewedStageChange)

    await scrollToCardIndex(wrapper, 1)

    expect(onViewedStageChange).toHaveBeenLastCalledWith(STAGES[1].id)
    expect(onViewedStageChange).toHaveBeenCalledTimes(2)
  })

  it("does not change the selected stage when a locked card is shown", async () => {
    const game = useGameState()
    const selectedBefore = game.state.selectedStage
    const wrapper = await mountCarousel(vi.fn())

    await scrollToCardIndex(wrapper, 1)
    await letScrollSettle()

    expect(game.state.selectedStage).toBe(selectedBefore)
    expect(sendActionMock).not.toHaveBeenCalled()
  })

  it("reports an unlocked stage and selects it when scrolled back", async () => {
    seedPlayerState({ unlockedStages: [STAGES[0].id, STAGES[1].id], selectedStageId: STAGES[1].id })
    sendActionMock.mockResolvedValue(
      answer({ unlockedStages: [STAGES[0].id, STAGES[1].id], selectedStageId: STAGES[0].id })
    )
    const onViewedStageChange = vi.fn()
    const wrapper = await mountCarousel(onViewedStageChange)

    await scrollToCardIndex(wrapper, 0)
    await letScrollSettle()

    expect(onViewedStageChange).toHaveBeenLastCalledWith(STAGES[0].id)
    expect(useGameState().state.selectedStage).toBe(STAGES[0].id)
  })

  it("sends nothing when the shown stage is already the selected one", async () => {
    await mountCarousel(vi.fn())

    expect(sendActionMock).not.toHaveBeenCalled()
  })
})

// Feature 007 T024: choosing a stage or a difficulty is a server action.
describe("StageCarousel dots (T040)", () => {
  const dotLabels = (wrapper: VueWrapper): string[] =>
    wrapper.findAll('[data-component="stage-dot"]').map((dot) => dot.attributes("aria-label") ?? "")

  const dotWidths = (wrapper: VueWrapper): string[] =>
    wrapper.findAll('[data-component="stage-dot"]').map((dot) => dot.classes().join(" "))

  it("shows 3 dots at stage 1: stages 1, 2 and 3, the first active", async () => {
    const wrapper = await mountCarousel(vi.fn())
    expect(dotLabels(wrapper)).toEqual(["Go to stage 1", "Go to stage 2", "Go to stage 3"])
    const classes = dotWidths(wrapper)
    expect(classes[0]).not.toBe(classes[1])
    expect(classes[1]).toBe(classes[2])
  })

  it("shows the previous, current and next stage at a middle stage", async () => {
    const wrapper = await mountCarousel(vi.fn())
    await scrollToCardIndex(wrapper, 9)
    expect(dotLabels(wrapper)).toEqual(["Go to stage 9", "Go to stage 10", "Go to stage 11"])
    const classes = dotWidths(wrapper)
    expect(classes[1]).not.toBe(classes[0])
    expect(classes[0]).toBe(classes[2])
  })

  it("keeps 3 dots at the last stage, the last one active", async () => {
    const wrapper = await mountCarousel(vi.fn())
    const last = STAGES.length - 1
    await scrollToCardIndex(wrapper, last)
    expect(dotLabels(wrapper)).toEqual([
      `Go to stage ${last - 1}`,
      `Go to stage ${last}`,
      `Go to stage ${last + 1}`,
    ])
    const classes = dotWidths(wrapper)
    expect(classes[2]).not.toBe(classes[1])
    expect(classes[0]).toBe(classes[1])
  })

  it("scrolls to the stage of a tapped dot", async () => {
    const scrollTo = mockScrollTo()
    const wrapper = await mountCarousel(vi.fn())
    await scrollToCardIndex(wrapper, 9)
    scrollTo.mockClear()
    await wrapper.get('[aria-label="Go to stage 11"]').trigger("click")
    expect(scrollTo).toHaveBeenCalledTimes(1)
    expect(scrollTo.mock.calls[0][0].left).toBe(10 * CARD_WIDTH)
  })
})

describe("StageCarousel selection", () => {
  const hardButton = (wrapper: VueWrapper) =>
    wrapper.findAll("button").find((button) => button.text().includes("Hard"))

  it("selects the unlocked stage the track scrolls to, on the server", async () => {
    seedPlayerState({ unlockedStages: [STAGES[0].id, STAGES[1].id], selectedStageId: STAGES[1].id })
    sendActionMock.mockResolvedValue(
      answer({ unlockedStages: [STAGES[0].id, STAGES[1].id], selectedStageId: STAGES[0].id })
    )
    const wrapper = await mountCarousel(vi.fn())

    await scrollToCardIndex(wrapper, 0)
    await letScrollSettle()

    expect(sendActionMock.mock.calls.map(([, action]) => action)).toContainEqual({
      type: "selectStage",
      stageId: STAGES[0].id,
    })
  })

  it("selects the difficulty on the server", async () => {
    sendActionMock.mockResolvedValue(answer({ selectedDifficulty: "hard" }))
    const wrapper = await mountCarousel(vi.fn())

    await hardButton(wrapper)?.trigger("click")
    await flushPromises()

    expect(sendActionMock.mock.calls[0][1]).toEqual({
      type: "selectDifficulty",
      difficulty: "hard",
    })
    expect(useGameState().state.selectedDifficulty).toBe("hard")
  })

  it("shows the pending state while the request is in flight", async () => {
    let answerRequest: (value: ApiResult<PlayerActionResponse>) => void = () => undefined
    sendActionMock.mockReturnValue(
      new Promise<ApiResult<PlayerActionResponse>>((resolve) => {
        answerRequest = resolve
      })
    )
    const wrapper = await mountCarousel(vi.fn())

    await hardButton(wrapper)?.trigger("click")
    expect(wrapper.get('[data-component="stage-carousel"]').attributes("data-pending")).toBe("true")

    answerRequest(answer({ selectedDifficulty: "hard" }))
    await flushPromises()
    expect(wrapper.get('[data-component="stage-carousel"]').attributes("data-pending")).toBe(
      "false"
    )
  })

  it("rolls the difficulty back and shows the refusal text when the server refuses", async () => {
    sendActionMock.mockResolvedValue({
      ok: false,
      error: { kind: "api", status: 400, body: { code: "INVALID_ACTION", message: "raw" } },
    })
    const wrapper = await mountCarousel(vi.fn())

    await hardButton(wrapper)?.trigger("click")
    await flushPromises()

    expect(useGameState().state.selectedDifficulty).toBe("normal")
    expect(wrapper.get('[data-testid="action-notice-stage"]').text()).toBe(
      playerMessageFor("INVALID_ACTION")
    )
  })
})

// ─── View-only and local refusals (T083 (c), research R17) ───────────────────

const RUN_ON_OTHER_DEVICE = { runId: "run-1", sameDevice: false, lockedItemIds: [] }
const TWO_STAGES = [STAGES[0].id, STAGES[1].id]
const THREE_STAGES = [STAGES[0].id, STAGES[1].id, STAGES[2].id]
const REFUSED: ApiResult<PlayerActionResponse> = {
  ok: false,
  error: { kind: "api", status: 400, body: { code: "INVALID_ACTION", message: "raw" } },
}

const deferredAnswer = () => {
  let resolve: (value: ApiResult<PlayerActionResponse>) => void = () => undefined
  const promise = new Promise<ApiResult<PlayerActionResponse>>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

/** The left offset of the carousel's last scroll back to a card (the layout is fixed by the tests). */
const lastScrollLeft = (scrollTo: ReturnType<typeof vi.fn>): number | undefined =>
  (scrollTo.mock.calls.at(-1)?.[0] as ScrollToOptions | undefined)?.left

describe("StageCarousel while a run is on another device (view-only)", () => {
  // User decision 2026-10-18 ("Browsing is silent"): the carousel does not call selectStage while
  // view-only, so no notice shows in the stage scope; the banner is the only notice.
  it("shows the card it is scrolled to, sends no selection and shows no notice", async () => {
    seedPlayerState({ unlockedStages: TWO_STAGES, activeRunRef: RUN_ON_OTHER_DEVICE })
    const onViewedStageChange = vi.fn()
    const wrapper = await mountCarousel(onViewedStageChange)

    await scrollToCardIndex(wrapper, 1)
    await letScrollSettle()

    expect(onViewedStageChange).toHaveBeenLastCalledWith(STAGES[1].id)
    expect(sendActionMock).not.toHaveBeenCalled()
    expect(useGameState().state.selectedStage).toBe(STAGES[0].id)
    // selectStage would have set the run-elsewhere notice in the stage scope; it was never called.
    expect(usePlayerActions().noticeFor("stage")).toBeNull()
    expect(wrapper.find('[data-testid="action-notice-stage"]').exists()).toBe(false)
  })

  it("returns to the server's stage when the run on the other device is gone", async () => {
    seedPlayerState({ unlockedStages: TWO_STAGES, activeRunRef: RUN_ON_OTHER_DEVICE })
    const onViewedStageChange = vi.fn()
    const wrapper = await mountCarousel(onViewedStageChange)
    await scrollToCardIndex(wrapper, 1)
    await letScrollSettle()
    const scrollTo = mockScrollTo()

    seedPlayerState({ unlockedStages: TWO_STAGES, activeRunRef: null })
    await flushPromises()

    expect(onViewedStageChange).toHaveBeenLastCalledWith(STAGES[0].id)
    expect(lastScrollLeft(scrollTo)).toBe(0)
    expect(sendActionMock).not.toHaveBeenCalled()
  })
})

describe("StageCarousel selection changes while view-only (user decision A)", () => {
  it("does not move when the server's stage changes", async () => {
    seedPlayerState({ unlockedStages: TWO_STAGES, activeRunRef: RUN_ON_OTHER_DEVICE })
    const onViewedStageChange = vi.fn()
    const wrapper = await mountCarousel(onViewedStageChange)
    await scrollToCardIndex(wrapper, 1)
    await letScrollSettle()
    const scrollTo = mockScrollTo()

    seedPlayerState({
      unlockedStages: THREE_STAGES,
      selectedStageId: STAGES[2].id,
      activeRunRef: RUN_ON_OTHER_DEVICE,
    })
    await flushPromises()

    expect(onViewedStageChange).toHaveBeenLastCalledWith(STAGES[1].id)
    expect(scrollTo).not.toHaveBeenCalled()
  })
})

describe("StageCarousel snap-back after a refused selection", () => {
  it("goes back to the server's stage when the connection is down", async () => {
    seedPlayerState({ unlockedStages: TWO_STAGES })
    const onViewedStageChange = vi.fn()
    const wrapper = await mountCarousel(onViewedStageChange)
    const scrollTo = mockScrollTo()
    useConnection().reportResult({ ok: false, error: { kind: "unreachable" } })

    await scrollToCardIndex(wrapper, 1)
    await letScrollSettle()

    expect(sendActionMock).not.toHaveBeenCalled()
    expect(onViewedStageChange).toHaveBeenLastCalledWith(STAGES[0].id)
    expect(lastScrollLeft(scrollTo)).toBe(0)
  })

  it("does not snap back when it settles on a locked stage", async () => {
    seedPlayerState({ unlockedStages: [STAGES[0].id] })
    const onViewedStageChange = vi.fn()
    const wrapper = await mountCarousel(onViewedStageChange)
    const scrollTo = mockScrollTo()

    await scrollToCardIndex(wrapper, 1)
    await letScrollSettle()

    expect(sendActionMock).not.toHaveBeenCalled()
    expect(onViewedStageChange).toHaveBeenLastCalledWith(STAGES[1].id)
    expect(scrollTo).not.toHaveBeenCalled()
  })

  // There is no "state has not loaded yet" test, unlike the hero carousel: before the state loads
  // only the first stage is unlocked and selected, so a settle is either on the selected stage
  // (nothing sent) or on a locked one (a look, covered above). The not-ready refusal cannot be
  // reached from this carousel (T083).

  // There is no test for an earlier settle being "superseded": the carousel has no such guard.
  // Every settle of a selection chain gets the same final outcome in the same tick, and an earlier
  // chain has resolved before a later settle can start, so a guard on the order of settles could
  // never change what the carousel does (Principle VI; checked by removing it, T083).
  it("a queued settle replaces a refused one: the carousel ends on the last stage", async () => {
    seedPlayerState({ unlockedStages: THREE_STAGES })
    const first = deferredAnswer()
    sendActionMock
      .mockReturnValueOnce(first.promise)
      .mockResolvedValue(answer({ unlockedStages: THREE_STAGES, selectedStageId: STAGES[2].id }))
    const onViewedStageChange = vi.fn()
    const wrapper = await mountCarousel(onViewedStageChange)

    await scrollToCardIndex(wrapper, 1)
    await letScrollSettle()
    await scrollToCardIndex(wrapper, 2)
    await letScrollSettle()
    // The first request is refused, the queued second one then goes out and succeeds.
    first.resolve(REFUSED)
    await usePlayerActions().settleSelections()
    await flushPromises()

    expect(sendActionMock).toHaveBeenCalledTimes(2)
    expect(useGameState().state.selectedStage).toBe(STAGES[2].id)
    expect(onViewedStageChange).toHaveBeenLastCalledWith(STAGES[2].id)
  })

  it("(lock) goes back to the stage the state shows when the account changed while the request was out", async () => {
    seedPlayerState({ unlockedStages: THREE_STAGES })
    const first = deferredAnswer()
    sendActionMock.mockReturnValueOnce(first.promise)
    const onViewedStageChange = vi.fn()
    const wrapper = await mountCarousel(onViewedStageChange)
    await scrollToCardIndex(wrapper, 2)
    await letScrollSettle()

    // The account changes while the request is in flight (a stale answer). The stage watch fires
    // on `isReady` and moves the carousel to the blank state's stage; the snap-back after the
    // stale outcome must leave it there.
    clearState()
    first.resolve(answer({ unlockedStages: THREE_STAGES, selectedStageId: STAGES[2].id }))
    await flushPromises()

    expect(useGameState().state.selectedStage).toBe(STAGES[0].id)
    expect(onViewedStageChange).toHaveBeenLastCalledWith(STAGES[0].id)
  })

  // (lock) The server-refusal snap-back already works through finishSelectionIntent({ restore });
  // this keeps it from regressing when local refusals are added.
  it("(lock) goes back to the server's stage when the server refuses, with the refusal text", async () => {
    seedPlayerState({ unlockedStages: TWO_STAGES })
    sendActionMock.mockResolvedValue({
      ok: false,
      error: { kind: "api", status: 400, body: { code: "INVALID_ACTION", message: "raw" } },
    })
    const onViewedStageChange = vi.fn()
    const wrapper = await mountCarousel(onViewedStageChange)

    await scrollToCardIndex(wrapper, 1)
    await letScrollSettle()

    expect(useGameState().state.selectedStage).toBe(STAGES[0].id)
    expect(onViewedStageChange).toHaveBeenLastCalledWith(STAGES[0].id)
    expect(wrapper.get('[data-testid="action-notice-stage"]').text()).toBe(
      playerMessageFor("INVALID_ACTION")
    )
  })
})

// Feature 013 T011 (FR-018, research R8): the jump bar scrolls the carousel across many cards.
describe("StageCarousel jump bar", () => {
  const unlockedUpTo = (lastStageNumber: number): StageId[] =>
    STAGES.slice(0, lastStageNumber).map((stage) => stage.id)

  /** A layout for the whole track and a browser model: an instant scroll lands on the target at once. */
  const layOutTrack = (wrapper: VueWrapper): ReturnType<typeof vi.fn> => {
    const track = wrapper.get('[data-component="scroll-track"]').element as HTMLElement
    Object.defineProperty(track, "clientWidth", { value: TRACK_WIDTH, configurable: true })
    Array.from(track.children).forEach((child, index) => {
      Object.defineProperty(child, "offsetLeft", { value: index * CARD_WIDTH, configurable: true })
      Object.defineProperty(child, "offsetWidth", { value: CARD_WIDTH, configurable: true })
    })
    return mockScrollTo(
      vi.fn((options: ScrollToOptions) => {
        if (options.behavior === "instant") track.scrollLeft = options.left ?? 0
        track.dispatchEvent(new Event("scroll"))
      })
    )
  }

  it("renders 50 stage cards and the jump bar above the track", async () => {
    const wrapper = await mountCarousel(vi.fn())

    expect(wrapper.findAll('[data-component="snap-item"]')).toHaveLength(50)
    expect(wrapper.find('[data-testid="stage-jump-frontier"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="stage-card-stage_50"]').exists()).toBe(true)
  })

  it("scrolls instantly to card index 20 for a jump to stage_21 and selects it on settle", async () => {
    seedPlayerState({ unlockedStages: unlockedUpTo(21), selectedStageId: STAGES[0].id })
    sendActionMock.mockResolvedValue(
      answer({ unlockedStages: unlockedUpTo(21), selectedStageId: STAGES[20].id })
    )
    const wrapper = await mountCarousel(vi.fn())
    const scrollTo = layOutTrack(wrapper)
    scrollTo.mockClear()

    await wrapper.get('[data-testid="stage-jump-21"]').trigger("click")
    expect(scrollTo).toHaveBeenCalledWith({ left: 20 * CARD_WIDTH, behavior: "instant" })
    expect(sendActionMock).not.toHaveBeenCalled()
    vi.advanceTimersToNextFrame()
    await letScrollSettle()

    expect(sendActionMock).toHaveBeenCalledTimes(1)
    expect(sendActionMock.mock.calls[0][1]).toEqual({
      type: "selectStage",
      stageId: STAGES[20].id,
    })
  })

  it("shows a locked stage on a jump to it and sends no selection", async () => {
    const onViewedStageChange = vi.fn()
    const wrapper = await mountCarousel(onViewedStageChange)
    layOutTrack(wrapper)

    await wrapper.get('[data-testid="stage-jump-41"]').trigger("click")
    vi.advanceTimersToNextFrame()
    await letScrollSettle()

    expect(onViewedStageChange).toHaveBeenLastCalledWith(STAGES[40].id)
    expect(sendActionMock).not.toHaveBeenCalled()
    expect(useGameState().state.selectedStage).toBe(STAGES[0].id)
    expect(wrapper.get('[data-testid="stage-jump-41"]').attributes("data-active")).toBe("true")
  })

  it("sends exactly one request, for stage_41, on a jump from stage_1 with stages 1-45 unlocked", async () => {
    seedPlayerState({ unlockedStages: unlockedUpTo(45), selectedStageId: STAGES[0].id })
    sendActionMock.mockResolvedValue(
      answer({ unlockedStages: unlockedUpTo(45), selectedStageId: STAGES[40].id })
    )
    const wrapper = await mountCarousel(vi.fn())
    layOutTrack(wrapper)

    await wrapper.get('[data-testid="stage-jump-41"]').trigger("click")
    vi.advanceTimersToNextFrame()
    await letScrollSettle()

    expect(sendActionMock).toHaveBeenCalledTimes(1)
    expect(sendActionMock.mock.calls[0][1]).toEqual({
      type: "selectStage",
      stageId: STAGES[40].id,
    })
  })

  it("jumps to the highest unlocked stage from the Frontier chip", async () => {
    seedPlayerState({ unlockedStages: unlockedUpTo(21), selectedStageId: STAGES[0].id })
    sendActionMock.mockResolvedValue(
      answer({ unlockedStages: unlockedUpTo(21), selectedStageId: STAGES[20].id })
    )
    const wrapper = await mountCarousel(vi.fn())
    const scrollTo = layOutTrack(wrapper)
    scrollTo.mockClear()

    await wrapper.get('[data-testid="stage-jump-frontier"]').trigger("click")

    expect(scrollTo).toHaveBeenCalledWith({ left: 20 * CARD_WIDTH, behavior: "instant" })
  })
})

// Feature 035 T006 (contract C3, FR-004): each card shows its own stage's best time at the selected
// difficulty, instead of the single account-wide best time on every unlocked card.
describe("StageCarousel best time per stage", () => {
  const BEST_TIMES = { stage_1: { normal: 130_000 }, stage_2: { hard: 240_000 } }
  const UNLOCKED = [STAGES[0].id, STAGES[1].id]

  const cardText = (wrapper: VueWrapper, stageIndex: number): string =>
    wrapper.get(`[data-testid="stage-card-${STAGES[stageIndex].id}"]`).text()

  it("shows each card's own Normal best time while Normal is selected", async () => {
    seedPlayerState({
      unlockedStages: UNLOCKED,
      selectedDifficulty: "normal",
      bestStageTimes: BEST_TIMES,
    })

    const wrapper = await mountCarousel(vi.fn())

    expect(cardText(wrapper, 0)).toContain("Best: 02:10")
    expect(cardText(wrapper, 1)).not.toContain("Best:")
    for (let stageIndex = 2; stageIndex < STAGES.length; stageIndex++) {
      expect(cardText(wrapper, stageIndex)).not.toContain("Best:")
    }
  })

  it("shows each card's own Hard best time while Hard is selected", async () => {
    seedPlayerState({
      unlockedStages: UNLOCKED,
      selectedDifficulty: "hard",
      bestStageTimes: BEST_TIMES,
    })

    const wrapper = await mountCarousel(vi.fn())

    expect(cardText(wrapper, 0)).not.toContain("Best:")
    expect(cardText(wrapper, 1)).toContain("Best: 04:00")
    for (let stageIndex = 2; stageIndex < STAGES.length; stageIndex++) {
      expect(cardText(wrapper, stageIndex)).not.toContain("Best:")
    }
  })

  it("updates the cards when the difficulty changes", async () => {
    seedPlayerState({
      unlockedStages: UNLOCKED,
      selectedDifficulty: "normal",
      bestStageTimes: BEST_TIMES,
    })
    const wrapper = await mountCarousel(vi.fn())

    seedPlayerState({
      unlockedStages: UNLOCKED,
      selectedDifficulty: "hard",
      bestStageTimes: BEST_TIMES,
    })
    await flushPromises()

    expect(cardText(wrapper, 0)).not.toContain("Best:")
    expect(cardText(wrapper, 1)).toContain("Best: 04:00")
  })

  it("shows no best time on a locked card, even with a stored time", async () => {
    seedPlayerState({
      unlockedStages: UNLOCKED,
      selectedDifficulty: "normal",
      bestStageTimes: { ...BEST_TIMES, [STAGES[2].id]: { normal: 90_000 } },
    })

    const wrapper = await mountCarousel(vi.fn())

    expect(cardText(wrapper, 2)).not.toContain("Best:")
  })
})
