// One typed function per admin endpoint (feature 024, contracts/admin-api.md).
import { apiRequest } from "@/api/client"
import type { ApiResult } from "@/api/client"
import type {
  AdminChangeRequest,
  AdminHistoryResponse,
  AdminPlayerView,
  AdminStatusResponse,
} from "@/types/admin"

export const getAdminStatus = (): Promise<ApiResult<AdminStatusResponse>> =>
  apiRequest<AdminStatusResponse>("GET", "/admin/status", { auth: true })

/** The query goes in the body, never in the URL: an email must not reach access logs (FR-018). */
export const findPlayer = (query: string): Promise<ApiResult<AdminPlayerView>> =>
  apiRequest<AdminPlayerView>("POST", "/admin/players/find", { auth: true, body: { query } })

/**
 * One change to a player (currencies now; items in a later task). The request carries its own
 * `requestId`, so a repeat after a lost answer applies once on the server.
 */
export const applyAdminChange = (
  accountId: string,
  request: AdminChangeRequest
): Promise<ApiResult<AdminPlayerView>> =>
  apiRequest<AdminPlayerView>("POST", `/admin/players/${accountId}/changes`, {
    auth: true,
    body: request,
  })

/**
 * One page of a player's admin changes, newest first. `before` is the `nextBefore` of the page
 * above it; the first page sends no query.
 */
export const getAdminHistory = (
  accountId: string,
  before?: number
): Promise<ApiResult<AdminHistoryResponse>> =>
  apiRequest<AdminHistoryResponse>(
    "GET",
    `/admin/players/${accountId}/history${before === undefined ? "" : `?before=${before}`}`,
    { auth: true }
  )
