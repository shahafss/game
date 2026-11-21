import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type {
  AccountDto,
  ApiErrorCode,
  ApiErrorDetails,
  RunClaim,
  RunClaimResponse,
  RunResultDto,
} from "@/types/api"
import type { ApiResult } from "@/api/client"
import { useConnection } from "@/composables/useConnection"
import { clearState, setActiveRun, useGameState } from "@/composables/useGameState"
import { installGameplaySync, lobbyLoadout } from "@/composables/useGameplaySync"
import { resolveEquippedWeapon } from "@/composables/useEquippedWeapon"
import { loadActiveRunRecord, saveActiveRunRecord } from "@/composables/usePersistence"
import { usePlayerActions } from "@/composables/usePlayerActions"
import { useRunSession } from "@/composables/useRunSession"
import {
  abandonForAccountSwitch,
  claimKey,
  endedSessionRunAccountId,
  installRunSync,
  pauseRunForEndedSession,
  resumeRunAfterSignIn,
  resendPending,
  restartRun,
  resumeRun,
  startRun,
  surrenderRun,
  useRunSync,
} from "@/composables/useRunSync"
import { GENERIC_MESSAGE, playerMessageFor } from "@/data/playerMessages"
import { RUN_MESSAGES } from "@/data/runMessages"
import { phaserBridge } from "@/game/PhaserBridge"
import { BASE_CHARACTER_STATS, NO_RUN_EFFECTS } from "@/types/character"
import { toItemId, toStageId } from "@/types/ids"
import type { BridgeEventMap, HeroLoadout } from "@/types/events"
import type { Item } from "@/types/item"
import type { ActiveRunRecordV1, MidRunSnapshot } from "@/types/save"
import { authMock, resetAuthMock } from "../../helpers/authStateMock"
import {
  buildPlayerStateDto,
  resetPlayerState,
  seedPlayerState,
} from "../../helpers/playerStateFixture"
import { spyOnBridge } from "../../helpers/bridgeHelpers"
import { buildRunRandomFields, TEST_RUN_SEED } from "../../helpers/runRandomFixture"

// Feature 007 T039 (research R6, contracts/client-state.md "useRunSync", spec Clarifications on the
// end report, connection loss and resume): the client side of a server-owned run. Written from the
// spec. `src/api` is mocked at the module boundary; the bridge, the game state, the connection
// status and the stored record are real.

const runApi = vi.hoisted(() => ({
  startRun: vi.fn(),
  claimLoot: vi.fn(),
  pingRun: vi.fn(),
  resumeRun: vi.fn(),
  endRun: vi.fn(),
  abandonRun: vi.fn(),
  devClaimDebugItem: vi.fn(),
}))
vi.mock("@/api/runs", () => runApi)

// GET /health goes through apiRequest (useConnection.retry), so the connection-loss tests can see it.
const clientApi = vi.hoisted(() => ({ apiRequest: vi.fn() }))
vi.mock("@/api/client", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  apiRequest: clientApi.apiRequest,
}))

const playerApi = vi.hoisted(() => ({ sendAction: vi.fn(), getPlayerState: vi.fn() }))
vi.mock("@/api/player", () => playerApi)

let uuidCounter = 0
vi.mock("@/api/uuid", () => ({
  randomUuid: () => `request-${++uuidCounter}`,
  isUuid: () => true,
}))

vi.mock("@/composables/useAuth", async () =>
  (await import("../../helpers/authStateMock")).authModuleMock()
)

// ─── Fixtures ────────────────────────────────────────────────────────────────

const ACCOUNT_ID = "account-1"
const RUN_ID = "run-1"
const ACCOUNT: AccountDto = {
  id: ACCOUNT_ID,
  kind: "guest",
  email: null,
  emailVerified: false,
  createdAt: "2026-10-16T00:00:00.000Z",
  hasProgress: false,
}
const SEED = TEST_RUN_SEED

const makeItem = (id: string): Item => ({
  id: toItemId(id),
  baseId: "iron_sword",
  slot: "weapon",
  rarity: "common",
  level: 1,
  baseStats: { atk: 10, def: 0, moveSpeed: 0, hp: 0, attackSpeed: 0, critChance: 0, critDmg: 0 },
  investedDiamonds: 0,
})

const makeSnapshot = (overrides: Partial<MidRunSnapshot> = {}): MidRunSnapshot => ({
  stageId: toStageId("stage_1"),
  difficulty: "normal",
  elapsedTime: 12000,
  heroPosition: { x: 5, y: 7 },
  currentHp: 80,
  currentXp: 3,
  currentLevel: 2,
  collectedGold: 15,
  activeUpgrades: [],
  stageTimeMs: 432_000,
  phase: { kind: "playing" },
  bossIndex: 1,
  bossesKilled: 1,
  kills: 120,
  firedEventCount: 0,
  spawnedRegular: 300,
  forcedEntryCount: 0,
  enemies: [],
  loot: [],
  pendingLevelUpChoices: null,
  ...buildRunRandomFields(),
  ...overrides,
})

const makeRecord = (overrides: Partial<ActiveRunRecordV1> = {}): ActiveRunRecordV1 => ({
  version: 1,
  accountId: ACCOUNT_ID,
  runId: RUN_ID,
  seed: SEED,
  materialFactor: 1,
  status: "running",
  snapshot: makeSnapshot(),
  pendingClaims: [],
  confirmedClaimKeys: [],
  pendingEnd: null,
  ...overrides,
})

const makeResult = (overrides: Partial<RunResultDto> = {}): RunResultDto => ({
  outcome: "death",
  stageTimeMs: 240_000,
  bossesKilled: 0,
  heroXp: 40,
  xpFactor: 1,
  killGold: 25,
  passivePointsEarned: 1,
  levelBefore: 1,
  levelAfter: 2,
  newlyUnlockedStageIds: [],
  loot: { items: [makeItem("server-sword")], gold: 30, diamonds: 2, materials: {} },
  capped: false,
  ...overrides,
})

const GEAR_0: RunClaim = { kind: "gear", index: 0, stageTimeMs: 60_000 }
const GEAR_1: RunClaim = { kind: "gear", index: 1, stageTimeMs: 120_000 }
// Feature 037 T003 (reason: FR-003, a chest claim names its piece; one without is malformed).
const MINI_CHEST_0: RunClaim = { kind: "miniChest", index: 0, piece: 0, stageTimeMs: 180_000 }

const ok = <T>(data: T): ApiResult<T> => ({ ok: true, data })

const refused = (
  status: number,
  code: ApiErrorCode,
  details?: ApiErrorDetails,
  retryAfterSeconds?: number
) =>
  ({
    ok: false,
    error: {
      kind: "api",
      status,
      body: { code, message: "raw server text", ...(details ? { details } : {}) },
      ...(retryAfterSeconds !== undefined ? { retryAfterSeconds } : {}),
    },
  }) as const

const unreachable = () => ({ ok: false, error: { kind: "unreachable" } }) as const

const claimResponse = (overrides: Partial<RunClaimResponse> = {}): ApiResult<RunClaimResponse> =>
  ok({
    items: [],
    gold: 0,
    diamonds: 0,
    materials: {},
    repeat: false,
    ...overrides,
  })

// Feature 038 T002 (research R3, R11): the start answer carries a full loadout and the XP share,
// as the server sends them; `loadout: {}` would now fail the start's loadout check. The server's
// loadout differs from the lobby's on purpose (other stats, another weapon, a gold bonus).
const SERVER_BOW: Item = {
  ...makeItem("server-bow"),
  baseId: "dex_bow",
  baseStats: { atk: 12, def: 0, moveSpeed: 0, hp: 0, attackSpeed: 0.25, critChance: 0, critDmg: 0 },
}
const SERVER_LOADOUT: HeroLoadout = {
  heroId: "warrior",
  stats: { ...BASE_CHARACTER_STATS, atk: 321, hp: 654 },
  inventory: [SERVER_BOW],
  equipped: { weapon: SERVER_BOW.id },
  effects: { ...NO_RUN_EFFECTS, goldBonus: 0.2 },
}

const startResponseData = (
  runId = RUN_ID,
  seed = SEED,
  stateOverrides = {},
  materialFactor = 1
) => ({
  runId,
  seed,
  loadout: SERVER_LOADOUT,
  state: buildPlayerStateDto({ gold: 77, ...stateOverrides }),
  materialFactor,
  xpFactor: 1,
})

const startResponse = (runId = RUN_ID, seed = SEED, stateOverrides = {}, materialFactor = 1) =>
  ok(startResponseData(runId, seed, stateOverrides, materialFactor))

const endResponse = (result: RunResultDto = makeResult(), stateOverrides = {}) =>
  ok({ result, state: buildPlayerStateDto({ gold: 500, ...stateOverrides }) })

