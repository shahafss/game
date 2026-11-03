// Singleton account state (feature 006, contracts/client-auth.md, research R11).
// Installed once in App; the API layer receives the TokenStore and the session-ended callback
// through configureApi, so src/api never imports this file.
import { computed, readonly, ref } from "vue"
import { configureApi } from "@/api/http"
import type { EndedSessionCode } from "@/api/http"
import type { ApiFailure } from "@/api/client"
import * as authApi from "@/api/auth"
import { buildTokenSet } from "@/api/tokenSet"
import { resetAdmin } from "@/composables/useAdmin"
import { useConnection } from "@/composables/useConnection"
import { useGameState } from "@/composables/useGameState"
import {
  abandonForAccountSwitch,
  endedSessionRunAccountId,
  pauseRunForEndedSession,
  resumeRunAfterSignIn,
} from "@/composables/useRunSync"
import {
  createPreferencesTokenStore,
  loadAuthRecord,
  loadOrCreateDeviceRecord,
  updateAuthRecord,
} from "@/composables/usePersistence"
import { randomUuid } from "@/api/uuid"
import type { AccountDto, TokenPairResponse } from "@/types/api"
import type {
  AuthAction,
  AuthErrorKind,
  AuthRecordV1,
  AuthStatus,
  EndedReason,
  TokenSetV1,
  TokenStore,
} from "@/types/auth"

const readAvailable = (): boolean => (import.meta.env.VITE_API_BASE_URL ?? "").trim() !== ""

// ─── Singleton state ─────────────────────────────────────────────────────────

const ready = ref(false)
const hasSession = ref(false)
const account = ref<AccountDto | null>(null)
const guestReminderSeen = ref(false)
const endedReason = ref<EndedReason | null>(null)
const busy = ref<AuthAction | null>(null)
const lastError = ref<AuthErrorKind | null>(null)
const available = ref(readAvailable())
const accountViewOpen = ref(false)
// Set by "Add email" (FR-019b): the account screen opens with the add-email form already open.
const upgradeFormRequested = ref(false)

const status = computed<AuthStatus>(() => {
  if (!hasSession.value) return "none"
  return account.value ? account.value.kind : "unknown"
})

/**
 * Whether the signed-in account has earned or spent anything (feature 007, FR-019a, research R11).
 * The newest value wins: the game state's once it is loaded (a guest that just finished a run is
 * known before the cached account is), then the account's. When neither is known it counts as
 * true, so a guest is never mistaken for an unused one.
 */
const hasProgress = computed<boolean>(() => {
  const game = useGameState()
  if (game.isReady.value) return game.state.hasProgress
  return account.value?.hasProgress ?? true
})

let tokenStore: TokenStore = createPreferencesTokenStore()
let activeInstall = 0
let installCounter = 0
let flushingPending = false
// Bumped only when a session is stored or cleared. A background result captured under an older
// generation belongs to a replaced or ended session and is dropped (research R11).
let sessionGeneration = 0

// The install's device key (feature 007, research R6), cached for the synchronous provider that
// http.ts reads on every /player, /runs and /dev request. It is loaded before auth reports ready,
// so no state request leaves without it.
let cachedDeviceKey: string | null = null
// Used when storage is unreadable. Module-level, so installing auth again in the same page load
// (a remount) keeps the key the run already started with.
let fallbackDeviceKey: string | null = null

const loadDeviceKey = async (): Promise<void> => {
  try {
    cachedDeviceKey = (await loadOrCreateDeviceRecord()).deviceKey
  } catch {
    // Unreadable storage: a key that lasts for this page load keeps the run routes usable.
    fallbackDeviceKey ??= randomUuid()
    cachedDeviceKey = fallbackDeviceKey
  }
}

const isActive = (installId: number): boolean => installId > 0 && activeInstall === installId

/**
 * Marks a change of the signed-in account (feature 007, FR-021, FR-023). The player's state
 * belongs to the account, so the game state is cleared at once, and the new account's state is
 * fetched when a session exists. An answer to a fetch that started before this call is dropped.
 */
const bumpSessionGeneration = (options: { fetchState: boolean }): void => {
  sessionGeneration += 1
  const game = useGameState()
  game.clearState()
  // The admin panel belongs to the account too (feature 024): a new account asks for its own status.
  resetAdmin({ refresh: options.fetchState })
  if (options.fetchState) void game.refresh().catch(() => undefined)
}

