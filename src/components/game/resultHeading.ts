import type { RunEndOutcome } from "@/types/api"

/** What the result screen's header shows for a server outcome (feature 033, data-model §5). */
export interface ResultHeading {
  badge: string
  title: string
  tone: "victory" | "defeat" | "surrender"
}

/** The neutral badge shown while the end report is still on its way. */
export const SAVING_BADGE = "⏳ SAVING"

const HEADINGS: Record<RunEndOutcome, ResultHeading> = {
  victory: { badge: "★ VICTORY!", title: "Stage Cleared", tone: "victory" },
  death: { badge: "☠ RUN ENDED", title: "Battle Report", tone: "defeat" },
  surrender: { badge: "🏳 SURRENDERED", title: "Battle Report", tone: "surrender" },
}

export const resultHeadingOf = (outcome: RunEndOutcome): ResultHeading => HEADINGS[outcome]
