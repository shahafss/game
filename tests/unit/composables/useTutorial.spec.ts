import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { defineComponent, h, nextTick } from "vue"
import type { Ref } from "vue"
import { flushPromises, mount } from "@vue/test-utils"
import type { ApiResult } from "@/api/client"
import type { RunActiveChoice } from "@/composables/useRunSync"
import { DEV_TUTORIAL_OFF_KEY } from "@/composables/usePersistence"
import { toStageId } from "@/types/ids"
import type {
  ActiveRunRefDto,
  PlayerAction,
  PlayerActionResponse,
  PlayerStateDto,
} from "@/types/api"
import type { MidRunSnapshot } from "@/types/save"
import type { TutorialEvent } from "@/types/tutorial"
import { buildPlayerStateDto } from "../../helpers/playerStateFixture"
import type { PlayerStateOverrides } from "../../helpers/playerStateFixture"
import { buildRunRandomFields } from "../../helpers/runRandomFixture"

// Feature 044 T008 (data-model.md section 4; contracts/tutorial-ui.md U1, U2; research R5, R9): the
// tutorial's state machine. The composable keeps module-level state and reads the DEV switch once
// when it loads, so every test starts from a fresh module graph: `vi.resetModules()` and dynamic
// imports. The player state is applied through the freshly imported `useGameState`, never through a
// statically imported helper (that one writes to the old module instance).

const sendActionMock = vi.hoisted(() => vi.fn())
const getPlayerStateMock = vi.hoisted(() => vi.fn())
vi.mock("@/api/player", () => ({ sendAction: sendActionMock, getPlayerState: getPlayerStateMock }))

// A local refusal probes GET /health to find out when the server is back; no real request is made.
vi.mock("@/api/client", () => ({
  apiRequest: vi.fn(async () => ({ ok: false, error: { kind: "unreachable" } })),
}))

let uuidCounter = 0
vi.mock("@/api/uuid", () => ({
  randomUuid: () => `request-${++uuidCounter}`,
  isUuid: () => true,
}))

// The run-active dialog's state is the only part of the run sync the tutorial reads. The holder
// points at the ref the mocked module hands out; `loadModules` closes the dialog for every test,
// because the mocked module may outlive a module reset.
const runSyncHolder = vi.hoisted(() => ({
  runActive: null as Ref<RunActiveChoice | null> | null,
}))
vi.mock("@/composables/useRunSync", async () => {
  const { ref: makeRef } = await import("vue")
  const runActive = makeRef<RunActiveChoice | null>(null)
  runSyncHolder.runActive = runActive
  return { useRunSync: () => ({ runActive }) }
})

// ─── Fixtures ────────────────────────────────────────────────────────────────

const RUN_REF: ActiveRunRefDto = { runId: "run-1", sameDevice: true, lockedItemIds: [] }

const makeSnapshot = (): MidRunSnapshot => ({
  stageId: toStageId("stage_1"),
  difficulty: "normal",
  elapsedTime: 12000,
  heroPosition: { x: 5, y: 7 },
  currentHp: 80,
  currentXp: 3,
  currentLevel: 2,
  collectedGold: 15,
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
})

const success = (overrides: PlayerStateOverrides): ApiResult<PlayerActionResponse> => ({
  ok: true,
  data: { state: buildPlayerStateDto(overrides), result: { kind: "ok" } },
})

/** A save the server could not take: the step on the server stays where it was. */
const refused = (): ApiResult<PlayerActionResponse> => ({
  ok: false,
  error: { kind: "api", status: 500, body: { code: "INTERNAL", message: "raw server text" } },
})

