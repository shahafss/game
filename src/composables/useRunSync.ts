import { readonly, ref, watch } from "vue"
import {
  abandonRun,
  claimLoot,
  endRun,
  pingRun,
  resumeRun as resumeRunRequest,
  startRun as startRunRequest,
} from "@/api/runs"
import type { ApiFailure, ApiResult } from "@/api/client"
import { errorDetails } from "@/api/errorDetails"
import { randomUuid } from "@/api/uuid"
import {
  applyServerState,
  clearActiveRun,
  getStateEpoch,
  mergeRunGrant,
  refresh,
  setActiveRun,
  useGameState,
} from "@/composables/useGameState"
import { useAuth } from "@/composables/useAuth"
import { useConnection } from "@/composables/useConnection"
import { useDevTools } from "@/composables/useDevTools"
import { resolveEquippedWeapon } from "@/composables/useEquippedWeapon"
import { lobbyLoadout } from "@/composables/useGameplaySync"
import {
  clearActiveRunRecord,
  isHeroLoadout,
  loadActiveRunRecord,
  saveActiveRunRecord,
} from "@/composables/usePersistence"
import { usePlayerActions } from "@/composables/usePlayerActions"
import { useRunSession } from "@/composables/useRunSession"
import { GENERIC_MESSAGE, playerMessageFor, RUN_ELSEWHERE_TEXTS } from "@/data/playerMessages"
import { notResumableMessage, RUN_MESSAGES } from "@/data/runMessages"
import { phaserBridge } from "@/game/PhaserBridge"
import type {
  ApiErrorCode,
  EndRunRequest,
  RunClaim,
  RunEndReason,
  RunNotResumableReason,
  RunResultDto,
} from "@/types/api"
import type { BridgeEventMap } from "@/types/events"
import type { Rarity } from "@/types/item"
import type { StageId } from "@/types/ids"
import type { ActiveRunRecordV1 } from "@/types/save"
import type { Difficulty } from "@/types/stages"

// The client side of a server-owned run (feature 007, research R6, contracts/client-state.md).
// It starts, resumes, claims for, ends and abandons runs on the server, and keeps the one local
// record (`ActiveRunRecordV1`) that makes sure nothing collected or reported is lost.
// Phaser only reports what happened (`run:*`); every grant is the server's answer to a request
// made here.

// ─── Tuning ──────────────────────────────────────────────────────────────────

/** Claim requests in flight at once. */
const MAX_CLAIMS_IN_FLIGHT = 6
/** How long the end report waits for pending claims (the 005 FR-010b victory budget). */
const CLAIM_WAIT_MS = 3_000
/** After this long without a delivered end report, the game goes back to the lobby. */
const END_REPORT_WINDOW_MS = 15_000
/** Pause between end report attempts inside that window. */
const END_RETRY_MS = 2_000
/** After this many INTERNAL answers in a row, a claim or end report is given up on. */
const MAX_CONSECUTIVE_INTERNAL = 3
/** Used for a 429 that carries no usable Retry-After. */
const DEFAULT_RATE_LIMIT_WAIT_SECONDS = 5
/** A run that is going and not paused by the player pings this often (research R6). */
const PING_INTERVAL_MS = 15_000
/** Waits between /health probes after the connection was lost; the last value repeats (R9). */
const PROBE_BACKOFF_MS: readonly number[] = [2_000, 4_000, 8_000, 15_000]

// ─── Public types ────────────────────────────────────────────────────────────

/**
 * The result screen's data. `saving`: the end report is on its way. `saved`: `result` holds the
 * server's numbers. `unavailable`: no numbers will come now (the report was deferred, or the
 * server no longer had the run); the game goes back to the lobby and `notice` says why.
 */
export interface RunSyncResult {
  /** Increments per run end so equal consecutive results still notify watchers. */
  seq: number
  phase: "saving" | "saved" | "unavailable"
  /** Kills of the run from `run:ended` (display only; the server does not take them). */
  kills: number
  /**
   * How long the result screen waits before it shows (`run:ended.deathAnimMs`): the death
   * animation's time after a death, 0 for a quit or a victory. The result is fixed and reported
   * at once; only the screen waits (feature 017, FR-031).
   */
  revealDelayMs: number
  result: RunResultDto | null
}

export type RunStartFailureKind =
  | "not-ready"
  | "busy"
  | "connection"
  | "refused"
  | "run-active"
  /** a run is in progress on another device: the lobby is view-only (FR-014b) */
  | "run-elsewhere"

export type StartRunOutcome =
  | { ok: true; runId: string; seed: string }
  | { ok: false; kind: "run-active"; message: string; runId: string }
  | { ok: false; kind: Exclude<RunStartFailureKind, "run-active">; message: string }

export interface StartRunOptions {
  /** The stage to run; default is the account's selected stage. */
  stageId?: StageId
  difficulty?: Difficulty
}

export type ResumeOutcome =
  | { ok: true }
  | { ok: false; kind: "no-record" | "connection"; message: string }
  | { ok: false; kind: "not-resumable"; message: string; reason: RunNotResumableReason }

export type SurrenderOutcome =
  | { ok: true; saved: boolean }
  | { ok: false; kind: "no-record"; message: string }

// ─── Shared state ────────────────────────────────────────────────────────────

const lastRunResult = ref<RunSyncResult | null>(null)
/** The newest message the player should read (a fallback, a refusal or a late "saved"). */
const notice = ref<string | null>(null)

/**
 * The "a run is already going" choice (Story 5): set when a start was answered `RUN_ACTIVE`, until
 * the player cancels or the abandon and the retried start are over. `RunActiveElsewhereDialog`
 * shows it.
 */
export interface RunActiveChoice {
  /** The run on the server that blocks the start. */
  runId: string
  /** True while the abandon (and the retried start) is on its way. */
  busy: boolean
  /** Why the last abandon failed, or null. */
  error: string | null
}
const runActive = ref<RunActiveChoice | null>(null)
/** What the retried start needs: the options of the refused start, and the account it was for. */
let runActiveContext: { options: StartRunOptions; epoch: number } | null = null

