import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"
import { defineComponent, h, nextTick, onMounted, type PropType } from "vue"
import { flushPromises, mount } from "@vue/test-utils"
import type { DOMWrapper, VueWrapper } from "@vue/test-utils"
import type { StartRunOutcome } from "@/composables/useRunSync"
import { clearState, setActiveRun, useGameState } from "@/composables/useGameState"
import {
  buildPlayerStateDto,
  resetPlayerState,
  seedPlayerState,
} from "../../helpers/playerStateFixture"
import { authMock, resetAuthMock } from "../../helpers/authStateMock"
import { toStageId } from "@/types/ids"
import type { MidRunSnapshot } from "@/types/save"
import { playerMessageFor } from "@/data/playerMessages"
import { STAGES } from "@/data/stages.config"
import { spacing } from "@/styles/tokens"
import { spyOnBridge } from "../../helpers/bridgeHelpers"
import type { StageId } from "@/types/ids"

type ViewedHandler = (stageId: StageId) => void

// Feature 042: the carousel lives in the stage picker. The stub plays it: it reports the stage it
// starts at, like the real one, and the tests report other stages through `captured`.
const captured: { onViewedStageChange: ViewedHandler | undefined } = {
  onViewedStageChange: undefined,
}

// T040: the start flow is useRunSync's (server run, seed, loadout order); the view only asks for it.
const runSyncMock = vi.hoisted(() => ({
  startRun: vi.fn(),
  resumeRun: vi.fn(),
  surrenderRun: vi.fn(),
  abandonActiveRunAndStart: vi.fn(),
  dismissRunActive: vi.fn(),
  notice: { value: null as string | null },
  runActive: {
    value: null as null | { runId: string; busy: boolean; error: string | null },
  },
  clearNotice: vi.fn(),
}))
const lobbyRefreshMock = vi.hoisted(() => ({ refreshLobby: vi.fn() }))
vi.mock("@/composables/useLobbyRefresh", () => lobbyRefreshMock)
vi.mock("@/composables/useRunSync", () => ({
  startRun: runSyncMock.startRun,
  resumeRun: runSyncMock.resumeRun,
  surrenderRun: runSyncMock.surrenderRun,
  useRunSync: () => ({
    notice: runSyncMock.notice,
    clearNotice: runSyncMock.clearNotice,
    runActive: runSyncMock.runActive,
    abandonActiveRunAndStart: runSyncMock.abandonActiveRunAndStart,
    dismissRunActive: runSyncMock.dismissRunActive,
  }),
}))

vi.mock("@/composables/useAuth", async () =>
  (await import("../../helpers/authStateMock")).authModuleMock()
)

vi.mock("@/components/meta/StageCarousel", () => ({
  StageCarousel: defineComponent({
    name: "StageCarouselStub",
    props: {
      initialStageId: { type: String, required: true },
      onViewedStageChange: {
        type: Function as PropType<ViewedHandler>,
        default: undefined,
      },
    },
    setup(props) {
      captured.onViewedStageChange = props.onViewedStageChange
      onMounted(() => props.onViewedStageChange?.(props.initialStageId as StageId))
      return () =>
        h("div", { "data-testid": "carousel-stub", "data-initial": props.initialStageId })
    },
  }),
}))

// A selection goes to the server through usePlayerActions; a local refusal probes /health.
const sendActionMock = vi.hoisted(() => vi.fn())
vi.mock("@/api/player", () => ({ sendAction: sendActionMock, getPlayerState: vi.fn() }))
vi.mock("@/api/client", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  apiRequest: vi.fn(async () => ({ ok: false, error: { kind: "unreachable" } })),
}))

vi.mock("@/components/meta/HeroSelectCarousel", () => ({
  HeroSelectCarousel: defineComponent({
    name: "HeroSelectCarouselStub",
    setup: () => () => null,
  }),
}))

import { HomeView } from "@/components/meta/HomeView"
import { busySpinnerStyle } from "@/components/shared/busySpinner"
import { buildRunRandomFields } from "../../helpers/runRandomFixture"

const SECOND_STAGE_ID = STAGES[1].id
const UNLOCKED_TWO = [STAGES[0].id, STAGES[1].id]
const FIRST_STAGE_ID = STAGES[0].id

