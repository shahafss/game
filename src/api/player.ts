// One typed function per player endpoint (contracts/player-api.md, contracts/client-state.md).
import { apiRequest } from "@/api/client"
import type { ApiResult } from "@/api/client"
import type {
  PlayerAction,
  PlayerActionRequest,
  PlayerActionResponse,
  PlayerStateDto,
} from "@/types/api"

export const getPlayerState = (): Promise<ApiResult<PlayerStateDto>> =>
  apiRequest<PlayerStateDto>("GET", "/player/state", { auth: true })

/**
 * Sends one action. Reuse `requestId` when the same attempt is sent again, so the server answers
 * with the stored result instead of applying the action twice.
 */
export const sendAction = (
  requestId: string,
  action: PlayerAction
): Promise<ApiResult<PlayerActionResponse>> => {
  const body: PlayerActionRequest = { requestId, action }
  return apiRequest<PlayerActionResponse>("POST", "/player/actions", { body, auth: true })
}