/** The local record, once loaded. `undefined` until the first read of this install. */
let record: ActiveRunRecordV1 | null | undefined
let writeChain: Promise<void> = Promise.resolve()
/** The run Phaser is playing now, or null. Heartbeats and claims only count while it is set. */
let liveRun: { stageId: StageId; difficulty: Difficulty } | null = null
const claimsInFlight = new Map<string, Promise<void>>()
let rateLimitTimer: ReturnType<typeof setTimeout> | null = null
let claimWaiters: Array<() => void> = []
let endDelivery: Promise<void> | null = null
/** True from `run:ended` until the 15 seconds are over or the report is delivered. */
let endWindowOpen = false
let endWindowTimer: ReturnType<typeof setTimeout> | null = null
let startInFlight = false
/** Consecutive INTERNAL answers per claim key, and for the end report. Any other outcome resets. */
const claimInternalCounts = new Map<string, number>()
let endInternalCount = 0
/** True while `surrenderRun` itself waits for the report: its caller shows the outcome. */
let surrenderWaiting = false
let activeDisposer: (() => void) | null = null
/** Ping timer, and the state epoch of the run it belongs to (an account switch ends both). */
let pingTimer: ReturnType<typeof setInterval> | null = null
let pingInFlight = false
let liveRunEpoch = 0
/** True from `run:paused` to `run:resumed`: the player's own pause does not ping. */
let playerPaused = false
/** Identifies the current recovery loop; an older loop that wakes up leaves quietly. */
let recoveryId = 0
/**
 * The account whose run is paused because its session ended (feature 007, Story 4), or null. Only
 * a sign-in to that account lifts the pause; any other account takes the account-switch path.
 */
let sessionEndedAccountId: string | null = null

// ─── The record ──────────────────────────────────────────────────────────────

/**
 * A claim's key: `kind:index`, or `kind:index:piece` for a chest piece (feature 037), so two
 * pieces of one chest are two claims and a piece is never merged twice.
 */
export const claimKey = (claim: RunClaim): string =>
  claim.kind === "chest" || claim.kind === "miniChest"
    ? `${claim.kind}:${claim.index}:${claim.piece}`
    : `${claim.kind}:${claim.index}`

const currentAccountId = (): string | null => useAuth().account.value?.id ?? null

const persist = (): Promise<void> => {
  const toWrite = record ?? null
  writeChain = writeChain
    .then(() => (toWrite === null ? clearActiveRunRecord() : saveActiveRunRecord(toWrite)))
    .catch(() => undefined)
  return writeChain
}

const setRecord = (next: ActiveRunRecordV1 | null): void => {
  record = next
}

/**
 * Reads the record on first use. A record of another account is ignored and deleted (FR-023), so
 * what this returns always belongs to the signed-in account.
 */
const loadRecord = async (): Promise<ActiveRunRecordV1 | null> => {
  if (record === undefined) record = await loadActiveRunRecord()
  const accountId = currentAccountId()
  if (record !== null && accountId !== null && record.accountId !== accountId) {
    setRecord(null)
    clearActiveRun()
    await persist()
  }
  return record
}

const hasPendingWork = (current: ActiveRunRecordV1 | null): boolean =>
  current !== null && (current.pendingClaims.length > 0 || current.pendingEnd !== null)

/** Deletes a record that has nothing left to send and is not a run in progress. */
const deleteRecordIfFinished = (): void => {
  if (record && record.status === "ending" && !hasPendingWork(record)) {
    setRecord(null)
    void persist()
  }
}

// ─── Small helpers ───────────────────────────────────────────────────────────

const delay = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

const isNetworkFailure = (failure: ApiFailure): boolean =>
  failure.kind === "unreachable" ||
  failure.kind === "timeout" ||
  failure.kind === "offline" ||
  failure.kind === "disabled"

const SESSION_CODES: readonly ApiErrorCode[] = ["SESSION_INVALID", "SESSION_EXPIRED"]

/**
 * Codes that say nothing about the request itself (a busy or failing server, an expired token or
 * session): send it again later. Everything else a /runs endpoint can answer is final: CLAIM_REFUSED,
 * RUN_NOT_ACTIVE, RUN_OTHER_DEVICE and VALIDATION_FAILED are handled where they arrive.
 */
const RETRYABLE_CODES: readonly ApiErrorCode[] = ["RATE_LIMITED", "INTERNAL", "TOKEN_EXPIRED", ...SESSION_CODES]

/** Failures that say nothing about the request itself: send it again later. */
const isRetryable = (failure: ApiFailure): boolean =>
  isNetworkFailure(failure) || (failure.kind === "api" && RETRYABLE_CODES.includes(failure.body.code))

const report = <T>(result: ApiResult<T>): ApiResult<T> => {
  useConnection().reportResult(result)
  return result
}

const failureMessage = (failure: ApiFailure): string =>
  failure.kind === "api" ? playerMessageFor(failure.body.code) : playerMessageFor(failure.kind)

const returnToLobby = (): void => {
  useRunSession().endRun()
  try {
    phaserBridge.emit("cmd:return-to-lobby", {})
  } catch (error) {
    console.error("useRunSync: cmd:return-to-lobby handler threw", error)
  }
}

const notifyClaimWaiters = (): void => {
  if (record && record.pendingClaims.length > 0) return
  const waiters = claimWaiters
  claimWaiters = []
  for (const wake of waiters) wake()
}

/** Resolves when no claim is pending, or after `timeoutMs`, whichever comes first. */
const waitForClaims = (timeoutMs: number): Promise<void> => {
  if (!record || record.pendingClaims.length === 0) return Promise.resolve()
  return new Promise((resolve) => {
    const timer = setTimeout(done, timeoutMs)
    function done(): void {
      clearTimeout(timer)
      claimWaiters = claimWaiters.filter((wake) => wake !== done)
      resolve()
    }
    claimWaiters.push(done)
  })
}

// ─── Claims ──────────────────────────────────────────────────────────────────

/** The run is over on the server although this device still plays it (abandoned elsewhere). */
const endedElsewhere = (announce: boolean): void => {
  liveRun = null
  clearEndWindow()
  setRecord(null)
  void persist()
  clearActiveRun()
  notifyClaimWaiters()
  // After an account switch only the old record is closed: the new account hears nothing (FR-023).
  if (!announce) return
  notice.value = RUN_MESSAGES.endedElsewhere
  returnToLobby()
  void refresh()
}

const dropClaim = (claim: RunClaim): void => {
  if (!record) return
  const key = claimKey(claim)
  setRecord({ ...record, pendingClaims: record.pendingClaims.filter((p) => claimKey(p) !== key) })
}