/** A request the test answers by hand. */
const deferred = <T>() => {
  let resolve: (value: T) => void = () => undefined
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

/** Lets promise chains (storage writes, awaited requests) run; timers only move when told to. */
const settle = async (): Promise<void> => {
  for (let round = 0; round < 6; round++) await vi.advanceTimersByTimeAsync(0)
}

const storedRecord = (): Promise<ActiveRunRecordV1 | null> => loadActiveRunRecord()

const emitLoot = (
  claims: RunClaim[],
  extra: Partial<BridgeEventMap["run:loot-collected"]> = {}
): void => {
  phaserBridge.emit("run:loot-collected", {
    claims,
    items: [],
    gold: 0,
    diamonds: 0,
    snapshot: makeSnapshot(),
    ...extra,
  })
}

const emitEnded = (overrides: Partial<BridgeEventMap["run:ended"]> = {}): void => {
  phaserBridge.emit("run:ended", {
    stageTimeMs: 240_000,
    bossesKilled: 0,
    kills: 80,
    rewards: { currency: {}, items: [], xp: 0 },
    outcome: "death",
    stageId: toStageId("stage_1"),
    killGold: 25,
    // feature 017: US5 death (T027): the payload carries the delay before the result screen
    deathAnimMs: 0,
    ...overrides,
  })
}

const endCalls = () => runApi.endRun.mock.calls.map(([runId, request]) => ({ runId, request }))
const claimCalls = () => runApi.claimLoot.mock.calls.map(([runId, claim]) => ({ runId, claim }))

let disposeSync: (() => void) | null = null
const install = (): void => {
  disposeSync = installRunSync()
}

/** Starts a run through the public API, so the module holds the record of a live run. */
const startLiveRun = async (): Promise<void> => {
  runApi.startRun.mockResolvedValueOnce(startResponse())
  const outcome = await startRun()
  expect(outcome.ok).toBe(true)
  await settle()
}

beforeEach(() => {
  vi.useFakeTimers()
  uuidCounter = 0
  for (const mock of Object.values(runApi)) mock.mockReset()
  playerApi.sendAction.mockReset()
  playerApi.getPlayerState.mockReset()
  clientApi.apiRequest.mockReset()
  clientApi.apiRequest.mockResolvedValue(ok({}))
  // Coming back online refreshes the state (FR-018), so the server answers by default.
  playerApi.getPlayerState.mockResolvedValue(ok(buildPlayerStateDto()))
  runApi.claimLoot.mockResolvedValue(claimResponse())
  runApi.pingRun.mockResolvedValue(ok(undefined))
  runApi.endRun.mockResolvedValue(endResponse())
  runApi.abandonRun.mockResolvedValue(ok({ state: buildPlayerStateDto() }))
  resetAuthMock()
  authMock.account.value = ACCOUNT
  resetPlayerState()
  useConnection().reportResult({ ok: true, data: {} })
  useRunSync().clearNotice()
  useRunSession().resetRunState()
})

afterEach(() => {
  disposeSync?.()
  disposeSync = null
  vi.useRealTimers()
  vi.unstubAllEnvs()
})

// ─── Start ───────────────────────────────────────────────────────────────────

describe("startRun", () => {
  it("waits for pending select intents, so the run is on the hero shown", async () => {
    install()
    const answer = deferred<ApiResult<unknown>>()
    playerApi.sendAction.mockReturnValueOnce(answer.promise)
    runApi.startRun.mockResolvedValueOnce(startResponse())

    void usePlayerActions().selectHero("mage")
    const starting = startRun()
    await settle()

    expect(runApi.startRun).not.toHaveBeenCalled()

    answer.resolve(
      ok({ state: buildPlayerStateDto({ selectedHeroId: "mage" }), result: { kind: "ok" } })
    )
    await starting

    expect(runApi.startRun).toHaveBeenCalledTimes(1)
    expect(useGameState().state.selectedHeroId).toBe("mage")
  })

  it("sends the pending end report and claims of an earlier record before it calls POST /runs", async () => {
    await saveActiveRunRecord(
      makeRecord({
        runId: "run-0",
        status: "ending",
        pendingClaims: [GEAR_0],
        pendingEnd: {
          requestId: "old-request",
          outcome: "death",
          stageTimeMs: 180_000,
          bossesKilled: 0,
          killGold: 9,
        },
      })
    )
    install()
    const order: string[] = []
    runApi.claimLoot.mockImplementation(async () => {
      order.push("claim")
      return claimResponse()
    })
    runApi.endRun.mockImplementation(async () => {
      order.push("end")
      return endResponse(makeResult())
    })
    runApi.startRun.mockImplementation(async () => {
      order.push("start")
      return startResponse()
    })

    const outcome = await startRun()

    expect(outcome.ok).toBe(true)
    expect(order).toEqual(["claim", "end", "start"])
    expect(claimCalls()).toEqual([{ runId: "run-0", claim: GEAR_0 }])
    expect(endCalls()[0].runId).toBe("run-0")
    expect(endCalls()[0].request.requestId).toBe("old-request")
  })

  it("is refused locally with the connection-required message while not online, and sends nothing", async () => {
    await saveActiveRunRecord(makeRecord({ runId: "run-0", pendingClaims: [GEAR_0] }))
    install()
    useConnection().reportResult(unreachable())

    const outcome = await startRun()

    expect(outcome).toMatchObject({
      ok: false,
      kind: "connection",
      message: playerMessageFor("connection-required"),
    })
    expect(runApi.startRun).not.toHaveBeenCalled()
    expect(runApi.claimLoot).not.toHaveBeenCalled()
    expect(runApi.endRun).not.toHaveBeenCalled()
  })

  it("is refused with the connection message, and sends no POST /runs, when the earlier record cannot be sent", async () => {
    await saveActiveRunRecord(makeRecord({ runId: "run-0", pendingClaims: [GEAR_0] }))
    install()
    runApi.claimLoot.mockResolvedValue(unreachable())

    const outcome = await startRun()

    expect(outcome).toMatchObject({
      ok: false,
      kind: "connection",
      message: playerMessageFor("unreachable"),
    })
    expect(runApi.startRun).not.toHaveBeenCalled()
  })

  it("sends dev: true only in a development build", async () => {
    install()
    runApi.startRun.mockResolvedValue(startResponse())

    vi.stubEnv("DEV", true)
    await startRun()
    expect(runApi.startRun.mock.calls[0][0]).toMatchObject({ dev: true })

    vi.stubEnv("DEV", false)
    await abandonForAccountSwitch()
    await startRun()
    expect(runApi.startRun.mock.calls[1][0]).not.toHaveProperty("dev")
  })

  it("asks for the selected stage and difficulty with a request id, and applies the returned state", async () => {
    install()
    seedPlayerState({ selectedStageId: toStageId("stage_1"), selectedDifficulty: "hard", gold: 10 })
    runApi.startRun.mockResolvedValueOnce(
      startResponse(RUN_ID, SEED, { selectedDifficulty: "hard" })
    )

    await startRun()

    expect(runApi.startRun.mock.calls[0][0]).toMatchObject({
      requestId: "request-1",
      stageId: "stage_1",
      difficulty: "hard",
    })
    expect(useGameState().state.gold).toBe(77)
  })

  // Feature 038 T002 (FR-001, research R1): replaces "emits cmd:sync-loadout before
  // cmd:start-run" (reason: the loadout now rides cmd:start-run, so its order against the lobby's
  // push no longer matters).
  it("sends the server's loadout and its weapon on cmd:start-run, not the lobby's", async () => {
    install()
    const disposeGameplay = installGameplaySync()
    const started = spyOnBridge("cmd:start-run")
    const lobbySword: Item = {
      ...makeItem("lobby-sword"),
      baseId: "dex_sword",
      baseStats: { atk: 50, def: 0, moveSpeed: 0, hp: 0, attackSpeed: 0, critChance: 0, critDmg: 0 },
    }
    runApi.startRun.mockResolvedValueOnce(
      startResponse(RUN_ID, SEED, {
        inventory: [lobbySword],
        heroEquipment: { warrior: { weapon: lobbySword.id } },
      })
    )

    await startRun()
    disposeGameplay()

    const lobby = lobbyLoadout(useGameState().snapshot())
    const payload = started.mock.calls[0][0]
    expect(started).toHaveBeenCalledTimes(1)
    expect(payload.loadout).toEqual(SERVER_LOADOUT)
    expect(payload.loadout).not.toEqual(lobby)
    expect(payload.equippedWeapon).toEqual(
      resolveEquippedWeapon(SERVER_LOADOUT.inventory, SERVER_LOADOUT.equipped)
    )
    expect(payload.equippedWeapon).not.toEqual(
      resolveEquippedWeapon(lobby.inventory, lobby.equipped)
    )
  })

  // Feature 038 T002 (FR-002, research R2).
  it("keeps the answer's loadout and XP share in the record through later heartbeats and claims", async () => {
    install()
    runApi.startRun.mockResolvedValueOnce(ok({ ...startResponseData(), xpFactor: 0.5 }))

    await startRun()
    await settle()

    expect((await storedRecord())?.loadout).toEqual(SERVER_LOADOUT)
    expect((await storedRecord())?.xpFactor).toBe(0.5)

    phaserBridge.emit("run:heartbeat", { snapshot: makeSnapshot({ stageTimeMs: 420_000 }) })
    await settle()
    emitLoot([GEAR_0])
    await settle()

    const record = await storedRecord()
    expect(claimCalls().map((call) => call.claim)).toEqual([GEAR_0])
    expect(record?.snapshot?.stageTimeMs).toBe(432_000)
    expect(record?.loadout).toEqual(SERVER_LOADOUT)
    expect(record?.xpFactor).toBe(0.5)
  })

  // Feature 038 T002 (spec Edge Cases, research R3): a new run never plays the lobby's copy.
  it("refuses a start whose answer has no usable loadout: no record and no cmd:start-run", async () => {
    install()
    const started = spyOnBridge("cmd:start-run")
    runApi.startRun.mockResolvedValueOnce(
      ok({ ...startResponseData(), loadout: { ...SERVER_LOADOUT, stats: {} } })
    )

    const outcome = await startRun()
    await settle()

    expect(outcome).toEqual({ ok: false, kind: "refused", message: GENERIC_MESSAGE })
    expect(started).not.toHaveBeenCalled()
    expect(await storedRecord()).toBeNull()
    expect(useRunSession().inRun.value).toBe(false)
  })

  it("writes the running record and leaves no resume offer before the first heartbeat", async () => {
    install()
    setActiveRun(makeSnapshot({ stageTimeMs: 540_000 }))

    await startLiveRun()

    // Feature 038 T002 (FR-002): the record also holds the answer's loadout and XP share.
    expect(await storedRecord()).toEqual({
      version: 1,
      accountId: ACCOUNT_ID,
      runId: RUN_ID,
      seed: SEED,
      materialFactor: 1,
      loadout: SERVER_LOADOUT,
      xpFactor: 1,
      status: "running",
      snapshot: null,
      pendingClaims: [],
      confirmedClaimKeys: [],
      pendingEnd: null,
    })
    expect(useGameState().state.activeRun).toBeNull()
  })

  // Feature 012 T013 (research R17): the server's factor reaches the record and Phaser.
  it("passes the server's material factor into the record and cmd:start-run", async () => {
    install()
    const started = spyOnBridge("cmd:start-run")
    runApi.startRun.mockResolvedValueOnce(startResponse(RUN_ID, SEED, {}, 0.5625))

    await startRun()

    expect((await storedRecord())?.materialFactor).toBe(0.5625)
    expect(started.mock.calls[0][0]).toMatchObject({ materialFactor: 0.5625 })
  })

  it("reports a refused start without writing a record or emitting cmd:start-run", async () => {
    install()
    const started = spyOnBridge("cmd:start-run")
    runApi.startRun.mockResolvedValueOnce(refused(409, "STAGE_LOCKED"))

    const outcome = await startRun()

    expect(outcome.ok).toBe(false)
    expect(started).not.toHaveBeenCalled()
    expect(await storedRecord()).toBeNull()
  })

  it("reports RUN_ACTIVE on this device's own lost run with its id", async () => {
    install()
    runApi.startRun.mockResolvedValueOnce(
      refused(409, "RUN_ACTIVE", { runId: "lost-run", sameDevice: true })
    )

    const outcome = await startRun()

    expect(outcome).toMatchObject({ ok: false, kind: "run-active", runId: "lost-run" })
  })
})

// ─── A run on another device (FR-014b, R17) ──────────────────────────────────

const seedRunElsewhere = (): void => {
  seedPlayerState({ activeRunRef: { runId: "other-run", sameDevice: false, lockedItemIds: [] } })
}

describe("startRun while a run is on another device", () => {
  it("is refused locally with kind run-elsewhere and sends nothing", async () => {
    install()
    seedRunElsewhere()
    const started = spyOnBridge("cmd:start-run")

    const outcome = await startRun()

    expect(outcome).toMatchObject({
      ok: false,
      kind: "run-elsewhere",
      message: playerMessageFor("run-elsewhere"),
    })
    expect(runApi.startRun).not.toHaveBeenCalled()
    expect(started).not.toHaveBeenCalled()
    expect(useRunSync().runActive.value).toBeNull()
  })

  it("view-only wins over offline: answers run-elsewhere and sends nothing", async () => {
    install()
    seedRunElsewhere()
    useConnection().reportResult({ ok: false, error: { kind: "unreachable" } })

    const outcome = await startRun()

    expect(outcome).toMatchObject({ ok: false, kind: "run-elsewhere" })
    expect(runApi.startRun).not.toHaveBeenCalled()
  })

  it("on a stale state, RUN_ACTIVE { sameDevice: false } refreshes and opens no dialog", async () => {
    install()
    runApi.startRun.mockResolvedValueOnce(
      refused(409, "RUN_ACTIVE", { runId: "other-run", sameDevice: false })
    )
    playerApi.getPlayerState.mockResolvedValue(
      ok(
        buildPlayerStateDto({
          activeRunRef: { runId: "other-run", sameDevice: false, lockedItemIds: [] },
        })
      )
    )
    const started = spyOnBridge("cmd:start-run")

    const outcome = await startRun()
    await settle()

    expect(outcome).toMatchObject({
      ok: false,
      kind: "run-elsewhere",
      message: playerMessageFor("run-elsewhere"),
    })
    expect(useRunSync().runActive.value).toBeNull()
    expect(playerApi.getPlayerState).toHaveBeenCalled()
    expect(useGameState().runElsewhere.value).toBe(true)
    expect(started).not.toHaveBeenCalled()
  })
})

// ─── A run is already going (Story 5) ────────────────────────────────────────

describe("startRun with a run already going", () => {
  it("opens the same dialog for a run on this device that has no usable local record", async () => {
    install()
    runApi.startRun.mockResolvedValueOnce(
      refused(409, "RUN_ACTIVE", { runId: "lost-run", sameDevice: true })
    )

    await startRun()

    expect(useRunSync().runActive.value).toMatchObject({
      runId: "lost-run",
      busy: false,
      error: null,
    })
  })

  it("Abandon on this device's own lost run deletes the local record and retries the start", async () => {
    await saveActiveRunRecord(makeRecord({ runId: "lost-run", snapshot: null }))
    install()
    runApi.startRun
      .mockResolvedValueOnce(refused(409, "RUN_ACTIVE", { runId: "lost-run", sameDevice: true }))
      .mockImplementationOnce(async () => {
        recordWhenRetried = await storedRecord()
        return startResponse("new-run")
      })
    let recordWhenRetried: unknown = "not read"
    await startRun()
    expect(await storedRecord()).toMatchObject({ runId: "lost-run" })

    const outcome = await useRunSync().abandonActiveRunAndStart()

    expect(outcome).toMatchObject({ ok: true, runId: "new-run" })
    expect(runApi.abandonRun.mock.calls[0][0]).toBe("lost-run")
    // The old record was gone before the retried start; the new run then wrote its own.
    expect(recordWhenRetried).toBeNull()
    expect(await storedRecord()).toMatchObject({ runId: "new-run" })
  })

  it("does not open the dialog for other refusals", async () => {
    install()
    runApi.startRun.mockResolvedValueOnce(refused(409, "STAGE_LOCKED"))

    await startRun()

    expect(useRunSync().runActive.value).toBeNull()
  })

  it("Cancel closes the dialog and sends nothing", async () => {
    install()
    runApi.startRun.mockResolvedValueOnce(
      refused(409, "RUN_ACTIVE", { runId: "other-run", sameDevice: true })
    )
    await startRun()
    const started = spyOnBridge("cmd:start-run")

    useRunSync().dismissRunActive()

    expect(useRunSync().runActive.value).toBeNull()
    expect(runApi.abandonRun).not.toHaveBeenCalled()
    expect(runApi.startRun).toHaveBeenCalledTimes(1)
    expect(started).not.toHaveBeenCalled()
  })

  it("Abandon calls abandonRun for that run, then retries the start with a new requestId", async () => {
    install()
    seedPlayerState({ selectedStageId: toStageId("stage_1"), selectedDifficulty: "hard" })
    runApi.startRun
      .mockResolvedValueOnce(refused(409, "RUN_ACTIVE", { runId: "other-run", sameDevice: true }))
      .mockResolvedValueOnce(startResponse())
    await startRun()
    const started = spyOnBridge("cmd:start-run")

    const outcome = await useRunSync().abandonActiveRunAndStart()

    expect(outcome).toMatchObject({ ok: true, runId: RUN_ID })
    expect(runApi.abandonRun).toHaveBeenCalledTimes(1)
    expect(runApi.abandonRun.mock.calls[0][0]).toBe("other-run")
    const abandonRequestId = runApi.abandonRun.mock.calls[0][1].requestId
    expect(runApi.startRun).toHaveBeenCalledTimes(2)
    const firstStart = runApi.startRun.mock.calls[0][0]
    const retriedStart = runApi.startRun.mock.calls[1][0]
    expect(retriedStart.requestId).not.toBe(firstStart.requestId)
    expect(retriedStart.requestId).not.toBe(abandonRequestId)
    // The retry asks for the same stage and difficulty.
    expect(retriedStart).toMatchObject({ stageId: firstStart.stageId, difficulty: "hard" })
    expect(started).toHaveBeenCalledTimes(1)
    expect(useRunSync().runActive.value).toBeNull()
  })

  it("keeps the dialog open with the connection message when the abandon cannot be sent, and starts nothing", async () => {
    install()
    runApi.startRun.mockResolvedValueOnce(
      refused(409, "RUN_ACTIVE", { runId: "other-run", sameDevice: true })
    )
    await startRun()
    runApi.abandonRun.mockResolvedValueOnce(unreachable())

    const outcome = await useRunSync().abandonActiveRunAndStart()

    expect(outcome).toMatchObject({
      ok: false,
      kind: "connection",
      message: playerMessageFor("unreachable"),
    })
    expect(useRunSync().runActive.value).toMatchObject({
      runId: "other-run",
      busy: false,
      error: playerMessageFor("unreachable"),
    })
    expect(runApi.startRun).toHaveBeenCalledTimes(1)
  })

  it("treats RUN_NOT_ACTIVE on the abandon as already gone and retries the start", async () => {
    install()
    runApi.startRun
      .mockResolvedValueOnce(refused(409, "RUN_ACTIVE", { runId: "other-run", sameDevice: true }))
      .mockResolvedValueOnce(startResponse())
    await startRun()
    runApi.abandonRun.mockResolvedValueOnce(refused(409, "RUN_NOT_ACTIVE"))

    const outcome = await useRunSync().abandonActiveRunAndStart()

    expect(outcome.ok).toBe(true)
    expect(runApi.startRun).toHaveBeenCalledTimes(2)
  })

  it("closes the dialog and reports the refusal when the retried start fails for another reason", async () => {
    install()
    runApi.startRun
      .mockResolvedValueOnce(refused(409, "RUN_ACTIVE", { runId: "other-run", sameDevice: true }))
      .mockResolvedValueOnce(refused(409, "STAGE_LOCKED"))
    await startRun()

    const outcome = await useRunSync().abandonActiveRunAndStart()

    expect(outcome).toMatchObject({ ok: false, kind: "refused" })
    expect(useRunSync().runActive.value).toBeNull()
  })

  it("on the retried start, RUN_ACTIVE { sameDevice: false } refreshes and opens no dialog", async () => {
    install()
    runApi.startRun
      .mockResolvedValueOnce(refused(409, "RUN_ACTIVE", { runId: "lost-run", sameDevice: true }))
      .mockResolvedValueOnce(refused(409, "RUN_ACTIVE", { runId: "newer-run", sameDevice: false }))
    await startRun()
    playerApi.getPlayerState.mockClear()

    const outcome = await useRunSync().abandonActiveRunAndStart()
    await settle()

    expect(outcome).toMatchObject({ ok: false, kind: "run-elsewhere" })
    expect(useRunSync().runActive.value).toBeNull()
    expect(playerApi.getPlayerState).toHaveBeenCalled()
  })

  it("does nothing when no dialog is open", async () => {
    install()

    const outcome = await useRunSync().abandonActiveRunAndStart()

    expect(outcome).toMatchObject({ ok: false, kind: "not-ready" })
    expect(runApi.abandonRun).not.toHaveBeenCalled()
  })
})

// ─── abandonOtherDeviceRun (FR-014b, R17) ────────────────────────────────────

describe("abandonOtherDeviceRun", () => {
  it("abandons the other device's run and applies the returned state", async () => {
    install()
    seedRunElsewhere()
    runApi.abandonRun.mockResolvedValueOnce(
      ok({ state: buildPlayerStateDto({ gold: 321, activeRunRef: null }) })
    )

    const outcome = await useRunSync().abandonOtherDeviceRun()

    expect(outcome).toEqual({ ok: true })
    expect(runApi.abandonRun.mock.calls[0][0]).toBe("other-run")
    expect(runApi.abandonRun.mock.calls[0][1]).toEqual({ requestId: expect.any(String) })
    expect(useGameState().state.gold).toBe(321)
    expect(useGameState().runElsewhere.value).toBe(false)
  })

  it("counts RUN_NOT_ACTIVE as already gone and refreshes", async () => {
    install()
    seedRunElsewhere()
    runApi.abandonRun.mockResolvedValueOnce(refused(409, "RUN_NOT_ACTIVE"))
    playerApi.getPlayerState.mockResolvedValue(ok(buildPlayerStateDto({ activeRunRef: null })))

    const outcome = await useRunSync().abandonOtherDeviceRun()
    await settle()

    expect(outcome).toEqual({ ok: true })
    expect(playerApi.getPlayerState).toHaveBeenCalled()
    expect(useGameState().runElsewhere.value).toBe(false)
  })

  it("is refused locally while offline, with the connection text, and sends nothing", async () => {
    install()
    seedRunElsewhere()
    useConnection().reportResult({ ok: false, error: { kind: "unreachable" } })

    const outcome = await useRunSync().abandonOtherDeviceRun()

    expect(outcome).toEqual({ ok: false, message: playerMessageFor("connection-required") })
    expect(runApi.abandonRun).not.toHaveBeenCalled()
  })

  it("shows the existing text for a connection failure and a rate limit", async () => {
    install()
    seedRunElsewhere()
    runApi.abandonRun.mockResolvedValueOnce(unreachable())
    expect(await useRunSync().abandonOtherDeviceRun()).toEqual({
      ok: false,
      message: playerMessageFor("unreachable"),
    })

    useConnection().reportResult({ ok: true, data: {} })
    runApi.abandonRun.mockResolvedValueOnce(refused(429, "RATE_LIMITED", undefined, 5))
    expect(await useRunSync().abandonOtherDeviceRun()).toEqual({
      ok: false,
      message: playerMessageFor("RATE_LIMITED"),
    })
    expect(useGameState().runElsewhere.value).toBe(true)
  })

  it('shows "Couldn\'t abandon the run. Try again." for any other failure', async () => {
    install()
    seedRunElsewhere()
    runApi.abandonRun.mockResolvedValueOnce(refused(500, "INTERNAL"))

    const outcome = await useRunSync().abandonOtherDeviceRun()

    expect(outcome).toEqual({ ok: false, message: "Couldn't abandon the run. Try again." })
    expect(useGameState().runElsewhere.value).toBe(true)
  })

  it("drops the answer when the account changed while the request was in flight", async () => {
    install()
    seedRunElsewhere()
    const reply = deferred<ApiResult<unknown>>()
    runApi.abandonRun.mockReturnValueOnce(reply.promise)

    const pending = useRunSync().abandonOtherDeviceRun()
    clearState()
    reply.resolve(ok({ state: buildPlayerStateDto({ gold: 999 }) }))
    const outcome = await pending

    expect(outcome.ok).toBe(false)
    expect(useGameState().state.gold).not.toBe(999)
  })

  it("an account change does not let the old request's end reopen the single flight", async () => {
    install()
    seedRunElsewhere()
    const oldReply = deferred<ApiResult<unknown>>()
    const newReply = deferred<ApiResult<unknown>>()
    runApi.abandonRun.mockReturnValueOnce(oldReply.promise).mockReturnValueOnce(newReply.promise)

    const oldPending = useRunSync().abandonOtherDeviceRun()
    disposeSync?.()
    clearState()
    install()
    seedRunElsewhere()
    const newPending = useRunSync().abandonOtherDeviceRun()
    oldReply.resolve(ok({ state: buildPlayerStateDto() }))
    await oldPending

    const third = await useRunSync().abandonOtherDeviceRun()

    expect(third).toEqual({ ok: false, message: playerMessageFor("busy") })
    expect(runApi.abandonRun).toHaveBeenCalledTimes(2)
    newReply.resolve(ok({ state: buildPlayerStateDto() }))
    await newPending
  })

  it("does nothing when no run is on another device", async () => {
    install()

    const outcome = await useRunSync().abandonOtherDeviceRun()

    expect(outcome.ok).toBe(false)
    expect(runApi.abandonRun).not.toHaveBeenCalled()
  })
})

// ─── Claims ──────────────────────────────────────────────────────────────────

describe("claims", () => {
  it("persists each claim in pendingClaims before its request is sent", async () => {
    install()
    await startLiveRun()
    const storedAtRequest: Array<RunClaim[] | undefined> = []
    runApi.claimLoot.mockImplementation(async () => {
      storedAtRequest.push((await storedRecord())?.pendingClaims)
      return claimResponse()
    })

    emitLoot([GEAR_0])
    await settle()

    expect(storedAtRequest).toEqual([[GEAR_0]])
    expect(claimCalls()).toEqual([{ runId: RUN_ID, claim: GEAR_0 }])
  })

  // Feature 037 T003 (contracts/loot-claims.md, data-model.md "RunClaim"): a chest is claimed
  // piece by piece, so a chest claim's key names its piece.
  it("keys a claim kind:index, and a chest piece kind:index:piece", () => {
    expect(claimKey(GEAR_0)).toBe("gear:0")
    expect(claimKey({ kind: "scroll", index: 4, stageTimeMs: 1_000 })).toBe("scroll:4")
    expect(claimKey({ kind: "chest", index: 2, piece: 3, stageTimeMs: 600_000 })).toBe("chest:2:3")
    expect(claimKey({ kind: "miniChest", index: 0, piece: 0, stageTimeMs: 180_000 })).toBe(
      "miniChest:0:0"
    )
  })

  it("keeps two pieces of one chest as two pending claims and sends each with its piece", async () => {
    install()
    await startLiveRun()
    const firstPiece: RunClaim = { kind: "chest", index: 0, piece: 0, stageTimeMs: 300_000 }
    const goldPiece: RunClaim = { kind: "chest", index: 0, piece: 3, stageTimeMs: 300_000 }
    const answers: Array<ReturnType<typeof deferred<ApiResult<RunClaimResponse>>>> = []
    runApi.claimLoot.mockImplementation(() => {
      const answer = deferred<ApiResult<RunClaimResponse>>()
      answers.push(answer)
      return answer.promise
    })

    emitLoot([firstPiece])
    emitLoot([goldPiece])
    await settle()

    expect((await storedRecord())?.pendingClaims).toEqual([firstPiece, goldPiece])
    expect(claimCalls()).toEqual([
      { runId: RUN_ID, claim: firstPiece },
      { runId: RUN_ID, claim: goldPiece },
    ])

    for (const answer of answers) answer.resolve(claimResponse())
    await settle()
    const stored = await storedRecord()
    expect(stored?.pendingClaims).toEqual([])
    expect(stored?.confirmedClaimKeys).toEqual(["chest:0:0", "chest:0:3"])
  })

  it("never sends a confirmed chest piece again, but sends another piece of the same chest", async () => {
    install()
    await startLiveRun()
    const gold = useGameState().state.gold
    const firstPiece: RunClaim = { kind: "miniChest", index: 1, piece: 0, stageTimeMs: 200_000 }
    const goldPiece: RunClaim = { kind: "miniChest", index: 1, piece: 1, stageTimeMs: 200_000 }
    runApi.claimLoot
      .mockResolvedValueOnce(claimResponse({ items: [makeItem("chest-piece")] }))
      .mockResolvedValueOnce(claimResponse({ gold: 24 }))

    emitLoot([firstPiece])
    await settle()
    emitLoot([firstPiece])
    await settle()
    emitLoot([goldPiece])
    await settle()

    expect(claimCalls()).toEqual([
      { runId: RUN_ID, claim: firstPiece },
      { runId: RUN_ID, claim: goldPiece },
    ])
    expect(useGameState().state.inventory.map((item) => item.id)).toEqual(["chest-piece"])
    expect(useGameState().state.gold).toBe(gold + 24)
  })

  it("sends at most 6 claims at a time", async () => {
    install()
    await startLiveRun()
    const pending: Array<ReturnType<typeof deferred<ApiResult<RunClaimResponse>>>> = []
    runApi.claimLoot.mockImplementation(() => {
      const answer = deferred<ApiResult<RunClaimResponse>>()
      pending.push(answer)
      return answer.promise
    })
    const eight = Array.from(
      { length: 8 },
      (_unused, index): RunClaim => ({ kind: "gear", index, stageTimeMs: 60_000 })
    )

    emitLoot(eight)
    await settle()
    expect(runApi.claimLoot).toHaveBeenCalledTimes(6)

    pending[0].resolve(claimResponse())
    await settle()
    expect(runApi.claimLoot).toHaveBeenCalledTimes(7)

    pending[1].resolve(claimResponse())
    await settle()
    expect(runApi.claimLoot).toHaveBeenCalledTimes(8)
  })

  it("moves a confirmed key to confirmedClaimKeys and merges items, gold and diamonds", async () => {
    install()
    await startLiveRun()
    const gold = useGameState().state.gold
    const diamonds = useGameState().state.diamonds
    runApi.claimLoot.mockResolvedValueOnce(
      claimResponse({ items: [makeItem("granted-1")], gold: 12, diamonds: 3 })
    )

    emitLoot([GEAR_0])
    await settle()

    const stored = await storedRecord()
    expect(stored?.pendingClaims).toEqual([])
    expect(stored?.confirmedClaimKeys).toEqual(["gear:0"])
    expect(useGameState().state.inventory.map((item) => item.id)).toEqual(["granted-1"])
    expect(useGameState().state.gold).toBe(gold + 12)
    expect(useGameState().state.diamonds).toBe(diamonds + 3)
  })

  it("adds the scrolls of a claim answer to the balance, but not those of a repeat", async () => {
    install()
    await startLiveRun()
    const scrolls = useGameState().state.materials.scroll_medium
    runApi.claimLoot
      .mockResolvedValueOnce(claimResponse({ materials: { scroll_medium: 1 } }))
      .mockResolvedValueOnce(claimResponse({ materials: { scroll_medium: 1 }, repeat: true }))

    emitLoot([GEAR_0])
    await settle()
    expect(useGameState().state.materials.scroll_medium).toBe(scrolls + 1)

    emitLoot([GEAR_1])
    await settle()
    expect(useGameState().state.materials.scroll_medium).toBe(scrolls + 1)
  })

  // Feature 011 T017 (research R14), moved to materials by 012 T006: the stones of a claim answer
  // reach the balance once.
  it("adds the stones of a claim answer to the balance, but not those of a repeat", async () => {
    install()
    await startLiveRun()
    const stones = useGameState().state.materials.enhancement_stone
    const purity = useGameState().state.materials.purity_stone
    const stoneClaim: RunClaim = { kind: "stone", index: 0, stageTimeMs: 120_000 }
    const purityClaim: RunClaim = { kind: "purity", index: 0, stageTimeMs: 120_000 }
    runApi.claimLoot
      .mockResolvedValueOnce(claimResponse({ materials: { enhancement_stone: 1 } }))
      .mockResolvedValueOnce(claimResponse({ materials: { purity_stone: 1 } }))
      .mockResolvedValueOnce(claimResponse({ materials: { enhancement_stone: 1 }, repeat: true }))

    emitLoot([stoneClaim])
    await settle()
    emitLoot([purityClaim])
    await settle()
    expect(useGameState().state.materials.enhancement_stone).toBe(stones + 1)
    expect(useGameState().state.materials.purity_stone).toBe(purity + 1)

    emitLoot([GEAR_0])
    await settle()
    expect(useGameState().state.materials.enhancement_stone).toBe(stones + 1)
  })

  // Feature 012 T016: a scroll drop's claim is sent on pickup and its answer (the rank the server
  // derived) is merged through mergeRunGrant, once.
  it("sends a scroll claim on pickup and merges the answer's scroll once", async () => {
    install()
    await startLiveRun()
    const scrolls = useGameState().state.materials.scroll_high
    const scrollClaim: RunClaim = { kind: "scroll", index: 2, stageTimeMs: 300_000 }
    runApi.claimLoot
      .mockResolvedValueOnce(claimResponse({ materials: { scroll_high: 1 } }))
      .mockResolvedValueOnce(claimResponse({ materials: { scroll_high: 1 }, repeat: true }))

    emitLoot([scrollClaim])
    await settle()

    expect(claimCalls()).toEqual([{ runId: RUN_ID, claim: scrollClaim }])
    expect(useGameState().state.materials.scroll_high).toBe(scrolls + 1)
    expect((await storedRecord())?.pendingClaims).toEqual([])
    expect((await storedRecord())?.confirmedClaimKeys).toContain("scroll:2")

    // The same claim again is not sent and not merged again.
    emitLoot([scrollClaim])
    await settle()
    expect(runApi.claimLoot).toHaveBeenCalledTimes(1)
    expect(useGameState().state.materials.scroll_high).toBe(scrolls + 1)
  })

  it("drops a scroll claim refused with CLAIM_REFUSED like other refused loot", async () => {
    install()
    await startLiveRun()
    const scrolls = useGameState().state.materials.scroll_low
    runApi.claimLoot.mockResolvedValue(refused(409, "CLAIM_REFUSED"))

    emitLoot([{ kind: "scroll", index: 0, stageTimeMs: 60_000 }])
    await settle()
    await vi.advanceTimersByTimeAsync(120_000)
    await settle()

    expect(runApi.claimLoot).toHaveBeenCalledTimes(1)
    expect((await storedRecord())?.pendingClaims).toEqual([])
    expect(useGameState().state.materials.scroll_low).toBe(scrolls)
  })

  it("does not merge a stone claim whose key was already confirmed", async () => {
    install()
    await startLiveRun()
    const stones = useGameState().state.materials.enhancement_stone
    const stoneClaim: RunClaim = { kind: "stone", index: 0, stageTimeMs: 120_000 }
    runApi.claimLoot.mockResolvedValue(claimResponse({ materials: { enhancement_stone: 1 } }))

    emitLoot([stoneClaim])
    await settle()
    emitLoot([stoneClaim])
    await settle()

    expect(useGameState().state.materials.enhancement_stone).toBe(stones + 1)
    expect(runApi.claimLoot).toHaveBeenCalledTimes(1)
  })

  it("does not merge a response with repeat: true, but still confirms the key", async () => {
    install()
    await startLiveRun()
    const gold = useGameState().state.gold
    runApi.claimLoot.mockResolvedValueOnce(
      claimResponse({ items: [makeItem("granted-1")], gold: 12, diamonds: 3, repeat: true })
    )

    emitLoot([GEAR_0])
    await settle()

    expect(useGameState().state.inventory).toEqual([])
    expect(useGameState().state.gold).toBe(gold)
    expect((await storedRecord())?.confirmedClaimKeys).toEqual(["gear:0"])
  })

  it("does not merge a claim whose key was already confirmed", async () => {
    await saveActiveRunRecord(
      makeRecord({ pendingClaims: [GEAR_0], confirmedClaimKeys: ["gear:0"] })
    )
    install()
    const gold = useGameState().state.gold
    runApi.resumeRun.mockResolvedValueOnce(ok({ runId: RUN_ID, seed: SEED, materialFactor: 1 }))
    runApi.claimLoot.mockResolvedValue(
      claimResponse({ items: [makeItem("granted-1")], gold: 12, repeat: false })
    )

    await resumeRun()
    await settle()

    expect(claimCalls()).toEqual([{ runId: RUN_ID, claim: GEAR_0 }])
    expect(useGameState().state.inventory).toEqual([])
    expect(useGameState().state.gold).toBe(gold)
    expect((await storedRecord())?.pendingClaims).toEqual([])
  })

  it("de-duplicates items by id", async () => {
    install()
    await startLiveRun()
    const sameItem = makeItem("granted-1")
    runApi.claimLoot
      .mockResolvedValueOnce(claimResponse({ items: [sameItem] }))
      .mockResolvedValueOnce(claimResponse({ items: [sameItem] }))

    emitLoot([GEAR_0, GEAR_1])
    await settle()

    expect(useGameState().state.inventory.map((item) => item.id)).toEqual(["granted-1"])
  })

  it("does not append a claim twice when Phaser reports it again", async () => {
    install()
    await startLiveRun()
    runApi.claimLoot.mockImplementation(() => new Promise(() => undefined))

    emitLoot([GEAR_0])
    emitLoot([GEAR_0, GEAR_1])
    await settle()

    expect((await storedRecord())?.pendingClaims).toEqual([GEAR_0, GEAR_1])
  })

  it("drops a claim refused with CLAIM_REFUSED, without retrying and without a connection loss", async () => {
    install()
    await startLiveRun()
    const returned = spyOnBridge("cmd:return-to-lobby")
    runApi.claimLoot.mockResolvedValue(refused(409, "CLAIM_REFUSED"))

    emitLoot([GEAR_0])
    await settle()
    await vi.advanceTimersByTimeAsync(120_000)
    useConnection().reportResult({ ok: true, data: {} })
    document.dispatchEvent(new Event("visibilitychange"))
    await settle()

    expect(runApi.claimLoot).toHaveBeenCalledTimes(1)
    expect((await storedRecord())?.pendingClaims).toEqual([])
    expect(useConnection().status.value).toBe("online")
    expect(returned).not.toHaveBeenCalled()
  })

  it.each(["RUN_NOT_ACTIVE", "RUN_OTHER_DEVICE"] as const)(
    "tears the run down as ended on another device when a claim is answered %s while running",
    async (code) => {
      install()
      await startLiveRun()
      const returned = spyOnBridge("cmd:return-to-lobby")
      const ended = spyOnBridge("run:ended")
      const gold = useGameState().state.gold
      runApi.claimLoot.mockResolvedValue(refused(409, code))

      emitLoot([GEAR_0])
      await settle()

      expect(returned).toHaveBeenCalledTimes(1)
      expect(ended).not.toHaveBeenCalled()
      expect(await storedRecord()).toBeNull()
      expect(useRunSync().notice.value).toBe(RUN_MESSAGES.endedElsewhere)
      // feature 033 (SC-006): a forced end leaves the run, so the run screens close
      expect(useRunSession().inRun.value).toBe(false)
      expect(useRunSync().notice.value).toBe("This run was ended on another device.")
      expect(useGameState().state.gold).toBe(gold)
      expect(runApi.endRun).not.toHaveBeenCalled()
    }
  )

  it("keeps a rate-limited claim pending and retries after Retry-After, without a connection loss", async () => {
    install()
    await startLiveRun()
    runApi.claimLoot
      .mockResolvedValueOnce(refused(429, "RATE_LIMITED", undefined, 7))
      .mockResolvedValueOnce(claimResponse({ gold: 5 }))

    emitLoot([GEAR_0])
    await settle()

    expect(runApi.claimLoot).toHaveBeenCalledTimes(1)
    expect((await storedRecord())?.pendingClaims).toEqual([GEAR_0])
    expect(useConnection().status.value).toBe("online")

    await vi.advanceTimersByTimeAsync(6_999)
    expect(runApi.claimLoot).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    await settle()

    expect(runApi.claimLoot).toHaveBeenCalledTimes(2)
    expect((await storedRecord())?.pendingClaims).toEqual([])
    expect(useConnection().status.value).toBe("online")
  })

  it("keeps a claim pending when the server answers INTERNAL", async () => {
    install()
    await startLiveRun()
    runApi.claimLoot.mockResolvedValue(refused(500, "INTERNAL"))

    emitLoot([GEAR_0])
    await settle()

    expect(runApi.claimLoot).toHaveBeenCalledTimes(1)
    expect((await storedRecord())?.pendingClaims).toEqual([GEAR_0])
  })

  it("keeps a claim pending after a network failure and triggers the connection-lost flow", async () => {
    install()
    await startLiveRun()
    runApi.claimLoot.mockResolvedValue(unreachable())

    emitLoot([GEAR_0])
    await settle()

    expect((await storedRecord())?.pendingClaims).toEqual([GEAR_0])
    expect(useConnection().status.value).toBe("server-unreachable")
  })

  it("sends a claim that was left pending again when the connection comes back", async () => {
    install()
    await startLiveRun()
    runApi.claimLoot.mockResolvedValueOnce(unreachable())

    emitLoot([GEAR_0])
    await settle()
    expect(useConnection().status.value).toBe("server-unreachable")

    runApi.claimLoot.mockResolvedValue(claimResponse())
    useConnection().reportResult({ ok: true, data: {} })
    await settle()

    expect(runApi.claimLoot).toHaveBeenCalledTimes(2)
    expect((await storedRecord())?.pendingClaims).toEqual([])
  })

  it("claims debug items of the live run through the dev tools, in development only", async () => {
    install()
    await startLiveRun()
    runApi.devClaimDebugItem.mockResolvedValue(claimResponse())
    const debugItems = [
      { baseId: "iron_sword", rarity: "rare" as const },
      { baseId: "dex_ring", rarity: "epic" as const },
    ]

    vi.stubEnv("DEV", true)
    emitLoot([], { debugItems })
    await settle()
    expect(runApi.devClaimDebugItem).toHaveBeenCalledTimes(2)
    expect(runApi.devClaimDebugItem).toHaveBeenCalledWith(RUN_ID, debugItems[0])
    expect(runApi.devClaimDebugItem).toHaveBeenCalledWith(RUN_ID, debugItems[1])

    runApi.devClaimDebugItem.mockClear()
    vi.stubEnv("DEV", false)
    emitLoot([], { debugItems })
    await settle()
    expect(runApi.devClaimDebugItem).not.toHaveBeenCalled()
  })

  it("never queues or retries a failed debug claim", async () => {
    install()
    await startLiveRun()
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined)
    runApi.devClaimDebugItem.mockResolvedValue(unreachable())
    vi.stubEnv("DEV", true)

    emitLoot([], { debugItems: [{ baseId: "iron_sword", rarity: "rare" }] })
    await settle()
    useConnection().reportResult({ ok: true, data: {} })
    await settle()

    expect(runApi.devClaimDebugItem).toHaveBeenCalledTimes(1)
    expect((await storedRecord())?.pendingClaims).toEqual([])
    expect(warn).toHaveBeenCalled()
    warn.mockRestore()
  })
})

