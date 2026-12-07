/// <reference types="cypress" />
// Commands that talk to the real local server (feature 007, research R13 and R14). The server
// must run with DEV_TOOLS=1, RATE_LIMIT_PROFILE=test (register otherwise hits 10/hour),
// STARTER_WEAPONS=0 (the specs start from an empty inventory) and NODE_ENV=development or test; its URL is `API_BASE_URL` below
// (Cypress env `apiBaseUrl`, default http://localhost:3000, matching `.env.development` and CI).
// Only `import type` from src/: the Cypress bundler does not resolve "@/" at run time.
import type {
  AccountDto,
  ApiErrorBody,
  DevGrantRequest,
  PlayerAction,
  PlayerActionResponse,
  PlayerStateDto,
  StartRunRequest,
  StartRunResponse,
  TokenPairResponse,
} from "../../src/types/api"
import type { AuthRecordV1, DeviceRecordV1, TokenSetV1 } from "../../src/types/auth"
import type { ActiveRunRecordV1, MidRunSnapshot } from "../../src/types/save"
import type { HeroLoadout } from "../../src/types/events"
import {
  ACTIVE_RUN_STORAGE_KEY,
  AUTH_STORAGE_KEY,
  DEVICE_STORAGE_KEY,
  TOKENS_STORAGE_KEY,
  buildSeedAuthRecord,
} from "./storage"

