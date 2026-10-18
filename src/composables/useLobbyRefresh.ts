import { watch } from "vue"
import { refresh, useGameState } from "@/composables/useGameState"
import { useConnection } from "@/composables/useConnection"
import { useRunSession } from "@/composables/useRunSession"

// Shows what another device changed (feature 007, Story 1 AC 4 and Story 5 AC 1). The lobby
// refreshes when the Home view appears, when the page becomes visible or gets focus, and every 15
// seconds (FR-014c). All four call `refreshLobby`, which decides whether a request is worth sending.

/**
 * Two refreshes are never closer than this. It joins `focus` and `visibilitychange`, which fire
 * together when a tab comes back, and a Home view that appears right after the state loaded.
 */
const MIN_GAP_MS = 2000

/** The lobby also refreshes on this interval; `refreshLobby` skips it when it isn't worth a request. */
const REFRESH_INTERVAL_MS = 15000

let inFlight: Promise<void> | null = null
let lastStartedAt = Number.NEGATIVE_INFINITY
let lastLoadedAt = Number.NEGATIVE_INFINITY
let trailingTimer: ReturnType<typeof setTimeout> | null = null

const cancelTrailingRefresh = (): void => {
  if (trailingTimer === null) return
  clearTimeout(trailingTimer)
  trailingTimer = null
}

/**
 * A call that only the gap held back must not be lost: one refresh runs when the gap ends, so a
 * change made on another device is still shown (Story 1 AC 4) without a request storm.
 */
const scheduleTrailingRefresh = (): void => {
  if (trailingTimer !== null) return
  const waitMs = Math.max(0, lastStartedAt + MIN_GAP_MS - Date.now())
  trailingTimer = setTimeout(() => {
    trailingTimer = null
    void refreshLobby()
  }, waitMs)
}

const isPageVisible = (): boolean =>
  typeof document === "undefined" || document.visibilityState !== "hidden"

/**
 * `GET /player/state` for the lobby. Skipped during a run, before the first load, while not
 * online, while the page is hidden and while a request is in flight. A call inside the minimum
 * gap waits for one trailing refresh at the gap's end. Failures are ignored: the lobby keeps what
 * it shows and the shared load-failed flag stays as it was (the next trigger tries again).
 */
export const refreshLobby = (): Promise<void> => {
  if (inFlight !== null) return inFlight
  if (useRunSession().inRun.value) return Promise.resolve()
  if (!useGameState().isReady.value) return Promise.resolve()
  if (useConnection().status.value !== "online") return Promise.resolve()
  if (!isPageVisible()) return Promise.resolve()
  // A state that was just loaded is fresh: nothing to catch up on, so no trailing refresh either.
  if (Date.now() - lastLoadedAt < MIN_GAP_MS) return Promise.resolve()
  if (Date.now() - lastStartedAt < MIN_GAP_MS) {
    scheduleTrailingRefresh()
    return Promise.resolve()
  }

  cancelTrailingRefresh()
  lastStartedAt = Date.now()
  inFlight = refresh({ background: true })
    .then(() => undefined)
    .catch(() => undefined)
    .finally(() => {
      inFlight = null
    })
  return inFlight
}

/** App calls this once: the `visibilitychange` and `focus` triggers and the interval. Returns the remover. */
export const installLobbyRefresh = (): (() => void) => {
  const handleVisibility = (): void => {
    if (isPageVisible()) void refreshLobby()
  }
  const handleFocus = (): void => {
    void refreshLobby()
  }
  const intervalId = setInterval(() => void refreshLobby(), REFRESH_INTERVAL_MS)
  document.addEventListener("visibilitychange", handleVisibility)
  window.addEventListener("focus", handleFocus)
  // A state that was just loaded is fresh: the Home view appearing next must not fetch it again.
  const stopWatchingReady = watch(useGameState().isReady, (isReady) => {
    if (isReady) lastLoadedAt = Date.now()
  })

  return (): void => {
    document.removeEventListener("visibilitychange", handleVisibility)
    window.removeEventListener("focus", handleFocus)
    clearInterval(intervalId)
    stopWatchingReady()
    cancelTrailingRefresh()
    inFlight = null
    lastStartedAt = Number.NEGATIVE_INFINITY
    lastLoadedAt = Number.NEGATIVE_INFINITY
  }
}