// ─── Heartbeat ───────────────────────────────────────────────────────────────

describe("heartbeat", () => {
  it("writes the snapshot to the record and offers it as the active run", async () => {
    install()
    await startLiveRun()
    const snapshot = makeSnapshot({ stageTimeMs: 420_000 })

    phaserBridge.emit("run:heartbeat", { snapshot })
    await settle()

    expect((await storedRecord())?.snapshot).toEqual(snapshot)
    expect(useGameState().state.activeRun).toEqual(snapshot)
  })

  it("does not write a record when no run is being played", async () => {
    install()

    phaserBridge.emit("run:heartbeat", { snapshot: makeSnapshot() })
    await settle()

    expect(await storedRecord()).toBeNull()
  })
})

// ─── End ─────────────────────────────────────────────────────────────────────

describe("run end", () => {
  it("sets the record to ending with a fixed requestId before any request is sent", async () => {
    install()
    await startLiveRun()
    runApi.claimLoot.mockImplementation(() => new Promise(() => undefined))
    emitLoot([GEAR_0])
    await settle()

    emitEnded({ outcome: "death", stageTimeMs: 360_000, bossesKilled: 2, killGold: 40 })
    await settle()

    const stored = await storedRecord()
    expect(stored?.status).toBe("ending")
    expect(stored?.pendingEnd).toEqual({
      requestId: expect.any(String),
      outcome: "death",
      stageTimeMs: 360_000,
      bossesKilled: 2,
      killGold: 40,
    })
    expect(runApi.endRun).not.toHaveBeenCalled()
  })

  it("waits for pending claims for at most 3 seconds, then calls endRun", async () => {
    install()
    await startLiveRun()
    runApi.claimLoot.mockImplementation(() => new Promise(() => undefined))
    emitLoot([GEAR_0])
    await settle()

    emitEnded({ outcome: "death", stageTimeMs: 360_000, bossesKilled: 0, killGold: 40 })
    await vi.advanceTimersByTimeAsync(2_999)
    expect(runApi.endRun).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(1)
    await settle()

    expect(endCalls()).toEqual([
      {
        runId: RUN_ID,
        request: {
          requestId: expect.any(String),
          outcome: "death",
          stageTimeMs: 360_000,
          bossesKilled: 0,
          killGold: 40,
        },
      },
    ])
  })

  it("does not wait the full 3 seconds when the claims settle sooner", async () => {
    install()
    await startLiveRun()
    const answer = deferred<ApiResult<RunClaimResponse>>()
    runApi.claimLoot.mockReturnValueOnce(answer.promise)
    emitLoot([GEAR_0])
    await settle()

    emitEnded()
    await vi.advanceTimersByTimeAsync(500)
    expect(runApi.endRun).not.toHaveBeenCalled()

    answer.resolve(claimResponse())
    await settle()

    expect(runApi.endRun).toHaveBeenCalledTimes(1)
  })

  it.each(["victory", "death", "surrender"] as const)(
    "reports run:ended with outcome %s as the end request's outcome (feature 033)",
    async (outcome) => {
      install()
      await startLiveRun()

      emitEnded({ outcome })
      await settle()

      expect(endCalls()[0].request.outcome).toBe(outcome)
    }
  )

  it("a pause-menu surrender persists pendingEnd.outcome surrender and publishes saved without a notice (feature 033)", async () => {
    install()
    await startLiveRun()
    const result = makeResult({ outcome: "surrender" })
    runApi.endRun.mockResolvedValueOnce(endResponse(result, { gold: 5 }))

    emitEnded({ outcome: "surrender", deathAnimMs: 0 })
    expect(useRunSync().lastRunResult.value?.phase).toBe("saving")
    await settle()

    expect(endCalls()[0].request.outcome).toBe("surrender")
    expect(useRunSync().lastRunResult.value).toMatchObject({ phase: "saved", result })
    expect(useRunSync().notice.value).toBeNull()
  })

  it("publishes lastRunResult from the server's RunResultDto, applies the state and deletes the record", async () => {
    install()
    await startLiveRun()
    const result = makeResult({ heroXp: 99 })
    runApi.endRun.mockResolvedValueOnce(endResponse(result, { gold: 321 }))

    emitEnded()
    expect(useRunSync().lastRunResult.value).toMatchObject({
      phase: "saving",
      result: null,
      kills: 80,
    })
    await settle()

    expect(useRunSync().lastRunResult.value).toMatchObject({ phase: "saved", result, kills: 80 })
    expect(useRunSync().lastRunResult.value?.result?.loot.items.map((item) => item.id)).toEqual([
      "server-sword",
    ])
    expect(useGameState().state.gold).toBe(321)
    expect(await storedRecord()).toBeNull()
  })

  it("keeps the record while a claim is still pending after the end report was delivered", async () => {
    install()
    await startLiveRun()
    runApi.claimLoot.mockResolvedValue(unreachable())
    emitLoot([GEAR_0])
    await settle()

    emitEnded()
    await vi.advanceTimersByTimeAsync(3_000)
    await settle()

    expect(runApi.endRun).toHaveBeenCalledTimes(1)
    const stored = await storedRecord()
    expect(stored?.status).toBe("ending")
    expect(stored?.pendingEnd).toBeNull()
    expect(stored?.pendingClaims).toEqual([GEAR_0])
  })

  it("deletes the record once the last pending claim is confirmed after the end", async () => {
    install()
    await startLiveRun()
    runApi.claimLoot.mockResolvedValue(unreachable())
    emitLoot([GEAR_0])
    await settle()
    emitEnded()
    await vi.advanceTimersByTimeAsync(3_000)
    await settle()
    expect((await storedRecord())?.pendingClaims).toEqual([GEAR_0])

    runApi.claimLoot.mockResolvedValue(claimResponse())
    useConnection().reportResult({ ok: true, data: {} })
    await settle()

    expect(await storedRecord()).toBeNull()
  })

  // feature 017: US5 death (T027, R13, R19.11; FR-031): the death's result is fixed and reported at
  // the moment of death. Only the screen waits, so a reload during the fall changes nothing.
  it("copies deathAnimMs into lastRunResult.revealDelayMs", async () => {
    install()
    await startLiveRun()

    emitEnded({ outcome: "death", deathAnimMs: 1500 })

    expect(useRunSync().lastRunResult.value).toMatchObject({
      phase: "saving",
      revealDelayMs: 1500,
    })
    // feature 033: the result carries no device victory flag; the header reads the server's outcome
    expect(useRunSync().lastRunResult.value).not.toHaveProperty("victory")
  })

  it("reveals at once (0) for a quit or a victory", async () => {
    install()
    await startLiveRun()

    emitEnded({ outcome: "victory", deathAnimMs: 0 })

    expect(useRunSync().lastRunResult.value?.revealDelayMs).toBe(0)
  })

  it("keeps the delay when the saved numbers arrive", async () => {
    install()
    await startLiveRun()
    runApi.endRun.mockResolvedValueOnce(endResponse(makeResult(), { gold: 1 }))

    emitEnded({ outcome: "death", deathAnimMs: 1500 })
    await settle()

    expect(useRunSync().lastRunResult.value).toMatchObject({ phase: "saved", revealDelayMs: 1500 })
  })

  it("persists the pending end and clears the active run at once for a death with a delay", async () => {
    install()
    await startLiveRun()
    phaserBridge.emit("run:heartbeat", { snapshot: makeSnapshot() })
    await settle()
    expect(useGameState().state.activeRun).not.toBeNull()
    runApi.endRun.mockImplementation(() => new Promise(() => undefined))

    emitEnded({ outcome: "death", deathAnimMs: 1500, stageTimeMs: 200_000 })
    await settle()

    const stored = await storedRecord()
    expect(stored?.status).toBe("ending")
    expect(stored?.pendingEnd).toMatchObject({ outcome: "death", stageTimeMs: 200_000 })
    expect(useGameState().state.activeRun).toBeNull()
  })

  it("ignores run:ended when no run is being played", async () => {
    install()

    emitEnded()
    await settle()

    expect(runApi.endRun).not.toHaveBeenCalled()
    expect(await storedRecord()).toBeNull()
  })
})