const sendClaim = (runId: string, claim: RunClaim): Promise<void> => {
  const key = claimKey(claim)
  const running = claimsInFlight.get(key)
  if (running) return running
  const job = (async (): Promise<void> => {
    const epoch = getStateEpoch()
    const result = report(await claimLoot(runId, claim))
    claimsInFlight.delete(key)
    if (!record || record.runId !== runId) return
    // The account changed while the request was out: the old record is cleaned up, but nothing
    // reaches the new account's notices, and nothing more is sent with its session (FR-023).
    const switched = epoch !== getStateEpoch()

    if (result.ok) {
      claimInternalCounts.delete(key)
      const alreadyConfirmed = record.confirmedClaimKeys.includes(key)
      // The account changed while the request was out: the grant belongs to the old account.
      if (!result.data.repeat && !alreadyConfirmed && !switched) {
        mergeRunGrant(
          result.data.items,
          result.data.gold,
          result.data.diamonds,
          result.data.materials
        )
      }
      setRecord({
        ...record,
        pendingClaims: record.pendingClaims.filter((p) => claimKey(p) !== key),
        confirmedClaimKeys: alreadyConfirmed
          ? record.confirmedClaimKeys
          : [...record.confirmedClaimKeys, key],
      })
      void persist()
      afterClaimSettled(!switched)
      return
    }

    const { error } = result
    // A network failure was reported to useConnection above, and also starts the connection-lost
    // flow below. The claim stays pending until the recovery probe succeeds.
    if (error.kind !== "api") {
      claimInternalCounts.delete(key)
      if (!switched) markConnectionLost()
      return
    }
    const { code } = error.body
    if (code === "INTERNAL") {
      const count = (claimInternalCounts.get(key) ?? 0) + 1
      if (count < MAX_CONSECUTIVE_INTERNAL) {
        claimInternalCounts.set(key, count)
        return
      }
      // Given up on: the rest of the record stays as it is.
      claimInternalCounts.delete(key)
      if (!switched) notice.value = RUN_MESSAGES.resultsPartlyLost
      dropClaim(claim)
      void persist()
      afterClaimSettled(!switched)
      return
    }
    claimInternalCounts.delete(key)
    if (code === "RATE_LIMITED") {
      scheduleRateLimitRetry(error.retryAfterSeconds)
      return
    }
    if (isRetryable(error)) return
    if ((code === "RUN_NOT_ACTIVE" || code === "RUN_OTHER_DEVICE") && record.status === "running") {
      if (liveRun !== null) {
        endedElsewhere(!switched)
        return
      }
    }
    // Refused for good (CLAIM_REFUSED, a closed run, a malformed claim): retrying cannot help.
    // INTERNAL and the other retryable codes returned above and keep the claim pending.
    dropClaim(claim)
    void persist()
    afterClaimSettled(!switched)
  })()
  claimsInFlight.set(key, job)
  return job
}

const afterClaimSettled = (sendMore: boolean): void => {
  notifyClaimWaiters()
  deleteRecordIfFinished()
  if (sendMore) pumpClaims()
}

const scheduleRateLimitRetry = (retryAfterSeconds: number | undefined): void => {
  if (rateLimitTimer !== null) return
  const seconds = retryAfterSeconds ?? DEFAULT_RATE_LIMIT_WAIT_SECONDS
  rateLimitTimer = setTimeout(() => {
    rateLimitTimer = null
    pumpClaims()
  }, seconds * 1000)
}

/** Starts requests for pending claims, up to the in-flight limit. A failed claim waits for the next trigger. */
const pumpClaims = (): void => {
  if (!record || rateLimitTimer !== null) return
  for (const claim of record.pendingClaims) {
    if (claimsInFlight.size >= MAX_CLAIMS_IN_FLIGHT) return
    if (claimsInFlight.has(claimKey(claim))) continue
    void sendClaim(record.runId, claim)
  }
}

/**
 * Sends every pending claim once and waits for the answers. Resolves true when none is left.
 * For the places that must not drop anything silently (start, refused resume, account switch).
 */
const flushClaims = async (): Promise<boolean> => {
  for (;;) {
    await Promise.all([...claimsInFlight.values()])
    const current = record
    if (!current || current.pendingClaims.length === 0) return true
    const batch = current.pendingClaims.slice(0, MAX_CLAIMS_IN_FLIGHT)
    const before = current.pendingClaims.length
    await Promise.all(batch.map((claim) => sendClaim(current.runId, claim)))
    if ((record?.pendingClaims.length ?? 0) >= before) return false
  }
}

/**
 * Sends each debug item once, best effort (DEV only, research R13): not a run claim, so it never
 * enters the persisted queue and is never retried. A failure is a console warning.
 */
const claimDebugItems = (runId: string, items: { baseId: string; rarity: Rarity }[]): void => {
  if (!import.meta.env.DEV) return
  const { claimDebugItem } = useDevTools()
  for (const item of items) void claimDebugItem(runId, item)
}

// ─── Ping and connection loss (Story 3, research R9) ─────────────────────────

const stopPing = (): void => {
  if (pingTimer !== null) {
    clearInterval(pingTimer)
    pingTimer = null
  }
  pingInFlight = false
}

const pingOnce = async (runId: string): Promise<void> => {
  pingInFlight = true
  const epoch = getStateEpoch()
  try {
    const result = report(await pingRun(runId))
    // After an account switch the answer belongs to the old account: it touches nothing (FR-023).
    if (epoch !== getStateEpoch() || result.ok) return
    if (!record || record.runId !== runId || record.status !== "running" || liveRun === null) return
    const { error } = result
    if (isNetworkFailure(error)) {
      markConnectionLost()
      return
    }
    if (error.kind === "api" && (error.body.code === "RUN_NOT_ACTIVE" || error.body.code === "RUN_OTHER_DEVICE")) {
      endedElsewhere(true)
    }
  } finally {
    pingInFlight = false
  }
}

const tickPing = (): void => {
  const current = record
  // A tick that finds the run gone, or the account switched, ends the timer for good.
  if (liveRun === null || !current || current.status !== "running" || liveRunEpoch !== getStateEpoch()) {
    stopPing()
    return
  }
  if (playerPaused || pingInFlight || useRunSession().connectionLost.value) return
  void pingOnce(current.runId)
}

/** Called when a run starts or resumes: the 15 seconds count from here. */
const beginLiveRun = (run: { stageId: StageId; difficulty: Difficulty }): void => {
  liveRun = run
  liveRunEpoch = getStateEpoch()
  playerPaused = false
  stopPing()
  pingTimer = setInterval(tickPing, PING_INTERVAL_MS)
}

const emitConnectionEvent = (event: "cmd:connection-lost" | "cmd:connection-restored"): void => {
  try {
    phaserBridge.emit(event, {})
  } catch (error) {
    console.error(`useRunSync: ${event} handler threw`, error)
  }
}