let mountedWrapper: VueWrapper | null = null

beforeEach(() => {
  resetPlayerState()
  resetAuthMock()
  captured.onViewedStageChange = undefined
  sendActionMock.mockReset()
  runSyncMock.startRun.mockReset()
  runSyncMock.startRun.mockResolvedValue({ ok: true, runId: "run-1", seed: "seed" })
  runSyncMock.notice.value = null
  runSyncMock.runActive.value = null
  runSyncMock.abandonActiveRunAndStart.mockReset()
  runSyncMock.dismissRunActive.mockReset()
  lobbyRefreshMock.refreshLobby.mockReset()
})

afterEach(() => {
  mountedWrapper?.unmount()
  mountedWrapper = null
})

const viewStage = async (stageId: StageId): Promise<void> => {
  captured.onViewedStageChange?.(stageId)
  await nextTick()
}

// Feature 042 (research R5): START follows the selected stage, not a stage browsed in a carousel.
describe("HomeView START button", () => {
  it("is disabled and starts nothing while the selected stage is locked", async () => {
    seedPlayerState({ selectedStageId: SECOND_STAGE_ID })
    mountedWrapper = mount(HomeView)

    const button = mountedWrapper.get('[data-testid="start-battle"]')
    await button.trigger("click")

    expect(button.attributes("disabled")).toBeDefined()
    expect(runSyncMock.startRun).not.toHaveBeenCalled()
  })

  it("is disabled before the player state is ready", () => {
    clearState()
    mountedWrapper = mount(HomeView)

    expect(mountedWrapper.get('[data-testid="start-battle"]').attributes("disabled")).toBeDefined()
  })

  it("is enabled on an unlocked stage and starts the selected stage through startRun", async () => {
    const startRunSpy = spyOnBridge("cmd:start-run")
    mountedWrapper = mount(HomeView)

    const button = mountedWrapper.get('[data-testid="start-battle"]')
    await button.trigger("click")

    expect(button.attributes("disabled")).toBeUndefined()
    expect(runSyncMock.startRun).toHaveBeenCalledTimes(1)
    expect(runSyncMock.startRun.mock.calls[0][0]).toMatchObject({ stageId: FIRST_STAGE_ID })
    // The seed and the run session are useRunSync's: the view never emits the command itself.
    expect(startRunSpy).not.toHaveBeenCalled()
  })

  it("is re-enabled reactively when the selected stage gets unlocked", async () => {
    seedPlayerState({ selectedStageId: SECOND_STAGE_ID })
    mountedWrapper = mount(HomeView)
    const button = mountedWrapper.get('[data-testid="start-battle"]')
    expect(button.attributes("disabled")).toBeDefined()

    seedPlayerState({ selectedStageId: SECOND_STAGE_ID, unlockedStages: UNLOCKED_TWO })
    await nextTick()

    expect(button.attributes("disabled")).toBeUndefined()
    await button.trigger("click")

    expect(runSyncMock.startRun).toHaveBeenCalledTimes(1)
    expect(runSyncMock.startRun.mock.calls[0][0]).toMatchObject({ stageId: SECOND_STAGE_ID })
  })

  it("passes the selected difficulty when Hard is open on the stage", async () => {
    // Feature 042, research R6: Hard counts only on a stage won on Normal.
    seedPlayerState({ selectedDifficulty: "hard", normalWonStages: [FIRST_STAGE_ID] })
    mountedWrapper = mount(HomeView)

    await mountedWrapper.get('[data-testid="start-battle"]').trigger("click")

    expect(runSyncMock.startRun.mock.calls[0][0]).toMatchObject({ difficulty: "hard" })
  })

  it("starts on Normal when Hard is stored on a stage not won on Normal (feature 042)", async () => {
    seedPlayerState({ selectedDifficulty: "hard", normalWonStages: [] })
    mountedWrapper = mount(HomeView)

    await mountedWrapper.get('[data-testid="start-battle"]').trigger("click")

    expect(runSyncMock.startRun.mock.calls[0][0]).toMatchObject({ difficulty: "normal" })
  })

  describe("while the start request is pending (feature 029)", () => {
    // Both labels are in the DOM (the button keeps its size); the visible one is not aria-hidden.
    const visibleLabel = (button: Pick<DOMWrapper<Element>, "findAll">): string =>
      button
        .findAll('[data-testid="start-battle-label"]')
        .filter((label) => label.attributes("aria-hidden") !== "true")
        .map((label) => label.text())
        .join("")

    const holdStart = (): { settle: (outcome: StartRunOutcome) => void } => {
      let settle: (outcome: StartRunOutcome) => void = () => undefined
      runSyncMock.startRun.mockReturnValue(
        new Promise<StartRunOutcome>((resolve) => {
          settle = resolve
        })
      )
      return { settle: (outcome) => settle(outcome) }
    }

    it("shows a busy, disabled button with a spinner and ignores a second tap", async () => {
      holdStart()
      mountedWrapper = mount(HomeView)
      const button = mountedWrapper.get('[data-testid="start-battle"]')

      await button.trigger("click")
      await nextTick()
      await button.trigger("click")

      expect(runSyncMock.startRun).toHaveBeenCalledTimes(1)
      expect(button.attributes("disabled")).toBeDefined()
      expect(button.attributes("aria-busy")).toBe("true")
      expect(visibleLabel(button)).toContain("STARTING…")
      expect(visibleLabel(button)).not.toContain("START BATTLE")
      expect(mountedWrapper.find('[data-testid="start-battle-spinner"]').exists()).toBe(true)
    })

    it("uses the shared busy spinner style (feature 032)", async () => {
      holdStart()
      mountedWrapper = mount(HomeView)
      await mountedWrapper.get('[data-testid="start-battle"]').trigger("click")

      const spinner = mountedWrapper.get('[data-testid="start-battle-spinner"]')
      expect(spinner.classes()).toContain(busySpinnerStyle)
    })

    it("is idle before any tap", async () => {
      mountedWrapper = mount(HomeView)
      const button = mountedWrapper.get('[data-testid="start-battle"]')

      expect(button.attributes("aria-busy")).toBeUndefined()
      expect(visibleLabel(button)).toContain("START BATTLE")
      expect(mountedWrapper.find('[data-testid="start-battle-spinner"]').exists()).toBe(false)
    })

    it("returns to START BATTLE, enabled, when the start succeeds", async () => {
      const pending = holdStart()
      mountedWrapper = mount(HomeView)
      const button = mountedWrapper.get('[data-testid="start-battle"]')
      await button.trigger("click")

      pending.settle({ ok: true, runId: "run-1", seed: "seed" })
      await flushPromises()

      expect(button.attributes("disabled")).toBeUndefined()
      expect(button.attributes("aria-busy")).toBeUndefined()
      expect(visibleLabel(button)).toContain("START BATTLE")
      expect(mountedWrapper.find('[data-testid="start-battle-spinner"]').exists()).toBe(false)
    })

    it("returns to START BATTLE and shows the error when the start fails", async () => {
      const pending = holdStart()
      mountedWrapper = mount(HomeView)
      const button = mountedWrapper.get('[data-testid="start-battle"]')
      await button.trigger("click")

      pending.settle({ ok: false, kind: "connection", message: "No connection." })
      await flushPromises()

      expect(button.attributes("disabled")).toBeUndefined()
      expect(visibleLabel(button)).toContain("START BATTLE")
      expect(mountedWrapper.get('[data-testid="start-error"]').text()).toBe("No connection.")
    })

    it("returns to START BATTLE without an error when a run is already active", async () => {
      const pending = holdStart()
      mountedWrapper = mount(HomeView)
      const button = mountedWrapper.get('[data-testid="start-battle"]')
      await button.trigger("click")

      pending.settle({ ok: false, kind: "run-active", message: "A run is active.", runId: "run-9" })
      await flushPromises()

      expect(button.attributes("disabled")).toBeUndefined()
      expect(visibleLabel(button)).toContain("START BATTLE")
      expect(mountedWrapper.find('[data-testid="start-error"]').exists()).toBe(false)
    })
  })

  it("shows why the run did not start", async () => {
    runSyncMock.startRun.mockResolvedValue({
      ok: false,
      kind: "connection",
      message: "No connection.",
    })
    mountedWrapper = mount(HomeView)

    await mountedWrapper.get('[data-testid="start-battle"]').trigger("click")
    await flushPromises()

    expect(mountedWrapper.get('[data-testid="start-error"]').text()).toBe("No connection.")
  })

  it("shows the connection-required message when the start is refused while not online", async () => {
    runSyncMock.startRun.mockResolvedValue({
      ok: false,
      kind: "connection",
      message: playerMessageFor("connection-required"),
    })
    mountedWrapper = mount(HomeView)

    await mountedWrapper.get('[data-testid="start-battle"]').trigger("click")
    await flushPromises()

    expect(mountedWrapper.get('[data-testid="start-error"]').text()).toBe(
      "Connection required. Reconnect and try again."
    )
  })

  it("ignores a second tap while the start is on its way", async () => {
    runSyncMock.startRun.mockReturnValue(new Promise(() => undefined))
    mountedWrapper = mount(HomeView)
    const button = mountedWrapper.get('[data-testid="start-battle"]')

    await button.trigger("click")
    await button.trigger("click")

    expect(runSyncMock.startRun).toHaveBeenCalledTimes(1)
  })

  it("shows the run notice (a late save, an expired report) and dismisses it on tap", async () => {
    runSyncMock.notice.value = "Your last run's results were saved."
    mountedWrapper = mount(HomeView)

    const notice = mountedWrapper.get('[data-testid="run-notice"]')
    expect(notice.text()).toBe("Your last run's results were saved.")

    await notice.trigger("click")

    expect(runSyncMock.clearNotice).toHaveBeenCalledTimes(1)
  })
})