// ─── End report not delivered ────────────────────────────────────────────────

describe("end report not delivered", () => {
  it("shows the saving state while it retries with the same requestId", async () => {
    install()
    await startLiveRun()
    runApi.endRun.mockResolvedValue(unreachable())

    emitEnded()
    await vi.advanceTimersByTimeAsync(10_000)
    await settle()

    expect(useRunSync().lastRunResult.value?.phase).toBe("saving")
    expect(runApi.endRun.mock.calls.length).toBeGreaterThan(1)
    const requestIds = new Set(endCalls().map((call) => call.request.requestId))
    expect(requestIds.size).toBe(1)
  })

  it("keeps retrying the end report with the same requestId when the server answers INTERNAL", async () => {
    install()
    await startLiveRun()
    runApi.endRun.mockResolvedValue(refused(500, "INTERNAL"))

    emitEnded()
    await vi.advanceTimersByTimeAsync(3_000)
    await settle()

    expect(endCalls().length).toBeGreaterThan(1)
    expect(new Set(endCalls().map((call) => call.request.requestId)).size).toBe(1)
    const stored = await storedRecord()
    expect(stored?.status).toBe("ending")
    expect(stored?.pendingEnd).not.toBeNull()
  })

  it("falls back to the lobby with the message after 15 seconds and keeps the record", async () => {
    install()
    await startLiveRun()
    const returned = spyOnBridge("cmd:return-to-lobby")
    runApi.endRun.mockResolvedValue(unreachable())

    emitEnded()
    await vi.advanceTimersByTimeAsync(14_999)
    expect(returned).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(1)
    await settle()

    expect(returned).toHaveBeenCalledTimes(1)
    expect(useRunSync().notice.value).toBe(
      "Your last run will be saved when the connection is back."
    )
    expect(useRunSync().lastRunResult.value?.phase).not.toBe("saved")
    const stored = await storedRecord()
    expect(stored?.status).toBe("ending")
    expect(stored?.pendingEnd).not.toBeNull()
  })

  it("keeps retrying with the same requestId on reconnect", async () => {
    install()
    await startLiveRun()
    runApi.endRun.mockResolvedValue(unreachable())
    emitEnded()
    await vi.advanceTimersByTimeAsync(16_000)
    await settle()
    const requestId = (await storedRecord())?.pendingEnd?.requestId
    runApi.endRun.mockClear()
    runApi.endRun.mockResolvedValue(unreachable())

    useConnection().reportResult({ ok: true, data: {} })
    await settle()

    expect(endCalls().length).toBeGreaterThanOrEqual(1)
    expect(endCalls().every((call) => call.request.requestId === requestId)).toBe(true)
  })

  it("keeps retrying with the same requestId when the app becomes visible again", async () => {
    install()
    await startLiveRun()
    runApi.endRun.mockResolvedValue(unreachable())
    emitEnded()
    await vi.advanceTimersByTimeAsync(16_000)
    await settle()
    const requestId = (await storedRecord())?.pendingEnd?.requestId
    runApi.endRun.mockClear()
    runApi.endRun.mockResolvedValue(unreachable())

    document.dispatchEvent(new Event("visibilitychange"))
    await settle()

    expect(endCalls()).toHaveLength(1)
    expect(endCalls()[0].request.requestId).toBe(requestId)
  })

  it("retries at launch with the same requestId when installRunSync reads an ending record", async () => {
    const pendingEnd = {
      requestId: "launch-request",
      outcome: "death" as const,
      stageTimeMs: 300_000,
      bossesKilled: 0,
      killGold: 11,
    }
    await saveActiveRunRecord(makeRecord({ status: "ending", pendingEnd }))

    install()
    await settle()

    expect(endCalls()).toEqual([{ runId: RUN_ID, request: pendingEnd }])
  })

  it("applies the state with the saved message when a later retry succeeds", async () => {
    install()
    await startLiveRun()
    runApi.endRun.mockResolvedValue(unreachable())
    emitEnded()
    await vi.advanceTimersByTimeAsync(16_000)
    await settle()
    useRunSync().clearNotice()
    runApi.endRun.mockResolvedValue(endResponse(makeResult(), { gold: 999 }))

    document.dispatchEvent(new Event("visibilitychange"))
    await settle()

    expect(useGameState().state.gold).toBe(999)
    expect(useRunSync().notice.value).toBe("Your last run's results were saved.")
    expect(await storedRecord()).toBeNull()
  })

  // Feature 007 T083 (c), R17: the server says why the run is no longer active, so an end that
  // lost to an abandon on another device is not reported as "expired".
  it.each([
    ["abandoned", RUN_MESSAGES.endedElsewhere],
    ["victory", RUN_MESSAGES.resultsSaved],
    ["death", RUN_MESSAGES.resultsSaved],
    ["surrender", RUN_MESSAGES.resultsSaved],
    ["expired", RUN_MESSAGES.resultsExpired],
  ] as const)(
    "drops an ending record whose end got RUN_NOT_ACTIVE with reason %s, and refreshes",
    async (reason, message) => {
      install()
      await startLiveRun()
      runApi.endRun.mockResolvedValue(refused(409, "RUN_NOT_ACTIVE", { reason }))
      playerApi.getPlayerState.mockClear()

      emitEnded()
      await settle()

      expect(useRunSync().notice.value).toBe(message)
      expect(await storedRecord()).toBeNull()
      expect(runApi.endRun).toHaveBeenCalledTimes(1)
      expect(playerApi.getPlayerState).toHaveBeenCalled()
    }
  )

  it("drops the report with the expired message and refreshes when the RUN_NOT_ACTIVE end has no reason", async () => {
    install()
    await startLiveRun()
    runApi.endRun.mockResolvedValue(refused(409, "RUN_NOT_ACTIVE"))
    playerApi.getPlayerState.mockClear()

    emitEnded()
    await settle()

    expect(useRunSync().notice.value).toBe(RUN_MESSAGES.resultsExpired)
    expect(await storedRecord()).toBeNull()
    expect(runApi.endRun).toHaveBeenCalledTimes(1)
    expect(playerApi.getPlayerState).toHaveBeenCalled()
  })

  it("never offers an ending record for resume", async () => {
    await saveActiveRunRecord(
      makeRecord({
        status: "ending",
        pendingEnd: {
          requestId: "r",
          outcome: "death",
          stageTimeMs: 300_000,
          bossesKilled: 0,
          killGold: 11,
        },
      })
    )
    runApi.endRun.mockResolvedValue(unreachable())
    install()
    await settle()

    expect(useGameState().state.activeRun).toBeNull()
    const outcome = await resumeRun()

    expect(outcome.ok).toBe(false)
    expect(runApi.resumeRun).not.toHaveBeenCalled()
  })
})

