// Shared fakes for the API layer specs: an in-memory TokenStore and a scripted Axios adapter.
import { AxiosError, AxiosHeaders } from "axios"
import type { AxiosAdapter, AxiosResponse, InternalAxiosRequestConfig } from "axios"
import type { TokenSetV1, TokenStore } from "@/types/auth"

export interface FakeTokenStore extends TokenStore {
  current: TokenSetV1 | null
  pending: string[]
  /** Order of mutating calls, for write-order assertions. */
  log: string[]
}

export const createFakeTokenStore = (initial: TokenSetV1 | null = null): FakeTokenStore => {
  const store: FakeTokenStore = {
    current: initial,
    pending: [],
    log: [],
    load: async () => store.current,
    save: async (tokens) => {
      store.log.push("tokens.save")
      store.current = tokens
    },
    clear: async () => {
      store.log.push("tokens.clear")
      store.current = null
    },
    addPendingRevocation: async (refreshToken) => {
      store.pending.push(refreshToken)
    },
    takePendingRevocations: async () => {
      const taken = store.pending
      store.pending = []
      return taken
    },
  }
  return store
}

export const buildTokenSet = (overrides: Partial<TokenSetV1> = {}): TokenSetV1 => ({
  version: 1,
  accessToken: "access-1",
  accessTokenExpiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
  refreshToken: "refresh-1",
  accountId: "account-1",
  ...overrides,
})

export interface Reply {
  status: number
  data?: unknown
}

export type AdapterOutcome = Reply | Error | Promise<Reply | Error>
export type AdapterHandler = (
  config: InternalAxiosRequestConfig,
  callNumber: number
) => AdapterOutcome

export interface FakeAdapter {
  adapter: AxiosAdapter
  calls: InternalAxiosRequestConfig[]
}

export const reply = (status: number, data?: unknown): Reply => ({ status, data })

export const networkError = (): AxiosError => new AxiosError("Network Error", "ERR_NETWORK")

export const createFakeAdapter = (handler: AdapterHandler): FakeAdapter => {
  const calls: InternalAxiosRequestConfig[] = []
  const adapter: AxiosAdapter = async (config) => {
    calls.push(config)
    const outcome = await handler(config, calls.length)
    if (outcome instanceof Error) throw outcome
    const response: AxiosResponse = {
      status: outcome.status,
      statusText: String(outcome.status),
      data: outcome.data ?? "",
      headers: new AxiosHeaders(),
      config,
    }
    if (outcome.status >= 200 && outcome.status < 300) return response
    throw new AxiosError(
      `Request failed with status code ${outcome.status}`,
      AxiosError.ERR_BAD_REQUEST,
      config,
      null,
      response
    )
  }
  return { adapter, calls }
}

/** An adapter that never answers (a hanging server). */
export const createHangingAdapter = (): FakeAdapter => {
  const calls: InternalAxiosRequestConfig[] = []
  const adapter: AxiosAdapter = (config) => {
    calls.push(config)
    return new Promise(() => {})
  }
  return { adapter, calls }
}

export const authorizationOf = (config: InternalAxiosRequestConfig): string | undefined => {
  const value = config.headers.get("Authorization")
  return typeof value === "string" ? value : undefined
}

export const pairBody = (overrides: Record<string, unknown> = {}) => ({
  accessToken: "access-2",
  accessTokenExpiresIn: 600,
  refreshToken: "refresh-2",
  account: {
    id: "account-1",
    kind: "guest",
    email: null,
    emailVerified: false,
    createdAt: "2026-10-13T10:00:00.000Z",
    hasProgress: false,
  },
  ...overrides,
})

export const errorBody = (code: string, message = "server text", details?: object) => ({
  code,
  message,
  ...(details ? { details } : {}),
})
