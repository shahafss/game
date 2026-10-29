import { randomUUID } from "node:crypto"
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql"
import { eq } from "drizzle-orm"
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest"
import { items, ledgerEntries, playerStates, runClaims, runs } from "../src/db/schema"
import { assertLedgerBalanced } from "../test/helpers/ledger"
import { createPgApp, startPostgres } from "./helpers/pgApp"
import type { PgApp, PgSession } from "./helpers/pgApp"
import type { EndRunResponse, PlayerStateDto, RunClaimResponse, StartRunResponse } from "@/types/api"
import { toStageId } from "@/types/ids"

// Feature 007 T032 (research R4, R6): run requests lock the account's player_states row, so a claim
// and an end report for one run, or two starts, run one at a time. Only a real Postgres has the
// parallel connections to show it (PGlite has a single one).

const DEVICE_KEY = "2b0f3c2e-8f4a-4b6e-9d1a-5c7e2f3a4b5c"
const STAGE_1 = toStageId("stage_1")
// Long enough for 10 kill gold on stage 1 (the PGlite runEnd spec grants 100 at this time).
const STAGE_TIME_MS = 300_000

describe("run requests on a real Postgres", () => {
  let container: StartedPostgreSqlContainer
  let pgApp: PgApp
  const usedAccounts: string[] = []

  beforeAll(async () => {
    container = await startPostgres()
    pgApp = await createPgApp(container)
  })

  afterEach(async () => {
    for (const accountId of usedAccounts) await assertLedgerBalanced(pgApp.db, accountId)
    usedAccounts.length = 0
  })

  afterAll(async () => {
    await pgApp?.close()
    await container?.stop()
  })

  const newSession = async (): Promise<PgSession> => {
    const session = await pgApp.createSession("guest")
    usedAccounts.push(session.accountId)
    return session
  }

  const post = (session: PgSession, path: string, body?: object) => {
    const request = pgApp.http
      .post(path)
      .set("Authorization", `Bearer ${session.accessToken}`)
      .set("X-Device-Key", DEVICE_KEY)
    return body ? request.send(body) : request
  }

  const startBody = (requestId: string = randomUUID()) => ({
    requestId,
    stageId: STAGE_1,
    difficulty: "normal",
  })

  const readState = async (session: PgSession): Promise<PlayerStateDto> => {
    const response = await pgApp.http
      .get("/player/state")
      .set("Authorization", `Bearer ${session.accessToken}`)
      .set("X-Device-Key", DEVICE_KEY)
    expect(response.status).toBe(200)
    return response.body as PlayerStateDto
  }

  it("lets exactly one of two parallel starts win and refuses the other with RUN_ACTIVE", async () => {
    const session = await newSession()

    const responses = await Promise.all([
      post(session, "/runs", startBody()),
      post(session, "/runs", startBody()),
    ])

    expect(responses.map((response) => response.status).sort()).toEqual([201, 409])
    const refused = responses.find((response) => response.status === 409)
    const won = responses.find((response) => response.status === 201)
    expect(refused?.body).toMatchObject({
      code: "RUN_ACTIVE",
      details: { runId: (won?.body as StartRunResponse).runId, sameDevice: true },
    })
    const active = await pgApp.db.select().from(runs).where(eq(runs.accountId, session.accountId))
    expect(active.filter((run) => run.status === "active")).toHaveLength(1)
    expect(active).toHaveLength(1)
    expect((await readState(session)).version).toBe(1)
  })

  it("answers two parallel copies of one start with the same run", async () => {
    const session = await newSession()
    const body = startBody()

    const responses = await Promise.all([
      post(session, "/runs", body),
      post(session, "/runs", body),
      post(session, "/runs", body),
    ])

    for (const response of responses) expect(response.status).toBe(201)
    const runIds = new Set(responses.map((response) => (response.body as StartRunResponse).runId))
    expect(runIds.size).toBe(1)
    expect(await pgApp.db.select().from(runs).where(eq(runs.accountId, session.accountId)))
      .toHaveLength(1)
    expect((await readState(session)).version).toBe(1)
  })

  it("counts a claim racing the end report of the same run exactly once, whichever goes first", async () => {
    for (let round = 0; round < 5; round++) {
      const session = await newSession()
      const start = await post(session, "/runs", startBody())
      expect(start.status).toBe(201)
      const { runId } = start.body as StartRunResponse

      const [claimResponse, endResponse] = await Promise.all([
        post(session, `/runs/${runId}/claims`, { kind: "gear", index: 0, stageTimeMs: 0 }),
        post(session, `/runs/${runId}/end`, {
          requestId: randomUUID(),
          outcome: "death",
          stageTimeMs: 0,
          bossesKilled: 0,
          killGold: 0,
        }),
      ])

      // A run that ended a moment ago still takes its loot (FR-015a), so both succeed.
      expect(claimResponse.status, JSON.stringify(claimResponse.body)).toBe(200)
      expect(endResponse.status, JSON.stringify(endResponse.body)).toBe(200)
      const claimed = claimResponse.body as RunClaimResponse
      const ended = endResponse.body as EndRunResponse
      expect(claimed.repeat).toBe(false)
      expect(claimed.items).toHaveLength(1)

      expect(
        await pgApp.db.select().from(items).where(eq(items.accountId, session.accountId))
      ).toHaveLength(1)
      expect(await pgApp.db.select().from(runClaims).where(eq(runClaims.runId, runId))).toHaveLength(1)
      const created = (
        await pgApp.db
          .select()
          .from(ledgerEntries)
          .where(eq(ledgerEntries.accountId, session.accountId))
      ).filter((entry) => entry.itemChange === "created" && entry.runId === runId)
      expect(created).toHaveLength(1)
      const [run] = await pgApp.db.select().from(runs).where(eq(runs.id, runId))
      expect(run.status).toBe("ended")
      // The end totals the claims it saw: the item is in the result only if the claim went first.
      expect([0, 1]).toContain(ended.result.loot.items.length)
      // start + claim + end: three changes, three versions, whatever the order.
      const [row] = await pgApp.db
        .select()
        .from(playerStates)
        .where(eq(playerStates.accountId, session.accountId))
      expect(Number(row.version)).toBe(3)
    }
  })

  it("lets two parallel end reports end the run once", async () => {
    const session = await newSession()
    const start = await post(session, "/runs", startBody())
    const { runId } = start.body as StartRunResponse
    // Kill gold is capped by the stage time, and the stage time by the wall time since the start
    // (feature 015). This app runs on the real clock, so the run is moved five minutes back.
    await pgApp.db
      .update(runs)
      .set({ startedAt: new Date(Date.now() - STAGE_TIME_MS) })
      .where(eq(runs.id, runId))
    const endBody = () => ({
      requestId: randomUUID(),
      outcome: "death",
      stageTimeMs: STAGE_TIME_MS,
      bossesKilled: 0,
      killGold: 10,
    })

    const responses = await Promise.all([
      post(session, `/runs/${runId}/end`, endBody()),
      post(session, `/runs/${runId}/end`, endBody()),
    ])

    expect(responses.map((response) => response.status).sort()).toEqual([200, 409])
    expect(responses.find((response) => response.status === 409)?.body).toMatchObject({
      code: "RUN_NOT_ACTIVE",
    })
    expect((await readState(session)).gold).toBe(10)
  })

  // T073 (FR-010a): a claim and a dismantle of a claimed item race on one account. The claim grants
  // a new item; the dismantle targets an item an earlier claim granted. Under the row lock the
  // dismantle is always refused while the run is active, and every state read in between lists only
  // items that exist.
  it("never dismantles a granted item while the run is active, and never lists a missing one", async () => {
    for (let round = 0; round < 5; round++) {
      const session = await newSession()
      const start = await post(session, "/runs", startBody())
      const { runId } = start.body as StartRunResponse
      const first = await post(session, `/runs/${runId}/claims`, { kind: "gear", index: 0, stageTimeMs: 0 })
      expect(first.status, JSON.stringify(first.body)).toBe(200)
      const lockedItemId = (first.body as RunClaimResponse).items[0].id

      const [claimResponse, dismantleResponse, ...reads] = await Promise.all([
        post(session, `/runs/${runId}/claims`, { kind: "gear", index: 1, stageTimeMs: 0 }),
        post(session, "/player/actions", {
          requestId: randomUUID(),
          action: { type: "dismantleItem", itemId: lockedItemId },
        }),
        ...Array.from({ length: 3 }, () =>
          pgApp.http
            .get("/player/state")
            .set("Authorization", `Bearer ${session.accessToken}`)
            .set("X-Device-Key", DEVICE_KEY)
        ),
      ])

      expect(claimResponse.status, JSON.stringify(claimResponse.body)).toBe(200)
      expect(dismantleResponse.status).toBe(409)
      expect(dismantleResponse.body).toMatchObject({ code: "ITEM_IN_RUN" })
      for (const read of reads) {
        const state = read.body as PlayerStateDto
        const owned = new Set(state.inventory.map((item) => item.id))
        for (const lockedId of state.activeRunRef?.lockedItemIds ?? []) {
          expect(owned.has(lockedId)).toBe(true)
        }
      }
      const finalState = await readState(session)
      expect(finalState.activeRunRef?.lockedItemIds).toHaveLength(2)
      expect(finalState.inventory.map((item) => item.id)).toContain(lockedItemId)
    }
  })

  it("lets a dismantle through only after the run ended, whichever of the two went first", async () => {
    for (let round = 0; round < 5; round++) {
      const session = await newSession()
      const start = await post(session, "/runs", startBody())
      const { runId } = start.body as StartRunResponse
      const claimed = await post(session, `/runs/${runId}/claims`, { kind: "gear", index: 0, stageTimeMs: 0 })
      const itemId = (claimed.body as RunClaimResponse).items[0].id

      const [endResponse, dismantleResponse] = await Promise.all([
        post(session, `/runs/${runId}/end`, {
          requestId: randomUUID(),
          outcome: "death",
          stageTimeMs: 0,
          bossesKilled: 0,
          killGold: 0,
        }),
        post(session, "/player/actions", {
          requestId: randomUUID(),
          action: { type: "dismantleItem", itemId },
        }),
      ])

      expect(endResponse.status).toBe(200)
      const state = await readState(session)
      const stillOwned = state.inventory.some((item) => item.id === itemId)
      if (dismantleResponse.status === 200) {
        // The end went first: the item was free.
        expect(stillOwned).toBe(false)
      } else {
        expect(dismantleResponse.status).toBe(409)
        expect(dismantleResponse.body).toMatchObject({ code: "ITEM_IN_RUN" })
        expect(stillOwned).toBe(true)
      }
      expect(state.activeRunRef).toBeNull()
    }
  })
})