const DEFAULT_API_BASE_URL = "http://localhost:3000"
const DEVICE_KEY_HEADER = "X-Device-Key"
// The routes the app sends the header on (src/api/http.ts); nothing else needs a device key.
const DEVICE_KEY_PATH = /^\/(player|runs|dev)(?:[/?#]|$)/
// Only /runs rejects a request without the header. /dev ignores it, and /player uses it only to
// compute `sameDevice` in the state it returns (FR-014b: actions from another device are refused).
const DEVICE_KEY_REQUIRED_PATH = /^\/runs(?:[/?#]|$)/
const DEFAULT_E2E_PASSWORD = "e2e-password-1234"

/** The server's base URL for helpers and specs: the Cypress env `apiBaseUrl`, else localhost:3000. */
export const API_BASE_URL: string = String(
  Cypress.env("apiBaseUrl") ?? DEFAULT_API_BASE_URL
).replace(/\/+$/, "")

/** One signed-in session; what `cy.newGuestSession()` and the email helpers yield. */
export interface ApiSession {
  accountId: string
  account: AccountDto
  accessToken: string
  refreshToken: string
  tokens: TokenSetV1
}

/** Kept for specs that named the guest session type. */
export type GuestSession = ApiSession

/** An email account's session, with the credentials it was made with. */
export interface EmailAccountSession extends ApiSession {
  email: string
  password: string
}

export interface EmailCredentials {
  email: string
  password: string
}

/**
 * Options of every API command.
 * - `session`: the session to send as (default: the test's current session).
 * - `deviceKey`: the device key to send on this request only (default: the test's key).
 * - `failOnStatusCode: false`: a 4xx/5xx does not fail the test and the command yields the full
 *   response, so a spec can assert the status and error code.
 */
export interface ApiRequestOptions {
  session?: ApiSession
  deviceKey?: string
  failOnStatusCode?: boolean
}

/** What an API command yields: the body, or the full response when `failOnStatusCode: false`. */
export type Yielded<TBody, TOptions extends ApiRequestOptions | undefined> = TOptions extends {
  failOnStatusCode: false
}
  ? Cypress.Response<TBody | ApiErrorBody>
  : TBody

// State of the current test, reset before each test. `pendingStorage` holds seeds that are
// written once, by the next page load.
let session: ApiSession | null = null
let deviceKey: string | null = null
const pendingStorage = new Map<string, string>()

// Keeps the new-player tutorial off in every spec (feature 044). Same key as `DEV_TUTORIAL_OFF_KEY`
// in src/composables/usePersistence.ts, which Cypress cannot bundle.
const DEV_TUTORIAL_OFF_STORAGE_KEY = "gem-survivor.dev.tutorial-off"

beforeEach(() => {
  session = null
  deviceKey = null
  pendingStorage.clear()
  pendingStorage.set(DEV_TUTORIAL_OFF_STORAGE_KEY, "1")
})

// Seeds run on the page's own window before the app boots (writing after cy.visit races the
// app's own writes). Each seed is applied once, by the next load, and then dropped: a later
// cy.reload() keeps whatever the app stored or deleted, and a seed queued after a load replaces
// the key on the next load.
Cypress.on("window:before:load", (win) => {
  pendingStorage.forEach((value, key) => {
    win.localStorage.setItem(key, value)
  })
  pendingStorage.clear()
})

const apiUrl = (path: string): string => `${API_BASE_URL}${path}`

const newUuid = (): string => crypto.randomUUID()

const requireSession = (): ApiSession => {
  if (session === null) throw new Error("No player session: call cy.newGuestSession() first")
  return session
}

const readAppDeviceKey = (win: Window): string | null => {
  try {
    const raw = win.localStorage.getItem(DEVICE_STORAGE_KEY)
    if (raw === null) return null
    const record = JSON.parse(raw) as Partial<DeviceRecordV1>
    return typeof record.deviceKey === "string" ? record.deviceKey : null
  } catch {
    return null
  }
}

/**
 * The device key to send, or null when there is none and the route does not need one. An explicit
 * key wins, then the test's key, then the app's own key read from the loaded page. On a route that
 * requires a key (/runs) a missing key is an error: the helper must not invent a key the app does
 * not know, or the app's resume would fail with RUN_OTHER_DEVICE.
 */
const resolveDeviceKey = (
  explicitKey: string | undefined,
  required: boolean
): Cypress.Chainable<string | null> => {
  if (explicitKey !== undefined) return cy.wrap<string | null>(explicitKey, { log: false })
  if (deviceKey !== null) return cy.wrap<string | null>(deviceKey, { log: false })
  return cy.window({ log: false }).then((win) => {
    const appKey = readAppDeviceKey(win)
    if (appKey === null && required) {
      throw new Error("No device key: call cy.seedDeviceKey() before cy.visit()")
    }
    deviceKey = appKey
    return cy.wrap<string | null>(appKey, { log: false })
  })
}

/**
 * Low-level request to the server. Sends the bearer token of `session` (the current one by
 * default; none for /auth routes unless a session is given) and, on /player, /runs and /dev, the
 * device key. Yields the full response; 4xx/5xx fail the test unless `failOnStatusCode: false`.
 */
export const apiRequest = <TBody>(
  args: { method: "GET" | "POST"; path: string; body?: object } & ApiRequestOptions
): Cypress.Chainable<Cypress.Response<TBody | ApiErrorBody>> => {
  const { method, path, body, session: explicitSession, failOnStatusCode = true } = args
  // Everything below is read when the request runs, not when the spec queues it.
  const send = (
    headers: Record<string, string>
  ): Cypress.Chainable<Cypress.Response<TBody | ApiErrorBody>> =>
    cy.request<TBody | ApiErrorBody>({
      method,
      url: apiUrl(path),
      body,
      headers,
      failOnStatusCode,
    })
  return cy.then(() => {
    const headers: Record<string, string> = {}
    const authSession = explicitSession ?? (path.startsWith("/auth/") ? null : requireSession())
    if (authSession !== null) headers.Authorization = `Bearer ${authSession.accessToken}`
    if (!DEVICE_KEY_PATH.test(path)) return send(headers)
    return resolveDeviceKey(args.deviceKey, DEVICE_KEY_REQUIRED_PATH.test(path)).then((key) => {
      if (key !== null) headers[DEVICE_KEY_HEADER] = key
      return send(headers)
    })
  })
}

const POLL_ATTEMPTS = 20
const POLL_INTERVAL_MS = 250

/**
 * Reads `GET /player/state` until `check` returns true, or fails after about 5 seconds. For state
 * the app changes in the background (a selection, a run's end report), where one read could be
 * too early. `description` names what the state should show.
 */
export const waitForPlayerState = (
  check: (state: PlayerStateDto) => boolean,
  description: string,
  attemptsLeft = POLL_ATTEMPTS
): Cypress.Chainable<PlayerStateDto> =>
  apiRequest<PlayerStateDto>({ method: "GET", path: "/player/state" }).then((response) => {
    const state = response.body as PlayerStateDto
    if (check(state)) return cy.wrap(state, { log: false })
    if (attemptsLeft <= 1) throw new Error(`Player state never showed: ${description}`)
    // A fixed pause between polls of the server, not a wait for game logic.
    cy.wait(POLL_INTERVAL_MS, { log: false })
    return waitForPlayerState(check, description, attemptsLeft - 1)
  })

const call = <TBody>(
  method: "GET" | "POST",
  path: string,
  body: object | undefined,
  options: ApiRequestOptions = {}
): Cypress.Chainable =>
  apiRequest<TBody>({ method, path, body, ...options }).then((response) =>
    cy.wrap(options.failOnStatusCode === false ? response : response.body, { log: false })
  )

const sessionFromPair = (pair: TokenPairResponse): ApiSession => ({
  accountId: pair.account.id,
  account: pair.account,
  accessToken: pair.accessToken,
  refreshToken: pair.refreshToken,
  tokens: {
    version: 1,
    accessToken: pair.accessToken,
    accessTokenExpiresAt: new Date(Date.now() + pair.accessTokenExpiresIn * 1000).toISOString(),
    refreshToken: pair.refreshToken,
    accountId: pair.account.id,
  },
})

/** Makes `target` the test's current session and queues its tokens for the next page load. */
const adoptSession = (target: ApiSession): void => {
  const record: AuthRecordV1 = buildSeedAuthRecord({ account: target.account })
  pendingStorage.set(TOKENS_STORAGE_KEY, JSON.stringify(target.tokens))
  pendingStorage.set(AUTH_STORAGE_KEY, JSON.stringify(record))
  session = target
}

const pairRequest = (path: string, body?: object): Cypress.Chainable<ApiSession> =>
  cy.request<TokenPairResponse>({ method: "POST", url: apiUrl(path), body }).then((response) => {
    return cy.wrap(sessionFromPair(response.body), { log: false })
  })

Cypress.Commands.add("newGuestSession", () =>
  pairRequest("/auth/guest").then((created) => {
    adoptSession(created)
    return created
  })
)

Cypress.Commands.add("registerEmailAccount", (credentials?: Partial<EmailCredentials>) => {
  const email = credentials?.email ?? `e2e-${newUuid()}@example.com`
  const password = credentials?.password ?? DEFAULT_E2E_PASSWORD
  return pairRequest("/auth/register", { email, password }).then((created) =>
    cy.wrap({ ...created, email, password }, { log: false })
  )
})

Cypress.Commands.add("signInWithEmail", (credentials: EmailCredentials) =>
  pairRequest("/auth/login", { email: credentials.email, password: credentials.password }).then(
    (created) =>
      cy.wrap(
        { ...created, email: credentials.email, password: credentials.password },
        { log: false }
      )
  )
)

Cypress.Commands.add("useSession", (target: ApiSession) => {
  adoptSession(target)
  return cy.wrap(target, { log: false })
})

Cypress.Commands.add("seedDeviceKey", (explicitKey?: string) => {
  if (explicitKey !== undefined) deviceKey = explicitKey
  if (deviceKey === null) deviceKey = newUuid()
  pendingStorage.set(DEVICE_STORAGE_KEY, JSON.stringify({ version: 1, deviceKey }))
  return cy.wrap(deviceKey, { log: false })
})

Cypress.Commands.add("showTutorial", () => {
  pendingStorage.delete(DEV_TUTORIAL_OFF_STORAGE_KEY)
})

Cypress.Commands.add("playerState", (options?: ApiRequestOptions) =>
  call<PlayerStateDto>("GET", "/player/state", undefined, options)
)

Cypress.Commands.add("devGrant", (grant: DevGrantRequest, options?: ApiRequestOptions) =>
  call<PlayerStateDto>("POST", "/dev/player/grant", grant, options)
)

Cypress.Commands.add("devReset", (options?: ApiRequestOptions) =>
  call<PlayerStateDto>("POST", "/dev/player/reset", {}, options)
)

Cypress.Commands.add("playerAction", (action: PlayerAction, options?: ApiRequestOptions) =>
  call<PlayerActionResponse>("POST", "/player/actions", { requestId: newUuid(), action }, options)
)

Cypress.Commands.add(
  "startServerRun",
  (run: Pick<StartRunRequest, "stageId" | "difficulty" | "dev">, options?: ApiRequestOptions) =>
    call<StartRunResponse>(
      "POST",
      "/runs",
      { requestId: newUuid(), stageId: run.stageId, difficulty: run.difficulty, dev: run.dev },
      options
    )
)

Cypress.Commands.add("pingRun", (runId: string, options?: ApiRequestOptions) =>
  call<void>("POST", `/runs/${runId}/ping`, undefined, options)
)

Cypress.Commands.add(
  "seedActiveRunRecord",
  (options: {
    runId: string
    seed: string
    snapshot: MidRunSnapshot | null
    loadout?: HeroLoadout
    xpFactor?: number
  }) => {
    const record: ActiveRunRecordV1 = {
      version: 1,
      accountId: requireSession().accountId,
      runId: options.runId,
      seed: options.seed,
      // Feature 038: a record with a loadout takes the 038 path; without one the resume falls back
      // to the pre-038 live loadout.
      ...(options.loadout !== undefined ? { loadout: options.loadout } : {}),
      ...(options.xpFactor !== undefined ? { xpFactor: options.xpFactor } : {}),
      status: "running",
      snapshot: options.snapshot,
      pendingClaims: [],
      confirmedClaimKeys: [],
      pendingEnd: null,
    }
    pendingStorage.set(ACTIVE_RUN_STORAGE_KEY, JSON.stringify(record))
  }
)

/**
 * Starts a dev run on the server for the current session and queues the matching active-run
 * record, so the next page load offers to resume it. Needs `cy.newGuestSession()` first.
 */
export const seedResumableRun = (snapshot: MidRunSnapshot): Cypress.Chainable<StartRunResponse> =>
  cy.seedDeviceKey().then(() =>
    cy
      .startServerRun({ stageId: snapshot.stageId, difficulty: snapshot.difficulty, dev: true })
      .then((started) => {
        const run = started as StartRunResponse
        cy.seedActiveRunRecord({
          runId: run.runId,
          seed: run.seed,
          snapshot,
          loadout: run.loadout,
          xpFactor: run.xpFactor,
        })
        return cy.wrap(run, { log: false })
      })
  )

declare global {
  namespace Cypress {
    interface Chainable {
      /** POST /auth/guest, then queues the tokens and auth record so the app starts signed in. */
      newGuestSession(): Chainable<ApiSession>
      /** POST /auth/register: a new email account (unverified is enough to sign in). Queues nothing. */
      registerEmailAccount(credentials?: Partial<EmailCredentials>): Chainable<EmailAccountSession>
      /** POST /auth/login: a new session of an existing email account. Queues nothing. */
      signInWithEmail(credentials: EmailCredentials): Chainable<EmailAccountSession>
      /** Makes the session the test's current one and queues its tokens for the next page load. */
      useSession<TSession extends ApiSession>(session: TSession): Chainable<TSession>
      /** Queues `gem-survivor.device.v1` (a fresh key unless one is given) and yields the key. */
      seedDeviceKey(deviceKey?: string): Chainable<string>
      /**
       * Lets the new-player tutorial show: takes back the seed that keeps it off. Call it before
       * the test's first `cy.visit`; it does not touch a page that is already loaded. A spec that calls
       * it must not import values from this file (Cypress would bundle a second copy with its own seed).
       */
      showTutorial(): Chainable<void>
      /** GET /player/state as the current session (or `options.session`). */
      playerState<TOptions extends ApiRequestOptions>(
        options?: TOptions
      ): Chainable<Yielded<PlayerStateDto, TOptions>>
      /** POST /dev/player/grant */
      devGrant<TOptions extends ApiRequestOptions>(
        grant: DevGrantRequest,
        options?: TOptions
      ): Chainable<Yielded<PlayerStateDto, TOptions>>
      /** POST /dev/player/reset */
      devReset<TOptions extends ApiRequestOptions>(
        options?: TOptions
      ): Chainable<Yielded<PlayerStateDto, TOptions>>
      /** POST /player/actions with a fresh requestId. */
      playerAction<TOptions extends ApiRequestOptions>(
        action: PlayerAction,
        options?: TOptions
      ): Chainable<Yielded<PlayerActionResponse, TOptions>>
      /** POST /runs with the test's device key (or `options.deviceKey`). */
      startServerRun<TOptions extends ApiRequestOptions>(
        run: Pick<StartRunRequest, "stageId" | "difficulty" | "dev">,
        options?: TOptions
      ): Chainable<Yielded<StartRunResponse, TOptions>>
      /** POST /runs/:runId/ping; yields nothing on 204. */
      pingRun<TOptions extends ApiRequestOptions>(
        runId: string,
        options?: TOptions
      ): Chainable<Yielded<void, TOptions>>
      /** Queues the active-run record so the app offers to resume that run. */
      seedActiveRunRecord(options: {
        runId: string
        seed: string
        snapshot: MidRunSnapshot | null
        loadout?: HeroLoadout
        xpFactor?: number
      }): Chainable<void>
    }
  }
}

export {}