// ─── Resume ──────────────────────────────────────────────────────────────────

describe("resumeRun", () => {
  it("asks the server first, then starts Phaser from the snapshot with the server seed", async () => {
    const snapshot = makeSnapshot({ stageTimeMs: 360_000 })
    await saveActiveRunRecord(makeRecord({ snapshot }))
    install()
    const started = spyOnBridge("cmd:start-run")
    runApi.resumeRun.mockResolvedValueOnce(ok({ runId: RUN_ID, seed: SEED, materialFactor: 1 }))

    const outcome = await resumeRun()

    expect(outcome.ok).toBe(true)
    expect(runApi.resumeRun).toHaveBeenCalledWith(RUN_ID)
    expect(started).toHaveBeenCalledTimes(1)
    expect(started.mock.calls[0][0]).toMatchObject({ seed: SEED, resumeSnapshot: snapshot })
  })

  // Feature 012 T013 (research R17): the stored factor comes back from the server on resume.
  it("passes the factor from the resume answer into cmd:start-run and the record", async () => {
    await saveActiveRunRecord(makeRecord({ materialFactor: 1 }))
    install()
    const started = spyOnBridge("cmd:start-run")
    runApi.resumeRun.mockResolvedValueOnce(ok({ runId: RUN_ID, seed: SEED, materialFactor: 0.75 }))

    await resumeRun()
    await settle()

    expect(started.mock.calls[0][0]).toMatchObject({ materialFactor: 0.75 })
    expect((await storedRecord())?.materialFactor).toBe(0.75)
  })

  it("does not start Phaser when the server cannot be reached", async () => {
    await saveActiveRunRecord(makeRecord())
    install()
    const started = spyOnBridge("cmd:start-run")
    runApi.resumeRun.mockResolvedValueOnce(unreachable())

    const outcome = await resumeRun()

    expect(outcome).toMatchObject({ ok: false, kind: "connection" })
    expect(started).not.toHaveBeenCalled()
    expect(await storedRecord()).not.toBeNull()
  })

  it("deletes the record and shows the reason on RUN_NOT_RESUMABLE, after sending its pending claims", async () => {
    await saveActiveRunRecord(makeRecord({ pendingClaims: [GEAR_0, MINI_CHEST_0] }))
    runApi.claimLoot.mockResolvedValue(unreachable())
    install()
    await settle() // launch tries the claims once while offline; they stay pending
    runApi.claimLoot.mockReset()
    const order: string[] = []
    const started = spyOnBridge("cmd:start-run")
    runApi.resumeRun.mockImplementationOnce(async () => {
      order.push("resume")
      return refused(409, "RUN_NOT_RESUMABLE", { reason: "ended" })
    })
    runApi.claimLoot.mockImplementation(async () => {
      order.push("claim")
      return claimResponse()
    })

    const outcome = await resumeRun()

    expect(outcome).toMatchObject({ ok: false, kind: "not-resumable", reason: "ended" })
    expect(outcome.ok === false && outcome.message.length).toBeGreaterThan(0)
    expect(order).toEqual(["resume", "claim", "claim"])
    expect(started).not.toHaveBeenCalled()
    expect(await storedRecord()).toBeNull()
    // The dialog is gone with the record, so the reason also stays as the lobby's notice.
    expect(useRunSync().notice.value).toBe(outcome.ok === false ? outcome.message : null)
  })

  // Feature 007 T083 (c): an abandon on another device reads as "ended elsewhere", not as a
  // separate "abandoned" text.
  it("shows the ended-elsewhere text on RUN_NOT_RESUMABLE with reason abandoned", async () => {
    await saveActiveRunRecord(makeRecord())
    install()
    runApi.resumeRun.mockResolvedValueOnce(
      refused(409, "RUN_NOT_RESUMABLE", { reason: "abandoned" })
    )

    const outcome = await resumeRun()

    expect(outcome).toMatchObject({
      ok: false,
      kind: "not-resumable",
      reason: "abandoned",
      message: "This run was ended on another device.",
    })
    expect(useRunSync().notice.value).toBe("This run was ended on another device.")
  })

  // Feature 038 T002 (FR-006, FR-007, research R1): the run plays with the loadout saved with it.
  it("sends the record's loadout, even when an item of it is no longer in the account", async () => {
    const lobbySword: Item = {
      ...makeItem("lobby-sword"),
      baseId: "dex_sword",
      baseStats: { atk: 50, def: 0, moveSpeed: 0, hp: 0, attackSpeed: 0, critChance: 0, critDmg: 0 },
    }
    seedPlayerState({
      inventory: [lobbySword],
      heroEquipment: { warrior: { weapon: lobbySword.id } },
    })
    await saveActiveRunRecord(
      makeRecord({ loadout: SERVER_LOADOUT, xpFactor: 0.5, snapshot: makeSnapshot() })
    )
    install()
    const started = spyOnBridge("cmd:start-run")
    runApi.resumeRun.mockResolvedValueOnce(ok({ runId: RUN_ID, seed: SEED, materialFactor: 1 }))

    await resumeRun()

    const payload = started.mock.calls[0][0]
    // The server bow is in no inventory of the account any more.
    expect(useGameState().state.inventory.map((item) => item.id)).not.toContain(SERVER_BOW.id)
    expect(payload.loadout).toEqual(SERVER_LOADOUT)
    expect(payload.equippedWeapon).toEqual(
      resolveEquippedWeapon(SERVER_LOADOUT.inventory, SERVER_LOADOUT.equipped)
    )
  })

  it("keeps the weapon saved in the snapshot over the one of the record's loadout", async () => {
    const savedWeapon = { weaponType: "staff" as const, damage: 7, cooldown: 900, range: 280 }
    await saveActiveRunRecord(
      makeRecord({ loadout: SERVER_LOADOUT, snapshot: makeSnapshot({ equippedWeapon: savedWeapon }) })
    )
    install()
    const started = spyOnBridge("cmd:start-run")
    runApi.resumeRun.mockResolvedValueOnce(ok({ runId: RUN_ID, seed: SEED, materialFactor: 1 }))

    await resumeRun()

    expect(started.mock.calls[0][0]).toMatchObject({
      loadout: SERVER_LOADOUT,
      equippedWeapon: savedWeapon,
    })
  })

  // Feature 038 T002 (spec Edge Cases): a record saved before 038 resumes with the lobby's copy.
  it("sends the lobby's loadout for a record without one", async () => {
    const lobbySword: Item = {
      ...makeItem("lobby-sword"),
      baseId: "dex_sword",
      baseStats: { atk: 50, def: 0, moveSpeed: 0, hp: 0, attackSpeed: 0, critChance: 0, critDmg: 0 },
    }
    seedPlayerState({
      inventory: [lobbySword],
      heroEquipment: { warrior: { weapon: lobbySword.id } },
    })
    await saveActiveRunRecord(makeRecord({ snapshot: makeSnapshot() }))
    install()
    const started = spyOnBridge("cmd:start-run")
    runApi.resumeRun.mockResolvedValueOnce(ok({ runId: RUN_ID, seed: SEED, materialFactor: 1 }))

    await resumeRun()

    const snapshot = useGameState().snapshot()
    const payload = started.mock.calls[0][0]
    expect(payload.loadout).toEqual({
      heroId: snapshot.selectedHeroId,
      stats: snapshot.stats,
      inventory: snapshot.inventory,
      equipped: snapshot.equipped,
      effects: snapshot.effects,
    })
    expect(payload.loadout.equipped.weapon).toBe(lobbySword.id)
    expect(payload.equippedWeapon).toEqual(
      resolveEquippedWeapon(snapshot.inventory, snapshot.equipped)
    )
  })

  it("re-sends the pending claims of a resumed record", async () => {
    await saveActiveRunRecord(makeRecord({ pendingClaims: [GEAR_0, MINI_CHEST_0] }))
    install()
    runApi.resumeRun.mockResolvedValueOnce(ok({ runId: RUN_ID, seed: SEED, materialFactor: 1 }))
    // Launch already sent them once and the player is offline.
    runApi.claimLoot.mockResolvedValueOnce(unreachable()).mockResolvedValueOnce(unreachable())
    await settle()
    runApi.claimLoot.mockClear()
    runApi.claimLoot.mockResolvedValue(claimResponse())

    await resumeRun()
    await settle()

    expect(claimCalls().map((call) => call.claim)).toEqual([GEAR_0, MINI_CHEST_0])
  })
})

