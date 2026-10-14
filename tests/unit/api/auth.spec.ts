import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { configureApi } from "@/api/http"
import * as authApi from "@/api/auth"
import {
  createFakeAdapter,
  createFakeTokenStore,
  buildTokenSet,
  authorizationOf,
  reply,
} from "./apiTestKit"

const setup = () => {
  const fake = createFakeAdapter(() => reply(200, {}))
  configureApi({
    tokenStore: createFakeTokenStore(buildTokenSet()),
    onSessionEnded: vi.fn(),
    adapter: fake.adapter,
  })
  return fake.calls
}

const credentials = { email: "player@mail.com", password: "password1" }

interface EndpointCase {
  name: string
  call: () => Promise<unknown>
  method: string
  path: string
  body: unknown
  authorization: string | undefined
}

const CASES: EndpointCase[] = [
  {
    name: "createGuest",
    call: () => authApi.createGuest(),
    method: "post",
    path: "/auth/guest",
    body: undefined,
    authorization: undefined,
  },
  {
    name: "register",
    call: () => authApi.register(credentials),
    method: "post",
    path: "/auth/register",
    body: credentials,
    authorization: undefined,
  },
  {
    name: "login",
    call: () => authApi.login(credentials),
    method: "post",
    path: "/auth/login",
    body: credentials,
    authorization: undefined,
  },
  {
    name: "refresh",
    call: () => authApi.refresh("r-1"),
    method: "post",
    path: "/auth/refresh",
    body: { refreshToken: "r-1" },
    authorization: undefined,
  },
  {
    name: "upgrade",
    call: () => authApi.upgrade(credentials),
    method: "post",
    path: "/auth/upgrade",
    body: credentials,
    authorization: "Bearer access-1",
  },
  {
    name: "fetchMe",
    call: () => authApi.fetchMe(),
    method: "get",
    path: "/auth/me",
    body: undefined,
    authorization: "Bearer access-1",
  },
  {
    name: "logout",
    call: () => authApi.logout("r-1"),
    method: "post",
    path: "/auth/logout",
    body: { refreshToken: "r-1" },
    authorization: undefined,
  },
  {
    name: "logout (explicit token)",
    call: () => authApi.logout("r-1", { accessToken: "X" }),
    method: "post",
    path: "/auth/logout",
    body: { refreshToken: "r-1" },
    authorization: "Bearer X",
  },
  {
    name: "resendVerification",
    call: () => authApi.resendVerification(),
    method: "post",
    path: "/auth/verification/resend",
    body: undefined,
    authorization: "Bearer access-1",
  },
  {
    name: "requestPasswordReset",
    call: () => authApi.requestPasswordReset("player@mail.com"),
    method: "post",
    path: "/auth/password-reset/request",
    body: { email: "player@mail.com" },
    authorization: undefined,
  },
  {
    name: "deleteAccount",
    call: () => authApi.deleteAccount({ password: "pw" }),
    method: "post",
    path: "/auth/account/delete",
    body: { password: "pw" },
    authorization: "Bearer access-1",
  },
  {
    name: "deleteAccount (default body)",
    call: () => authApi.deleteAccount(),
    method: "post",
    path: "/auth/account/delete",
    body: {},
    authorization: "Bearer access-1",
  },
  {
    name: "deleteAccount (explicit token)",
    call: () => authApi.deleteAccount({}, { accessToken: "Y" }),
    method: "post",
    path: "/auth/account/delete",
    body: {},
    authorization: "Bearer Y",
  },
]

describe("src/api/auth endpoints", () => {
  beforeEach(() => {
    vi.stubEnv("VITE_API_BASE_URL", "http://api.test")
  })
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it.each(CASES)("$name sends the documented request", async (endpoint) => {
    const calls = setup()
    await endpoint.call()
    expect(calls).toHaveLength(1)
    expect(calls[0].method).toBe(endpoint.method)
    expect(calls[0].url).toBe(endpoint.path)
    expect(authorizationOf(calls[0])).toBe(endpoint.authorization)
    const sentBody = calls[0].data === undefined ? undefined : JSON.parse(String(calls[0].data))
    expect(sentBody).toEqual(endpoint.body)
  })
})
