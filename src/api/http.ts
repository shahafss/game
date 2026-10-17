// Axios instance, interceptors and the single-flight token refresh (research R10).
// Pure HTTP code: useAuth injects the TokenStore and the session-ended callback via configureApi.
import axios from "axios"
import type { AxiosAdapter, AxiosInstance, AxiosResponse } from "axios"
import { buildTokenSet } from "@/api/tokenSet"
import type { ApiErrorBody, ApiErrorCode, TokenPairResponse } from "@/types/api"
import type { TokenSetV1, TokenStore } from "@/types/auth"

export type ApiFailure =
  | { kind: "disabled" }
  | { kind: "offline" }
  | { kind: "timeout" }
  | { kind: "unreachable" }
  | {
      kind: "api"
      status: number
      body: ApiErrorBody
      /** The `Retry-After` header of a 429, in seconds, when the server sent a usable one. */
      retryAfterSeconds?: number
    }

export type ApiResult<T> = { ok: true; data: T } | { ok: false; error: ApiFailure }

export type EndedSessionCode = "SESSION_INVALID" | "SESSION_EXPIRED"
export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE"
/** `true` uses the TokenStore; `{ accessToken }` is an explicit token (no refresh, no retry). */
export type AuthMode = true | { accessToken: string }

export interface ApiConfig {
  tokenStore: TokenStore
  onSessionEnded: (code: EndedSessionCode) => void
  /** Documented injection point for tests; production uses Axios's default adapter. */
  adapter?: AxiosAdapter
  /**
   * The install's device key, sent as `X-Device-Key` on `/player`, `/runs` and `/dev` requests
   * (feature 007, research R6).
   * A provider keeps this module free of `usePersistence`; `null` means "no key yet".
   */
  deviceKeyProvider?: () => string | null
}

export interface SendOptions {
  method: HttpMethod
  path: string
  body?: unknown
  auth?: AuthMode
  signal?: AbortSignal
}

export type RefreshOutcome = { ok: true; tokens: TokenSetV1 } | { ok: false; error: ApiFailure }

declare module "axios" {
  interface AxiosRequestConfig {
    authMode?: AuthMode
    /** The call's deadline signal, shared by the lock wait, refresh, request and retry. */
    deadlineSignal?: AbortSignal
    retried?: boolean
    /** Refresh token of the set this request was sent with. */
    sentRefreshToken?: string | null
  }
}