/**
 * Probes `GET /health` with backoff until the server answers (never `ping`), sends the pending
 * claims, and then lifts the pause. A recovery that is no longer needed (the run ended, the
 * account changed) just clears the flag.
 */
const recover = async (id: number, epoch: number): Promise<void> => {
  const connection = useConnection()
  const session = useRunSession()
  const needed = (): boolean =>
    id === recoveryId && liveRun !== null && epoch === getStateEpoch() && session.connectionLost.value
  for (let attempt = 0; ; attempt++) {
    await delay(PROBE_BACKOFF_MS[Math.min(attempt, PROBE_BACKOFF_MS.length - 1)])
    if (!needed()) break
    if ((await connection.retry()) !== "online") continue
    if (!needed()) break
    await flushClaims()
    if (!needed()) break
    // A claim that failed on the network again means the connection is still not back.
    if (connection.status.value !== "online") continue
    session.setConnectionLost(false)
    emitConnectionEvent("cmd:connection-restored")
    return
  }
  if (id !== recoveryId) return
  session.setConnectionLost(false)
  emitConnectionEvent("cmd:connection-restored")
}

/** Pauses the run (`cmd:connection-lost`) and starts probing. Only a run that is going counts. */
const markConnectionLost = (): void => {
  const session = useRunSession()
  if (session.connectionLost.value || liveRun === null || liveRunEpoch !== getStateEpoch()) return
  session.setConnectionLost(true)
  emitConnectionEvent("cmd:connection-lost")
  recoveryId += 1
  void recover(recoveryId, liveRunEpoch)
}

// ─── Session ended during a run (Story 4, research R11) ──────────────────────

/**
 * The session ended while a run is going (401 `SESSION_EXPIRED` or `SESSION_INVALID`): the run
 * pauses as for a lost connection, but the connection coming back does not lift it, only a sign-in
 * does. Returns true when a run is now paused for this reason, false when no run is going (the
 * caller then handles the ended session as usual).
 */
export const pauseRunForEndedSession = (): boolean => {
  if (sessionEndedAccountId !== null) return true
  if (liveRun === null || !record || record.status !== "running") return false
  const session = useRunSession()
  sessionEndedAccountId = record.accountId
  // A probe loop for a lost connection must not lift this pause.
  recoveryId += 1
  session.setSessionEnded(true)
  if (!session.connectionLost.value) {
    session.setConnectionLost(true)
    emitConnectionEvent("cmd:connection-lost")
  }
  return true
}

/** The account whose run is paused for an ended session, or null. */
export const endedSessionRunAccountId = (): string | null => sessionEndedAccountId

/**
 * The player signed back in to the account whose session ended: the run continues. Signing in
 * cleared the game state (a new state epoch), so the run adopts the new epoch to keep pinging.
 */
export const resumeRunAfterSignIn = (): void => {
  if (sessionEndedAccountId === null) return
  sessionEndedAccountId = null
  const session = useRunSession()
  session.setSessionEnded(false)
  if (liveRun === null) {
    session.setConnectionLost(false)
    return
  }
  liveRunEpoch = getStateEpoch()
  session.setConnectionLost(false)
  emitConnectionEvent("cmd:connection-restored")
  pumpClaims()
}

// ─── Bridge handlers ─────────────────────────────────────────────────────────

const handleLootCollected = ({
  claims,
  snapshot,
  debugItems,
}: BridgeEventMap["run:loot-collected"]): void => {
  if (!record || record.status !== "running" || liveRun === null) return
  const known = new Set(record.pendingClaims.map(claimKey))
  for (const key of record.confirmedClaimKeys) known.add(key)
  const fresh: RunClaim[] = []
  for (const claim of claims) {
    const key = claimKey(claim)
    if (known.has(key)) continue
    known.add(key)
    fresh.push(claim)
  }
  setRecord({ ...record, snapshot, pendingClaims: [...record.pendingClaims, ...fresh] })
  setActiveRun(snapshot)
  // Written first, then sent: a claim is never in memory only (FR-015a).
  void persist().then(pumpClaims)
  if (debugItems && debugItems.length > 0) claimDebugItems(record.runId, debugItems)
}

const handlePlayerPaused = (): void => {
  playerPaused = true
}

const handlePlayerResumed = (): void => {
  playerPaused = false
}

const handleHeartbeat = ({ snapshot }: BridgeEventMap["run:heartbeat"]): void => {
  if (!record || record.status !== "running" || liveRun === null) return
  setRecord({ ...record, snapshot })
  setActiveRun(snapshot)
  void persist()
}

// ─── Ending a run ────────────────────────────────────────────────────────────

function clearEndWindow(): void {
  endWindowOpen = false
  if (endWindowTimer !== null) {
    clearTimeout(endWindowTimer)
    endWindowTimer = null
  }
}

const publishUnavailable = (message: string): void => {
  const wasShowingSaving = lastRunResult.value?.phase === "saving"
  notice.value = message
  if (!wasShowingSaving || lastRunResult.value === null) return
  lastRunResult.value = { ...lastRunResult.value, phase: "unavailable", result: null }
  returnToLobby()
}

const finishEndDelivered = (result: RunResultDto, request: EndRunRequest): void => {
  if (record) {
    setRecord({ ...record, pendingEnd: null })
    deleteRecordIfFinished()
    void persist()
  }
  clearActiveRun()
  clearEndWindow()
  const showing = lastRunResult.value
  // Every outcome publishes its result, a pause-menu surrender too (feature 033, research R1).
  // The resume dialog's Surrender never has a result in its saving phase, so it shows no screen.
  if (showing?.phase === "saving" && !surrenderWaiting) {
    lastRunResult.value = { ...showing, phase: "saved", result }
    return
  }
  // A late success always tells the player; a Surrender delivered while its caller waits does not.
  if (request.outcome !== "surrender" || !surrenderWaiting) notice.value = RUN_MESSAGES.resultsSaved
}

const dropEnd = (message: string, announce: boolean): void => {
  endInternalCount = 0
  setRecord(null)
  void persist()
  clearActiveRun()
  clearEndWindow()
  notifyClaimWaiters()
  if (announce) publishUnavailable(message)
}

/** The text for an end report the server answered `RUN_NOT_ACTIVE`, by the run's end reason. */
const endNotActiveMessage = (reason: RunEndReason | undefined): string => {
  if (reason === "abandoned") return RUN_MESSAGES.endedElsewhere
  if (reason === "victory" || reason === "death" || reason === "surrender") {
    return RUN_MESSAGES.resultsSaved
  }
  return RUN_MESSAGES.resultsExpired
}