/** The longest a sign-in or sign-out waits for the old account's run to be wrapped up. */
const ABANDON_RUN_TIMEOUT_MS = 5_000

/**
 * Best effort, and with the old session (feature 007, T039): before the session changes, the run
 * of the account being left sends its pending claims and is abandoned. A failure or a slow server
 * never blocks the switch; the run expires on its own after 24 hours.
 */
const abandonRunBeforeSwitch = async (): Promise<void> => {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    await Promise.race([
      abandonForAccountSwitch(),
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, ABANDON_RUN_TIMEOUT_MS)
      }),
    ])
  } catch {
    // best effort
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

const isNetworkFailure = (failure: ApiFailure): boolean =>
  failure.kind === "offline" || failure.kind === "timeout" || failure.kind === "unreachable"

const isOnline = (): boolean => typeof navigator === "undefined" || navigator.onLine !== false

const applyRecord = (record: AuthRecordV1): void => {
  account.value = record.account
  guestReminderSeen.value = record.guestReminderSeen
  endedReason.value = record.endedReason
}

const failureKind = (failure: ApiFailure): AuthErrorKind =>
  failure.kind === "api" ? failure.body.code : failure.kind

// ─── User actions ────────────────────────────────────────────────────────────

/**
 * Single-flight wrapper for user actions: a second call while one is running returns false with
 * no request. It owns `busy` and `lastError`; background work never goes through it.
 */
const runUserAction = async (
  action: AuthAction,
  work: () => Promise<boolean>
): Promise<boolean> => {
  if (busy.value !== null) return false
  busy.value = action
  lastError.value = null
  try {
    return await work()
  } catch {
    lastError.value = "INTERNAL"
    return false
  } finally {
    busy.value = null
  }
}

/**
 * Stores a new session: the token set first (it carries its own account id, so the HTTP layer
 * never needs the record to tell accounts apart), then the record (a crash in between leaves
 * tokens with no account, which the load-time rules handle as "unknown"). Also forgets why the previous
 * session ended.
 */
const storeSession = async (pair: TokenPairResponse): Promise<void> => {
  // An upgrade keeps the account: its state stays, and only late background results are dropped.
  const sameAccount = hasSession.value && account.value?.id === pair.account.id
  // A run paused because its session ended (Story 4) belongs to that account: signing back in to
  // it continues the run, any other account drops it (the T039 account-switch path).
  const endedRunAccountId = hasSession.value ? null : endedSessionRunAccountId()
  const continuesEndedRun = endedRunAccountId !== null && pair.account.id === endedRunAccountId
  const leavesRun =
    (hasSession.value && !sameAccount) || (endedRunAccountId !== null && !continuesEndedRun)
  // Another account replaces this one: its run is wrapped up while the old tokens still work.
  if (leavesRun) await abandonRunBeforeSwitch()
  await tokenStore.save(buildTokenSet(pair))
  if (sameAccount) sessionGeneration += 1
  else bumpSessionGeneration({ fetchState: true })
  const record = await updateAuthRecord({ account: pair.account, endedReason: null })
  hasSession.value = true
  applyRecord(record)
  if (continuesEndedRun) resumeRunAfterSignIn()
}

/**
 * Ends the local session on the player's own action: the record first, then the token set
 * (research R11). A crash in between leaves tokens with no account, which the load-time rules
 * handle as "unknown".
 */
const clearSession = async (): Promise<void> => {
  const record = await updateAuthRecord({ account: null, endedReason: null })
  await tokenStore.clear()
  bumpSessionGeneration({ fetchState: false })
  hasSession.value = false
  applyRecord(record)
}

// ─── Background work (never takes `busy`) ────────────────────────────────────

/**
 * Applied only if the session generation is unchanged since the request started. The tokens are
 * the source of truth, so the server's account always replaces the cache. A token refresh during
 * the call does not change the generation, so a normal launch keeps its result.
 */
const refreshAccountInBackground = async (installId: number): Promise<boolean> => {
  const generation = sessionGeneration
  if ((await tokenStore.load()) === null) return false
  const result = await authApi.fetchMe()
  if (!isActive(installId) || !result.ok) return false
  if (generation !== sessionGeneration || !hasSession.value) return false
  const record = await updateAuthRecord({ account: result.data.account })
  if (!isActive(installId) || generation !== sessionGeneration) return false
  applyRecord(record)
  return true
}

// FR-015a: re-checks are throttled so the visibility and focus events that usually arrive together
// cost one request.
const VERIFICATION_RECHECK_MIN_INTERVAL_MS = 3000

const awaitsVerification = (): boolean =>
  hasSession.value && account.value?.kind === "email" && account.value.emailVerified === false

const flushPendingRevocations = async (): Promise<void> => {
  if (flushingPending || !available.value || !isOnline()) return
  flushingPending = true
  try {
    const pending = await tokenStore.takePendingRevocations()
    for (const refreshToken of pending) {
      const result = await authApi.logout(refreshToken)
      if (!result.ok && isNetworkFailure(result.error)) {
        await tokenStore.addPendingRevocation(refreshToken)
      }
    }
  } catch {
    // best effort: a failed flush is retried on the next `online` event or launch
  } finally {
    flushingPending = false
  }
}

/**
 * Registered with configureApi (FR-018, FR-019). The API layer already cleared the token set, so
 * this never touches the TokenStore: a set stored in the meantime belongs to a newer sign-in.
 * It only clears the cached account and records why the session ended.
 */
const nextEndedReason = (
  code: EndedSessionCode,
  endedKind: "guest" | "email" | "none"
): EndedReason | null => {
  // A guest can't be restored, whatever the code (FR-021).
  if (endedKind === "guest" || endedReason.value === "guest") return "guest"
  // An "expired" reason that is already shown is not replaced by a later invalid session.
  if (code === "SESSION_EXPIRED" || endedReason.value === "expired") return "expired"
  return endedKind === "email" || endedReason.value === "invalid" ? "invalid" : null
}

const onSessionEnded = async (code: EndedSessionCode): Promise<void> => {
  // The ended session is gone either way, so late results for it must be dropped, even when a
  // newer set from another tab is already stored.
  bumpSessionGeneration({ fetchState: false })
  if ((await tokenStore.load()) !== null) {
    void useGameState()
      .refresh()
      .catch(() => undefined)
    return
  }
  // Read before the account is cleared. A guest gets the "can't be restored" screen; an email
  // account, or one of unknown kind (no cached account), offers signing in again. With no session
  // at all nothing waits for the player (the device gets a new guest).
  const endedKind = !hasSession.value ? "none" : account.value?.kind === "guest" ? "guest" : "email"
  // A run that is going pauses until the player signs in again (Story 4).
  pauseRunForEndedSession()
  const record = await updateAuthRecord({
    account: null,
    endedReason: nextEndedReason(code, endedKind),
  })
  hasSession.value = false
  applyRecord(record)
  // An ended session with a reason waits for the player's choice; with none, a new guest.
  void createGuestAutomatically()
}

const initialize = async (installId: number): Promise<void> => {
  let tokens: TokenSetV1 | null = null
  try {
    await loadDeviceKey()
    let record = await loadAuthRecord()
    tokens = await tokenStore.load()
    if (!isActive(installId)) return
    if (tokens === null && record.account !== null) {
      record = await updateAuthRecord({ account: null })
      if (!isActive(installId)) return
    }
    hasSession.value = tokens !== null
    applyRecord(record)
  } catch {
    // unreadable storage: start from the defaults instead of blocking the app
  } finally {
    if (isActive(installId)) ready.value = true
  }
  if (!isActive(installId)) return

  if (!available.value) return
  void flushPendingRevocations()
  if (tokens !== null && isOnline()) void refreshAccountInBackground(installId)
  // Every player has an account: a device with none gets a guest without asking (FR-019).
  if (tokens === null) void createGuestAutomatically()
}

export const installAuth = (): (() => void) => {
  installCounter += 1
  const installId = installCounter
  activeInstall = installId
  tokenStore = createPreferencesTokenStore()
  ready.value = false
  available.value = readAvailable()
  busy.value = null
  lastError.value = null
  flushingPending = false

  cachedDeviceKey = null
  configureApi({
    tokenStore,
    deviceKeyProvider: () => cachedDeviceKey,
    onSessionEnded: (code) => {
      void onSessionEnded(code).catch(() => undefined)
    },
  })

  const handleOnline = (): void => {
    void flushPendingRevocations()
    // A device that was offline with no account creates its guest now.
    void createGuestAutomatically()
  }
  window.addEventListener("online", handleOnline)

  // FR-015a: the player may verify on another device or tab, so coming back re-checks at once.
  let lastRecheckAt = 0
  const recheckVerification = (): void => {
    if (!isActive(installId) || !available.value || !ready.value || !awaitsVerification()) return
    if (typeof document !== "undefined" && document.visibilityState === "hidden") return
    const now = Date.now()
    if (now - lastRecheckAt < VERIFICATION_RECHECK_MIN_INTERVAL_MS) return
    lastRecheckAt = now
    void refreshAccountInBackground(installId).catch(() => undefined)
  }
  const handleVisibilityChange = (): void => {
    if (document.visibilityState === "visible") recheckVerification()
  }
  document.addEventListener("visibilitychange", handleVisibilityChange)
  window.addEventListener("focus", recheckVerification)
  void initialize(installId)

  return () => {
    window.removeEventListener("online", handleOnline)
    document.removeEventListener("visibilitychange", handleVisibilityChange)
    window.removeEventListener("focus", recheckVerification)
    if (activeInstall === installId) activeInstall = 0
  }
}

const refreshAccount = (): Promise<boolean> => refreshAccountInBackground(activeInstall)

const continueAsGuest = (): Promise<boolean> =>
  runUserAction("guest", async () => {
    if (hasSession.value) return false
    if (!available.value) {
      lastError.value = "disabled"
      return false
    }
    const installId = activeInstall
    const result = await authApi.createGuest()
    // The connection status reflects this call too (the connection screen follows it).
    useConnection().reportResult(result)
    if (!isActive(installId)) return false
    if (!result.ok) {
      lastError.value = failureKind(result.error)
      return false
    }
    // Another tab may have stored a session meanwhile: keep it and delete the new guest (R11).
    if ((await tokenStore.load()) !== null) {
      await authApi
        .deleteAccount({}, { accessToken: result.data.accessToken })
        .catch(() => undefined)
      if (!isActive(installId)) return false
      // A run paused for the ended session can't continue in the session adopted from the other
      // tab unless it is the same account (contracts/client-state.md account-switch rule).
      const pausedRunAccountId = endedSessionRunAccountId()
      let continuesPausedRun = false
      if (pausedRunAccountId !== null) {
        const adoptedAccount = (await loadAuthRecord()).account
        if (adoptedAccount?.id !== pausedRunAccountId) await abandonRunBeforeSwitch()
        else continuesPausedRun = true
      }
      bumpSessionGeneration({ fetchState: true })
      // After the bump: the run takes the new state epoch, so it keeps pinging.
      if (continuesPausedRun) resumeRunAfterSignIn()
      hasSession.value = true
      applyRecord(await updateAuthRecord({ endedReason: null }))
      return true
    }
    await storeSession(result.data)
    return true
  })

/**
 * Feature 007, FR-019: creates a guest when the device has no account, without asking. It stays
 * quiet while offline (the `online` event tries again), after an email session ended (the
 * session-ended screen offers the choice), and while a run waits for its session to come back.
 * A failure only leaves `lastError`: the connection screen's Retry tries again.
 */
const createGuestAutomatically = async (): Promise<void> => {
  if (!ready.value || !available.value || hasSession.value || !isOnline()) return
  if (endedReason.value !== null || endedSessionRunAccountId() !== null) return
  if (busy.value !== null) return
  // The guest limit (429) waits for the player's Retry: a retry now would be refused again.
  if (lastError.value === "RATE_LIMITED") return
  await continueAsGuest().catch(() => false)
}

const upgrade = (email: string, password: string): Promise<boolean> =>
  runUserAction("upgrade", async () => {
    if (!available.value) {
      lastError.value = "disabled"
      return false
    }
    if (!hasSession.value) return false
    const installId = activeInstall
    const generation = sessionGeneration
    const previousAccountId = account.value?.id
    const startedWith = await tokenStore.load()
    const result = await authApi.upgrade({ email, password })
    if (!isActive(installId) || generation !== sessionGeneration) return false

    if (!result.ok) {
      const failure = result.error
      if (failure.kind === "api" && failure.body.code === "NOT_GUEST") {
        // An earlier upgrade succeeded but its response was lost: the server account is
        // already an email account, so the player's goal is reached.
        const refreshedOk = await refreshAccountInBackground(installId)
        const refreshed = refreshedOk ? account.value : null
        const recovered =
          refreshed?.kind === "email" &&
          (previousAccountId === undefined || refreshed.id === previousAccountId)
        if (!recovered) lastError.value = "NOT_GUEST"
        return recovered
      }
      lastError.value = failureKind(failure)
      return false
    }

    // The interceptor may have rotated the refresh token during the call: keep the stored one.
    const current = await tokenStore.load()
    // A dropped result (the session ended or was replaced meanwhile) returns false with no
    // lastError on purpose: onSessionEnded already updates the screen.
    if (!isActive(installId) || generation !== sessionGeneration || current === null) return false
    // Another tab may have signed in to another account during the call: that set is not ours.
    if (current.accountId !== null && current.accountId !== result.data.account.id) return false
    // An unknown account id is trusted only while it is still the set the upgrade started with.
    if (current.accountId === null && current.refreshToken !== startedWith?.refreshToken)
      return false
    await storeSession({ ...result.data, refreshToken: current.refreshToken })
    return true
  })

/** Sends the logout; a network failure leaves the token on the pending list (FR-020). */
const revokeInBackground = async (refreshToken: string): Promise<void> => {
  const result = await authApi.logout(refreshToken)
  if (!result.ok && isNetworkFailure(result.error)) {
    await tokenStore.addPendingRevocation(refreshToken)
  }
}

/**
 * Handles a failed cleanup call for a session that is not the stored one. A 401 means it is
 * already gone. A network failure queues the token. Any other failure falls back to a logout.
 */
const recoverCleanupFailure = async (failure: ApiFailure, refreshToken: string): Promise<void> => {
  if (failure.kind === "api" && failure.status === 401) return
  if (isNetworkFailure(failure)) {
    await tokenStore.addPendingRevocation(refreshToken)
    return
  }
  await revokeInBackground(refreshToken)
}

/**
 * Best-effort cleanup of the session the player just left by signing in (FR-022, research R11
 * "Abandoned guest"). A guest (or a session of unknown kind) is deleted; an email account is only
 * logged out. It never touches the stored set, never ends the session and never throws.
 */
const cleanUpPreviousSession = async (
  previous: TokenSetV1,
  previousStatus: AuthStatus
): Promise<void> => {
  try {
    if (previousStatus === "email") {
      await revokeInBackground(previous.refreshToken)
      return
    }
    const refreshed = await authApi.refresh(previous.refreshToken)
    if (!refreshed.ok) {
      await recoverCleanupFailure(refreshed.error, previous.refreshToken)
      return
    }
    const newestRefreshToken = refreshed.data.refreshToken
    if (refreshed.data.account.kind !== "guest") {
      await revokeInBackground(newestRefreshToken)
      return
    }
    const deleted = await authApi.deleteAccount({}, { accessToken: refreshed.data.accessToken })
    if (!deleted.ok) await recoverCleanupFailure(deleted.error, newestRefreshToken)
  } catch {
    // best effort: a failed cleanup never affects the new session
  }
}

// Email accounts only. The device is signed out at once; a network failure leaves the refresh
// token on the pending list so this session still ends on the server later (FR-020).
const signOut = (): Promise<boolean> => {
  let refreshToken: string | null = null
  const cleared = runUserAction("signOut", async () => {
    if (status.value !== "email") return false
    refreshToken = (await tokenStore.load())?.refreshToken ?? null
    await abandonRunBeforeSwitch()
    await clearSession()
    return true
  })
  // The logout runs after the busy window, so the no-account screen is usable at once.
  return cleared.then((done) => {
    if (done && refreshToken !== null) void revokeInBackground(refreshToken).catch(() => undefined)
    // The device has no account now: a new guest, the same way as on first launch (FR-019).
    if (done) void createGuestAutomatically()
    return done
  })
}

// Permanent. Email accounts pass their password, guests nothing. Only a 204 ends the local
// session, and then a new guest is created (FR-019, FR-021).
const deleteAccount = (password?: string): Promise<boolean> =>
  runUserAction("delete", async () => {
    if (!available.value) {
      lastError.value = "disabled"
      return false
    }
    if (!hasSession.value) return false
    const installId = activeInstall
    const generation = sessionGeneration
    const result = await authApi.deleteAccount(password === undefined ? {} : { password })
    // A dropped result (the session ended or was replaced meanwhile) sets no lastError on
    // purpose: onSessionEnded already updates the screen.
    if (!isActive(installId) || generation !== sessionGeneration) return false
    if (!result.ok) {
      lastError.value = failureKind(result.error)
      return false
    }
    await clearSession()
    return true
  }).then((done) => {
    if (done) void createGuestAutomatically()
    return done
  })

const signIn = (email: string, password: string): Promise<boolean> =>
  runUserAction("signIn", async () => {
    if (!available.value) {
      lastError.value = "disabled"
      return false
    }
    const installId = activeInstall
    // Captured before the request: the cleanup targets the session the player is leaving.
    const previous = await tokenStore.load()
    const previousStatus = status.value
    const result = await authApi.login({ email, password })
    if (!isActive(installId)) return false
    if (!result.ok) {
      lastError.value = failureKind(result.error)
      return false
    }
    await storeSession(result.data)
    if (previous !== null) void cleanUpPreviousSession(previous, previousStatus)
    return true
  })

/** The session another tab may have stored; a storage error counts as "none". */
const readOtherSession = async (): Promise<{
  otherSet: TokenSetV1 | null
  otherStatus: AuthStatus
}> => {
  try {
    const otherSet = await tokenStore.load()
    const otherStatus: AuthStatus = (await loadAuthRecord()).account?.kind ?? "unknown"
    return { otherSet, otherStatus }
  } catch {
    return { otherSet: null, otherStatus: "unknown" }
  }
}

const register = (email: string, password: string): Promise<boolean> =>
  runUserAction("register", async () => {
    if (!available.value) {
      lastError.value = "disabled"
      return false
    }
    // A register only happens with no account: an existing session would be orphaned.
    if (hasSession.value) return false
    const installId = activeInstall
    const result = await authApi.register({ email, password })
    if (!isActive(installId)) return false
    if (!result.ok) {
      lastError.value = failureKind(result.error)
      return false
    }
    // Another tab may have stored a session meanwhile. The registered account wins; the other
    // session is cleaned up exactly like the one signIn leaves (research R11).
    // The account already exists on the server, so a storage error here counts as "no other
    // session" and storing the new one still proceeds.
    const { otherSet, otherStatus } = await readOtherSession()
    await storeSession(result.data)
    if (otherSet !== null) void cleanUpPreviousSession(otherSet, otherStatus)
    return true
  })

// The UI shows the same neutral text whenever this succeeds (FR-016); a failure sets lastError.
const requestPasswordReset = (email: string): Promise<boolean> =>
  runUserAction("reset", async () => {
    if (!available.value) {
      lastError.value = "disabled"
      return false
    }
    const result = await authApi.requestPasswordReset(email)
    if (!result.ok) {
      lastError.value = failureKind(result.error)
      return false
    }
    return true
  })

// The account is not changed: the verification state only changes when the player opens the link
// (refreshAccount picks it up). A rate-limited answer sets lastError for the account screen.
const resendVerification = (): Promise<boolean> =>
  runUserAction("resend", async () => {
    if (!available.value) {
      lastError.value = "disabled"
      return false
    }
    if (!hasSession.value) return false
    const result = await authApi.resendVerification()
    if (!result.ok) {
      lastError.value = failureKind(result.error)
      return false
    }
    return true
  })

/** Marks the one-time guest reminder as seen (FR-019b); it never comes back. */
const dismissGuestReminder = async (): Promise<boolean> => {
  if (guestReminderSeen.value) return true
  try {
    const record = await updateAuthRecord({ guestReminderSeen: true })
    applyRecord(record)
    return true
  } catch {
    return false
  }
}

const clearError = (): void => {
  lastError.value = null
}

const openAccountView = (options?: { upgrade?: boolean }): void => {
  lastError.value = null
  upgradeFormRequested.value = options?.upgrade === true
  if (!accountViewOpen.value) accountViewOpen.value = true
}

const closeAccountView = (): void => {
  upgradeFormRequested.value = false
  if (accountViewOpen.value) accountViewOpen.value = false
}

export const useAuth = () => ({
  ready: readonly(ready),
  status,
  account: readonly(account),
  hasProgress,
  guestReminderSeen: readonly(guestReminderSeen),
  endedReason: readonly(endedReason),
  busy: readonly(busy),
  lastError: readonly(lastError),
  available: readonly(available),
  accountViewOpen: readonly(accountViewOpen),
  upgradeFormRequested: readonly(upgradeFormRequested),
  continueAsGuest,
  refreshAccount,
  upgrade,
  signIn,
  signOut,
  deleteAccount,
  register,
  requestPasswordReset,
  resendVerification,
  dismissGuestReminder,
  clearError,
  openAccountView,
  closeAccountView,
})
