// One typed function per run endpoint (contracts/player-api.md, contracts/client-state.md), plus
// the development-only /dev/* endpoints (research R13). The server refuses /dev/* unless its dev
// module is active.
import { apiRequest } from "@/api/client"
import type { ApiResult } from "@/api/client"
import type {
  AbandonRunRequest,
  AbandonRunResponse,
  DevClaimDebugItemRequest,
  DevGrantRequest,
  EndRunRequest,
  EndRunResponse,
  PlayerStateDto,
  ResumeRunResponse,
  RunClaim,
  RunClaimResponse,
  StartRunRequest,
  StartRunResponse,
} from "@/types/api"

const runPath = (runId: string, action: string): string =>
  `/runs/${encodeURIComponent(runId)}/${action}`

export const startRun = (request: StartRunRequest): Promise<ApiResult<StartRunResponse>> =>
  apiRequest<StartRunResponse>("POST", "/runs", { body: request, auth: true })

export const claimLoot = (runId: string, claim: RunClaim): Promise<ApiResult<RunClaimResponse>> =>
  apiRequest<RunClaimResponse>("POST", runPath(runId, "claims"), { body: claim, auth: true })

export const pingRun = (runId: string): Promise<ApiResult<void>> =>
  apiRequest<void>("POST", runPath(runId, "ping"), { auth: true })

export const resumeRun = (runId: string): Promise<ApiResult<ResumeRunResponse>> =>
  apiRequest<ResumeRunResponse>("POST", runPath(runId, "resume"), { auth: true })

export const endRun = (runId: string, request: EndRunRequest): Promise<ApiResult<EndRunResponse>> =>
  apiRequest<EndRunResponse>("POST", runPath(runId, "end"), { body: request, auth: true })

export const abandonRun = (
  runId: string,
  request: AbandonRunRequest
): Promise<ApiResult<AbandonRunResponse>> =>
  apiRequest<AbandonRunResponse>("POST", runPath(runId, "abandon"), { body: request, auth: true })

// ─── Development only ────────────────────────────────────────────────────────

export const devGrant = (request: DevGrantRequest): Promise<ApiResult<PlayerStateDto>> =>
  apiRequest<PlayerStateDto>("POST", "/dev/player/grant", { body: request, auth: true })

export const devReset = (): Promise<ApiResult<PlayerStateDto>> =>
  apiRequest<PlayerStateDto>("POST", "/dev/player/reset", { auth: true })

export const devClaimDebugItem = (
  runId: string,
  item: DevClaimDebugItemRequest
): Promise<ApiResult<RunClaimResponse>> =>
  apiRequest<RunClaimResponse>("POST", `/dev/runs/${encodeURIComponent(runId)}/claim-debug-item`, {
    body: item,
    auth: true,
  })