/** One end report attempt. "retry" means it was not delivered and may be sent again. */
const sendEndOnce = async (
  current: ActiveRunRecordV1,
  request: EndRunRequest
): Promise<"done" | "retry" | "dropped" | "session"> => {
  const epoch = getStateEpoch()
  const result = report(await endRun(current.runId, request))
  if (!record || record.runId !== current.runId) return "dropped"
  if (result.ok && epoch !== getStateEpoch()) {
    // Delivered, but the account changed while the request was out (FR-023): the answer must
    // reach neither the new account's state nor its notices. Only the old record is closed.
    endInternalCount = 0
    setRecord(null)
    void persist()
    clearActiveRun()
    clearEndWindow()
    notifyClaimWaiters()
    return "done"
  }
  if (result.ok) {
    endInternalCount = 0
    applyServerState(result.data.state)
    finishEndDelivered(result.data.result, request)
    return "done"
  }
  const { error } = result
  if (error.kind === "api" && error.body.code === "INTERNAL") {
    endInternalCount += 1
    if (endInternalCount < MAX_CONSECUTIVE_INTERNAL) return "retry"
    dropEnd(RUN_MESSAGES.resultsPartlyLost, epoch === getStateEpoch())
    return "dropped"
  }
  endInternalCount = 0
  // The sign-in flow takes over; the record stays and is sent again after signing in.
  if (error.kind === "api" && SESSION_CODES.includes(error.body.code)) return "session"
  if (isRetryable(error)) return "retry"
  if (error.kind !== "api") return "retry"
  if (error.body.code === "RUN_NOT_ACTIVE") {
    // The server says why the run was no longer active (R17); no reason reads as expired.
    const reason = errorDetails(error.body, "RUN_NOT_ACTIVE")?.reason
    dropEnd(endNotActiveMessage(reason), epoch === getStateEpoch())
    void refresh()
  } else if (error.body.code === "RUN_OTHER_DEVICE") {
    dropEnd(RUN_MESSAGES.endedElsewhere, epoch === getStateEpoch())
  } else {
    dropEnd(failureMessage(error), epoch === getStateEpoch())
  }
  return "dropped"
}

/**
 * Sends the record's end report, with the same `requestId` every time. Inside the 15 second window
 * it retries; outside it (reconnect, visibility, launch) it makes one attempt per trigger.
 */
const deliverEnd = (options: { waitForClaims: boolean }): Promise<void> => {
  if (endDelivery !== null) return endDelivery
  const job = (async (): Promise<void> => {
    if (options.waitForClaims) {
      pumpClaims()
      await waitForClaims(CLAIM_WAIT_MS)
    }
    for (;;) {
      const current = record
      const request = current?.pendingEnd ?? null
      if (!current || request === null) return
      const outcome = await sendEndOnce(current, request)
      if (outcome !== "retry" || !endWindowOpen) return
      await delay(END_RETRY_MS)
      if (!endWindowOpen) return
    }
  })().finally(() => {
    endDelivery = null
  })
  endDelivery = job
  return job
}

const handleRunEnded = (event: BridgeEventMap["run:ended"]): void => {
  if (!record || record.status !== "running" || liveRun === null) return
  liveRun = null
  const pendingEnd: EndRunRequest = {
    requestId: randomUuid(),
    outcome: event.outcome,
    stageTimeMs: event.stageTimeMs,
    bossesKilled: event.bossesKilled,
    killGold: event.killGold,
  }
  // Before any request: the run can never be offered for resume again (no undo of a death).
  endInternalCount = 0
  setRecord({ ...record, status: "ending", pendingEnd })
  void persist()
  clearActiveRun()
  lastRunResult.value = {
    seq: (lastRunResult.value?.seq ?? 0) + 1,
    phase: "saving",
    kills: event.kills,
    revealDelayMs: event.deathAnimMs,
    result: null,
  }
  clearEndWindow()
  endWindowOpen = true
  endWindowTimer = setTimeout(() => {
    endWindowTimer = null
    endWindowOpen = false
    if (lastRunResult.value?.phase === "saving") publishUnavailable(RUN_MESSAGES.resultsDeferred)
  }, END_REPORT_WINDOW_MS)
  void deliverEnd({ waitForClaims: true })
}

// ─── Re-sending what is pending ──────────────────────────────────────────────

/**
 * Sends what the record still holds: its claims, and its end report when it has one. Called on
 * reconnect, on returning to the app and at launch; the connection flow (T042) also calls it
 * after a recovery probe succeeds.
 */
export const resendPending = async (): Promise<void> => {
  const current = await loadRecord()
  if (!current) return
  pumpClaims()
  if (current.pendingEnd !== null && liveRun === null) await deliverEnd({ waitForClaims: false })
}

/** Delivers the record of an earlier run before a new one starts. True when nothing is left. */
const deliverEarlierRecord = async (): Promise<boolean> => {
  const current = await loadRecord()
  if (!current) return true
  const claimsDelivered = await flushClaims()
  if (!claimsDelivered) return false
  if (record?.pendingEnd) await deliverEnd({ waitForClaims: false })
  return !hasPendingWork(record ?? null)
}

// ─── Starting, resuming, surrendering, restarting ────────────────────────────

const startFailure = (
  kind: Exclude<RunStartFailureKind, "run-active">,
  message: string
): StartRunOutcome => ({ ok: false, kind, message })

/** The lobby's Start run: refused locally while not online (FR-018), nothing is sent. */
export const startRun = async (options: StartRunOptions = {}): Promise<StartRunOutcome> => {
  // View-only lobby (FR-014b): refused before anything else, nothing is sent.
  if (useGameState().runElsewhere.value) {
    return startFailure("run-elsewhere", playerMessageFor("run-elsewhere"))
  }
  if (useConnection().status.value !== "online") {
    return startFailure("connection", playerMessageFor("connection-required"))
  }
  const epoch = getStateEpoch()
  const outcome = await startRunOnServer(options)
  if (!outcome.ok && outcome.kind === "run-active") openRunActive(outcome, options, epoch)
  return outcome
}

const openRunActive = (
  active: { runId: string },
  options: StartRunOptions,
  epoch: number
): void => {
  runActiveContext = { options, epoch }
  runActive.value = { runId: active.runId, busy: false, error: null }
}

