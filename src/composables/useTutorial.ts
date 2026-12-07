import { computed, readonly, ref, watch } from "vue"
import { useAdmin } from "@/composables/useAdmin"
import { useAuth } from "@/composables/useAuth"
import { onStateCleared, useGameState } from "@/composables/useGameState"
import { isDevTutorialOff } from "@/composables/usePersistence"
import { useConnection } from "@/composables/useConnection"
import { sendTutorialEvent, usePlayerActions } from "@/composables/usePlayerActions"
import type { ActionOutcome } from "@/composables/usePlayerActions"
import { useRunSession } from "@/composables/useRunSession"
import { useRunSync } from "@/composables/useRunSync"
import { TUTORIAL_SCRIPT } from "@/data/tutorial.config"
import {
  dueTutorialTour,
  hasUnspentPassivePoint,
  hasUpgradeMaterial,
  laterTutorialStep,
  mergeToursDone,
  TOUR_DONE_EVENTS,
  TUTORIAL_STEPS,
  tutorialPhaseWithTour,
} from "@/data/tutorial.rules"
import type {
  TutorialEvent,
  TutorialLine,
  TutorialPhase,
  TutorialStep,
  TutorialTour,
} from "@/types/tutorial"

// The new-player tutorial's state machine (feature 044, data-model.md sections 4 and 4a, contracts/
// tutorial-ui.md U1, U2, U1a, U2a, U6a, U7a and U9, research R5, R9, R18, R19 and R29). One per page,
// like useRunSession. The step is the later of the server's (in useGameState) and a local step this
// device reached that the server has not confirmed yet, so the dialogue never waits for a request.
// Revision 1 adds the side tours: at most one per lobby visit, picked when the lobby appears, and
// remembered as done on this device until the server's list holds them. Nothing here is saved on the
// device.

/** The saves the dialogue sends by itself; `restart` belongs to the Account screen. */
type TutorialSave = "tourDone" | "finish"

// ─── Shared state (one per page) ─────────────────────────────────────────────

/** The furthest step reached on this device in this session that the server has not confirmed. */
const localStep = ref<TutorialStep | null>(null)
/** Index in the current phase's lines; back to 0 when the phase changes. */
const lineIndex = ref(0)
/** The player tapped while the line was appearing: show it whole. */
const revealAll = ref(false)
/** The whole line is on screen (the typewriter reports it). */
const lineDone = ref(false)
/** "Skip the tutorial?" is showing. */
const skipQuestionOpen = ref(false)
/** Reported by the fresh-start notice: the guide waits while it is (or may be) open. */
const freshStartOpen = ref(false)

/** The Account screen's "Replay tutorial" request is on its way. */
const replaying = ref(false)
/** A save the server has not confirmed yet; sent again until it lands (research R5). */
const pendingSave = ref<TutorialSave | null>(null)
/** A save request is on its way (one at a time). */
let saving = false

/** `NavigationShell` is mounted: a lobby visit is going on (U9). */
const visitOpen = ref(false)
/** This visit's side tour has been picked (possibly none). */
const visitChecked = ref(false)
/** The side tour of this visit, until it ends. */
const visitTour = ref<TutorialTour | null>(null)
/** Side tours finished on this device in this session that the server has not confirmed. */
const localToursDone = ref<TutorialTour[]>([])
/** Side tours whose save has not landed, in the order they were finished (research R29). */
const pendingTourSaves = ref<TutorialTour[]>([])

/** The DEV device switch (research R12), read once when this module loads. */
const devOff = isDevTutorialOff()

const step = computed<TutorialStep>(() =>
  laterTutorialStep(useGameState().state.tutorialStep, localStep.value)
)

/** The account's run (the server's) or a local snapshot waiting to be resumed. */
const hasActiveRun = computed<boolean>(() => {
  const { state } = useGameState()
  return state.activeRunRef !== null || state.activeRun !== null
})

/** The side tours done: the server's list and the ones finished on this device (data-model 4a). */
const toursDone = computed<TutorialTour[]>(() =>
  mergeToursDone(useGameState().state.tutorialToursDone, localToursDone.value)
)

const phase = computed<TutorialPhase>(() =>
  tutorialPhaseWithTour(step.value, hasActiveRun.value, visitTour.value)
)

