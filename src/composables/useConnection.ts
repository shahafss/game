import { computed, ref } from "vue"
import { apiRequest } from "@/api/client"
import type { ApiResult } from "@/api/client"

// Connection status for the whole game (feature 007, research R9). The game requires a connection:
// the lobby disables its actions and a run pauses while the status is not "online".
// Shared by every caller, like useGameState. `App` calls `installConnection()` once.

export type ConnectionStatus = "online" | "offline" | "server-unreachable"

/** The result of any API call; `reportResult` reads only what it says about reachability. */
export type ApiOutcome = ApiResult<unknown>

const UNREACHABLE_STATUSES: readonly number[] = [502, 503, 504]

const browserOnline = ref(typeof navigator === "undefined" ? true : navigator.onLine !== false)
const serverUnreachable = ref(false)

const status = computed<ConnectionStatus>(() => {
  if (!browserOnline.value) return "offline"
  return serverUnreachable.value ? "server-unreachable" : "online"
})

/**
 * Feeds the outcome of an API call into the status. A network error, a timeout or a 502, 503 or
 * 504 means the server cannot be reached. Any answer from the server, a refusal included, means
 * it can. "No server configured" says nothing about reachability.
 */
const reportResult = (outcome: ApiOutcome): void => {
  if (outcome.ok) {
    serverUnreachable.value = false
    return
  }
  const { error } = outcome
  switch (error.kind) {
    case "unreachable":
    case "timeout":
      serverUnreachable.value = true
      return
    case "api":
      serverUnreachable.value = UNREACHABLE_STATUSES.includes(error.status)
      return
    case "offline":
    case "disabled":
      return
  }
}

/** Probes `GET /health` and returns the resulting status. For the "Retry" buttons. */
const retry = async (): Promise<ConnectionStatus> => {
  reportResult(await apiRequest<unknown>("GET", "/health"))
  return status.value
}

/**
 * Starts following the browser's online and offline events and reads the current state. Returns
 * the disposer that removes both listeners (safe to call twice).
 */
export const installConnection = (target: Window = window): (() => void) => {
  browserOnline.value = target.navigator.onLine !== false
  const handleOnline = (): void => {
    browserOnline.value = true
    // The browser coming back says nothing about the server: the next call will tell.
    serverUnreachable.value = false
  }
  const handleOffline = (): void => {
    browserOnline.value = false
  }
  target.addEventListener("online", handleOnline)
  target.addEventListener("offline", handleOffline)
  let disposed = false
  return () => {
    if (disposed) return
    disposed = true
    target.removeEventListener("online", handleOnline)
    target.removeEventListener("offline", handleOffline)
  }
}

export const useConnection = () => ({ status, reportResult, retry })

export type UseConnectionApi = ReturnType<typeof useConnection>
