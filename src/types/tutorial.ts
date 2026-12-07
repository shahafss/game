// Feature 044 (data-model.md section 2): shared tutorial types. Type-only; the server imports them too.

export type TutorialStep = "notStarted" | "tourDone" | "battleStarted" | "finished"
export type TutorialEvent =
  "tourDone" | "finish" | "restart" | "skillsTourDone" | "blacksmithTourDone"

/** The one-time side tours, in the order they are offered (Skills first). */
export type TutorialTour = "skills" | "blacksmith"

/** What the guide is doing now. `none`: no guide (finished, or waiting for a run to end). */
export type TutorialPhase =
  "tour" | "startBattle" | "closing" | "skillsTour" | "blacksmithTour" | "none"

/** The lobby tabs a line can show on. */
export type TutorialTab = "battle" | "character" | "skills" | "blacksmith"

/** The things a line can light; the value of `data-tutorial-target`. */
export type TutorialTarget =
  | "currencies"
  | "heroes"
  | "stage"
  | "tabs"
  | "start"
  | "tabCharacter"
  | "tabSkills"
  | "tabBlacksmith"
  | "characterSlots"
  | "characterPower"
  | "characterStats"
  | "characterInventory"
  | "skillsPoints"
  | "skillsTree"
  | "blacksmithModes"
  | "blacksmithInventory"
  | "blacksmithAnvil"

/** What moves a line on: a tap, the bubble's button, START BATTLE, or opening a tab. */
export type TutorialLineWait = "tap" | "button" | "start" | "tab"

export interface TutorialLine {
  /** Stable id, unique in the script (for tests and `data-line-id`). */
  id: string
  text: string
  /** The thing lit while the line shows; null dims the whole lobby. */
  target: TutorialTarget | null
  wait: TutorialLineWait
  /** True when the player may use the lit thing during this line. */
  interactive: boolean
  /** The lobby tab the line shows on; null: any tab (only `wait: "tab"` lines). */
  tab: TutorialTab | null
  /** `wait: "tab"` lines: the tab the player must open. Null on every other line. */
  opensTab: TutorialTab | null
}

export type TutorialScript = Record<Exclude<TutorialPhase, "none">, readonly TutorialLine[]>