const savedRun: MidRunSnapshot = {
  stageId: toStageId("stage_1"),
  difficulty: "normal",
  elapsedTime: 1000,
  heroPosition: { x: 0, y: 0 },
  currentHp: 50,
  currentXp: 0,
  currentLevel: 1,
  collectedGold: 0,
  activeUpgrades: [],
  stageTimeMs: 432_000,
  phase: { kind: "playing" },
  bossIndex: 1,
  bossesKilled: 1,
  kills: 120,
  firedEventCount: 0,
  spawnedRegular: 300,
  forcedEntryCount: 0,
  enemies: [],
  loot: [],
  pendingLevelUpChoices: null,
  ...buildRunRandomFields(),
}

describe("HomeView resume offer and account button", () => {
  // Feature 007 T045 (FR-019): there is no welcome screen, so nothing but auth being ready gates it.
  it("shows the resume modal as soon as auth is ready, with no welcome gating", async () => {
    setActiveRun(savedRun)
    authMock.ready.value = true
    mountedWrapper = mount(HomeView)

    expect(mountedWrapper.find('[data-testid="resume-run-modal"]').exists()).toBe(true)
  })

  it("holds the resume modal back until auth is ready", async () => {
    setActiveRun(savedRun)
    authMock.ready.value = false
    mountedWrapper = mount(HomeView)
    expect(mountedWrapper.find('[data-testid="resume-run-modal"]').exists()).toBe(false)

    authMock.ready.value = true
    await nextTick()

    expect(mountedWrapper.find('[data-testid="resume-run-modal"]').exists()).toBe(true)
  })

  it("renders the account button and opens the account view from it", async () => {
    mountedWrapper = mount(HomeView)

    await mountedWrapper.get('[data-testid="account-button"]').trigger("click")

    expect(authMock.openAccountView).toHaveBeenCalledTimes(1)
  })
})

