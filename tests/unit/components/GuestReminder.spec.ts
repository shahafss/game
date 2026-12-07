import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { nextTick } from "vue"
import type { Ref } from "vue"
import { flushPromises, mount } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import { authMock, resetAuthMock } from "../../helpers/authStateMock"
import type { RunSyncResult } from "@/composables/useRunSync"
import type { RunEndOutcome, RunResultDto } from "@/types/api"
import { useRunSession } from "@/composables/useRunSession"
import { applyServerState, clearState } from "@/composables/useGameState"
import { buildPlayerStateDto } from "../../helpers/playerStateFixture"
import { zIndex } from "@/styles/tokens"
import { layerOf } from "../../helpers/layerOf"

vi.mock("@/composables/useAuth", async () =>
  (await import("../../helpers/authStateMock")).authModuleMock()
)

// The run sync publishes the result of each finished run; the reminder only reads it. Revision 1
// (T028): the side-tour tests move the guide, which reads whether the run-active dialog is open
// (always closed here).
const runSyncMock = vi.hoisted(() => ({ lastRunResult: { value: null } as { value: unknown } }))
vi.mock("@/composables/useRunSync", async () => {
  const { ref: makeRef } = await import("vue")
  runSyncMock.lastRunResult = makeRef<RunSyncResult | null>(null)
  const runActive = makeRef(null)
  return { useRunSync: () => ({ lastRunResult: runSyncMock.lastRunResult, runActive }) }
})

// Revision 1 (T028): a side tour's end saves it; the save is refused here, so nothing is retried.
vi.mock("@/api/player", () => ({
  sendAction: vi.fn(async () => ({
    ok: false,
    error: { kind: "api", status: 500, body: { code: "INTERNAL", message: "raw" } },
  })),
  getPlayerState: vi.fn(),
}))
vi.mock("@/api/client", () => ({
  apiRequest: vi.fn(async () => ({ ok: false, error: { kind: "unreachable" } })),
}))

import { GuestReminder } from "@/components/meta/GuestReminder"
import { beginLobbyVisit, endLobbyVisit, useTutorial } from "@/composables/useTutorial"

// Feature 007 T045 (FR-019b, research R11): once, after the first victory, for a guest with
// progress; dismissible, with a direct way to add an email.

const GUEST_NOTICE =
  "Your progress is saved to your account. Until you add an email, it can only be used on this device."

let seq = 0
const makeDto = (outcome: RunEndOutcome): RunResultDto => ({
  outcome,
  stageTimeMs: 60_000,
  bossesKilled: 0,
  heroXp: 0,
  xpFactor: 1,
  killGold: 0,
  passivePointsEarned: 0,
  levelBefore: 1,
  levelAfter: 1,
  newlyUnlockedStageIds: [],
  loot: { items: [], gold: 0, diamonds: 0, materials: {} },
  capped: false,
})
// Feature 033: the reminder follows the server's outcome of a saved result (RunSyncResult has no
// device `victory` flag any more).
const publish = (phase: RunSyncResult["phase"], outcome: RunEndOutcome | null): void => {
  ;(runSyncMock.lastRunResult as Ref<RunSyncResult | null>).value = {
    seq: ++seq,
    kills: 0,
    phase,
    // feature 017: US5 death (T027): the published result carries the screen's delay
    revealDelayMs: 0,
    result: outcome === null ? null : makeDto(outcome),
  }
}
const publishResult = (victory: boolean): void => publish("saved", victory ? "victory" : "death")

let wrapper: VueWrapper | null = null
const mountReminder = (): VueWrapper => {
  wrapper = mount(GuestReminder)
  return wrapper
}
const setUpGuestWithProgress = (): void => {
  authMock.status.value = "guest"
  authMock.hasProgress.value = true
}
/** A run won and the result screen closed: the player is back in the lobby. */
const winRunAndReturn = async (): Promise<void> => {
  useRunSession().startRun()
  publishResult(true)
  await nextTick()
  useRunSession().endRun()
  await nextTick()
}

beforeEach(() => {
  resetAuthMock()
  useRunSession().resetRunState()
  ;(runSyncMock.lastRunResult as Ref<RunSyncResult | null>).value = null
})

afterEach(() => {
  wrapper?.unmount()
  wrapper = null
  useRunSession().resetRunState()
})

