import { devClaimDebugItem, devGrant, devReset } from "@/api/runs"
import type { ApiResult } from "@/api/client"
import { applyServerState, getStateEpoch, mergeRunGrant } from "@/composables/useGameState"
import type { DevClaimDebugItemRequest, DevGrantRequest, PlayerStateDto } from "@/types/api"

// Development tools (feature 007, research R13, contracts/client-state.md "useDevTools"). They call
// the server's /dev/* endpoints, which exist only when the server runs with dev tools on, and
// apply the answer. Callers gate them behind `import.meta.env.DEV`; nothing here retries.

const warnDevFailure = (action: string, result: ApiResult<unknown>): void => {
  if (result.ok) return
  console.warn("[dev tools] " + action + " failed", result.error)
}

/** Applies the state of a dev answer unless the account changed while the request was out. */
const applyDevState = async (
  action: string,
  request: () => Promise<ApiResult<PlayerStateDto>>
): Promise<boolean> => {
  const epoch = getStateEpoch()
  try {
    const result = await request()
    warnDevFailure(action, result)
    if (!result.ok || epoch !== getStateEpoch()) return false
    return applyServerState(result.data)
  } catch (error) {
    console.warn("[dev tools] " + action + " failed", error)
    return false
  }
}

const grant = (request: DevGrantRequest): Promise<boolean> =>
  applyDevState("grant", () => devGrant(request))

const reset = (): Promise<boolean> => applyDevState("reset", () => devReset())

/**
 * Asks the server for one debug item of the run, once. A debug claim has no index, so a resend
 * would create a second item: there is no queue and no retry, and a failure is a console warning.
 */
const claimDebugItem = async (runId: string, item: DevClaimDebugItemRequest): Promise<void> => {
  const epoch = getStateEpoch()
  try {
    const result = await devClaimDebugItem(runId, item)
    warnDevFailure("claim debug item", result)
    if (!result.ok || result.data.repeat || epoch !== getStateEpoch()) return
    mergeRunGrant(result.data.items, result.data.gold, result.data.diamonds, result.data.materials)
  } catch (error) {
    console.warn("[dev tools] claim debug item failed", error)
  }
}

export const useDevTools = () => ({ grant, reset, claimDebugItem })