describe("HomeView lobby refresh (Story 1 AC 4)", () => {
  it("refreshes the state each time the Home view appears", () => {
    mountedWrapper = mount(HomeView)
    expect(lobbyRefreshMock.refreshLobby).toHaveBeenCalledTimes(1)

    // A tab switch unmounts the view and mounts it again on the way back.
    mountedWrapper.unmount()
    mountedWrapper = mount(HomeView)
    expect(lobbyRefreshMock.refreshLobby).toHaveBeenCalledTimes(2)

    mountedWrapper.unmount()
    mountedWrapper = mount(HomeView)
    expect(lobbyRefreshMock.refreshLobby).toHaveBeenCalledTimes(3)
  })
})

describe("HomeView run-already-going dialog (Story 5)", () => {
  it("shows the dialog while useRunSync holds a run-active choice, and hides it otherwise", async () => {
    mountedWrapper = mount(HomeView)
    expect(mountedWrapper.find('[data-testid="run-active-dialog"]').exists()).toBe(false)

    runSyncMock.runActive.value = { runId: "other", busy: false, error: null }
    mountedWrapper.vm.$forceUpdate()
    await nextTick()

    expect(mountedWrapper.find('[data-testid="run-active-dialog"]').exists()).toBe(true)
  })

  it("wires Cancel to dismissRunActive and Abandon to abandonActiveRunAndStart", async () => {
    runSyncMock.runActive.value = { runId: "other", busy: false, error: null }
    runSyncMock.abandonActiveRunAndStart.mockResolvedValue({ ok: true, runId: "run-2", seed: "s" })
    mountedWrapper = mount(HomeView)

    await mountedWrapper.get('[data-testid="run-active-cancel"]').trigger("click")
    expect(runSyncMock.dismissRunActive).toHaveBeenCalledTimes(1)

    await mountedWrapper.get('[data-testid="run-active-abandon"]').trigger("click")
    expect(runSyncMock.abandonActiveRunAndStart).toHaveBeenCalledTimes(1)
  })

  it("does not show the run-active refusal (this device's own lost run) as a start error", async () => {
    runSyncMock.startRun.mockResolvedValueOnce({
      ok: false,
      kind: "run-active",
      message: "x",
      runId: "other",
    })
    mountedWrapper = mount(HomeView)

    await mountedWrapper.get('[data-testid="start-battle"]').trigger("click")

    expect(mountedWrapper.find('[data-testid="start-error"]').exists()).toBe(false)
  })

  it("shows the run-elsewhere start outcome's text as the start error, and no dialog", async () => {
    runSyncMock.startRun.mockResolvedValueOnce({
      ok: false,
      kind: "run-elsewhere",
      message: "A run is in progress on another device. Changes are paused until it ends.",
    })
    mountedWrapper = mount(HomeView)

    await mountedWrapper.get('[data-testid="start-battle"]').trigger("click")
    await flushPromises()

    expect(mountedWrapper.get('[data-testid="start-error"]').text()).toBe(
      "A run is in progress on another device. Changes are paused until it ends."
    )
    expect(mountedWrapper.find('[data-testid="run-active-dialog"]').exists()).toBe(false)
  })
})