const DEVICE_KEY_HEADER = "X-Device-Key"
// The server allows the header (CORS) and checks it only on these routes, so nothing else sends it.
const DEVICE_KEY_PATH = /^\/(player|runs|dev)(?:[/?#]|$)/
const REQUEST_TIMEOUT_MS = 10_000
const EARLY_REFRESH_WINDOW_MS = 30_000
const REFRESH_LOCK_NAME = "gem-survivor-refresh"
const UNREACHABLE_STATUSES: readonly number[] = [502, 503, 504]

const KNOWN_ERROR_CODES: Record<ApiErrorCode, true> = {
  VALIDATION_FAILED: true,
  EMAIL_TAKEN: true,
  INVALID_CREDENTIALS: true,
  TOKEN_EXPIRED: true,
  SESSION_INVALID: true,
  SESSION_EXPIRED: true,
  NOT_GUEST: true,
  RATE_LIMITED: true,
  INTERNAL: true,
  RUN_ACTIVE: true,
  RUN_NOT_RESUMABLE: true,
  RUN_NOT_ACTIVE: true,
  RUN_OTHER_DEVICE: true,
  CLAIM_REFUSED: true,
  NOT_ENOUGH_DIAMONDS: true,
  NOT_ENOUGH_POINTS: true,
  ITEM_NOT_FOUND: true,
  ITEM_IN_RUN: true,
  NODE_LOCKED: true,
  STAGE_LOCKED: true,
  MAX_LEVEL: true,
  INVALID_ACTION: true,
}

const UNEXPECTED_BODY: ApiErrorBody = { code: "INTERNAL", message: "Unexpected response" }

/** Thrown by the interceptors to end a call with a ready-made failure. */
class ApiFailureError extends Error {
  readonly failure: ApiFailure
  constructor(failure: ApiFailure) {
    super("API failure")
    this.failure = failure
  }
}

interface ApiState {
  instance: AxiosInstance
  tokenStore: TokenStore
  onSessionEnded: (code: EndedSessionCode) => void
  baseUrl: string
  deviceKeyProvider: (() => string | null) | null
  refreshInFlight: Promise<RefreshOutcome> | null
  endingSessions: Map<string, Promise<void>>
}

let state: ApiState | null = null

const isApiErrorBody = (value: unknown): value is ApiErrorBody => {
  if (typeof value !== "object" || value === null) return false
  const candidate = value as Record<string, unknown>
  return (
    typeof candidate.code === "string" &&
    candidate.code in KNOWN_ERROR_CODES &&
    typeof candidate.message === "string"
  )
}

const parseRetryAfter = (value: unknown): number | undefined => {
  const seconds = typeof value === "string" || typeof value === "number" ? Number(value) : NaN
  return Number.isFinite(seconds) && seconds >= 0 ? seconds : undefined
}

const isEndedSessionCode = (code: string | undefined): code is EndedSessionCode =>
  code === "SESSION_INVALID" || code === "SESSION_EXPIRED"

const isOffline = (): boolean => typeof navigator !== "undefined" && navigator.onLine === false

const sessionInvalidFailure = (): ApiFailure => ({
  kind: "api",
  status: 401,
  body: { code: "SESSION_INVALID", message: "No session" },
})

export const toApiFailure = (error: unknown, signal?: AbortSignal): ApiFailure => {
  if (error instanceof ApiFailureError) return error.failure
  if (signal?.aborted) return { kind: "timeout" }
  if (axios.isAxiosError(error)) {
    if (error.response) {
      const { status, data, headers } = error.response
      if (UNREACHABLE_STATUSES.includes(status)) return { kind: "unreachable" }
      const body = isApiErrorBody(data) ? data : UNEXPECTED_BODY
      const retryAfterSeconds = parseRetryAfter(headers?.["retry-after"])
      return retryAfterSeconds === undefined
        ? { kind: "api", status, body }
        : { kind: "api", status, body, retryAfterSeconds }
    }
    if (error.code === "ECONNABORTED" || error.code === "ETIMEDOUT") return { kind: "timeout" }
    return isOffline() ? { kind: "offline" } : { kind: "unreachable" }
  }
  return { kind: "api", status: 0, body: UNEXPECTED_BODY }
}

export const isApiEnabled = (): boolean => state !== null && state.baseUrl !== ""

/**
 * Ends the session behind `usedRefreshToken` once: clears the TokenStore, then calls
 * onSessionEnded. A null token means "the store was already empty". A store that now holds a
 * different set belongs to a newer sign-in and is left alone.
 */
const endSession = (
  current: ApiState,
  code: EndedSessionCode,
  usedRefreshToken: string | null
): Promise<void> => {
  const key = usedRefreshToken ?? ""
  const running = current.endingSessions.get(key)
  if (running) return running
  const work = (async () => {
    if (usedRefreshToken !== null) {
      const stored = await current.tokenStore.load()
      if (stored === null || stored.refreshToken !== usedRefreshToken) return
      await current.tokenStore.clear()
    }
    current.onSessionEnded(code)
  })().finally(() => {
    current.endingSessions.delete(key)
  })
  current.endingSessions.set(key, work)
  return work
}

const raceAbort = <T>(work: Promise<T>, signal: AbortSignal | undefined, onAbort: () => T) => {
  if (!signal) return work
  let listener: (() => void) | null = null
  const aborted = new Promise<T>((resolve) => {
    listener = () => resolve(onAbort())
    if (signal.aborted) listener()
    else signal.addEventListener("abort", listener, { once: true })
  })
  return Promise.race([work, aborted]).finally(() => {
    if (listener) signal.removeEventListener("abort", listener)
  })
}

const performRefresh = async (
  current: ApiState,
  staleRefreshToken: string | undefined,
  signal: AbortSignal | undefined
): Promise<RefreshOutcome> => {
  const stored = await current.tokenStore.load()
  if (stored === null) {
    // Another tab signed out (or a clear raced this call).
    await endSession(current, "SESSION_INVALID", null)
    return { ok: false, error: sessionInvalidFailure() }
  }
  // Another tab already rotated the token: use its set and make no request.
  if (staleRefreshToken !== undefined && stored.refreshToken !== staleRefreshToken) {
    return { ok: true, tokens: stored }
  }
  const result = await sendRequest<TokenPairResponse>({
    method: "POST",
    path: "/auth/refresh",
    body: { refreshToken: stored.refreshToken },
    signal,
  })
  if (!result.ok) {
    const { error } = result
    if (error.kind === "api" && isEndedSessionCode(error.body.code)) {
      await endSession(current, error.body.code, stored.refreshToken)
    }
    return result
  }
  const tokens = buildTokenSet(result.data)
  await current.tokenStore.save(tokens)
  return { ok: true, tokens }
}

/**
 * Single-flight refresh: one in-tab promise, wrapped in a Web Lock when available so other tabs
 * serialize too. Once it holds the lock it re-reads the store. Never throws.
 */
export const refreshTokens = (
  options: { staleRefreshToken?: string; signal?: AbortSignal } = {}
): Promise<RefreshOutcome> => {
  const current = state
  if (current === null) return Promise.resolve({ ok: false, error: { kind: "disabled" } })
  if (current.refreshInFlight) return current.refreshInFlight
  const { staleRefreshToken, signal } = options
  const attempt = () => performRefresh(current, staleRefreshToken, signal)
  const guarded = async (): Promise<RefreshOutcome> => {
    try {
      if (typeof navigator !== "undefined" && navigator.locks) {
        return await navigator.locks.request(REFRESH_LOCK_NAME, { signal }, attempt)
      }
      return await attempt()
    } catch (error) {
      return { ok: false, error: toApiFailure(error, signal) }
    }
  }
  const flight = raceAbort<RefreshOutcome>(guarded(), signal, () => ({
    ok: false,
    error: { kind: "timeout" },
  })).finally(() => {
    if (current.refreshInFlight === flight) current.refreshInFlight = null
  })
  current.refreshInFlight = flight
  return flight
}

const installInterceptors = (current: ApiState): void => {
  const { instance, tokenStore } = current

  instance.interceptors.request.use(async (config) => {
    if (DEVICE_KEY_PATH.test(config.url ?? "")) {
      const deviceKey = current.deviceKeyProvider?.() ?? null
      if (deviceKey !== null) config.headers.set(DEVICE_KEY_HEADER, deviceKey)
    }
    const mode = config.authMode
    if (mode === undefined) return config
    if (mode !== true) {
      config.headers.set("Authorization", `Bearer ${mode.accessToken}`)
      return config
    }
    const stored = await tokenStore.load()
    if (stored === null) {
      await endSession(current, "SESSION_INVALID", null)
      throw new ApiFailureError(sessionInvalidFailure())
    }
    let tokens = stored
    const expiresInMs = Date.parse(stored.accessTokenExpiresAt) - Date.now()
    if (expiresInMs < EARLY_REFRESH_WINDOW_MS) {
      const refreshed = await refreshTokens({
        staleRefreshToken: stored.refreshToken,
        signal: config.deadlineSignal,
      })
      if (!refreshed.ok) throw new ApiFailureError(refreshed.error)
      tokens = refreshed.tokens
    }
    config.sentRefreshToken = tokens.refreshToken
    config.headers.set("Authorization", `Bearer ${tokens.accessToken}`)
    return config
  })

  instance.interceptors.response.use(undefined, async (error: unknown) => {
    if (!axios.isAxiosError(error) || !error.config || error.config.authMode !== true) {
      throw error
    }
    const { config } = error
    const code = isApiErrorBody(error.response?.data) ? error.response.data.code : undefined
    if (error.response?.status !== 401) throw error

    if (code === "TOKEN_EXPIRED" && !config.retried) {
      config.retried = true
      const refreshed = await refreshTokens({
        staleRefreshToken: config.sentRefreshToken ?? undefined,
        signal: config.deadlineSignal,
      })
      if (!refreshed.ok) throw new ApiFailureError(refreshed.error)
      return instance.request(config)
    }
    if (isEndedSessionCode(code)) {
      await endSession(current, code, config.sentRefreshToken ?? null)
    }
    throw error
  })
}

export const configureApi = (config: ApiConfig): void => {
  const baseUrl = (import.meta.env.VITE_API_BASE_URL ?? "").trim().replace(/\/+$/, "")
  const instance = axios.create({
    baseURL: baseUrl,
    timeout: REQUEST_TIMEOUT_MS,
    headers: { "Content-Type": "application/json" },
    ...(config.adapter ? { adapter: config.adapter } : {}),
  })
  const next: ApiState = {
    instance,
    tokenStore: config.tokenStore,
    onSessionEnded: config.onSessionEnded,
    baseUrl,
    deviceKeyProvider: config.deviceKeyProvider ?? null,
    refreshInFlight: null,
    endingSessions: new Map(),
  }
  installInterceptors(next)
  state = next
}

/** One request through the interceptors, mapped to an ApiResult. Never throws. */
export const sendRequest = async <T>(options: SendOptions): Promise<ApiResult<T>> => {
  const current = state
  if (current === null || current.baseUrl === "") return { ok: false, error: { kind: "disabled" } }
  try {
    const response: AxiosResponse<T> = await current.instance.request<T>({
      method: options.method,
      url: options.path,
      data: options.body,
      authMode: options.auth,
      deadlineSignal: options.signal,
      signal: options.signal,
    })
    return { ok: true, data: (response.status === 204 ? undefined : response.data) as T }
  } catch (error) {
    return { ok: false, error: toApiFailure(error, options.signal) }
  }
}