describe("surrenderRun (the resume dialog's Surrender)", () => {
  it("waits for pending claims, then ends the run as a surrender with the snapshot's stage time, boss kills and kill gold", async () => {
    await saveActiveRunRecord(
      makeRecord({
        snapshot: makeSnapshot({ stageTimeMs: 480_000, bossesKilled: 2, collectedGold: 140 }),
        pendingClaims: [GEAR_0],
      })
    )
    runApi.claimLoot.mockResolvedValueOnce(unreachable())
    install()
    await settle()
    const order: string[] = []
    runApi.claimLoot.mockImplementation(async () => {
      order.push("claim")
      return claimResponse()
    })
    runApi.endRun.mockImplementation(async () => {
      order.push("end")
      return endResponse(makeResult({ outcome: "surrender" }))
    })

    // lastRunResult is module state that earlier tests leave behind: compare against it.
    const resultBefore = useRunSync().lastRunResult.value

    const outcome = await surrenderRun()

    expect(outcome.ok).toBe(true)
    expect(order).toEqual(["claim", "end"])
    expect(endCalls()[0]).toMatchObject({
      runId: RUN_ID,
      request: { outcome: "surrender", stageTimeMs: 480_000, bossesKilled: 2, killGold: 140 },
    })
    expect(await storedRecord()).toBeNull()
    // Feature 033: the Resume dialog's Surrender publishes no result (no result screen).
    expect(useRunSync().lastRunResult.value).toBe(resultBefore)
  })

  it("keeps the report as an ending record when it cannot be delivered, and never offers it for resume", async () => {
    await saveActiveRunRecord(
      makeRecord({ snapshot: makeSnapshot({ stageTimeMs: 480_000, collectedGold: 140 }) })
    )
    install()
    runApi.endRun.mockResolvedValue(unreachable())

    const outcome = await surrenderRun()

    expect(outcome).toMatchObject({ ok: true, saved: false })
    const stored = await storedRecord()
    expect(stored?.status).toBe("ending")
    expect(stored?.pendingEnd?.outcome).toBe("surrender")
    expect((await resumeRun()).ok).toBe(false)
  })
})

// ─── Restart ─────────────────────────────────────────────────────────────────

describe("restartRun", () => {
  it("waits for claims, abandons the run, starts a new one with a new requestId and emits the new seed", async () => {
    install()
    await startLiveRun()
    const order: string[] = []
    const answer = deferred<ApiResult<RunClaimResponse>>()
    runApi.claimLoot.mockImplementationOnce(() => {
      order.push("claim")
      return answer.promise
    })
    emitLoot([GEAR_0])
    await settle()
    runApi.abandonRun.mockImplementation(async () => {
      order.push("abandon")
      return ok({ state: buildPlayerStateDto() })
    })
    const newSeed = "ffeeddccbbaa99887766554433221100"
    runApi.startRun.mockImplementationOnce(async () => {
      order.push("start")
      return startResponse("run-2", newSeed)
    })
    const started = spyOnBridge("cmd:start-run")

    const restarting = restartRun()
    await settle()
    expect(order).toEqual(["claim"])

    answer.resolve(claimResponse())
    const outcome = await restarting

    expect(order).toEqual(["claim", "abandon", "start"])
    expect(outcome).toMatchObject({ ok: true, runId: "run-2", seed: newSeed })
    expect(runApi.abandonRun.mock.calls[0][0]).toBe(RUN_ID)
    const abandonRequestId = runApi.abandonRun.mock.calls[0][1].requestId
    expect(runApi.startRun.mock.calls[0][0].requestId).not.toBe(abandonRequestId)
    expect(started).toHaveBeenCalledTimes(1)
    expect(started.mock.calls[0][0].seed).toBe(newSeed)
    expect((await storedRecord())?.runId).toBe("run-2")
  })

  it("returns to the lobby with the failure message when the abandon worked but the start did not", async () => {
    install()
    await startLiveRun()
    runApi.abandonRun.mockResolvedValue(ok({ state: buildPlayerStateDto() }))
    runApi.startRun.mockReset()
    runApi.startRun.mockResolvedValue(unreachable())
    const returned = spyOnBridge("cmd:return-to-lobby")

    const outcome = await restartRun()

    expect(outcome).toMatchObject({ ok: false, kind: "connection" })
    expect(returned).toHaveBeenCalledTimes(1)
    expect(useRunSync().notice.value).toBe(outcome.ok ? null : outcome.message)
    expect(useRunSync().notice.value).toBeTruthy()
    // feature 033 (SC-006): the forced end leaves the run, so the run screens close
    expect(useRunSession().inRun.value).toBe(false)
  })

  it("shows the generic text, not the other-device one, when the new start answers RUN_ACTIVE", async () => {
    install()
    await startLiveRun()
    runApi.abandonRun.mockResolvedValue(ok({ state: buildPlayerStateDto() }))
    runApi.startRun.mockReset()
    runApi.startRun.mockResolvedValue(
      refused(409, "RUN_ACTIVE", { runId: "other-run", sameDevice: true })
    )

    const outcome = await restartRun()

    expect(outcome).toMatchObject({ ok: false, kind: "run-active", message: GENERIC_MESSAGE })
    expect(useRunSync().notice.value).toBe(GENERIC_MESSAGE)
  })

  it("leaves the run going when the server cannot be reached", async () => {
    install()
    await startLiveRun()
    runApi.abandonRun.mockResolvedValue(unreachable())

    const outcome = await restartRun()

    expect(outcome).toMatchObject({ ok: false, kind: "connection" })
    expect(runApi.startRun).toHaveBeenCalledTimes(1)
    expect((await storedRecord())?.runId).toBe(RUN_ID)
  })
})

// ─── Ended elsewhere ─────────────────────────────────────────────────────────

describe("ended on another device", () => {
  it("an end answered RUN_NOT_ACTIVE after the run ended shows the expired message, not a grant", async () => {
    install()
    await startLiveRun()
    const gold = useGameState().state.gold
    runApi.endRun.mockResolvedValue(refused(409, "RUN_NOT_ACTIVE"))

    emitEnded()
    await settle()

    expect(useGameState().state.gold).toBe(gold)
    expect(useRunSync().lastRunResult.value?.result).toBeNull()
  })
})

// ─── Account switch ──────────────────────────────────────────────────────────

describe("abandonForAccountSwitch", () => {
  it("sends the pending claims, then abandons the run with the old session, then deletes the record", async () => {
    install()
    await startLiveRun()
    runApi.claimLoot.mockResolvedValueOnce(unreachable())
    emitLoot([GEAR_0])
    await settle()
    const order: string[] = []
    runApi.claimLoot.mockImplementation(async () => {
      order.push("claim")
      return claimResponse()
    })
    runApi.abandonRun.mockImplementation(async () => {
      order.push("abandon")
      return ok({ state: buildPlayerStateDto() })
    })

    await abandonForAccountSwitch()

    expect(order).toEqual(["claim", "abandon"])
    expect(runApi.abandonRun.mock.calls[0][0]).toBe(RUN_ID)
    expect(await storedRecord()).toBeNull()
  })

  it("deletes the record even when the abandon fails (the run then expires on its own)", async () => {
    install()
    await startLiveRun()
    runApi.abandonRun.mockResolvedValue(unreachable())

    await abandonForAccountSwitch()

    expect(await storedRecord()).toBeNull()
  })
})

// ─── Nothing pending is dropped / launch ─────────────────────────────────────

describe("launch", () => {
  it("sends the pending claims of a running record even when the player does not resume", async () => {
    await saveActiveRunRecord(makeRecord({ pendingClaims: [GEAR_0, MINI_CHEST_0] }))

    install()
    await settle()

    expect(claimCalls().map((call) => call.claim)).toEqual([GEAR_0, MINI_CHEST_0])
    expect(runApi.resumeRun).not.toHaveBeenCalled()
    const stored = await storedRecord()
    expect(stored?.status).toBe("running")
    expect(stored?.pendingClaims).toEqual([])
  })

  it("offers a running record for resume through the active run", async () => {
    const snapshot = makeSnapshot({ stageTimeMs: 300_000 })
    await saveActiveRunRecord(makeRecord({ snapshot }))

    install()
    await settle()

    expect(useGameState().state.activeRun).toEqual(snapshot)
  })

  it("loads the active run again whenever the state is loaded for the same account", async () => {
    const snapshot = makeSnapshot({ stageTimeMs: 360_000 })
    await saveActiveRunRecord(makeRecord({ snapshot }))
    install()
    await settle()
    clearState()
    expect(useGameState().state.activeRun).toBeNull()

    seedPlayerState()
    await settle()

    expect(useGameState().state.activeRun).toEqual(snapshot)
  })

  it("does not offer a resume over a run that is being played", async () => {
    install()
    await startLiveRun()
    emitLoot([], { snapshot: makeSnapshot({ stageTimeMs: 120_000 }) })
    await settle()

    clearState()
    seedPlayerState()
    await settle()

    expect(useGameState().state.activeRun).toBeNull()
  })
})

describe("another account's record", () => {
  it("is ignored and deleted at launch, and nothing is sent for it", async () => {
    await saveActiveRunRecord(
      makeRecord({
        accountId: "someone-else",
        status: "ending",
        pendingClaims: [GEAR_0],
        pendingEnd: {
          requestId: "r",
          outcome: "death",
          stageTimeMs: 120_000,
          bossesKilled: 0,
          killGold: 1,
        },
      })
    )

    install()
    await settle()

    expect(await storedRecord()).toBeNull()
    expect(runApi.claimLoot).not.toHaveBeenCalled()
    expect(runApi.endRun).not.toHaveBeenCalled()
    expect(useGameState().state.activeRun).toBeNull()
  })

  it("is not offered for resume", async () => {
    await saveActiveRunRecord(makeRecord({ accountId: "someone-else" }))
    install()
    await settle()

    const outcome = await resumeRun()

    expect(outcome.ok).toBe(false)
    expect(runApi.resumeRun).not.toHaveBeenCalled()
    expect(await storedRecord()).toBeNull()
  })

  it("is deleted when the signed-in account changes after launch, and not sent", async () => {
    await saveActiveRunRecord(makeRecord({ pendingClaims: [GEAR_0] }))
    runApi.claimLoot.mockResolvedValue(unreachable())
    install()
    await settle()
    expect(runApi.claimLoot).toHaveBeenCalledTimes(1)

    authMock.account.value = { ...ACCOUNT, id: "account-2" }
    await settle()

    expect(await storedRecord()).toBeNull()
    expect(runApi.claimLoot).toHaveBeenCalledTimes(1)
  })
})

// ─── Install ─────────────────────────────────────────────────────────────────

describe("installRunSync", () => {
  it("removes its bridge handlers when disposed", async () => {
    install()
    await startLiveRun()
    disposeSync?.()
    disposeSync = null

    emitLoot([GEAR_0])
    await settle()

    expect(runApi.claimLoot).not.toHaveBeenCalled()
  })

  it("registers the bridge handlers once even when installed twice", async () => {
    install()
    const secondDispose = installRunSync()
    await startLiveRun()

    emitLoot([GEAR_0])
    await settle()

    expect(runApi.claimLoot).toHaveBeenCalledTimes(1)
    secondDispose()
    disposeSync = null
  })
})

// ─── T075: review fixes and user decisions (2026-10-16) ──────────────────────

const PARTLY_LOST = "Some results from your last run couldn't be saved."

describe("INTERNAL answers three times in a row", () => {
  it("drops a claim after the third INTERNAL, shows the notice and keeps the rest of the record", async () => {
    install()
    await startLiveRun()
    runApi.claimLoot.mockResolvedValue(refused(500, "INTERNAL"))

    emitLoot([GEAR_0, GEAR_1])
    await settle()
    expect(RUN_MESSAGES.resultsPartlyLost).toBe(PARTLY_LOST)
    await resendPending()
    await settle()
    expect((await storedRecord())?.pendingClaims).toHaveLength(2)
    expect(useRunSync().notice.value).toBeNull()
    await resendPending()
    await settle()

    const stored = await storedRecord()
    expect(stored?.pendingClaims).toEqual([])
    expect(stored?.status).toBe("running")
    expect(useRunSync().notice.value).toBe(PARTLY_LOST)
  })

  it("resets the count on any other outcome", async () => {
    install()
    await startLiveRun()
    runApi.claimLoot.mockResolvedValue(refused(500, "INTERNAL"))
    emitLoot([GEAR_0])
    await settle()
    await resendPending()
    await settle()
    runApi.claimLoot.mockResolvedValue(unreachable())
    await resendPending()
    await settle()
    runApi.claimLoot.mockResolvedValue(refused(500, "INTERNAL"))
    await resendPending()
    await settle()

    // Two before and one or two after the network failure: never 3 in a row.
    expect((await storedRecord())?.pendingClaims).toEqual([GEAR_0])
    expect(useRunSync().notice.value).toBeNull()
  })

  it("drops the end report after the third INTERNAL, deletes the record and unblocks new runs", async () => {
    install()
    await startLiveRun()
    runApi.endRun.mockResolvedValue(refused(500, "INTERNAL"))

    emitEnded()
    await vi.advanceTimersByTimeAsync(5_000)
    await settle()

    expect(endCalls()).toHaveLength(3)
    expect(await storedRecord()).toBeNull()
    expect(useRunSync().notice.value).toBe(PARTLY_LOST)
    expect(useRunSync().lastRunResult.value?.phase).toBe("unavailable")
    runApi.startRun.mockResolvedValueOnce(startResponse("run-2"))
    expect((await startRun()).ok).toBe(true)
  })

  it("does not count INTERNAL answers that a network failure interrupted", async () => {
    install()
    await startLiveRun()
    runApi.endRun
      .mockResolvedValueOnce(refused(500, "INTERNAL"))
      .mockResolvedValueOnce(refused(500, "INTERNAL"))
      .mockResolvedValueOnce(unreachable())
      .mockResolvedValue(refused(500, "INTERNAL"))

    emitEnded()
    await vi.advanceTimersByTimeAsync(7_000)
    await settle()

    expect(endCalls().length).toBeGreaterThanOrEqual(4)
    expect((await storedRecord())?.pendingEnd).not.toBeNull()
  })
})