describe("GuestReminder", () => {
  it("is not shown before a victory", async () => {
    setUpGuestWithProgress()
    const reminder = mountReminder()
    await nextTick()

    expect(reminder.find('[data-testid="guest-reminder"]').exists()).toBe(false)
  })

  it("is shown after the first victory, once the player is back in the lobby, with the guest text", async () => {
    setUpGuestWithProgress()
    const reminder = mountReminder()

    await winRunAndReturn()

    expect(reminder.get('[data-testid="guest-reminder"]').text()).toContain(GUEST_NOTICE)
    expect(reminder.find('[data-testid="guest-reminder-add-email"]').exists()).toBe(true)
    expect(reminder.find('[data-testid="guest-reminder-dismiss"]').exists()).toBe(true)
  })

  it("sits on the start-notice layer, above the run-elsewhere banner and its confirmation", async () => {
    setUpGuestWithProgress()
    const reminder = mountReminder()

    await winRunAndReturn()

    const layer = layerOf(reminder.get('[data-testid="guest-reminder"]').element)
    expect(layer).toBe(zIndex.startNotice)
    expect(zIndex.startNotice).toBeGreaterThan(zIndex.runElsewhereConfirm)
  })

  it("waits while the result screen is still up (the run is not left yet)", async () => {
    setUpGuestWithProgress()
    const reminder = mountReminder()

    useRunSession().startRun()
    publishResult(true)
    await nextTick()

    expect(reminder.find('[data-testid="guest-reminder"]').exists()).toBe(false)
  })

  it("is not shown after a defeat", async () => {
    setUpGuestWithProgress()
    const reminder = mountReminder()

    useRunSession().startRun()
    publishResult(false)
    await nextTick()
    useRunSession().endRun()
    await nextTick()

    expect(reminder.find('[data-testid="guest-reminder"]').exists()).toBe(false)
  })

  // Feature 033: the device's victory flag no longer exists, so this only checks that a saving
  // phase followed by a saved server death does not arm the reminder.
  it("is not shown after saving, then a saved server death", async () => {
    setUpGuestWithProgress()
    const reminder = mountReminder()

    useRunSession().startRun()
    publish("saving", null)
    publish("saved", "death")
    await nextTick()
    useRunSession().endRun()
    await nextTick()

    expect(reminder.find('[data-testid="guest-reminder"]').exists()).toBe(false)
  })

  it("is not shown while a victory is still saving, nor when the report was deferred", async () => {
    setUpGuestWithProgress()
    const reminder = mountReminder()

    useRunSession().startRun()
    publish("saving", null)
    await nextTick()
    publish("unavailable", null)
    await nextTick()
    useRunSession().endRun()
    await nextTick()

    expect(reminder.find('[data-testid="guest-reminder"]').exists()).toBe(false)
  })

  it("never shows for an email account", async () => {
    authMock.status.value = "email"
    authMock.hasProgress.value = true
    const reminder = mountReminder()

    await winRunAndReturn()

    expect(reminder.find('[data-testid="guest-reminder"]').exists()).toBe(false)
  })

  it("is not shown for a guest without progress, and appears when the newest state says progress", async () => {
    authMock.status.value = "guest"
    authMock.hasProgress.value = false
    const reminder = mountReminder()

    await winRunAndReturn()
    expect(reminder.find('[data-testid="guest-reminder"]').exists()).toBe(false)

    authMock.hasProgress.value = true
    await nextTick()
    expect(reminder.find('[data-testid="guest-reminder"]').exists()).toBe(true)
  })

  it("is not shown when it was seen before", async () => {
    setUpGuestWithProgress()
    authMock.guestReminderSeen.value = true
    const reminder = mountReminder()

    await winRunAndReturn()

    expect(reminder.find('[data-testid="guest-reminder"]').exists()).toBe(false)
  })

  it("dismiss sets guestReminderSeen and hides it; a later victory does not bring it back", async () => {
    setUpGuestWithProgress()
    const reminder = mountReminder()
    await winRunAndReturn()

    await reminder.get('[data-testid="guest-reminder-dismiss"]').trigger("click")
    await flushPromises()

    expect(authMock.dismissGuestReminder).toHaveBeenCalledTimes(1)
    expect(authMock.guestReminderSeen.value).toBe(true)
    expect(reminder.find('[data-testid="guest-reminder"]').exists()).toBe(false)

    await winRunAndReturn()
    expect(reminder.find('[data-testid="guest-reminder"]').exists()).toBe(false)
  })

  it("'Add email' opens the account screen with the add-email form open, and counts as seen", async () => {
    setUpGuestWithProgress()
    const reminder = mountReminder()
    await winRunAndReturn()

    await reminder.get('[data-testid="guest-reminder-add-email"]').trigger("click")
    await flushPromises()

    expect(authMock.openAccountView).toHaveBeenCalledTimes(1)
    expect(authMock.openAccountView).toHaveBeenCalledWith({ upgrade: true })
    expect(authMock.upgradeFormRequested.value).toBe(true)
    expect(authMock.dismissGuestReminder).toHaveBeenCalledTimes(1)
    expect(reminder.find('[data-testid="guest-reminder"]').exists()).toBe(false)
  })
})