/** The side tour a phase plays, or null for the first tutorial and `none`. */
const tourOfPhase = (current: TutorialPhase): TutorialTour | null => {
  if (current === "skillsTour") return "skills"
  if (current === "blacksmithTour") return "blacksmith"
  return null
}

/** The first tutorial's phases: the only ones that select the Battle tab when they appear (U1a). */
const isFirstTutorialPhase = (current: TutorialPhase): boolean =>
  current === "tour" || current === "startBattle" || current === "closing"

/** The tutorial is running, on screen or waiting for its turn (the guest reminder waits on it). */
const active = computed<boolean>(() => phase.value !== "none" && !devOff)

const lines = computed<readonly TutorialLine[]>(() => {
  const current = phase.value
  return current === "none" ? [] : TUTORIAL_SCRIPT[current]
})

const line = computed<TutorialLine | null>(() => lines.value[lineIndex.value] ?? null)

/**
 * The guide is on screen (U1, U1a). An active run already gives the phase `none`, which covers the
 * resume offer and the view-only lobby. Revision 1: a line shows on its own tab; a tab line (`tab`
 * null) shows on any tab (FR-056).
 */
const shown = computed<boolean>(() => {
  if (!active.value) return false
  if (!useGameState().isReady.value) return false
  if (useRunSync().runActive.value !== null) return false
  if (useAuth().accountViewOpen.value || useAdmin().adminViewOpen.value) return false
  if (freshStartOpen.value) return false
  const current = line.value
  if (current === null) return false
  return current.tab === null || current.tab === useRunSession().activeTab.value
})

const resetLine = (): void => {
  lineIndex.value = 0
  revealAll.value = false
  lineDone.value = false
}

// ─── Saving ──────────────────────────────────────────────────────────────────

/**
 * Sends the pending saves, one request at a time, if none is on its way: the first tutorial's save
 * first, then the side tours' saves in the order they were finished (research R29). A success
 * removes what it sent and goes on; a failure keeps everything and shows nothing (its notice is
 * cleared so the Account screen never shows a stale one), and the rest goes out on the next flush.
 * `finish` always outranks `tourDone`.
 */
const flush = async (): Promise<void> => {
  if (saving) return
  const firstSave = pendingSave.value
  const tour = firstSave === null ? (pendingTourSaves.value[0] ?? null) : null
  let event: TutorialEvent
  if (firstSave !== null) event = firstSave
  else if (tour !== null) event = TOUR_DONE_EVENTS[tour]
  else return
  saving = true
  let outcome: ActionOutcome
  try {
    outcome = await sendTutorialEvent(event)
  } finally {
    saving = false
  }
  if (!outcome.ok) {
    usePlayerActions().clearNotice("tutorial")
    // A different first-tutorial save arrived while this one was on its way: it goes out now.
    if (firstSave !== null && pendingSave.value !== null && pendingSave.value !== firstSave) {
      void flush()
    }
    return
  }
  if (firstSave !== null) {
    if (pendingSave.value === firstSave) pendingSave.value = null
  } else if (tour !== null) {
    pendingTourSaves.value = pendingTourSaves.value.filter((pending) => pending !== tour)
  }
  void flush()
}

/** Saves in the background; the dialogue does not wait for it. */
const save = (event: TutorialSave): void => {
  if (event === "tourDone" && pendingSave.value === "finish") return
  pendingSave.value = event
  void flush()
}

// ─── Moving through the lines ────────────────────────────────────────────────

/** Ends the tutorial on this device at once and saves it. */
const finish = (): void => {
  localStep.value = "finished"
  skipQuestionOpen.value = false
  save("finish")
}

/**
 * Ends a side tour (its last line, or Yes on the skip question): done on this device at once, gone
 * for this visit, and saved in the background (data-model 4a, U6a).
 */
const finishTour = (tour: TutorialTour): void => {
  localToursDone.value = mergeToursDone(localToursDone.value, [tour])
  if (!pendingTourSaves.value.includes(tour)) {
    pendingTourSaves.value = [...pendingTourSaves.value, tour]
  }
  visitTour.value = null
  skipQuestionOpen.value = false
  void flush()
}