// Feature 042 (contract U1): one lobby card for the selected stage; the carousel lives in the
// picker, which opens from the card.
describe("HomeView lobby stage card and picker", () => {
  const PICKER = '[data-testid="stage-picker"]'

  const openPicker = async (wrapper: VueWrapper): Promise<void> => {
    await wrapper
      .get('[data-testid="lobby-stage-card"] [data-testid^="stage-card-"]')
      .trigger("click")
  }

  it("renders exactly one stage card, for the selected stage, and no carousel or jump chips", () => {
    seedPlayerState({ selectedStageId: SECOND_STAGE_ID, unlockedStages: UNLOCKED_TWO })
    mountedWrapper = mount(HomeView)

    expect(mountedWrapper.findAll('[data-testid^="stage-card-"]')).toHaveLength(1)
    expect(
      mountedWrapper
        .find(`[data-testid="lobby-stage-card"] [data-testid="stage-card-${SECOND_STAGE_ID}"]`)
        .exists()
    ).toBe(true)
    expect(mountedWrapper.find('[data-component="stage-carousel"]').exists()).toBe(false)
    expect(mountedWrapper.find('[data-component="stage-dot"]').exists()).toBe(false)
    expect(mountedWrapper.find('[aria-label="Previous stage"]').exists()).toBe(false)
    expect(mountedWrapper.find('[data-testid^="stage-jump-"]').exists()).toBe(false)
    expect(mountedWrapper.find(PICKER).exists()).toBe(false)
  })

  it("opens the picker on the selected stage when the card is tapped", async () => {
    seedPlayerState({ selectedStageId: SECOND_STAGE_ID, unlockedStages: UNLOCKED_TWO })
    mountedWrapper = mount(HomeView)

    await openPicker(mountedWrapper)

    expect(mountedWrapper.find(PICKER).exists()).toBe(true)
    expect(mountedWrapper.get('[data-testid="carousel-stub"]').attributes("data-initial")).toBe(
      SECOND_STAGE_ID
    )
  })

  it("does not open the picker for a difficulty tap, and sends the difficulty", async () => {
    seedPlayerState({ normalWonStages: [FIRST_STAGE_ID] })
    sendActionMock.mockResolvedValue({
      ok: true,
      data: {
        state: buildPlayerStateDto({
          normalWonStages: [FIRST_STAGE_ID],
          selectedDifficulty: "hard",
        }),
        result: { kind: "ok" },
      },
    })
    mountedWrapper = mount(HomeView)

    await mountedWrapper.get('[data-testid="difficulty-hard"]').trigger("click")
    await flushPromises()

    expect(mountedWrapper.find(PICKER).exists()).toBe(false)
    expect(sendActionMock).toHaveBeenCalledTimes(1)
    expect(sendActionMock.mock.calls[0][1]).toEqual({
      type: "selectDifficulty",
      difficulty: "hard",
    })
  })

  it("closes the picker on Select of an unlocked stage and sends one selectStage", async () => {
    seedPlayerState({ unlockedStages: UNLOCKED_TWO })
    sendActionMock.mockResolvedValue({
      ok: true,
      data: {
        state: buildPlayerStateDto({
          unlockedStages: UNLOCKED_TWO,
          selectedStageId: SECOND_STAGE_ID,
        }),
        result: { kind: "ok" },
      },
    })
    mountedWrapper = mount(HomeView)
    await openPicker(mountedWrapper)
    await viewStage(SECOND_STAGE_ID)

    await mountedWrapper.get('[data-testid="stage-picker-select"]').trigger("click")
    await flushPromises()

    expect(mountedWrapper.find(PICKER).exists()).toBe(false)
    expect(sendActionMock).toHaveBeenCalledTimes(1)
    expect(sendActionMock.mock.calls[0][1]).toEqual({
      type: "selectStage",
      stageId: SECOND_STAGE_ID,
    })
    expect(
      mountedWrapper
        .find(`[data-testid="lobby-stage-card"] [data-testid="stage-card-${SECOND_STAGE_ID}"]`)
        .exists()
    ).toBe(true)
  })

  it("closes the picker from X and sends nothing", async () => {
    mountedWrapper = mount(HomeView)
    await openPicker(mountedWrapper)

    await mountedWrapper.get('[data-testid="stage-picker-close"]').trigger("click")

    expect(mountedWrapper.find(PICKER).exists()).toBe(false)
    expect(sendActionMock).not.toHaveBeenCalled()
  })

  it("keeps the previous stage and shows the notice when the server refuses the selection", async () => {
    seedPlayerState({ unlockedStages: UNLOCKED_TWO })
    sendActionMock.mockResolvedValue({
      ok: false,
      error: { kind: "api", status: 400, body: { code: "INVALID_ACTION", message: "raw" } },
    })
    mountedWrapper = mount(HomeView)
    await openPicker(mountedWrapper)
    await viewStage(SECOND_STAGE_ID)

    await mountedWrapper.get('[data-testid="stage-picker-select"]').trigger("click")
    await flushPromises()

    expect(mountedWrapper.find(PICKER).exists()).toBe(false)
    expect(useGameState().state.selectedStage).toBe(FIRST_STAGE_ID)
    expect(
      mountedWrapper
        .find(`[data-testid="lobby-stage-card"] [data-testid="stage-card-${FIRST_STAGE_ID}"]`)
        .exists()
    ).toBe(true)
    expect(mountedWrapper.get('[data-testid="action-notice-stage"]').text()).toBe(
      playerMessageFor("INVALID_ACTION")
    )
  })

  it("shows Normal on the lobby card when Hard is stored and the new stage is not won (FR-003)", async () => {
    seedPlayerState({
      unlockedStages: UNLOCKED_TWO,
      normalWonStages: [FIRST_STAGE_ID],
      selectedDifficulty: "hard",
    })
    sendActionMock.mockResolvedValue({
      ok: true,
      data: {
        state: buildPlayerStateDto({
          unlockedStages: UNLOCKED_TWO,
          normalWonStages: [FIRST_STAGE_ID],
          selectedStageId: SECOND_STAGE_ID,
          selectedDifficulty: "hard",
        }),
        result: { kind: "ok" },
      },
    })
    mountedWrapper = mount(HomeView)
    expect(mountedWrapper.get('[data-testid="difficulty-hard"]').attributes("aria-pressed")).toBe(
      "true"
    )
    await openPicker(mountedWrapper)
    await viewStage(SECOND_STAGE_ID)

    await mountedWrapper.get('[data-testid="stage-picker-select"]').trigger("click")
    await flushPromises()

    expect(mountedWrapper.get('[data-testid="difficulty-normal"]').attributes("aria-pressed")).toBe(
      "true"
    )
    expect(mountedWrapper.get('[data-testid="difficulty-hard"]').attributes("aria-pressed")).toBe(
      "false"
    )
  })

  it("starts the selected stage, not a stage browsed in the picker", async () => {
    seedPlayerState({ unlockedStages: UNLOCKED_TWO })
    mountedWrapper = mount(HomeView)
    await openPicker(mountedWrapper)
    await viewStage(SECOND_STAGE_ID)
    await mountedWrapper.get('[data-testid="stage-picker-close"]').trigger("click")

    await mountedWrapper.get('[data-testid="start-battle"]').trigger("click")

    expect(runSyncMock.startRun.mock.calls[0][0]).toMatchObject({ stageId: FIRST_STAGE_ID })
  })
})