// Feature 044 T012 (research R9; FR-029): the reminder waits for the new-player tutorial.
describe("GuestReminder and the tutorial", () => {
  afterEach(() => {
    clearState()
  })

  it("shows no reminder while the tutorial is in its closing, and shows it as soon as the tutorial ends", async () => {
    applyServerState(buildPlayerStateDto({ tutorialStep: "battleStarted" }))
    setUpGuestWithProgress()
    const reminder = mountReminder()

    await winRunAndReturn()
    expect(reminder.find('[data-testid="guest-reminder"]').exists()).toBe(false)

    applyServerState(buildPlayerStateDto({ tutorialStep: "finished" }))
    await nextTick()
    expect(reminder.find('[data-testid="guest-reminder"]').exists()).toBe(true)
  })

  it("behaves as before when the tutorial is finished from the start", async () => {
    applyServerState(buildPlayerStateDto({ tutorialStep: "finished" }))
    setUpGuestWithProgress()
    const reminder = mountReminder()

    await winRunAndReturn()

    expect(reminder.find('[data-testid="guest-reminder"]').exists()).toBe(true)
  })
})

// Revision 1, T028 (FR-066 with FR-029): a side tour holds the reminder back like the first tutorial.
describe("GuestReminder and the side tours", () => {
  const SKILLS_DUE = {
    tutorialStep: "finished",
    tutorialToursDone: [],
    heroProgression: { warrior: { xp: 0, level: 2, passivePoints: 1, highestClearedStage: 0 } },
    selectedHeroId: "warrior",
  } as const

  afterEach(() => {
    endLobbyVisit()
    clearState()
  })

  /** A guest's run is won; the lobby comes back, and its visit opens the Skills tour. */
  const winRunAndReturnToTheSkillsTour = async (): Promise<void> => {
    useRunSession().startRun()
    publishResult(true)
    await nextTick()
    useRunSession().endRun()
    beginLobbyVisit()
    await nextTick()
    expect(useTutorial().phase.value).toBe("skillsTour")
  }

  it("shows no reminder while the tour runs, and shows it after the tour's last line", async () => {
    applyServerState(buildPlayerStateDto({ ...SKILLS_DUE, tutorialToursDone: [] }))
    setUpGuestWithProgress()
    const reminder = mountReminder()

    await winRunAndReturnToTheSkillsTour()
    expect(reminder.find('[data-testid="guest-reminder"]').exists()).toBe(false)

    const tutorial = useTutorial()
    useRunSession().setActiveTab("skills")
    await nextTick()
    for (let guard = 0; guard < 10 && tutorial.phase.value === "skillsTour"; guard += 1) {
      tutorial.markLineDone()
      tutorial.tap()
    }
    await nextTick()

    expect(tutorial.phase.value).toBe("none")
    expect(reminder.find('[data-testid="guest-reminder"]').exists()).toBe(true)
  })

  it("shows the reminder once Skip then Yes ends the tour", async () => {
    applyServerState(buildPlayerStateDto({ ...SKILLS_DUE, tutorialToursDone: [] }))
    setUpGuestWithProgress()
    const reminder = mountReminder()

    await winRunAndReturnToTheSkillsTour()
    expect(reminder.find('[data-testid="guest-reminder"]').exists()).toBe(false)

    useTutorial().openSkipQuestion()
    useTutorial().confirmSkip()
    await nextTick()

    expect(reminder.find('[data-testid="guest-reminder"]').exists()).toBe(true)
    await flushPromises()
  })
})