const closeRunActive = (): void => {
  runActive.value = null
  runActiveContext = null
}

/** The dialog's Cancel: nothing is sent. */
export const dismissRunActive = (): void => {
  if (runActive.value?.busy) return
  closeRunActive()
}

/**
 * The abandon request shared by the dialog and the view-only notice (T048). The loot the server
 * already has stays and no end rewards are granted. The returned state is applied; a run that is
 * no longer active (`RUN_NOT_ACTIVE`) counts as already gone.
 */
const abandonOnServer = async (
  runId: string,
  epoch: number
): Promise<{ ok: true; gone: boolean } | { ok: false; error: ApiFailure } | { stale: true }> => {
  const result = report(await abandonRun(runId, { requestId: randomUuid() }))
  // The account changed meanwhile: the answer belongs to the old one and is dropped.
  if (epoch !== getStateEpoch()) return { stale: true }
  if (result.ok) {
    applyServerState(result.data.state)
    return { ok: true, gone: false }
  }
  const alreadyGone = result.error.kind === "api" && result.error.body.code === "RUN_NOT_ACTIVE"
  return alreadyGone ? { ok: true, gone: true } : { ok: false, error: result.error }
}

/**
 * The dialog's Abandon: `abandonRun` for the blocking run (the loot the server already has stays,
 * no end rewards), then the refused start again with a new requestId. A failed abandon keeps the
 * dialog open with the reason and starts nothing.
 */
export const abandonActiveRunAndStart = async (): Promise<StartRunOutcome> => {
  const choice = runActive.value
  const context = runActiveContext
  if (choice === null || context === null || choice.busy) {
    return startFailure("not-ready", playerMessageFor("not-ready"))
  }
  if (context.epoch !== getStateEpoch()) {
    closeRunActive()
    return startFailure("not-ready", playerMessageFor("not-ready"))
  }
  runActive.value = { ...choice, busy: true, error: null }
  const abandoned = await abandonOnServer(choice.runId, context.epoch)
  if ("stale" in abandoned) {
    // The account changed meanwhile: this choice belonged to the old one.
    closeRunActive()
    return startFailure("not-ready", playerMessageFor("not-ready"))
  }
  if (!abandoned.ok) {
    const message = failureMessage(abandoned.error)
    runActive.value = { ...choice, busy: false, error: message }
    return startFailure(isNetworkFailure(abandoned.error) ? "connection" : "refused", message)
  }
  if (record && record.runId === choice.runId) {
    // This device's own record of the run it just gave up.
    setRecord(null)
    await persist()
    clearActiveRun()
  }
  const started = await startRunOnServer(context.options)
  if (!started.ok && started.kind === "run-active") {
    openRunActive(started, context.options, context.epoch)
  } else {
    closeRunActive()
  }
  return started
}

export type AbandonOtherDeviceOutcome = { ok: true } | { ok: false; message: string }

/** The abandon request in flight, or null. Identity tells a request from a later one. */
let abandoningOtherDevice: object | null = null

/**
 * The view-only notice's "Abandon run" (FR-014b): abandons the run another device is playing. The
 * returned state clears `activeRunRef`, so the lobby is usable again. Allowed from any device. The
 * playing device finds out on its next report (R17).
 */
export const abandonOtherDeviceRun = async (): Promise<AbandonOtherDeviceOutcome> => {
  const game = useGameState()
  const runRef = game.state.activeRunRef
  if (runRef === null || runRef.sameDevice) {
    return { ok: false, message: playerMessageFor("not-ready") }
  }
  if (abandoningOtherDevice !== null) return { ok: false, message: playerMessageFor("busy") }
  if (useConnection().status.value !== "online") {
    return { ok: false, message: playerMessageFor("connection-required") }
  }
  const epoch = getStateEpoch()
  const token = {}
  abandoningOtherDevice = token
  try {
    const abandoned = await abandonOnServer(runRef.runId, epoch)
    if ("stale" in abandoned) return { ok: false, message: playerMessageFor("not-ready") }
    if (abandoned.ok) {
      // The run was already gone: that answer carries no state, so look at what the server has.
      if (abandoned.gone) void refresh()
      return { ok: true }
    }
    return { ok: false, message: abandonFailureMessage(abandoned.error) }
  } finally {
    if (abandoningOtherDevice === token) abandoningOtherDevice = null
  }
}

/** A connection or rate-limit failure keeps its own text; anything else is the generic one. */
const abandonFailureMessage = (failure: ApiFailure): string => {
  if (isNetworkFailure(failure)) return failureMessage(failure)
  if (failure.kind === "api" && failure.body.code === "RATE_LIMITED") return failureMessage(failure)
  return RUN_ELSEWHERE_TEXTS.abandonFailed
}

// Restart from the pause menu is a run-side action: it skips the lobby's offline guard.
const startRunOnServer = async (options: StartRunOptions = {}): Promise<StartRunOutcome> => {
  const game = useGameState()
  const accountId = currentAccountId()
  if (!game.isReady.value || accountId === null) {
    return startFailure("not-ready", playerMessageFor("not-ready"))
  }
  if (startInFlight) return startFailure("busy", playerMessageFor("busy"))
  startInFlight = true
  try {
    // The run starts on the hero the player sees: wait for selections still on their way.
    await usePlayerActions().settleSelections()
    if (!(await deliverEarlierRecord())) {
      return startFailure("connection", playerMessageFor("unreachable"))
    }

    const epoch = getStateEpoch()
    const stageId = options.stageId ?? game.state.selectedStage
    const difficulty = options.difficulty ?? game.state.selectedDifficulty
    const result = report(
      await startRunRequest({
        requestId: randomUuid(),
        stageId,
        difficulty,
        // The server accepts dev runs only while its dev module is active (research R13).
        ...(import.meta.env.DEV ? { dev: true } : {}),
      })
    )
    if (epoch !== getStateEpoch()) return startFailure("not-ready", playerMessageFor("not-ready"))
    if (!result.ok) {
      const { error } = result
      const active = error.kind === "api" ? errorDetails(error.body, "RUN_ACTIVE") : undefined
      if (active && !active.sameDevice) {
        // Another device's run that this state didn't know about: show the real state, whose
        // view-only notice takes over. No dialog (FR-014b, R17).
        void refresh()
        return startFailure("run-elsewhere", playerMessageFor("run-elsewhere"))
      }
      if (active) {
        return {
          ok: false,
          kind: "run-active",
          message: GENERIC_MESSAGE,
          runId: active.runId,
        }
      }
      return startFailure(isNetworkFailure(error) ? "connection" : "refused", failureMessage(error))
    }

    const { runId, seed, state, materialFactor, loadout, xpFactor } = result.data
    // Feature 038 (research R3): a new run plays only with the server's loadout, never the lobby's.
    // The server run stays active; the next Start meets RUN_ACTIVE on this device.
    if (!isHeroLoadout(loadout)) return startFailure("refused", GENERIC_MESSAGE)
    applyServerState(state)
    setRecord({
      version: 1,
      accountId,
      runId,
      seed,
      materialFactor,
      // Feature 038 (FR-002): kept until the record is deleted; a resume plays with this loadout.
      loadout,
      xpFactor,
      status: "running",
      snapshot: null,
      pendingClaims: [],
      confirmedClaimKeys: [],
      pendingEnd: null,
    })
    await persist()
    // The run has no snapshot yet; the first heartbeat sets `state.activeRun`.
    clearActiveRun()
    beginLiveRun({ stageId, difficulty })

    useRunSession().startRun()
    phaserBridge.emit("cmd:start-run", {
      stageId,
      difficulty,
      seed,
      materialFactor,
      equippedWeapon: resolveEquippedWeapon(loadout.inventory, loadout.equipped),
      loadout,
    })
    return { ok: true, runId, seed }
  } finally {
    startInFlight = false
  }
}