// Feature 044 T010 (contracts/tutorial-ui.md U4): the tutorial finds these three things by attribute.
describe("HomeView tutorial targets", () => {
  it.each([["heroes"], ["stage"], ["start"]])(
    "carries %s exactly once, around the right thing",
    (name) => {
      mountedWrapper = mount(HomeView)
      const found = mountedWrapper.findAll(`[data-tutorial-target="${name}"]`)
      expect(found).toHaveLength(1)
      if (name === "stage") expect(found[0].attributes("data-testid")).toBe("lobby-stage-card")
      if (name === "start") {
        expect(found[0].find('[data-testid="start-battle"]').exists()).toBe(true)
      }
    }
  )
})

// Feature 044 T024 (contracts/tutorial-ui.md U4a): boxes the guide keeps clear of on the welcome lines.
describe("HomeView tutorial markers", () => {
  it("marks exactly the stage card container and the START wrapper to avoid", () => {
    mountedWrapper = mount(HomeView)

    const avoided = mountedWrapper.findAll("[data-tutorial-avoid]")
    expect(avoided).toHaveLength(2)
    expect(
      avoided.filter(
        (box) =>
          box.find('[data-testid="lobby-stage-card"]').exists() ||
          box.attributes("data-testid") === "lobby-stage-card"
      )
    ).toHaveLength(1)
    expect(avoided.filter((box) => box.find('[data-testid="start-battle"]').exists())).toHaveLength(
      1
    )
  })

  it("lets the START wrapper hug its content: centred, not full width", () => {
    mountedWrapper = mount(HomeView, { attachTo: document.body })

    const wrap = mountedWrapper
      .get('[data-testid="start-battle"]')
      .element.closest("[data-tutorial-avoid]") as HTMLElement
    const style = getComputedStyle(wrap)
    expect(style.alignSelf).toBe("center")
    expect(style.maxWidth).toBe("100%")
    expect(style.width).not.toBe("100%")
  })

  it("pads the START wrapper evenly on all sides and keeps the vertical room with margins", () => {
    mountedWrapper = mount(HomeView, { attachTo: document.body })

    const wrap = mountedWrapper
      .get('[data-testid="start-battle"]')
      .element.closest("[data-tutorial-avoid]") as HTMLElement
    const style = getComputedStyle(wrap)
    // Computed values are in px (the root font size is 16 px).
    const edge = `${parseFloat(spacing.xs) * 16}px`
    expect(style.paddingTop).toBe(edge)
    expect(style.paddingRight).toBe(edge)
    expect(style.paddingBottom).toBe(edge)
    expect(style.paddingLeft).toBe(edge)
    expect(style.marginTop).toBe(edge)
    expect(style.marginBottom).toBe(edge)
    expect(style.boxSizing).toBe("border-box")
  })
})