/** The next line of the phase, or the end of the phase. */
const next = (): void => {
  void flush()
  if (lineIndex.value < lines.value.length - 1) {
    lineIndex.value += 1
    revealAll.value = false
    lineDone.value = false
    return
  }
  const current = phase.value
  const tour = tourOfPhase(current)
  if (current === "tour") {
    localStep.value = "tourDone"
    save("tourDone")
  } else if (current === "closing") {
    finish()
  } else if (tour !== null) {
    finishTour(tour)
  }
}

/**
 * A tap or click in the overlay (or Enter/Space): complete the line, or move on. Never both. Only a
 * `tap` line moves on: a `start` line waits for START BATTLE and a `tab` line for its tab (U2a).
 */
const tap = (): void => {
  if (!shown.value || skipQuestionOpen.value) return
  const current = line.value
  if (current === null) return
  if (!lineDone.value) {
    revealAll.value = true
    return
  }
  if (current.wait === "tap") next()
}

/** The bubble's button on the hero pick line; it waits while a hero change is being saved. */
const ready = (): void => {
  if (!shown.value || skipQuestionOpen.value) return
  if (!lineDone.value || line.value?.wait !== "button") return
  if (usePlayerActions().isPending("hero")) return
  next()
}

const markLineDone = (): void => {
  lineDone.value = true
}

/** Opens "Skip the tutorial?" over the guide (U3). */
const openSkipQuestion = (): void => {
  if (shown.value) skipQuestionOpen.value = true
}

/** Skip's "No": the question closes and the line stays as it was. */
const cancelSkip = (): void => {
  skipQuestionOpen.value = false
}

/** A tab line moves on when its tab is the active one (U2a, FR-054, FR-062). */
const passTabLineWhenItsTabIsOpen = (): void => {
  const current = line.value
  if (!active.value || current === null || current.wait !== "tab") return
  if (current.opensTab === useRunSession().activeTab.value) next()
}

/** Skip's "Yes": ends only the side tour during one (FR-063), otherwise finishes the tutorial. */
const confirmSkip = (): void => {
  const tour = tourOfPhase(phase.value)
  if (tour !== null) finishTour(tour)
  else finish()
}

/**
 * Sends the pending saves, if any (the first tutorial's, then the side tours'). The lobby calls it
 * whenever it mounts (also with no guide on screen); it also runs when the connection returns (see
 * the watcher below).
 */
export const flushTutorialSave = (): void => {
  void flush()
}

/**
 * Picks this visit's side tour, once, as soon as the visit is open, the state is loaded and no run
 * is active (U9, research R18): none while the first tutorial is not finished or the DEV switch is
 * on; otherwise Skills when the selected hero has an unspent point (D6), else Blacksmith when an
 * upgrade material is owned, skipping tours that are done.
 */
const pickVisitTour = (): void => {
  if (!visitOpen.value || visitChecked.value) return
  const game = useGameState()
  if (!game.isReady.value || hasActiveRun.value) return
  visitChecked.value = true
  if (step.value !== "finished" || devOff) {
    visitTour.value = null
    return
  }
  const { state } = game
  visitTour.value = dueTutorialTour(
    toursDone.value,
    hasUnspentPassivePoint(state.heroProgression, state.selectedHeroId),
    hasUpgradeMaterial(state.materials)
  )
}

/** The lobby appears (`NavigationShell` mounts): a new visit, which may pick a side tour. */
export const beginLobbyVisit = (): void => {
  visitOpen.value = true
  visitChecked.value = false
  visitTour.value = null
  pickVisitTour()
}

/**
 * The lobby goes away (`NavigationShell` unmounts): an unfinished side tour is dropped, not done,
 * and starts again from its first line the next time it is due (FR-064).
 */
export const endLobbyVisit = (): void => {
  visitOpen.value = false
  visitTour.value = null
}

/** Forgets the side tours' local state: the visit's tour, the local done list, their saves. */
const clearTourState = (): void => {
  visitTour.value = null
  localToursDone.value = []
  pendingTourSaves.value = []
}

/**
 * The Account screen's "Replay tutorial" (research R13): the server restarts it; on success this
 * device forgets what it reached, the account screen closes and the Battle tab shows the tour.
 */
const replay = async (): Promise<ActionOutcome> => {
  replaying.value = true
  try {
    const outcome = await sendTutorialEvent("restart")
    if (outcome.ok) {
      localStep.value = null
      pendingSave.value = null
      // U7a: the side tours are due again; the visit stays checked, so none starts in this visit.
      clearTourState()
      resetLine()
      skipQuestionOpen.value = false
      useAuth().closeAccountView()
      useRunSession().setActiveTab("battle")
    }
    return outcome
  } finally {
    replaying.value = false
  }
}

