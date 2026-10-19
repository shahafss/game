// Player-facing text for the run lifecycle (feature 007, research R6, contracts/client-state.md).
// Raw server text is never displayed. Pure: types only.
import type { RunNotResumableReason } from "@/types/api"

export const RUN_MESSAGES = {
  /** A claim, ping or end was answered "not active" while the run was still going. */
  endedElsewhere: "This run was ended on another device.",
  /** The end report could not be delivered within 15 seconds; it keeps being sent. */
  resultsDeferred: "Your last run will be saved when the connection is back.",
  /** The deferred end report finally reached the server. */
  resultsSaved: "Your last run's results were saved.",
  /** The server no longer had the run when its end report arrived. */
  resultsExpired: "Your last run expired before its results could be saved.",
  /** A claim or end report was given up on after repeated server errors. */
  resultsPartlyLost: "Some results from your last run couldn't be saved.",
} as const

const NOT_RESUMABLE_MESSAGES: Record<RunNotResumableReason, string> = {
  ended: "That run has already ended.",
  abandoned: RUN_MESSAGES.endedElsewhere,
  expired: "That run expired after 24 hours without activity.",
  other_device: "That run belongs to another device.",
}

export const notResumableMessage = (reason: RunNotResumableReason): string =>
  NOT_RESUMABLE_MESSAGES[reason]