describe("TOKEN_EXPIRED and session codes", () => {
  it("retries a claim answered TOKEN_EXPIRED", async () => {
    install()
    await startLiveRun()
    runApi.claimLoot.mockResolvedValueOnce(refused(401, "TOKEN_EXPIRED"))

    emitLoot([GEAR_0])
    await settle()
    expect((await storedRecord())?.pendingClaims).toEqual([GEAR_0])
    await resendPending()
    await settle()

    expect(runApi.claimLoot).toHaveBeenCalledTimes(2)
    expect((await storedRecord())?.pendingClaims).toEqual([])
  })

  it("retries an end report answered TOKEN_EXPIRED with the same requestId", async () => {
    install()
    await startLiveRun()
    runApi.endRun.mockResolvedValueOnce(refused(401, "TOKEN_EXPIRED"))

    emitEnded()
    await vi.advanceTimersByTimeAsync(2_500)
    await settle()

    expect(endCalls()).toHaveLength(2)
    expect(endCalls()[1].request.requestId).toBe(endCalls()[0].request.requestId)
    expect(await storedRecord()).toBeNull()
  })

  it("stops the end retry loop on a session code and keeps the record for the sign-in flow", async () => {
    install()
    await startLiveRun()
    runApi.endRun.mockResolvedValue(refused(401, "SESSION_INVALID"))

    emitEnded()
    await vi.advanceTimersByTimeAsync(10_000)
    await settle()

    expect(endCalls()).toHaveLength(1)
    const stored = await storedRecord()
    expect(stored?.status).toBe("ending")
    expect(stored?.pendingEnd).not.toBeNull()
  })

  it("sends the kept end report again once the account is signed in", async () => {
    install()
    await startLiveRun()
    runApi.endRun.mockResolvedValueOnce(refused(401, "SESSION_EXPIRED"))
    emitEnded()
    await vi.advanceTimersByTimeAsync(3_000)
    await settle()

    // Signing in clears the state and loads it again; the launch watcher finds the kept record.
    clearState()
    seedPlayerState()
    await settle()

    expect(endCalls()).toHaveLength(2)
    expect(await storedRecord()).toBeNull()
  })
})

describe("late Surrender", () => {
  it("shows the saved notice when a deferred surrender is finally delivered", async () => {
    await saveActiveRunRecord(makeRecord())
    install()
    const resultBefore = useRunSync().lastRunResult.value
    runApi.endRun.mockResolvedValueOnce(unreachable())
    await surrenderRun()
    useRunSync().clearNotice()

    await resendPending()
    await settle()

    expect(await storedRecord()).toBeNull()
    expect(useRunSync().notice.value).toBe(RUN_MESSAGES.resultsSaved)
    expect(useRunSync().lastRunResult.value).toBe(resultBefore)
  })

  it("shows no notice when the surrender is delivered at once", async () => {
    await saveActiveRunRecord(makeRecord())
    install()
    const resultBefore = useRunSync().lastRunResult.value

    expect(await surrenderRun()).toMatchObject({ ok: true, saved: true })

    expect(useRunSync().notice.value).toBeNull()
    expect(useRunSync().lastRunResult.value).toBe(resultBefore)
  })
})

describe("abandonForAccountSwitch details", () => {
  /** Resets the module's in-memory record, so the function under test reads the stored one. */
  beforeEach(async () => {
    install()
    await settle()
    disposeSync?.()
    disposeSync = null
  })

  it("delivers a pending end report once with the old session and does not abandon", async () => {
    await saveActiveRunRecord(
      makeRecord({
        status: "ending",
        pendingEnd: {
          requestId: "end-1",
          outcome: "death",
          stageTimeMs: 240_000,
          bossesKilled: 0,
          killGold: 25,
        },
      })
    )

    await abandonForAccountSwitch()

    expect(endCalls()).toHaveLength(1)
    expect(endCalls()[0].request.requestId).toBe("end-1")
    expect(runApi.abandonRun).not.toHaveBeenCalled()
    expect(await storedRecord()).toBeNull()
  })

  it("abandons the run when the end report could not be delivered", async () => {
    await saveActiveRunRecord(
      makeRecord({
        status: "ending",
        pendingEnd: {
          requestId: "end-1",
          outcome: "death",
          stageTimeMs: 240_000,
          bossesKilled: 0,
          killGold: 25,
        },
      })
    )
    runApi.endRun.mockResolvedValue(unreachable())

    await abandonForAccountSwitch()

    expect(endCalls()).toHaveLength(1)
    expect(runApi.abandonRun).toHaveBeenCalledTimes(1)
    expect(await storedRecord()).toBeNull()
  })

  it("does not apply a late end report answer to the account switched to", async () => {
    await saveActiveRunRecord(
      makeRecord({
        status: "ending",
        pendingEnd: {
          requestId: "end-1",
          outcome: "death",
          stageTimeMs: 240_000,
          bossesKilled: 0,
          killGold: 25,
        },
      })
    )
    const slowEnd = deferred<ReturnType<typeof endResponse>>()
    runApi.endRun.mockReturnValueOnce(slowEnd.promise)

    const switching = abandonForAccountSwitch()
    await settle()
    clearState()
    slowEnd.resolve(endResponse())
    await switching
    await settle()

    expect(useGameState().isReady.value).toBe(false)
    expect(useGameState().state.gold).toBe(0)
    expect(useRunSync().notice.value).toBeNull()
    expect(runApi.abandonRun).not.toHaveBeenCalled()
    expect(await storedRecord()).toBeNull()
  })

  it("does not merge a late claim answer into the account switched to", async () => {
    await saveActiveRunRecord(makeRecord({ pendingClaims: [GEAR_0] }))
    const slowClaim = deferred<ReturnType<typeof claimResponse>>()
    runApi.claimLoot.mockReturnValueOnce(slowClaim.promise)

    const switching = abandonForAccountSwitch()
    await settle()
    clearState()
    slowClaim.resolve(claimResponse({ items: [makeItem("granted")], gold: 40, diamonds: 3 }))
    await switching
    await settle()

    expect(useGameState().state.gold).toBe(0)
    expect(useGameState().state.diamonds).toBe(0)
    expect(useGameState().state.inventory).toEqual([])
  })

  it("shows no notice for a late end report refusal after the account switch", async () => {
    await saveActiveRunRecord(
      makeRecord({
        status: "ending",
        pendingEnd: {
          requestId: "end-1",
          outcome: "death",
          stageTimeMs: 240_000,
          bossesKilled: 0,
          killGold: 25,
        },
      })
    )
    const slowEnd = deferred<ReturnType<typeof refused>>()
    runApi.endRun.mockReturnValueOnce(slowEnd.promise)

    const switching = abandonForAccountSwitch()
    await settle()
    clearState()
    slowEnd.resolve(refused(409, "RUN_NOT_ACTIVE"))
    await switching
    await settle()

    expect(useRunSync().notice.value).toBeNull()
    expect(await storedRecord()).toBeNull()
  })

  it("shows no notice for a late third INTERNAL on a claim after the account switch", async () => {
    install()
    await startLiveRun()
    runApi.claimLoot.mockResolvedValue(refused(500, "INTERNAL"))
    emitLoot([GEAR_0])
    await settle()
    await resendPending()
    await settle()
    const slowClaim = deferred<ReturnType<typeof refused>>()
    runApi.claimLoot.mockReturnValueOnce(slowClaim.promise)
    await resendPending()
    await settle()

    clearState()
    slowClaim.resolve(refused(500, "INTERNAL"))
    await settle()

    expect(useRunSync().notice.value).toBeNull()
  })

  it("sends no further claims when a claim succeeds late after the account switch", async () => {
    install()
    await startLiveRun()
    const answers: Array<ReturnType<typeof deferred<ReturnType<typeof claimResponse>>>> = []
    runApi.claimLoot.mockImplementation(() => {
      const answer = deferred<ReturnType<typeof claimResponse>>()
      answers.push(answer)
      return answer.promise
    })
    // One more claim than may be in flight: the last one waits for a free slot.
    const claims: RunClaim[] = Array.from({ length: 7 }, (_, index) => ({
      kind: "gear",
      index,
      stageTimeMs: 60_000,
    }))
    emitLoot(claims)
    await settle()
    expect(claimCalls()).toHaveLength(6)

    clearState()
    answers[0].resolve(claimResponse())
    await settle()

    expect(claimCalls()).toHaveLength(6)
  })

  it("waits for an end report already on its way and abandons without another attempt when it fails", async () => {
    install()
    await startLiveRun()
    const slowEnd = deferred<ReturnType<typeof endResponse> | ReturnType<typeof unreachable>>()
    runApi.endRun.mockReturnValueOnce(slowEnd.promise)
    emitEnded()
    await settle()

    const switching = abandonForAccountSwitch()
    await settle()
    slowEnd.resolve(unreachable())
    await switching
    await settle()

    expect(endCalls()).toHaveLength(1)
    expect(runApi.abandonRun).toHaveBeenCalledTimes(1)
    expect(await storedRecord()).toBeNull()
  })

  it("leaves a newer run's record alone when it finishes late", async () => {
    install()
    await startLiveRun()
    const slowAbandon = deferred<ApiResult<{ state: ReturnType<typeof buildPlayerStateDto> }>>()
    runApi.abandonRun.mockReturnValueOnce(slowAbandon.promise)

    const switching = abandonForAccountSwitch()
    await settle()
    runApi.startRun.mockResolvedValueOnce(startResponse("run-2"))
    expect((await startRun()).ok).toBe(true)
    slowAbandon.resolve(ok({ state: buildPlayerStateDto() }))
    await switching
    await settle()

    expect((await storedRecord())?.runId).toBe("run-2")
  })
})

// ─── T041: connection loss during a run (Story 3, research R9) ───────────────

const PING_MS = 15_000

const healthCalls = () =>
  clientApi.apiRequest.mock.calls.filter(([method, path]) => method === "GET" && path === "/health")

describe("ping", () => {
  it("pings the run every 15 seconds while it is running", async () => {
    install()
    await startLiveRun()
    runApi.pingRun.mockResolvedValue(ok(undefined))

    await vi.advanceTimersByTimeAsync(PING_MS - 1)
    expect(runApi.pingRun).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(1)
    expect(runApi.pingRun).toHaveBeenCalledTimes(1)
    expect(runApi.pingRun).toHaveBeenCalledWith(RUN_ID)

    await vi.advanceTimersByTimeAsync(PING_MS)
    expect(runApi.pingRun).toHaveBeenCalledTimes(2)
  })

  it("does not ping while the player has paused, and goes on when they resume", async () => {
    install()
    await startLiveRun()
    runApi.pingRun.mockResolvedValue(ok(undefined))

    phaserBridge.emit("run:paused", {})
    await vi.advanceTimersByTimeAsync(PING_MS * 2)
    expect(runApi.pingRun).not.toHaveBeenCalled()

    phaserBridge.emit("run:resumed", {})
    await vi.advanceTimersByTimeAsync(PING_MS)
    expect(runApi.pingRun).toHaveBeenCalledTimes(1)
  })

  it("does not ping when no run is going, and stops after the run ended", async () => {
    install()
    runApi.pingRun.mockResolvedValue(ok(undefined))
    await vi.advanceTimersByTimeAsync(PING_MS * 2)
    expect(runApi.pingRun).not.toHaveBeenCalled()

    await startLiveRun()
    emitEnded()
    await settle()
    await vi.advanceTimersByTimeAsync(PING_MS * 2)

    expect(runApi.pingRun).not.toHaveBeenCalled()
  })

  it("stops pinging when the sync is disposed", async () => {
    install()
    await startLiveRun()
    runApi.pingRun.mockResolvedValue(ok(undefined))
    disposeSync?.()
    disposeSync = null

    await vi.advanceTimersByTimeAsync(PING_MS * 2)

    expect(runApi.pingRun).not.toHaveBeenCalled()
  })

  it("a ping answered RUN_NOT_ACTIVE tears the run down as ended on another device", async () => {
    install()
    await startLiveRun()
    const returned = spyOnBridge("cmd:return-to-lobby")
    const goldBefore = useGameState().state.gold
    runApi.pingRun.mockResolvedValue(refused(409, "RUN_NOT_ACTIVE"))

    await vi.advanceTimersByTimeAsync(PING_MS)
    await settle()

    expect(returned).toHaveBeenCalledTimes(1)
    expect(useRunSync().notice.value).toBe(RUN_MESSAGES.endedElsewhere)
    expect(await storedRecord()).toBeNull()
    expect(useGameState().state.gold).toBe(goldBefore)
    expect(endCalls()).toHaveLength(0)
  })

  it("a ping answered RUN_OTHER_DEVICE tears the run down the same way", async () => {
    install()
    await startLiveRun()
    const returned = spyOnBridge("cmd:return-to-lobby")
    runApi.pingRun.mockResolvedValue(refused(409, "RUN_OTHER_DEVICE"))

    await vi.advanceTimersByTimeAsync(PING_MS)
    await settle()

    expect(returned).toHaveBeenCalledTimes(1)
    expect(useRunSync().notice.value).toBe(RUN_MESSAGES.endedElsewhere)
    expect(await storedRecord()).toBeNull()
  })

  it("an INTERNAL or rate-limited ping is not a lost connection", async () => {
    install()
    await startLiveRun()
    const lost = spyOnBridge("cmd:connection-lost")
    runApi.pingRun.mockResolvedValue(refused(500, "INTERNAL"))

    await vi.advanceTimersByTimeAsync(PING_MS)
    await settle()

    expect(lost).not.toHaveBeenCalled()
  })

  it("a ping that answers after an account switch does not touch the new account", async () => {
    install()
    await startLiveRun()
    const answer = deferred<ApiResult<void>>()
    runApi.pingRun.mockReturnValueOnce(answer.promise)
    const lost = spyOnBridge("cmd:connection-lost")
    const returned = spyOnBridge("cmd:return-to-lobby")

    await vi.advanceTimersByTimeAsync(PING_MS)
    clearState()
    answer.resolve(unreachable() as ApiResult<void>)
    await settle()

    expect(lost).not.toHaveBeenCalled()
    expect(returned).not.toHaveBeenCalled()
    expect(useRunSync().notice.value).toBeNull()
  })
})