/** The fresh-start notice reports whether it is (or may be about to be) open (research R9). */
const setFreshStartOpen = (open: boolean): void => {
  freshStartOpen.value = open
}

// ─── App-lifetime watchers ───────────────────────────────────────────────────

// App-lifetime registration, made once when this module loads (it is never removed), like those of
// usePlayerActions: a new phase starts at its first line, and the first tutorial appearing shows the
// Battle tab (U1a). A side tour never selects a tab: its tab line asks for its own. A phase that
// opens on a tab line whose tab is already active passes it here too (FR-062): the tab-line watcher
// below may run before this reset in the same flush and then see no change.
watch(phase, (current, previous) => {
  resetLine()
  if (previous === "none" && isFirstTutorialPhase(current) && active.value) {
    useRunSession().setActiveTab("battle")
  }
  passTabLineWhenItsTabIsOpen()
})

// App-lifetime registration: a visit whose pick had to wait (the state not loaded yet, or a run
// still active, as behind a resume offer) picks as soon as both allow it (U9).
watch([() => useGameState().isReady.value, hasActiveRun], () => {
  pickVisitTour()
})

// App-lifetime registration: a tour the server's list holds no longer needs the local entry, so a
// later replay on another device (an empty list) makes it due again.
watch(
  () => useGameState().state.tutorialToursDone,
  (serverTours) => {
    const kept = localToursDone.value.filter((tour) => !serverTours.includes(tour))
    if (kept.length !== localToursDone.value.length) localToursDone.value = kept
  }
)

// App-lifetime registration: a tab line moves on when its tab is the active one (U2a, FR-054). The
// line is part of the source, so this also runs when a line becomes current: a tour that starts on
// the tab its tab line asks for passes that line before it is painted (FR-062). The tutorial never
// switches tabs here; the tab button's own handler does.
watch([() => line.value?.id, () => useRunSession().activeTab.value], passTabLineWhenItsTabIsOpen)

// App-lifetime registration: the server moves `tourDone` to `battleStarted` inside the run start.
// The local step follows when the account's run appears, so a `tourDone` save that has not landed
// still leads to the closing after the run (research R5). Keyed on `activeRunRef`, not on `inRun`:
// the start flow applies the start answer and awaits a write before it sets `inRun`, so the phase
// is already `none` by then.
watch(
  () => useGameState().state.activeRunRef !== null,
  (hasRun, hadRun) => {
    if (hasRun && !hadRun && step.value === "tourDone") localStep.value = "battleStarted"
  }
)

// App-lifetime registration: once the server's step is at or past the local one, the local step has
// nothing left to add.
watch([() => useGameState().state.tutorialStep, localStep], ([serverStep, local]) => {
  if (local === null) return
  if (TUTORIAL_STEPS.indexOf(serverStep) >= TUTORIAL_STEPS.indexOf(local)) localStep.value = null
})

// App-lifetime registration: a pending save is sent again when the connection comes back.
watch(
  () => useConnection().status.value,
  (status, previous) => {
    if (status === "online" && previous !== "online") void flush()
  }
)

// App-lifetime registration: an account change forgets what this device reached, the side tour of
// the visit and the side tours' local state and saves (FR-064). The fresh-start flag is left alone:
// it describes the device's notice, not the account.
onStateCleared(() => {
  localStep.value = null
  pendingSave.value = null
  clearTourState()
  resetLine()
  skipQuestionOpen.value = false
})

// ─── The composable ──────────────────────────────────────────────────────────

export const useTutorial = () => ({
  step,
  phase,
  active,
  shown,
  line,
  lineIndex: readonly(lineIndex),
  revealAll: readonly(revealAll),
  lineDone: readonly(lineDone),
  skipQuestionOpen: readonly(skipQuestionOpen),
  replaying: readonly(replaying),
  pendingSave: readonly(pendingSave),
  pendingTourSaves: readonly(pendingTourSaves),
  tap,
  ready,
  markLineDone,
  openSkipQuestion,
  cancelSkip,
  confirmSkip,
  replay,
  setFreshStartOpen,
})

export type UseTutorialApi = ReturnType<typeof useTutorial>