/** The resume dialog's "Continue": asks the server first, then starts Phaser from the snapshot. */
export const resumeRun = async (): Promise<ResumeOutcome> => {
  const current = await loadRecord()
  const snapshot = current?.snapshot ?? null
  if (!current || current.status !== "running" || snapshot === null) {
    return { ok: false, kind: "no-record", message: playerMessageFor("not-ready") }
  }
  const result = report(await resumeRunRequest(current.runId))
  if (!result.ok) {
    const { error } = result
    const reason =
      error.kind === "api" ? errorDetails(error.body, "RUN_NOT_RESUMABLE")?.reason : undefined
    if (reason !== undefined) {
      // Nothing pending is dropped silently: its claims go out before the record is deleted.
      await flushClaims()
      setRecord(null)
      await persist()
      clearActiveRun()
      void refresh()
      // The resume dialog goes away with the record: the lobby keeps showing the reason.
      const message = notResumableMessage(reason)
      notice.value = message
      return { ok: false, kind: "not-resumable", reason, message }
    }
    return { ok: false, kind: "connection", message: failureMessage(error) }
  }

  const resumed = record
  if (!resumed || resumed.runId !== current.runId) {
    return { ok: false, kind: "no-record", message: playerMessageFor("not-ready") }
  }
  // The server's stored factor is the one applied (feature 012, research R17).
  const { materialFactor } = result.data
  if (resumed.seed !== result.data.seed || resumed.materialFactor !== materialFactor) {
    setRecord({ ...resumed, seed: result.data.seed, materialFactor })
    void persist()
  }
  beginLiveRun({ stageId: snapshot.stageId, difficulty: snapshot.difficulty })
  // Claims of the resumed record go out again; confirmed ones are never merged twice.
  pumpClaims()
  // Feature 038 (FR-006, FR-007): the loadout saved with the run, even when an item of it is no
  // longer in the account. Only a record saved before 038 has none: it plays the lobby's copy.
  const loadout = resumed.loadout ?? lobbyLoadout(useGameState().snapshot())
  useRunSession().startRun()
  phaserBridge.emit("cmd:start-run", {
    stageId: snapshot.stageId,
    difficulty: snapshot.difficulty,
    seed: result.data.seed,
    materialFactor,
    resumeSnapshot: snapshot,
    equippedWeapon:
      snapshot.equippedWeapon ?? resolveEquippedWeapon(loadout.inventory, loadout.equipped),
    loadout,
  })
  return { ok: true }
}

/**
 * The resume dialog's "Surrender": pending claims first, then `endRun({ outcome: "surrender" })`
 * with the snapshot's stage time, boss kills and kill gold. The report is kept as an `ending` record, so a failed
 * attempt is retried like any other end report.
 */
export const surrenderRun = async (): Promise<SurrenderOutcome> => {
  const loaded = await loadRecord()
  if (!loaded || loaded.status !== "running") {
    return { ok: false, kind: "no-record", message: playerMessageFor("not-ready") }
  }
  pumpClaims()
  await waitForClaims(CLAIM_WAIT_MS)
  const current = record
  if (!current || current.runId !== loaded.runId) {
    return { ok: false, kind: "no-record", message: playerMessageFor("not-ready") }
  }
  const snapshot = current.snapshot
  setRecord({
    ...current,
    status: "ending",
    pendingEnd: {
      requestId: randomUuid(),
      outcome: "surrender",
      stageTimeMs: snapshot?.stageTimeMs ?? 0,
      bossesKilled: snapshot?.bossesKilled ?? 0,
      killGold: snapshot?.collectedGold ?? 0,
    },
  })
  await persist()
  clearActiveRun()
  endInternalCount = 0
  surrenderWaiting = true
  try {
    await deliverEnd({ waitForClaims: false })
  } finally {
    surrenderWaiting = false
  }
  const saved = !record || record.pendingEnd === null
  if (!saved) notice.value = RUN_MESSAGES.resultsDeferred
  return { ok: true, saved }
}

/**
 * The pause menu's Restart: pending claims, `abandonRun`, then a new run with a new seed. When the
 * server cannot be reached, the run goes on and nothing changes.
 */
export const restartRun = async (): Promise<StartRunOutcome> => {
  const current = record
  const playing = liveRun
  if (!current || current.status !== "running" || playing === null) {
    return startFailure("not-ready", playerMessageFor("not-ready"))
  }
  pumpClaims()
  await waitForClaims(CLAIM_WAIT_MS)
  const result = report(await abandonRun(current.runId, { requestId: randomUuid() }))
  if (result.ok) {
    applyServerState(result.data.state)
  } else {
    const alreadyGone = result.error.kind === "api" && result.error.body.code === "RUN_NOT_ACTIVE"
    if (!alreadyGone) {
      const { error } = result
      return startFailure(isNetworkFailure(error) ? "connection" : "refused", failureMessage(error))
    }
  }
  liveRun = null
  setRecord(null)
  await persist()
  clearActiveRun()
  const started = await startRunOnServer(playing)
  if (!started.ok) {
    // The old run is gone on the server: the game cannot go on, so the player leaves it.
    returnToLobby()
    notice.value = started.message
  }
  return started
}