describe("connection lost during a run", () => {
  it("a failed ping emits cmd:connection-lost within 1 second", async () => {
    install()
    await startLiveRun()
    const lost = spyOnBridge("cmd:connection-lost")
    runApi.pingRun.mockResolvedValue(unreachable())

    await vi.advanceTimersByTimeAsync(PING_MS)
    await vi.advanceTimersByTimeAsync(1_000)

    expect(lost).toHaveBeenCalledTimes(1)
    expect(useRunSession().connectionLost.value).toBe(true)
  })

  it("a failed claim emits cmd:connection-lost within 1 second", async () => {
    install()
    await startLiveRun()
    const lost = spyOnBridge("cmd:connection-lost")
    runApi.claimLoot.mockResolvedValue(unreachable())

    emitLoot([GEAR_0])
    await vi.advanceTimersByTimeAsync(1_000)

    expect(lost).toHaveBeenCalledTimes(1)
    expect(useRunSession().connectionLost.value).toBe(true)
  })

  it("the connection status leaving online emits cmd:connection-lost within 1 second", async () => {
    install()
    await startLiveRun()
    const lost = spyOnBridge("cmd:connection-lost")

    useConnection().reportResult(unreachable())
    await vi.advanceTimersByTimeAsync(1_000)

    expect(lost).toHaveBeenCalledTimes(1)
  })

  it("emits it once, however many things fail", async () => {
    install()
    await startLiveRun()
    const lost = spyOnBridge("cmd:connection-lost")
    runApi.claimLoot.mockResolvedValue(unreachable())

    emitLoot([GEAR_0])
    await settle()
    emitLoot([GEAR_1])
    await settle()
    useConnection().reportResult(unreachable())
    await settle()

    expect(lost).toHaveBeenCalledTimes(1)
  })

  it("does nothing when no run is going", async () => {
    install()
    const lost = spyOnBridge("cmd:connection-lost")

    useConnection().reportResult(unreachable())
    await vi.advanceTimersByTimeAsync(PING_MS)

    expect(lost).not.toHaveBeenCalled()
    expect(useRunSession().connectionLost.value).toBe(false)
  })

  it("probes GET /health with 2, 4, 8 seconds of backoff, then every 15, and never pings", async () => {
    install()
    await startLiveRun()
    runApi.pingRun.mockResolvedValue(unreachable())
    await vi.advanceTimersByTimeAsync(PING_MS)
    await settle()
    runApi.pingRun.mockClear()
    clientApi.apiRequest.mockResolvedValue(unreachable())
    const lostAt = Date.now()
    const probeTimes: number[] = []
    clientApi.apiRequest.mockImplementation(async (method: string, path: string) => {
      if (method === "GET" && path === "/health") probeTimes.push(Date.now() - lostAt)
      return unreachable()
    })

    await vi.advanceTimersByTimeAsync(2_000 + 4_000 + 8_000 + 15_000 + 15_000)

    expect(probeTimes).toEqual([2_000, 6_000, 14_000, 29_000, 44_000])
    expect(runApi.pingRun).not.toHaveBeenCalled()
  })

  it("when /health answers it sends the pending claims, then emits cmd:connection-restored", async () => {
    install()
    await startLiveRun()
    runApi.claimLoot.mockResolvedValue(unreachable())
    const order: string[] = []
    const lost = spyOnBridge("cmd:connection-lost")
    const restored = spyOnBridge("cmd:connection-restored")
    emitLoot([GEAR_0])
    await vi.advanceTimersByTimeAsync(1_000)
    expect(lost).toHaveBeenCalledTimes(1)
    expect(restored).not.toHaveBeenCalled()
    expect((await storedRecord())?.pendingClaims).toHaveLength(1)

    runApi.claimLoot.mockImplementation(async () => {
      order.push("claim")
      expect(restored).not.toHaveBeenCalled()
      return claimResponse({ items: [makeItem("granted")] })
    })
    restored.mockImplementation(() => order.push("restored"))
    await vi.advanceTimersByTimeAsync(2_000)
    await settle()

    expect(healthCalls()).toHaveLength(1)
    expect(order).toEqual(["claim", "restored"])
    expect(restored).toHaveBeenCalledTimes(1)
    expect(useRunSession().connectionLost.value).toBe(false)
    expect((await storedRecord())?.pendingClaims).toHaveLength(0)
  })

  it("stays lost while the pending claims still fail, and keeps probing", async () => {
    install()
    await startLiveRun()
    runApi.claimLoot.mockResolvedValue(unreachable())
    const restored = spyOnBridge("cmd:connection-restored")
    emitLoot([GEAR_0])
    await vi.advanceTimersByTimeAsync(1_000)

    // /health answers, but the claim still cannot be delivered
    await vi.advanceTimersByTimeAsync(2_000)
    await settle()
    expect(restored).not.toHaveBeenCalled()
    expect(useRunSession().connectionLost.value).toBe(true)

    runApi.claimLoot.mockResolvedValue(claimResponse())
    await vi.advanceTimersByTimeAsync(4_000)
    await settle()

    expect(restored).toHaveBeenCalledTimes(1)
  })

  it("does not restore while /health keeps failing", async () => {
    install()
    await startLiveRun()
    clientApi.apiRequest.mockResolvedValue(unreachable())
    const restored = spyOnBridge("cmd:connection-restored")
    useConnection().reportResult(unreachable())
    await vi.advanceTimersByTimeAsync(1_000)

    await vi.advanceTimersByTimeAsync(30_000)

    expect(restored).not.toHaveBeenCalled()
    expect(useRunSession().connectionLost.value).toBe(true)
  })

  it("stops probing and pinging when the run ends while the connection is lost", async () => {
    install()
    await startLiveRun()
    clientApi.apiRequest.mockResolvedValue(unreachable())
    useConnection().reportResult(unreachable())
    await vi.advanceTimersByTimeAsync(1_000)

    emitEnded()
    await settle()
    clientApi.apiRequest.mockClear()
    await vi.advanceTimersByTimeAsync(60_000)

    expect(healthCalls()).toHaveLength(0)
    expect(runApi.pingRun).not.toHaveBeenCalled()
    expect(useRunSession().connectionLost.value).toBe(false)
  })

  it("an account switch clears the connection-lost flag at once", async () => {
    install()
    await startLiveRun()
    useConnection().reportResult(unreachable())
    await vi.advanceTimersByTimeAsync(1_000)
    expect(useRunSession().connectionLost.value).toBe(true)

    await abandonForAccountSwitch()

    expect(useRunSession().connectionLost.value).toBe(false)
  })

  it("an account switch while lost ends the probing and sends nothing for the new account", async () => {
    install()
    await startLiveRun()
    runApi.claimLoot.mockResolvedValue(unreachable())
    emitLoot([GEAR_0])
    await vi.advanceTimersByTimeAsync(1_000)
    runApi.claimLoot.mockClear()

    clearState()
    await vi.advanceTimersByTimeAsync(60_000)

    expect(claimCalls()).toHaveLength(0)
    expect(runApi.pingRun).not.toHaveBeenCalled()
    expect(useRunSession().connectionLost.value).toBe(false)
  })
})

// ─── Session ended during a run (T045, Story 4, contracts/client-state.md) ───

describe("session ended during a run", () => {
  it("does nothing when no run is going", async () => {
    install()
    const lost = spyOnBridge("cmd:connection-lost")

    expect(pauseRunForEndedSession()).toBe(false)

    expect(lost).not.toHaveBeenCalled()
    expect(useRunSession().sessionEnded.value).toBe(false)
    expect(endedSessionRunAccountId()).toBeNull()
  })

  it("does nothing for a run that is over and only reporting its end", async () => {
    await saveActiveRunRecord(
      makeRecord({
        status: "ending",
        pendingEnd: {
          requestId: "r",
          outcome: "death",
          stageTimeMs: 180_000,
          bossesKilled: 0,
          killGold: 9,
        },
      })
    )
    install()
    await settle()

    expect(pauseRunForEndedSession()).toBe(false)
  })

  it("pauses the run like a lost connection (cmd:connection-lost) and remembers whose run it is", async () => {
    install()
    await startLiveRun()
    const lost = spyOnBridge("cmd:connection-lost")

    expect(pauseRunForEndedSession()).toBe(true)

    expect(lost).toHaveBeenCalledTimes(1)
    expect(useRunSession().connectionLost.value).toBe(true)
    expect(useRunSession().sessionEnded.value).toBe(true)
    expect(endedSessionRunAccountId()).toBe(ACCOUNT_ID)
  })

  it("pausing twice emits once", async () => {
    install()
    await startLiveRun()
    const lost = spyOnBridge("cmd:connection-lost")

    expect(pauseRunForEndedSession()).toBe(true)
    expect(pauseRunForEndedSession()).toBe(true)

    expect(lost).toHaveBeenCalledTimes(1)
  })

  it("emits no second pause when the connection was already lost", async () => {
    install()
    await startLiveRun()
    const lost = spyOnBridge("cmd:connection-lost")
    useConnection().reportResult(unreachable())
    await settle()
    expect(lost).toHaveBeenCalledTimes(1)

    expect(pauseRunForEndedSession()).toBe(true)

    expect(lost).toHaveBeenCalledTimes(1)
    expect(useRunSession().sessionEnded.value).toBe(true)
  })

  it("does not lift the pause when the server answers again: only a sign-in does", async () => {
    install()
    await startLiveRun()
    pauseRunForEndedSession()
    const restored = spyOnBridge("cmd:connection-restored")
    clientApi.apiRequest.mockClear()

    await vi.advanceTimersByTimeAsync(60_000)
    useConnection().reportResult(unreachable())
    useConnection().reportResult({ ok: true, data: {} })
    await settle()

    expect(restored).not.toHaveBeenCalled()
    expect(useRunSession().connectionLost.value).toBe(true)
    expect(useRunSession().sessionEnded.value).toBe(true)
  })

  it("a recovery already probing for the lost connection does not lift it either", async () => {
    install()
    await startLiveRun()
    useConnection().reportResult(unreachable())
    await settle()
    const restored = spyOnBridge("cmd:connection-restored")
    pauseRunForEndedSession()
    useConnection().reportResult({ ok: true, data: {} })

    await vi.advanceTimersByTimeAsync(60_000)

    expect(restored).not.toHaveBeenCalled()
    expect(useRunSession().connectionLost.value).toBe(true)
  })

  it("sends no pings while paused", async () => {
    install()
    await startLiveRun()
    pauseRunForEndedSession()
    runApi.pingRun.mockClear()

    await vi.advanceTimersByTimeAsync(PING_MS * 3)

    expect(runApi.pingRun).not.toHaveBeenCalled()
  })

  it("keeps the record, with what is still pending, while paused", async () => {
    install()
    await startLiveRun()
    runApi.claimLoot.mockResolvedValue(refused(401, "SESSION_INVALID"))
    emitLoot([GEAR_0])
    await settle()

    pauseRunForEndedSession()
    await settle()

    expect((await storedRecord())?.pendingClaims).toEqual([GEAR_0])
  })

  describe("signing back in to the same account", () => {
    it("emits cmd:connection-restored and clears both flags", async () => {
      install()
      await startLiveRun()
      pauseRunForEndedSession()
      const restored = spyOnBridge("cmd:connection-restored")

      resumeRunAfterSignIn()

      expect(restored).toHaveBeenCalledTimes(1)
      expect(useRunSession().connectionLost.value).toBe(false)
      expect(useRunSession().sessionEnded.value).toBe(false)
      expect(endedSessionRunAccountId()).toBeNull()
    })

    it("does nothing when the run was not paused for an ended session", async () => {
      install()
      await startLiveRun()
      const restored = spyOnBridge("cmd:connection-restored")

      resumeRunAfterSignIn()

      expect(restored).not.toHaveBeenCalled()
    })

    it("pings again, although the sign-in cleared the game state (a new state epoch)", async () => {
      install()
      await startLiveRun()
      pauseRunForEndedSession()
      clearState()
      resumeRunAfterSignIn()
      runApi.pingRun.mockClear()

      await vi.advanceTimersByTimeAsync(PING_MS)

      expect(runApi.pingRun).toHaveBeenCalledTimes(1)
      expect(runApi.pingRun.mock.calls[0][0]).toBe(RUN_ID)
    })

    it("sends the claims that waited for the session", async () => {
      install()
      await startLiveRun()
      runApi.claimLoot.mockResolvedValue(refused(401, "SESSION_INVALID"))
      emitLoot([GEAR_0])
      await settle()
      pauseRunForEndedSession()
      runApi.claimLoot.mockReset()
      runApi.claimLoot.mockResolvedValue(claimResponse())

      resumeRunAfterSignIn()
      await settle()

      expect(claimCalls()).toEqual([{ runId: RUN_ID, claim: GEAR_0 }])
    })

    it("lets the run end normally afterwards", async () => {
      install()
      await startLiveRun()
      pauseRunForEndedSession()
      resumeRunAfterSignIn()

      emitEnded()
      await settle()

      expect(endCalls()).toHaveLength(1)
    })
  })

  describe("choosing another account or a new guest (the T039 account-switch path)", () => {
    it("sends nothing (no old session), deletes the record and returns to the lobby", async () => {
      install()
      await startLiveRun()
      pauseRunForEndedSession()
      const returned = spyOnBridge("cmd:return-to-lobby")

      await abandonForAccountSwitch()

      expect(runApi.abandonRun).not.toHaveBeenCalled()
      expect(runApi.claimLoot).not.toHaveBeenCalled()
      expect(runApi.endRun).not.toHaveBeenCalled()
      expect(await storedRecord()).toBeNull()
      expect(returned).toHaveBeenCalledTimes(1)
      expect(useRunSession().inRun.value).toBe(false)
      expect(useRunSession().connectionLost.value).toBe(false)
      expect(useRunSession().sessionEnded.value).toBe(false)
      expect(endedSessionRunAccountId()).toBeNull()
    })

    it("makes no /runs request at all, so no second session-ended report happens mid-switch", async () => {
      install()
      await startLiveRun()
      pauseRunForEndedSession()
      const allRunRequests = [
        runApi.startRun,
        runApi.claimLoot,
        runApi.pingRun,
        runApi.resumeRun,
        runApi.endRun,
        runApi.abandonRun,
      ]
      allRunRequests.forEach((request) => request.mockClear())

      await abandonForAccountSwitch()

      const calls = allRunRequests.flatMap((request) => request.mock.calls)
      expect(calls).toHaveLength(0)
    })

    // Feature 033 (research R5): an account switch ends a live run in every path. This replaces the
    // old lock test, which expected a live run to be left playing without a lobby return.
    it("a switch with a live run that is not paused for an ended session returns to the lobby", async () => {
      install()
      await startLiveRun()
      expect(useRunSession().inRun.value).toBe(true)
      const returned = spyOnBridge("cmd:return-to-lobby")

      await abandonForAccountSwitch()

      expect(returned).toHaveBeenCalledTimes(1)
      expect(useRunSession().inRun.value).toBe(false)
      expect(await storedRecord()).toBeNull()
    })

    it("a switch without a live run (a record left by an earlier launch) does not return to the lobby", async () => {
      install()
      await settle()
      disposeSync?.()
      disposeSync = null
      await saveActiveRunRecord(makeRecord())
      const returned = spyOnBridge("cmd:return-to-lobby")

      await abandonForAccountSwitch()

      expect(returned).not.toHaveBeenCalled()
      expect(await storedRecord()).toBeNull()
    })

    it("a switch whose abandon fails still returns a live run to the lobby, once", async () => {
      install()
      await startLiveRun()
      runApi.abandonRun.mockResolvedValue(unreachable())
      const returned = spyOnBridge("cmd:return-to-lobby")

      await abandonForAccountSwitch()

      expect(returned).toHaveBeenCalledTimes(1)
      expect(useRunSession().inRun.value).toBe(false)
    })

    it("a switch does not send a run that started meanwhile to the lobby", async () => {
      install()
      await startLiveRun()
      // The abandon is slow; a new run starts on the (new) account while it is on its way.
      let finishAbandon: () => void = () => undefined
      runApi.abandonRun.mockImplementation(
        () =>
          new Promise((resolve) => {
            finishAbandon = () => resolve(ok({ state: buildPlayerStateDto() }))
          })
      )
      const returned = spyOnBridge("cmd:return-to-lobby")

      const switching = abandonForAccountSwitch()
      await settle()
      runApi.startRun.mockResolvedValueOnce(startResponse("run-new"))
      await startRun()
      finishAbandon()
      await switching
      await settle()

      expect(returned).not.toHaveBeenCalled()
      expect(useRunSession().inRun.value).toBe(true)
    })
  })
})
