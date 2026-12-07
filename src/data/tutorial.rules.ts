import { MATERIAL_IDS } from "@/data/materials.config"
import type { MaterialCounts } from "@/types/material"
import type { TutorialEvent, TutorialPhase, TutorialStep, TutorialTour } from "@/types/tutorial"

// Feature 044 (contracts/server-api.md S5): pure tutorial rules shared by the client and the server.
// No Phaser, Vue or DOM.

/** The steps in order: later entries are further along. */
export const TUTORIAL_STEPS: readonly TutorialStep[] = Object.freeze([
  "notStarted",
  "tourDone",
  "battleStarted",
  "finished",
] as const)

const TUTORIAL_EVENTS: readonly TutorialEvent[] = Object.freeze([
  "tourDone",
  "finish",
  "restart",
  "skillsTourDone",
  "blacksmithTourDone",
] as const)

/** The side tours in the order they are offered (Skills first). */
export const TUTORIAL_TOURS: readonly TutorialTour[] = Object.freeze([
  "skills",
  "blacksmith",
] as const)

/** The event that marks each tour done. */
export const TOUR_DONE_EVENTS: Readonly<Record<TutorialTour, TutorialEvent>> = Object.freeze({
  skills: "skillsTourDone",
  blacksmith: "blacksmithTourDone",
})

export const isTutorialTour = (value: unknown): value is TutorialTour =>
  typeof value === "string" && (TUTORIAL_TOURS as readonly string[]).includes(value)

export const isTutorialStep = (value: unknown): value is TutorialStep =>
  typeof value === "string" && (TUTORIAL_STEPS as readonly string[]).includes(value)

export const isTutorialEvent = (value: unknown): value is TutorialEvent =>
  typeof value === "string" && (TUTORIAL_EVENTS as readonly string[]).includes(value)

/**
 * `tourDone` turns only `notStarted` into `tourDone`; `finish` ends it; `restart` begins again.
 * Revision 1: the two tour events leave the step unchanged.
 */
export const applyTutorialEvent = (step: TutorialStep, event: TutorialEvent): TutorialStep => {
  if (event === "finish") return "finished"
  if (event === "restart") return "notStarted"
  if (event === "tourDone") return step === "notStarted" ? "tourDone" : step
  return step
}

/** The side tours of `tours` in TUTORIAL_TOURS order, once each. */
const orderedTours = (tours: readonly TutorialTour[]): TutorialTour[] =>
  TUTORIAL_TOURS.filter((tour) => tours.includes(tour))

/** `restart` empties the list; a tour event adds its tour; anything else returns it unchanged. */
export const applyTutorialToursEvent = (
  toursDone: readonly TutorialTour[],
  event: TutorialEvent
): TutorialTour[] => {
  if (event === "restart") return []
  const finishedTour = TUTORIAL_TOURS.find((tour) => TOUR_DONE_EVENTS[tour] === event)
  if (finishedTour === undefined) return orderedTours(toursDone)
  return orderedTours([...toursDone, finishedTour])
}

/** Client read of the DTO field: not an array gives every tour (treated as done). */
export const toursDoneFromDto = (value: unknown): TutorialTour[] => {
  if (!Array.isArray(value)) return [...TUTORIAL_TOURS]
  return TUTORIAL_TOURS.filter((tour) => value.includes(tour))
}

/** The union of two lists, in TUTORIAL_TOURS order. */
export const mergeToursDone = (
  first: readonly TutorialTour[],
  second: readonly TutorialTour[]
): TutorialTour[] => orderedTours([...first, ...second])

/** True when any upgrade material has a count above 0. */
export const hasUpgradeMaterial = (materials: MaterialCounts): boolean =>
  MATERIAL_IDS.some((materialId) => (materials[materialId] ?? 0) > 0)

/** True when the selected hero has an unspent passive point; other heroes do not count. */
export const hasUnspentPassivePoint = (
  heroProgression: Partial<Record<string, { passivePoints: number }>>,
  selectedHeroId: string
): boolean => (heroProgression[selectedHeroId]?.passivePoints ?? 0) > 0

/** The side tour a lobby visit should play: Skills first, then Blacksmith, else null. */
export const dueTutorialTour = (
  toursDone: readonly TutorialTour[],
  hasUnspentPoint: boolean,
  hasMaterial: boolean
): TutorialTour | null => {
  if (hasUnspentPoint && !toursDone.includes("skills")) return "skills"
  if (hasMaterial && !toursDone.includes("blacksmith")) return "blacksmith"
  return null
}

/** A run start turns `tourDone` into `battleStarted`; any other step is returned unchanged. */
export const tutorialStepAfterRunStart = (step: TutorialStep): TutorialStep =>
  step === "tourDone" ? "battleStarted" : step

/** The later of two steps in `TUTORIAL_STEPS` order; null counts as earliest. */
export const laterTutorialStep = (
  first: TutorialStep,
  second: TutorialStep | null
): TutorialStep => {
  if (second === null) return first
  return TUTORIAL_STEPS.indexOf(second) > TUTORIAL_STEPS.indexOf(first) ? second : first
}

/** What the guide is doing: nothing when finished or while a run is active. */
export const tutorialPhase = (step: TutorialStep, hasActiveRun: boolean): TutorialPhase => {
  if (step === "finished" || hasActiveRun) return "none"
  if (step === "notStarted") return "tour"
  if (step === "tourDone") return "startBattle"
  return "closing"
}

/** The first tutorial's phase when it is not "none"; otherwise the visit's tour while no run is active. */
export const tutorialPhaseWithTour = (
  step: TutorialStep,
  hasActiveRun: boolean,
  visitTour: TutorialTour | null
): TutorialPhase => {
  const phase = tutorialPhase(step, hasActiveRun)
  if (phase !== "none" || step !== "finished" || hasActiveRun || visitTour === null) return phase
  return visitTour === "skills" ? "skillsTour" : "blacksmithTour"
}

/** Letters on screen after `elapsedMs`: floor(elapsed x speed / 1000), within 0..length. */
export const visibleLetterCount = (
  elapsedMs: number,
  lettersPerSecond: number,
  length: number
): number => {
  if (!Number.isFinite(elapsedMs) || elapsedMs <= 0) return 0
  const letters = Math.floor((elapsedMs * lettersPerSecond) / 1000)
  return Math.min(Math.max(letters, 0), length)
}