/** A request the test answers by hand, so it can look at the state while it is in flight. */
const deferred = () => {
  let resolve: (value: ApiResult<PlayerActionResponse>) => void = () => undefined
  const promise = new Promise<ApiResult<PlayerActionResponse>>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

/** The tutorial events sent so far, in order. */
const sentTutorialEvents = (): TutorialEvent[] =>
  sendActionMock.mock.calls
    .map((call) => call[1] as PlayerAction)
    .filter((action): action is Extract<PlayerAction, { type: "tutorial" }> => {
      return action.type === "tutorial"
    })
    .map((action) => action.event)

// ─── Fresh modules ───────────────────────────────────────────────────────────

const loadModules = async () => {
  vi.resetModules()
  const gameState = await import("@/composables/useGameState")
  const runSession = await import("@/composables/useRunSession")
  const playerActions = await import("@/composables/usePlayerActions")
  const auth = await import("@/composables/useAuth")
  const admin = await import("@/composables/useAdmin")
  const connection = await import("@/composables/useConnection")
  const { useTutorial, flushTutorialSave, beginLobbyVisit, endLobbyVisit } = await import(
    "@/composables/useTutorial"
  )
  const runActive = runSyncHolder.runActive
  if (runActive === null) throw new Error("the run sync mock did not load")
  runActive.value = null
  return {
    gameState,
    runSession,
    playerActions,
    auth,
    admin,
    connection,
    useTutorial,
    flushTutorialSave,
    beginLobbyVisit,
    endLobbyVisit,
    runActive,
  }
}

type Modules = Awaited<ReturnType<typeof loadModules>>

let modules: Modules

/** Applies a server state (by default a new account at `notStarted`) and lets the watchers run. */
const applyState = async (overrides: PlayerStateOverrides = {}): Promise<void> => {
  modules.gameState.applyServerState(
    buildPlayerStateDto({ tutorialStep: "notStarted", ...overrides })
  )
  await nextTick()
}

/** Shows the whole current line, then moves on the way the line waits for. */
const finishLine = (): void => {
  const tutorial = modules.useTutorial()
  tutorial.markLineDone()
  if (tutorial.line.value?.wait === "button") tutorial.ready()
  else tutorial.tap()
}

/** Moves on from the current line until the line with this id shows. */
const advanceTo = (lineId: string): void => {
  const tutorial = modules.useTutorial()
  for (let guard = 0; guard < 20 && tutorial.line.value?.id !== lineId; guard += 1) finishLine()
  expect(tutorial.line.value?.id).toBe(lineId)
}

/** Taps through every line of the tour (the hero pick through its button). */
const tapThroughTour = (): void => {
  const tutorial = modules.useTutorial()
  for (let guard = 0; guard < 20 && tutorial.phase.value === "tour"; guard += 1) finishLine()
  expect(tutorial.phase.value).not.toBe("tour")
}

/**
 * Revision 1, FR-053: taps through the closing from `closing-1`: "Welcome back", the Character tab
 * line (the Character tab is selected, as the player's tap on it would), then the Character tour.
 */
const tapThroughClosing = async (): Promise<void> => {
  const tutorial = modules.useTutorial()
  expect(tutorial.line.value?.id).toBe("closing-1")
  finishLine()
  expect(tutorial.line.value?.id).toBe("closing-tab")
  modules.runSession.useRunSession().setActiveTab("character")
  await nextTick()
  expect(tutorial.line.value?.id).toBe("character-1")
  for (let guard = 0; guard < 10 && tutorial.phase.value === "closing"; guard += 1) finishLine()
  expect(tutorial.phase.value).not.toBe("closing")
}

beforeEach(async () => {
  uuidCounter = 0
  sendActionMock.mockReset()
  // By default a save does not land, so the server's step stays where the test put it.
  sendActionMock.mockResolvedValue(refused())
  getPlayerStateMock.mockReset()
  getPlayerStateMock.mockResolvedValue({ ok: false, error: { kind: "unreachable" } })
  modules = await loadModules()
})

afterEach(() => {
  vi.useRealTimers()
})

// ─── When the guide shows (U1) ───────────────────────────────────────────────

describe("when the guide shows", () => {
  it("shows a new account the first welcome line of the tour", async () => {
    await applyState()

    const tutorial = modules.useTutorial()
    expect(tutorial.shown.value).toBe(true)
    expect(tutorial.phase.value).toBe("tour")
    expect(tutorial.line.value?.id).toBe("welcome-1")
    expect(tutorial.lineDone.value).toBe(false)
    expect(tutorial.revealAll.value).toBe(false)
  })

  it("shows nothing before the first state and for a finished tutorial", async () => {
    const tutorial = modules.useTutorial()
    expect(tutorial.shown.value).toBe(false)

    await applyState({ tutorialStep: "finished" })

    expect(tutorial.shown.value).toBe(false)
    expect(tutorial.phase.value).toBe("none")
    expect(tutorial.line.value).toBeNull()
  })

  const blockers: Array<[string, () => void]> = [
    [
      "the state is not ready",
      // The game never has a `notStarted` step while not ready (clearing the state also resets the
      // step), so the flag is written directly to check the guard on its own.
      () => {
        modules.gameState.useGameState().isReady.value = false
      },
    ],
    [
      "the server has an active run",
      () => {
        modules.gameState.applyServerState(
          buildPlayerStateDto({ tutorialStep: "notStarted", activeRunRef: RUN_REF })
        )
      },
    ],
    [
      "a local run snapshot is waiting to be resumed",
      () => modules.gameState.setActiveRun(makeSnapshot()),
    ],
    [
      "the run-active dialog is open",
      () => {
        modules.runActive.value = { runId: "run-1", busy: false, error: null }
      },
    ],
    ["the account screen is open", () => modules.auth.useAuth().openAccountView()],
    ["the admin panel is open", () => modules.admin.useAdmin().openAdminView()],
    ["the fresh-start notice is open", () => modules.useTutorial().setFreshStartOpen(true)],
    ["another tab is active", () => modules.runSession.useRunSession().setActiveTab("character")],
  ]

  it.each(blockers)("shows nothing while %s", async (_name, block) => {
    await applyState()
    const tutorial = modules.useTutorial()
    expect(tutorial.shown.value).toBe(true)

    block()

    expect(tutorial.shown.value).toBe(false)
  })

  it("shows again when the fresh-start notice reports it closed", async () => {
    await applyState()
    const tutorial = modules.useTutorial()
    tutorial.setFreshStartOpen(true)
    expect(tutorial.shown.value).toBe(false)

    tutorial.setFreshStartOpen(false)

    expect(tutorial.shown.value).toBe(true)
  })

  it("shows nothing with the DEV switch on, read when the module loads", async () => {
    window.localStorage.setItem(DEV_TUTORIAL_OFF_KEY, "1")
    modules = await loadModules()
    // Turning it off later in the session changes nothing: it is read once.
    window.localStorage.removeItem(DEV_TUTORIAL_OFF_KEY)

    await applyState()

    const tutorial = modules.useTutorial()
    expect(tutorial.active.value).toBe(false)
    expect(tutorial.shown.value).toBe(false)
  })

  it("is active during the tour, the START BATTLE step and the closing, and not at none", async () => {
    const tutorial = modules.useTutorial()

    await applyState({ tutorialStep: "notStarted" })
    expect(tutorial.phase.value).toBe("tour")
    expect(tutorial.active.value).toBe(true)

    await applyState({ tutorialStep: "tourDone" })
    expect(tutorial.phase.value).toBe("startBattle")
    expect(tutorial.active.value).toBe(true)

    await applyState({ tutorialStep: "battleStarted" })
    expect(tutorial.phase.value).toBe("closing")
    expect(tutorial.active.value).toBe(true)

    await applyState({ tutorialStep: "battleStarted", activeRunRef: RUN_REF })
    expect(tutorial.phase.value).toBe("none")
    expect(tutorial.active.value).toBe(false)

    await applyState({ tutorialStep: "finished" })
    expect(tutorial.phase.value).toBe("none")
    expect(tutorial.active.value).toBe(false)
  })

  it("selects the Battle tab when the guide appears while another tab is active", async () => {
    await applyState({ tutorialStep: "finished" })
    modules.runSession.useRunSession().setActiveTab("character")

    await applyState({ tutorialStep: "notStarted" })

    expect(modules.runSession.useRunSession().activeTab.value).toBe("battle")
    expect(modules.useTutorial().shown.value).toBe(true)
  })

  it("leaves the tab alone when the DEV switch keeps the guide away", async () => {
    window.localStorage.setItem(DEV_TUTORIAL_OFF_KEY, "1")
    modules = await loadModules()
    await applyState({ tutorialStep: "finished" })
    modules.runSession.useRunSession().setActiveTab("character")

    await applyState({ tutorialStep: "notStarted" })

    expect(modules.runSession.useRunSession().activeTab.value).toBe("character")
  })
})

// ─── Input (U2) ──────────────────────────────────────────────────────────────

describe("input", () => {
  beforeEach(async () => {
    await applyState()
  })

  it("a tap while the line is appearing only shows the whole line", () => {
    const tutorial = modules.useTutorial()

    tutorial.tap()

    expect(tutorial.revealAll.value).toBe(true)
    expect(tutorial.line.value?.id).toBe("welcome-1")
    expect(tutorial.lineIndex.value).toBe(0)
  })

  it("a tap on a done line moves to the next line with a fresh line state", () => {
    const tutorial = modules.useTutorial()
    tutorial.tap()
    tutorial.markLineDone()

    tutorial.tap()

    expect(tutorial.line.value?.id).toBe("welcome-2")
    expect(tutorial.revealAll.value).toBe(false)
    expect(tutorial.lineDone.value).toBe(false)
  })

  it("two taps on an appearing line never skip a line", () => {
    const tutorial = modules.useTutorial()

    tutorial.tap()
    tutorial.tap()
    expect(tutorial.line.value?.id).toBe("welcome-1")

    tutorial.markLineDone()
    tutorial.tap()
    expect(tutorial.line.value?.id).toBe("welcome-2")
  })

  it("on the hero pick line only the button moves on, once the line is done", () => {
    const tutorial = modules.useTutorial()
    advanceTo("heroes-pick")

    tutorial.ready()
    expect(tutorial.line.value?.id).toBe("heroes-pick")

    tutorial.markLineDone()
    tutorial.tap()
    expect(tutorial.line.value?.id).toBe("heroes-pick")

    tutorial.ready()
    expect(tutorial.line.value?.id).toBe("stage-1")
  })

  it("the button waits while the hero selection is being saved", async () => {
    const tutorial = modules.useTutorial()
    advanceTo("heroes-pick")
    tutorial.markLineDone()
    const selection = deferred()
    sendActionMock.mockReturnValueOnce(selection.promise)
    const selecting = modules.playerActions.usePlayerActions().selectHero("mage")
    expect(modules.playerActions.usePlayerActions().isPending("hero")).toBe(true)

    tutorial.ready()
    expect(tutorial.line.value?.id).toBe("heroes-pick")

    selection.resolve(success({ tutorialStep: "notStarted", selectedHeroId: "mage" }))
    await selecting
    await flushPromises()
    tutorial.ready()
    expect(tutorial.line.value?.id).toBe("stage-1")
  })

  it("a tap does nothing while the skip question is open", () => {
    const tutorial = modules.useTutorial()
    tutorial.openSkipQuestion()
    expect(tutorial.skipQuestionOpen.value).toBe(true)

    tutorial.tap()
    expect(tutorial.revealAll.value).toBe(false)

    tutorial.markLineDone()
    tutorial.tap()
    expect(tutorial.line.value?.id).toBe("welcome-1")
  })

  it("a tap does nothing while the guide is not shown", () => {
    const tutorial = modules.useTutorial()
    modules.auth.useAuth().openAccountView()

    tutorial.markLineDone()
    tutorial.tap()

    expect(tutorial.line.value?.id).toBe("welcome-1")
  })

  it("never moves on by a timer, on a done line or on an appearing one (FR-006)", () => {
    vi.useFakeTimers()
    const tutorial = modules.useTutorial()

    tutorial.markLineDone()
    vi.advanceTimersByTime(60_000)
    expect(tutorial.lineIndex.value).toBe(0)
    expect(tutorial.phase.value).toBe("tour")

    tutorial.tap()
    expect(tutorial.line.value?.id).toBe("welcome-2")
    vi.advanceTimersByTime(60_000)
    expect(tutorial.lineIndex.value).toBe(1)
    expect(tutorial.lineDone.value).toBe(false)
    expect(tutorial.revealAll.value).toBe(false)
    expect(tutorial.phase.value).toBe("tour")
  })
})

// ─── The end of the tour and the START BATTLE step ───────────────────────────

describe("the START BATTLE step", () => {
  it("the last tour line sends one tourDone and the step shows at once, before the answer", async () => {
    await applyState()
    const save = deferred()
    sendActionMock.mockReturnValueOnce(save.promise)
    const tutorial = modules.useTutorial()

    tapThroughTour()

    expect(tutorial.phase.value).toBe("startBattle")
    expect(sentTutorialEvents()).toEqual(["tourDone"])
    await nextTick()
    expect(tutorial.line.value?.id).toBe("start-1")
    expect(tutorial.lineDone.value).toBe(false)

    save.resolve(success({ tutorialStep: "tourDone" }))
    await flushPromises()

    expect(tutorial.phase.value).toBe("startBattle")
    expect(tutorial.line.value?.id).toBe("start-1")
    expect(sentTutorialEvents()).toEqual(["tourDone"])
  })

  it("a tap on the done START BATTLE line does nothing and sends nothing", async () => {
    await applyState({ tutorialStep: "tourDone" })
    const tutorial = modules.useTutorial()
    expect(tutorial.line.value?.id).toBe("start-1")

    tutorial.markLineDone()
    tutorial.tap()
    tutorial.ready()

    expect(tutorial.line.value?.id).toBe("start-1")
    expect(tutorial.phase.value).toBe("startBattle")
    expect(sentTutorialEvents()).toEqual([])
  })

  it("leads to the closing in the app's real start order when the tourDone save did not land", async () => {
    await applyState()
    const tutorial = modules.useTutorial()
    const runSession = modules.runSession.useRunSession()
    tapThroughTour()
    await flushPromises()
    // The save was refused: the server still says notStarted, the local step says tourDone.
    expect(modules.gameState.useGameState().state.tutorialStep).toBe("notStarted")
    expect(tutorial.phase.value).toBe("startBattle")

    // useRunSync.startRun applies the start answer first, then (after a write) sets `inRun`.
    await applyState({ tutorialStep: "notStarted", activeRunRef: RUN_REF })
    expect(tutorial.phase.value).toBe("none")
    runSession.startRun()
    await nextTick()
    expect(tutorial.phase.value).toBe("none")

    runSession.endRun()
    await applyState({ tutorialStep: "notStarted", activeRunRef: null })

    expect(tutorial.phase.value).toBe("closing")
    expect(tutorial.line.value?.id).toBe("closing-1")
    expect(tutorial.shown.value).toBe(true)
  })

  it("leads to the closing in the normal order, where the start answer moves the step", async () => {
    await applyState({ tutorialStep: "tourDone" })
    const tutorial = modules.useTutorial()
    const runSession = modules.runSession.useRunSession()

    await applyState({ tutorialStep: "battleStarted", activeRunRef: RUN_REF })
    expect(tutorial.phase.value).toBe("none")
    runSession.startRun()
    await nextTick()
    runSession.endRun()
    await applyState({ tutorialStep: "battleStarted", activeRunRef: null })

    expect(tutorial.phase.value).toBe("closing")
    expect(tutorial.line.value?.id).toBe("closing-1")
  })
})

// Feature 044 T011 (U1, U2; FR-024 to FR-028): what the overlay's host can rely on around the run.
describe("the START BATTLE step around the run", () => {
  it("opens on start-1 for a server step of tourDone", async () => {
    await applyState({ tutorialStep: "tourDone" })
    const tutorial = modules.useTutorial()

    expect(tutorial.shown.value).toBe(true)
    expect(tutorial.phase.value).toBe("startBattle")
    expect(tutorial.line.value?.id).toBe("start-1")
  })

  it("is not stopped by a refused or failed tourDone save", async () => {
    await applyState()
    sendActionMock.mockResolvedValue(refused())
    const tutorial = modules.useTutorial()

    tapThroughTour()
    await flushPromises()

    expect(sentTutorialEvents()).toEqual(["tourDone"])
    expect(tutorial.shown.value).toBe(true)
    expect(tutorial.line.value?.id).toBe("start-1")
  })

  it("goes away when the start answer arrives and stays away when inRun becomes true", async () => {
    await applyState({ tutorialStep: "tourDone" })
    const tutorial = modules.useTutorial()
    const runSession = modules.runSession.useRunSession()

    await applyState({ tutorialStep: "battleStarted", activeRunRef: RUN_REF })
    expect(tutorial.shown.value).toBe(false)

    runSession.startRun()
    await nextTick()
    expect(tutorial.shown.value).toBe(false)
  })

  it("shows nothing for battleStarted while a run is active, by reference or as a local snapshot", async () => {
    await applyState({ tutorialStep: "battleStarted", activeRunRef: RUN_REF })
    const tutorial = modules.useTutorial()
    expect(tutorial.shown.value).toBe(false)

    await applyState({ tutorialStep: "battleStarted", activeRunRef: null })
    expect(tutorial.shown.value).toBe(true)

    modules.gameState.setActiveRun(makeSnapshot())
    await nextTick()
    expect(tutorial.shown.value).toBe(false)
  })

  it("opens the closing for battleStarted without a run", async () => {
    await applyState({ tutorialStep: "battleStarted" })
    const tutorial = modules.useTutorial()

    expect(tutorial.phase.value).toBe("closing")
    expect(tutorial.line.value?.id).toBe("closing-1")
  })

  it("keeps the step on start-1 when the start fails and the lobby stays", async () => {
    await applyState({ tutorialStep: "tourDone" })
    const tutorial = modules.useTutorial()
    const runSession = modules.runSession.useRunSession()

    // A failed start changes nothing: no run reference, inRun stays false.
    await applyState({ tutorialStep: "tourDone", activeRunRef: null })
    await nextTick()

    expect(runSession.inRun.value).toBe(false)
    expect(tutorial.shown.value).toBe(true)
    expect(tutorial.line.value?.id).toBe("start-1")
    expect(tutorial.step.value).toBe("tourDone")
  })
})

// ─── The closing ─────────────────────────────────────────────────────────────

describe("the closing", () => {
  it("tapping through the last closing line sends finish and the guide leaves at once", async () => {
    await applyState({ tutorialStep: "battleStarted" })
    const tutorial = modules.useTutorial()
    // Revision 1, FR-053: the closing goes through the Character tab line and the Character tour.
    expect(tutorial.line.value?.id).toBe("closing-1")
    finishLine()
    expect(tutorial.line.value?.id).toBe("closing-tab")
    modules.runSession.useRunSession().setActiveTab("character")
    await nextTick()
    advanceTo("character-6")
    expect(sentTutorialEvents()).toEqual([])

    finishLine()

    expect(tutorial.phase.value).toBe("none")
    expect(tutorial.shown.value).toBe(false)
    expect(sentTutorialEvents()).toEqual(["finish"])
  })

  it("stays away after a local finish while the server still says battleStarted", async () => {
    await applyState({ tutorialStep: "battleStarted" })
    const tutorial = modules.useTutorial()
    // Revision 1, FR-053: the closing now ends after the Character tour.
    await tapThroughClosing()
    await flushPromises()

    await applyState({ tutorialStep: "battleStarted" })

    expect(tutorial.phase.value).toBe("none")
  })
})

// ─── The Character tour (Revision 1, T027: data-model 3a, 4a; U1a, U2a; FR-053 to FR-056) ───

describe("the Character tour", () => {
  beforeEach(async () => {
    await applyState({ tutorialStep: "battleStarted" })
  })

  it("shows closing-1 on Battle, then closing-tab on every tab", async () => {
    const tutorial = modules.useTutorial()
    const runSession = modules.runSession.useRunSession()
    expect(runSession.activeTab.value).toBe("battle")
    expect(tutorial.line.value?.id).toBe("closing-1")
    expect(tutorial.shown.value).toBe(true)

    finishLine()
    expect(tutorial.line.value?.id).toBe("closing-tab")
    expect(tutorial.shown.value).toBe(true)

    for (const tab of ["skills", "shop"] as const) {
      runSession.setActiveTab(tab)
      await nextTick()
      expect(tutorial.line.value?.id).toBe("closing-tab")
      expect(tutorial.shown.value).toBe(true)
    }
    // The Character tab opens the next line; the tab line itself still shows there.
    runSession.setActiveTab("character")
    expect(tutorial.line.value?.id).toBe("closing-tab")
    expect(tutorial.shown.value).toBe(true)
  })

  it("a tap on closing-tab only completes it while it appears, and sends nothing", () => {
    const tutorial = modules.useTutorial()
    advanceTo("closing-tab")

    tutorial.tap()
    expect(tutorial.revealAll.value).toBe(true)
    expect(tutorial.line.value?.id).toBe("closing-tab")

    tutorial.markLineDone()
    tutorial.tap()
    tutorial.ready()
    expect(tutorial.line.value?.id).toBe("closing-tab")
    expect(tutorial.phase.value).toBe("closing")
    expect(sentTutorialEvents()).toEqual([])
  })

  it("moves on only when the Character tab opens", async () => {
    const tutorial = modules.useTutorial()
    const runSession = modules.runSession.useRunSession()
    advanceTo("closing-tab")

    runSession.setActiveTab("skills")
    await nextTick()
    expect(tutorial.line.value?.id).toBe("closing-tab")

    runSession.setActiveTab("character")
    await nextTick()
    expect(tutorial.line.value?.id).toBe("character-1")
    expect(tutorial.lineDone.value).toBe(false)
    expect(tutorial.revealAll.value).toBe(false)
    expect(sentTutorialEvents()).toEqual([])
  })

  it("shows the Character lines only on the Character tab", async () => {
    const tutorial = modules.useTutorial()
    const runSession = modules.runSession.useRunSession()
    advanceTo("closing-tab")
    runSession.setActiveTab("character")
    await nextTick()
    expect(tutorial.line.value?.id).toBe("character-1")
    expect(tutorial.shown.value).toBe(true)

    runSession.setActiveTab("battle")
    await nextTick()
    expect(tutorial.shown.value).toBe(false)
    expect(tutorial.line.value?.id).toBe("character-1")

    runSession.setActiveTab("character")
    await nextTick()
    expect(tutorial.shown.value).toBe(true)
  })

  it("tapping through character-6 sends finish and the guide leaves at once", async () => {
    const tutorial = modules.useTutorial()
    advanceTo("closing-tab")
    modules.runSession.useRunSession().setActiveTab("character")
    await nextTick()
    advanceTo("character-6")

    finishLine()

    expect(tutorial.phase.value).toBe("none")
    expect(tutorial.shown.value).toBe(false)
    expect(sentTutorialEvents()).toEqual(["finish"])
  })

  it("Skip then Yes on character-3 sends finish", async () => {
    const tutorial = modules.useTutorial()
    advanceTo("closing-tab")
    modules.runSession.useRunSession().setActiveTab("character")
    await nextTick()
    advanceTo("character-3")

    tutorial.openSkipQuestion()
    expect(tutorial.skipQuestionOpen.value).toBe(true)
    tutorial.confirmSkip()

    expect(tutorial.phase.value).toBe("none")
    await flushPromises()
    expect(sentTutorialEvents()).toEqual(["finish"])
  })

  it("restarts the closing on Battle after a reload in the Character tour (US6 scenario 6)", async () => {
    // A reload: a fresh module graph, the Character tab active, the server still at battleStarted.
    modules = await loadModules()
    modules.runSession.useRunSession().setActiveTab("character")

    await applyState({ tutorialStep: "battleStarted" })

    expect(modules.runSession.useRunSession().activeTab.value).toBe("battle")
    expect(modules.useTutorial().line.value?.id).toBe("closing-1")
    expect(modules.useTutorial().shown.value).toBe(true)
  })
})

// ─── The local step and account changes ──────────────────────────────────────

describe("the local step", () => {
  it("is dropped once the server's step reaches it, so a later restart shows the tour", async () => {
    await applyState({ tutorialStep: "battleStarted" })
    const tutorial = modules.useTutorial()
    // Revision 1, FR-053: the closing now ends after the Character tour.
    await tapThroughClosing()
    await flushPromises()
    expect(tutorial.phase.value).toBe("none")

    await applyState({ tutorialStep: "finished" })
    // Another device replays the tutorial: the server's step goes back to the start.
    await applyState({ tutorialStep: "notStarted" })

    expect(tutorial.phase.value).toBe("tour")
    expect(tutorial.line.value?.id).toBe("welcome-1")
  })

  it("an account change forgets the local step", async () => {
    await applyState()
    const tutorial = modules.useTutorial()
    tapThroughTour()
    await flushPromises()
    expect(tutorial.phase.value).toBe("startBattle")

    // The next account's state arrives in the same tick as the clear.
    modules.gameState.clearState()
    modules.gameState.applyServerState(buildPlayerStateDto({ tutorialStep: "notStarted" }))
    await nextTick()

    expect(tutorial.phase.value).toBe("tour")
    expect(tutorial.line.value?.id).toBe("welcome-1")
  })

  it("an account change resets the line index and the line state", async () => {
    await applyState()
    const tutorial = modules.useTutorial()
    advanceTo("welcome-3")
    tutorial.tap()
    expect(tutorial.revealAll.value).toBe(true)

    modules.gameState.clearState()
    modules.gameState.applyServerState(buildPlayerStateDto({ tutorialStep: "notStarted" }))
    await nextTick()

    expect(tutorial.lineIndex.value).toBe(0)
    expect(tutorial.line.value?.id).toBe("welcome-1")
    expect(tutorial.revealAll.value).toBe(false)
    expect(tutorial.lineDone.value).toBe(false)
  })
})

// ─── Skip (T013, contracts/tutorial-ui.md U3) ────────────────────────────────

describe("skip", () => {
  it("opens the question only while the guide is shown", async () => {
    const tutorial = modules.useTutorial()
    tutorial.openSkipQuestion()
    expect(tutorial.skipQuestionOpen.value).toBe(false)

    await applyState()
    tutorial.openSkipQuestion()
    expect(tutorial.skipQuestionOpen.value).toBe(true)
  })

  it("No closes the question and keeps the line, lineDone and revealAll", async () => {
    await applyState()
    const tutorial = modules.useTutorial()
    tutorial.tap()
    expect(tutorial.revealAll.value).toBe(true)
    tutorial.markLineDone()

    tutorial.openSkipQuestion()
    tutorial.cancelSkip()

    expect(tutorial.skipQuestionOpen.value).toBe(false)
    expect(tutorial.line.value?.id).toBe("welcome-1")
    expect(tutorial.revealAll.value).toBe(true)
    expect(tutorial.lineDone.value).toBe(true)
  })

  it("Yes sends finish once and the guide is gone at once", async () => {
    await applyState()
    const tutorial = modules.useTutorial()
    tutorial.openSkipQuestion()

    tutorial.confirmSkip()

    expect(tutorial.phase.value).toBe("none")
    expect(tutorial.shown.value).toBe(false)
    expect(tutorial.skipQuestionOpen.value).toBe(false)
    await flushPromises()
    expect(sentTutorialEvents()).toEqual(["finish"])
  })

  it.each(["heroes-pick", "start-1"])("opens on %s without changing the line", async (lineId) => {
    await applyState({ tutorialStep: lineId === "start-1" ? "tourDone" : "notStarted" })
    const tutorial = modules.useTutorial()
    advanceTo(lineId)

    tutorial.openSkipQuestion()

    expect(tutorial.skipQuestionOpen.value).toBe(true)
    expect(tutorial.line.value?.id).toBe(lineId)
  })
})

// ─── Replay (T014, contracts/tutorial-ui.md U7) ──────────────────────────────

describe("replay", () => {
  it("sends one restart; on success clears the local step, closes the account screen and selects Battle", async () => {
    await applyState({ tutorialStep: "finished" })
    const tutorial = modules.useTutorial()
    modules.runSession.useRunSession().setActiveTab("character")
    modules.auth.useAuth().openAccountView()
    sendActionMock.mockResolvedValue(success({ tutorialStep: "notStarted" }))

    const pending = tutorial.replay()
    expect(tutorial.replaying.value).toBe(true)
    const outcome = await pending

    expect(outcome.ok).toBe(true)
    expect(tutorial.replaying.value).toBe(false)
    expect(sentTutorialEvents()).toEqual(["restart"])
    expect(modules.auth.useAuth().accountViewOpen.value).toBe(false)
    expect(modules.runSession.useRunSession().activeTab.value).toBe("battle")
    expect(tutorial.shown.value).toBe(true)
    expect(tutorial.line.value?.id).toBe("welcome-1")
  })

  it("still starts after a session that finished the tutorial locally", async () => {
    await applyState()
    const tutorial = modules.useTutorial()
    tutorial.confirmSkip()
    await flushPromises()
    expect(tutorial.phase.value).toBe("none")
    sendActionMock.mockResolvedValue(success({ tutorialStep: "notStarted" }))

    await tutorial.replay()

    expect(tutorial.shown.value).toBe(true)
    expect(tutorial.line.value?.id).toBe("welcome-1")
  })

  it("keeps the account screen and starts nothing when the request is refused", async () => {
    await applyState({ tutorialStep: "finished" })
    const tutorial = modules.useTutorial()
    modules.auth.useAuth().openAccountView()

    const outcome = await tutorial.replay()

    expect(outcome.ok).toBe(false)
    expect(tutorial.replaying.value).toBe(false)
    expect(modules.auth.useAuth().accountViewOpen.value).toBe(true)
    expect(tutorial.phase.value).toBe("none")
  })
})

// ─── Pending saves and resume points (T015, contracts/tutorial-ui.md U6) ─────

describe("pending saves", () => {
  it("keeps a failed tourDone pending and the phase at startBattle, then sends it again on flush", async () => {
    await applyState()
    const tutorial = modules.useTutorial()
    tapThroughTour()
    await flushPromises()

    expect(tutorial.phase.value).toBe("startBattle")
    expect(tutorial.pendingSave.value).toBe("tourDone")
    expect(sentTutorialEvents()).toEqual(["tourDone"])

    sendActionMock.mockResolvedValue(success({ tutorialStep: "tourDone" }))
    modules.flushTutorialSave()
    await flushPromises()

    expect(sentTutorialEvents()).toEqual(["tourDone", "tourDone"])
    expect(tutorial.pendingSave.value).toBeNull()
  })

  it("sends it again when the connection returns to online", async () => {
    await applyState()
    const tutorial = modules.useTutorial()
    tapThroughTour()
    await flushPromises()
    const connection = modules.connection.useConnection()
    connection.reportResult({ ok: false, error: { kind: "unreachable" } })
    await nextTick()
    expect(connection.status.value).toBe("server-unreachable")
    const sentBefore = sentTutorialEvents().length
    sendActionMock.mockResolvedValue(success({ tutorialStep: "tourDone" }))

    connection.reportResult({ ok: true, data: null })
    await flushPromises()

    expect(sentTutorialEvents().length).toBe(sentBefore + 1)
    expect(tutorial.pendingSave.value).toBeNull()
  })

  it("with tourDone in flight, finishing sends only finish afterwards and never tourDone again", async () => {
    await applyState()
    const tutorial = modules.useTutorial()
    const first = deferred()
    sendActionMock.mockReturnValueOnce(first.promise)
    tapThroughTour()
    expect(sentTutorialEvents()).toEqual(["tourDone"])

    tutorial.confirmSkip()
    expect(tutorial.pendingSave.value).toBe("finish")
    expect(sentTutorialEvents()).toEqual(["tourDone"])

    sendActionMock.mockResolvedValue(success({ tutorialStep: "finished" }))
    first.resolve(success({ tutorialStep: "tourDone" }))
    await flushPromises()

    expect(sentTutorialEvents()).toEqual(["tourDone", "finish"])
    expect(tutorial.pendingSave.value).toBeNull()
  })

  it("with a failed tourDone pending, finishing sends finish and tourDone never goes out after it", async () => {
    await applyState()
    const tutorial = modules.useTutorial()
    tapThroughTour()
    await flushPromises()
    expect(tutorial.pendingSave.value).toBe("tourDone")

    tutorial.confirmSkip()
    await flushPromises()
    modules.flushTutorialSave()
    await flushPromises()

    const events = sentTutorialEvents()
    expect(events.slice(1).every((event) => event === "finish")).toBe(true)
    expect(events).toContain("finish")
  })

  it("two flush calls in a row send one request", async () => {
    await applyState()
    const tutorial = modules.useTutorial()
    const first = deferred()
    sendActionMock.mockReturnValueOnce(first.promise)
    tapThroughTour()
    expect(sentTutorialEvents()).toEqual(["tourDone"])

    modules.flushTutorialSave()
    modules.flushTutorialSave()

    expect(sentTutorialEvents()).toEqual(["tourDone"])
    first.resolve(success({ tutorialStep: "tourDone" }))
    await flushPromises()
    expect(tutorial.pendingSave.value).toBeNull()
  })

  it("a success for an older event does not clear a newer pending one", async () => {
    await applyState()
    const tutorial = modules.useTutorial()
    const first = deferred()
    sendActionMock.mockReturnValueOnce(first.promise)
    tapThroughTour()
    sendActionMock.mockReturnValueOnce(deferred().promise)
    tutorial.confirmSkip()

    first.resolve(success({ tutorialStep: "tourDone" }))
    await flushPromises()

    expect(tutorial.pendingSave.value).toBe("finish")
  })

  it("an answer with an older step does not bring the guide back after a local finish", async () => {
    await applyState({ tutorialStep: "battleStarted" })
    const tutorial = modules.useTutorial()
    tutorial.confirmSkip()
    await flushPromises()

    await applyState({ tutorialStep: "notStarted" })

    expect(tutorial.phase.value).toBe("none")
  })

  it("an account change drops the pending save", async () => {
    await applyState()
    const tutorial = modules.useTutorial()
    tapThroughTour()
    await flushPromises()
    expect(tutorial.pendingSave.value).toBe("tourDone")

    modules.gameState.clearState()
    await nextTick()

    expect(tutorial.pendingSave.value).toBeNull()
  })

  it("leaves no tutorial notice after a failed background save", async () => {
    await applyState()
    tapThroughTour()
    await flushPromises()

    expect(modules.playerActions.usePlayerActions().noticeFor("tutorial")).toBeNull()
  })

  it("a successful replay drops the pending save", async () => {
    await applyState()
    const tutorial = modules.useTutorial()
    tapThroughTour()
    await flushPromises()
    expect(tutorial.pendingSave.value).toBe("tourDone")
    sendActionMock.mockResolvedValue(success({ tutorialStep: "notStarted" }))

    await tutorial.replay()

    expect(tutorial.pendingSave.value).toBeNull()
  })
})

describe("resume points (FR-036)", () => {
  it("opens welcome-1, start-1, nothing, closing-1 and nothing for the five cases", async () => {
    await applyState({ tutorialStep: "notStarted" })
    expect(modules.useTutorial().line.value?.id).toBe("welcome-1")

    modules.gameState.clearState()
    await applyState({ tutorialStep: "tourDone" })
    expect(modules.useTutorial().line.value?.id).toBe("start-1")

    modules.gameState.clearState()
    await applyState({ tutorialStep: "battleStarted", activeRunRef: RUN_REF })
    expect(modules.useTutorial().shown.value).toBe(false)

    modules.gameState.clearState()
    await applyState({ tutorialStep: "battleStarted" })
    expect(modules.useTutorial().line.value?.id).toBe("closing-1")

    modules.gameState.clearState()
    await applyState({ tutorialStep: "finished" })
    expect(modules.useTutorial().shown.value).toBe(false)
  })

  it("opens the closing on closing-1 after the run's reference goes away", async () => {
    await applyState({ tutorialStep: "tourDone" })
    await applyState({ tutorialStep: "battleStarted", activeRunRef: RUN_REF })
    expect(modules.useTutorial().phase.value).toBe("none")

    await applyState({ tutorialStep: "battleStarted", activeRunRef: null })

    expect(modules.useTutorial().phase.value).toBe("closing")
    expect(modules.useTutorial().line.value?.id).toBe("closing-1")
  })
})

// ─── Lobby visits and the side tours (Revision 1, T028: data-model 4a; U3a, U6a, U7a, U9) ───

const SELECTED_HERO = "warrior"

/** A progression with `points` unspent passive points on `heroId` (the server derives them). */
const pointsOn = (heroId: string, points = 1): PlayerStateDto["heroProgression"] => ({
  [heroId]: { xp: 0, level: points + 1, passivePoints: points, highestClearedStage: 0 },
})

/** The first tutorial finished and neither side tour done, with the default hero selected. */
const TOURS_DUE: PlayerStateOverrides = {
  tutorialStep: "finished",
  tutorialToursDone: [],
  selectedHeroId: SELECTED_HERO,
}
const A_POINT: PlayerStateOverrides = { heroProgression: pointsOn(SELECTED_HERO) }
const A_MATERIAL: PlayerStateOverrides = { materials: { scroll_low: 1 } }

/** The lobby is left (a run) and comes back: a new visit. */
const nextVisit = async (): Promise<void> => {
  modules.endLobbyVisit()
  modules.beginLobbyVisit()
  await nextTick()
}

/** Opens the tour's tab, as the player's tap on the lit tab would, then taps through every line. */
const tapThroughSideTour = async (tab: "skills" | "blacksmith"): Promise<void> => {
  const tutorial = modules.useTutorial()
  const phase = tutorial.phase.value
  modules.runSession.useRunSession().setActiveTab(tab)
  await nextTick()
  for (let guard = 0; guard < 10 && tutorial.phase.value === phase; guard += 1) finishLine()
  expect(tutorial.phase.value).toBe("none")
}

describe("lobby visits pick a side tour", () => {
  it("opens the Skills tour on skills-tab for a point on the selected hero, without selecting Battle", async () => {
    await applyState({ ...TOURS_DUE, ...A_POINT })
    const runSession = modules.runSession.useRunSession()
    runSession.setActiveTab("shop")
    const tutorial = modules.useTutorial()
    expect(tutorial.phase.value).toBe("none")

    modules.beginLobbyVisit()
    await nextTick()

    expect(tutorial.phase.value).toBe("skillsTour")
    expect(tutorial.line.value?.id).toBe("skills-tab")
    expect(tutorial.active.value).toBe(true)
    expect(tutorial.shown.value).toBe(true)
    expect(runSession.activeTab.value).toBe("shop")
  })

  it("opens the Blacksmith tour for a material and no point", async () => {
    await applyState({ ...TOURS_DUE, ...A_MATERIAL })

    modules.beginLobbyVisit()
    await nextTick()

    expect(modules.useTutorial().phase.value).toBe("blacksmithTour")
    expect(modules.useTutorial().line.value?.id).toBe("blacksmith-tab")
  })

  it("plays the Skills tour first when both are due, and the Blacksmith tour at the next visit (FR-061)", async () => {
    await applyState({ ...TOURS_DUE, ...A_POINT, ...A_MATERIAL })
    const tutorial = modules.useTutorial()
    modules.beginLobbyVisit()
    await nextTick()
    expect(tutorial.phase.value).toBe("skillsTour")

    await tapThroughSideTour("skills")
    await nextTick()
    expect(tutorial.phase.value).toBe("none")

    await nextVisit()
    expect(tutorial.phase.value).toBe("blacksmithTour")
    expect(tutorial.line.value?.id).toBe("blacksmith-tab")
  })

  it("picks nothing with neither a point nor a material", async () => {
    await applyState({ ...TOURS_DUE })

    modules.beginLobbyVisit()
    await nextTick()

    expect(modules.useTutorial().phase.value).toBe("none")
  })

  it("counts only the selected hero's points, also when that hero is selected later in the visit (D6)", async () => {
    await applyState({ ...TOURS_DUE, heroProgression: pointsOn("mage") })
    const tutorial = modules.useTutorial()
    modules.beginLobbyVisit()
    await nextTick()
    expect(tutorial.phase.value).toBe("none")

    await applyState({ ...TOURS_DUE, heroProgression: pointsOn("mage"), selectedHeroId: "mage" })
    expect(tutorial.phase.value).toBe("none")

    await nextVisit()
    expect(tutorial.phase.value).toBe("skillsTour")
  })

  it("starts nothing for a point that comes after the pick, and the Skills tour at the next visit (FR-057)", async () => {
    await applyState({ ...TOURS_DUE })
    const tutorial = modules.useTutorial()
    modules.beginLobbyVisit()
    await nextTick()

    await applyState({ ...TOURS_DUE, ...A_POINT })
    expect(tutorial.phase.value).toBe("none")

    await nextVisit()
    expect(tutorial.phase.value).toBe("skillsTour")
  })

  it("gives no side tour in the visit that shows the closing, and gives it at the next visit", async () => {
    await applyState({ ...TOURS_DUE, ...A_POINT, tutorialStep: "battleStarted" })
    const tutorial = modules.useTutorial()
    modules.beginLobbyVisit()
    await nextTick()
    expect(tutorial.phase.value).toBe("closing")

    await tapThroughClosing()
    await flushPromises()
    expect(tutorial.phase.value).toBe("none")

    await nextVisit()
    expect(tutorial.phase.value).toBe("skillsTour")
  })

  it("waits until the run is gone before it picks (a declined resume offer)", async () => {
    await applyState({ ...TOURS_DUE, ...A_POINT, activeRunRef: RUN_REF })
    const tutorial = modules.useTutorial()
    modules.beginLobbyVisit()
    await nextTick()
    expect(tutorial.phase.value).toBe("none")

    await applyState({ ...TOURS_DUE, ...A_POINT, activeRunRef: null })

    expect(tutorial.phase.value).toBe("skillsTour")
  })

  it("waits until the state is loaded before it picks", async () => {
    const tutorial = modules.useTutorial()
    modules.beginLobbyVisit()
    await nextTick()
    expect(tutorial.phase.value).toBe("none")

    await applyState({ ...TOURS_DUE, ...A_POINT })

    expect(tutorial.phase.value).toBe("skillsTour")
  })

  it("picks nothing with the DEV switch on", async () => {
    window.localStorage.setItem(DEV_TUTORIAL_OFF_KEY, "1")
    modules = await loadModules()
    window.localStorage.removeItem(DEV_TUTORIAL_OFF_KEY)
    await applyState({ ...TOURS_DUE, ...A_POINT, ...A_MATERIAL })

    modules.beginLobbyVisit()
    await nextTick()

    expect(modules.useTutorial().phase.value).toBe("none")
    expect(modules.useTutorial().active.value).toBe(false)
  })

  it("never picks a tour the server lists as done", async () => {
    await applyState({ ...TOURS_DUE, ...A_POINT, tutorialToursDone: ["skills"] })
    const tutorial = modules.useTutorial()
    modules.beginLobbyVisit()
    await nextTick()
    expect(tutorial.phase.value).toBe("none")

    await applyState({ ...TOURS_DUE, ...A_POINT, ...A_MATERIAL, tutorialToursDone: ["skills"] })
    await nextVisit()
    expect(tutorial.phase.value).toBe("blacksmithTour")

    await applyState({ ...TOURS_DUE, ...A_POINT, ...A_MATERIAL, tutorialToursDone: ["blacksmith"] })
    await nextVisit()
    expect(tutorial.phase.value).toBe("skillsTour")

    await applyState({ ...TOURS_DUE, ...A_POINT, ...A_MATERIAL, tutorialToursDone: ["skills", "blacksmith"] })
    await nextVisit()
    expect(tutorial.phase.value).toBe("none")
  })

  it("passes skills-tab before it is painted when the Skills tab is already active (FR-062)", async () => {
    await applyState({ ...TOURS_DUE, ...A_POINT })
    modules.runSession.useRunSession().setActiveTab("skills")
    const tutorial = modules.useTutorial()
    // Records every line the guide renders.
    const rendered: string[] = []
    const probe = mount(
      defineComponent({
        setup: () => () => {
          if (tutorial.shown.value) rendered.push(tutorial.line.value?.id ?? "")
          return h("div")
        },
      })
    )

    modules.beginLobbyVisit()
    await nextTick()

    expect(tutorial.line.value?.id).toBe("skills-1")
    expect(rendered).toEqual(["skills-1"])
    expect(sentTutorialEvents()).toEqual([])
    probe.unmount()
  })
})

describe("the side tours end and are saved", () => {
  it("ends the Skills tour after skills-5 with one skillsTourDone; the next visit skips it before the answer", async () => {
    await applyState({ ...TOURS_DUE, ...A_POINT })
    const tutorial = modules.useTutorial()
    const save = deferred()
    sendActionMock.mockReturnValueOnce(save.promise)
    modules.beginLobbyVisit()
    await nextTick()
    modules.runSession.useRunSession().setActiveTab("skills")
    await nextTick()
    advanceTo("skills-5")
    expect(sentTutorialEvents()).toEqual([])

    finishLine()

    expect(tutorial.phase.value).toBe("none")
    expect(tutorial.shown.value).toBe(false)
    expect(sentTutorialEvents()).toEqual(["skillsTourDone"])
    expect(tutorial.pendingTourSaves.value).toEqual(["skills"])

    await nextVisit()
    expect(tutorial.phase.value).toBe("none")

    save.resolve(success({ ...TOURS_DUE, ...A_POINT, tutorialToursDone: ["skills"] }))
    await flushPromises()
    expect(tutorial.pendingTourSaves.value).toEqual([])
    expect(sentTutorialEvents()).toEqual(["skillsTourDone"])
  })

  it("Skip then Yes on blacksmith-3 sends blacksmithTourDone, not finish, and leaves the step alone (FR-063)", async () => {
    await applyState({ ...TOURS_DUE, ...A_MATERIAL })
    const tutorial = modules.useTutorial()
    modules.beginLobbyVisit()
    await nextTick()
    modules.runSession.useRunSession().setActiveTab("blacksmith")
    await nextTick()
    advanceTo("blacksmith-3")

    tutorial.openSkipQuestion()
    expect(tutorial.skipQuestionOpen.value).toBe(true)
    tutorial.confirmSkip()

    expect(tutorial.skipQuestionOpen.value).toBe(false)
    expect(tutorial.phase.value).toBe("none")
    expect(tutorial.step.value).toBe("finished")
    expect(tutorial.pendingSave.value).toBeNull()
    await flushPromises()
    expect(sentTutorialEvents()).toEqual(["blacksmithTourDone"])
  })

  it("keeps a failed tour save and sends it again when the lobby mounts", async () => {
    await applyState({ ...TOURS_DUE, ...A_POINT })
    const tutorial = modules.useTutorial()
    modules.beginLobbyVisit()
    await nextTick()
    await tapThroughSideTour("skills")
    await flushPromises()
    expect(tutorial.pendingTourSaves.value).toEqual(["skills"])
    expect(sentTutorialEvents()).toEqual(["skillsTourDone"])
    expect(modules.playerActions.usePlayerActions().noticeFor("tutorial")).toBeNull()

    sendActionMock.mockResolvedValue(
      success({ ...TOURS_DUE, ...A_POINT, tutorialToursDone: ["skills"] })
    )
    modules.flushTutorialSave()
    await flushPromises()

    expect(sentTutorialEvents()).toEqual(["skillsTourDone", "skillsTourDone"])
    expect(tutorial.pendingTourSaves.value).toEqual([])
  })

  it("sends a failed tour save again when the connection returns", async () => {
    await applyState({ ...TOURS_DUE, ...A_POINT })
    const tutorial = modules.useTutorial()
    modules.beginLobbyVisit()
    await nextTick()
    await tapThroughSideTour("skills")
    await flushPromises()
    const connection = modules.connection.useConnection()
    connection.reportResult({ ok: false, error: { kind: "unreachable" } })
    await nextTick()
    sendActionMock.mockResolvedValue(
      success({ ...TOURS_DUE, ...A_POINT, tutorialToursDone: ["skills"] })
    )

    connection.reportResult({ ok: true, data: null })
    await flushPromises()

    expect(sentTutorialEvents()).toEqual(["skillsTourDone", "skillsTourDone"])
    expect(tutorial.pendingTourSaves.value).toEqual([])
  })

  it("sends a failed tour save again on a tap that moves on in the next visit's tour", async () => {
    await applyState({ ...TOURS_DUE, ...A_POINT, ...A_MATERIAL })
    const tutorial = modules.useTutorial()
    modules.beginLobbyVisit()
    await nextTick()
    await tapThroughSideTour("skills")
    await flushPromises()
    await nextVisit()
    modules.runSession.useRunSession().setActiveTab("blacksmith")
    await nextTick()
    await flushPromises()
    expect(tutorial.line.value?.id).toBe("blacksmith-1")
    expect(tutorial.pendingTourSaves.value).toEqual(["skills"])
    const sentBefore = sentTutorialEvents().length
    sendActionMock.mockResolvedValue(
      success({ ...TOURS_DUE, ...A_POINT, ...A_MATERIAL, tutorialToursDone: ["skills"] })
    )

    finishLine()
    await flushPromises()

    expect(tutorial.line.value?.id).toBe("blacksmith-2")
    expect(sentTutorialEvents().length).toBe(sentBefore + 1)
    expect(sentTutorialEvents().at(-1)).toBe("skillsTourDone")
    expect(tutorial.pendingTourSaves.value).toEqual([])
  })

  it("sends a pending finish first, then the tour, one request at a time (R29)", async () => {
    await applyState({ ...TOURS_DUE, ...A_POINT, tutorialStep: "battleStarted" })
    const tutorial = modules.useTutorial()
    modules.beginLobbyVisit()
    await nextTick()
    const finishSave = deferred()
    sendActionMock.mockReturnValueOnce(finishSave.promise)
    await tapThroughClosing()
    expect(sentTutorialEvents()).toEqual(["finish"])

    await nextVisit()
    expect(tutorial.phase.value).toBe("skillsTour")
    await tapThroughSideTour("skills")
    expect(sentTutorialEvents()).toEqual(["finish"])
    expect(tutorial.pendingSave.value).toBe("finish")
    expect(tutorial.pendingTourSaves.value).toEqual(["skills"])

    const finishAnswer = success({ ...TOURS_DUE, ...A_POINT })
    sendActionMock.mockResolvedValue(
      success({ ...TOURS_DUE, ...A_POINT, tutorialToursDone: ["skills"] })
    )
    finishSave.resolve(finishAnswer)
    await flushPromises()

    expect(sentTutorialEvents()).toEqual(["finish", "skillsTourDone"])
    expect(tutorial.pendingSave.value).toBeNull()
    expect(tutorial.pendingTourSaves.value).toEqual([])
  })

  it("forgets a local done tour once the server holds it, so another device's replay makes it due again", async () => {
    await applyState({ ...TOURS_DUE, ...A_POINT })
    const tutorial = modules.useTutorial()
    modules.beginLobbyVisit()
    await nextTick()
    sendActionMock.mockResolvedValue(
      success({ ...TOURS_DUE, ...A_POINT, tutorialToursDone: ["skills"] })
    )
    tutorial.confirmSkip()
    await flushPromises()
    expect(tutorial.pendingTourSaves.value).toEqual([])

    // Another device replays the tutorial and skips it: the server's list is empty again.
    await applyState({ ...TOURS_DUE, ...A_POINT })
    await nextVisit()

    expect(tutorial.phase.value).toBe("skillsTour")
  })
})

describe("the side tours are interrupted", () => {
  it("drops an unfinished tour when the visit ends, unsaved; the next visit starts it from skills-tab (FR-064)", async () => {
    await applyState({ ...TOURS_DUE, ...A_POINT })
    const tutorial = modules.useTutorial()
    modules.beginLobbyVisit()
    await nextTick()
    modules.runSession.useRunSession().setActiveTab("skills")
    await nextTick()
    advanceTo("skills-2")

    modules.endLobbyVisit()
    await nextTick()
    expect(tutorial.phase.value).toBe("none")

    // The run ends on the Battle tab and the lobby comes back.
    modules.runSession.useRunSession().resetRunState()
    modules.beginLobbyVisit()
    await nextTick()
    expect(tutorial.phase.value).toBe("skillsTour")
    expect(tutorial.line.value?.id).toBe("skills-tab")
    await flushPromises()
    expect(sentTutorialEvents()).toEqual([])
    expect(tutorial.pendingTourSaves.value).toEqual([])
  })

  it("drops the tour, its pending save and the local done list on an account change", async () => {
    await applyState({ ...TOURS_DUE, ...A_POINT, ...A_MATERIAL })
    const tutorial = modules.useTutorial()
    modules.beginLobbyVisit()
    await nextTick()
    await tapThroughSideTour("skills")
    await flushPromises()
    expect(tutorial.pendingTourSaves.value).toEqual(["skills"])
    await nextVisit()
    expect(tutorial.phase.value).toBe("blacksmithTour")

    modules.gameState.clearState()
    await nextTick()

    expect(tutorial.phase.value).toBe("none")
    expect(tutorial.pendingTourSaves.value).toEqual([])
    // The account comes back with both tours still due on the server.
    await applyState({ ...TOURS_DUE, ...A_POINT })
    await nextVisit()
    expect(tutorial.phase.value).toBe("skillsTour")
  })

  it("is active during a side tour, and a blocker hides it without ending it (FR-066)", async () => {
    await applyState({ ...TOURS_DUE, ...A_POINT })
    const tutorial = modules.useTutorial()
    modules.beginLobbyVisit()
    await nextTick()
    modules.runSession.useRunSession().setActiveTab("skills")
    await nextTick()
    advanceTo("skills-2")
    expect(tutorial.active.value).toBe(true)

    modules.auth.useAuth().openAccountView()
    expect(tutorial.shown.value).toBe(false)
    expect(tutorial.active.value).toBe(true)
    expect(tutorial.phase.value).toBe("skillsTour")
    modules.auth.useAuth().closeAccountView()
    expect(tutorial.shown.value).toBe(true)
    expect(tutorial.line.value?.id).toBe("skills-2")

    modules.runActive.value = { runId: "run-1", busy: false, error: null }
    expect(tutorial.shown.value).toBe(false)
    modules.runActive.value = null
    expect(tutorial.shown.value).toBe(true)
    expect(tutorial.line.value?.id).toBe("skills-2")
  })

  it("a successful replay clears the local tour state and leaves the visit checked (U7a)", async () => {
    await applyState({ ...TOURS_DUE, ...A_POINT })
    const tutorial = modules.useTutorial()
    modules.beginLobbyVisit()
    await nextTick()
    // The Skills tour is skipped and its save refused: it is done on this device only.
    tutorial.confirmSkip()
    await flushPromises()
    expect(tutorial.pendingTourSaves.value).toEqual(["skills"])

    sendActionMock.mockResolvedValue(success({ ...TOURS_DUE, ...A_POINT, tutorialStep: "notStarted" }))
    await tutorial.replay()
    expect(tutorial.pendingTourSaves.value).toEqual([])
    expect(tutorial.phase.value).toBe("tour")

    // The first tutorial is skipped in the same visit: no side tour starts in it.
    sendActionMock.mockResolvedValue(refused())
    tutorial.confirmSkip()
    await flushPromises()
    expect(tutorial.phase.value).toBe("none")
    expect(sentTutorialEvents()).toEqual(["skillsTourDone", "restart", "finish"])

    // The next visit: the server's list is empty and the local one was cleared.
    await nextVisit()
    expect(tutorial.phase.value).toBe("skillsTour")
  })
})