/**
 * Account switch mid-run (sign-in to another account, a new guest), best effort and with the old
 * session, so it must be called before the session is replaced: pending claims go out, the run is
 * abandoned, and the record is deleted. If any of it fails, the run expires on its own after 24
 * hours.
 */
export const abandonForAccountSwitch = async (): Promise<void> => {
  const current = record === undefined ? await loadActiveRunRecord().catch(() => null) : record
  if (record === undefined) setRecord(current)
  if (!current) return
  // A run paused for an ended session has no session left to send with.
  const pausedForEndedSession = sessionEndedAccountId !== null
  sessionEndedAccountId = null
  // A live run is playing in the scene: the switch ends it too (feature 033, research R5).
  const hadLiveRun = liveRun !== null
  liveRun = null
  // The recovery loop must not wait for its next wake-up to notice the switch.
  recoveryId += 1
  useRunSession().setConnectionLost(false)
  useRunSession().setSessionEnded(false)
  clearEndWindow()
  if (pausedForEndedSession) {
    // The session ended, so there is no old session to send with: nothing is sent (a request
    // without tokens would report the session as ended a second time, mid-switch).
    setRecord(null)
    await persist()
    clearActiveRun()
    notifyClaimWaiters()
    returnToLobby()
    return
  }
  try {
    await flushClaims()
    // A finished run whose report is still pending: one attempt with the old session first.
    // Only when that fails is the run abandoned.
    // An attempt already on its way (launch, reconnect) counts as the one attempt: it is waited
    // for, and when it fails the run is abandoned without sending another.
    const attemptOnItsWay = endDelivery !== null
    if (endDelivery !== null) await endDelivery
    if (!record || record.runId !== current.runId) return
    const ending = record
    if (!attemptOnItsWay && ending.status === "ending" && ending.pendingEnd !== null) {
      if ((await sendEndOnce(ending, ending.pendingEnd)) === "done") return
    }
    await abandonRun(current.runId, { requestId: randomUuid() })
  } catch {
    // best effort
  } finally {
    // This can finish late (useAuth stops waiting after 5 seconds): it must never clear the
    // record of a run that started in the meantime.
    if (record && record.runId === current.runId) {
      setRecord(null)
      await persist()
      clearActiveRun()
      notifyClaimWaiters()
    }
    // Not when a newer run started meanwhile (it owns `liveRun` now). It sits in the `finally`
    // because the `try` has early returns.
    if (hadLiveRun && liveRun === null) returnToLobby()
  }
}

// ─── Launch ──────────────────────────────────────────────────────────────────

/** Handles the record left by an earlier launch: sends what is pending, offers a running run. */
const processLaunchRecord = async (): Promise<void> => {
  const current = await loadRecord()
  if (!current) return
  if (current.status === "ending") {
    // Never offered for resume; its end report and claims are sent again.
    clearActiveRun()
    await resendPending()
    return
  }
  if (liveRun === null && current.snapshot !== null && useGameState().state.activeRun === null) {
    setActiveRun(current.snapshot)
  }
  // Even when the player does not resume, what was collected must reach the server.
  pumpClaims()
}

// ─── Install ─────────────────────────────────────────────────────────────────

const resetModuleState = (): void => {
  record = undefined
  writeChain = Promise.resolve()
  liveRun = null
  stopPing()
  playerPaused = false
  recoveryId += 1
  sessionEndedAccountId = null
  useRunSession().setConnectionLost(false)
  useRunSession().setSessionEnded(false)
  claimsInFlight.clear()
  if (rateLimitTimer !== null) clearTimeout(rateLimitTimer)
  rateLimitTimer = null
  claimWaiters = []
  endDelivery = null
  clearEndWindow()
  startInFlight = false
  abandoningOtherDevice = null
  claimInternalCounts.clear()
  endInternalCount = 0
  surrenderWaiting = false
  closeRunActive()
}

/**
 * Registers the bridge handlers and the triggers that re-send what is pending (reconnect,
 * returning to the app, launch). Safe to call more than once: while an install is active the
 * existing disposer is returned. The disposer removes everything and resets the module's
 * in-memory state; it does not touch the stored record or `lastRunResult`.
 */
export const installRunSync = (): (() => void) => {
  if (activeDisposer) return activeDisposer

  const connection = useConnection()
  const auth = useAuth()
  const unsubscribers: Array<() => void> = [
    phaserBridge.on("run:loot-collected", handleLootCollected),
    phaserBridge.on("run:heartbeat", handleHeartbeat),
    phaserBridge.on("run:ended", handleRunEnded),
    phaserBridge.on("run:paused", handlePlayerPaused),
    phaserBridge.on("run:resumed", handlePlayerResumed),
  ]

  const resend = (): void => {
    void resendPending().catch(() => undefined)
  }
  const handleVisibility = (): void => {
    if (typeof document !== "undefined" && document.visibilityState === "visible") resend()
  }
  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", handleVisibility)
    unsubscribers.push(() => document.removeEventListener("visibilitychange", handleVisibility))
  }
  unsubscribers.push(
    watch(connection.status, (status) => {
      if (status !== "online") {
        markConnectionLost()
        return
      }
      resend()
    })
  )
  // Launch: once the account is known and its state is loaded, and again whenever either changes
  // (a record of another account is deleted, FR-023; the state is cleared and loaded again on an
  // account change, which drops `state.activeRun`).
  const game = useGameState()
  unsubscribers.push(
    watch(
      () => [auth.ready.value, auth.account.value?.id ?? null, game.isReady.value] as const,
      ([isAuthReady, accountId, isStateReady]) => {
        if (isAuthReady && accountId !== null && isStateReady) {
          void processLaunchRecord().catch(() => undefined)
        }
      },
      { immediate: true }
    )
  )

  const disposer = (): void => {
    if (activeDisposer !== disposer) return
    for (const unsubscribe of unsubscribers) unsubscribe()
    resetModuleState()
    activeDisposer = null
  }
  activeDisposer = disposer
  return disposer
}

export const useRunSync = () => ({
  lastRunResult: readonly(lastRunResult),
  notice: readonly(notice),
  runActive: readonly(runActive),
  abandonActiveRunAndStart,
  abandonOtherDeviceRun,
  dismissRunActive,
  clearNotice: (): void => {
    notice.value = null
  },
  startRun,
  restartRun,
  resumeRun,
  surrenderRun,
  resendPending,
  abandonForAccountSwitch,
})

export type UseRunSyncApi = ReturnType<typeof useRunSync>
