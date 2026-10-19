import { randomUUID } from "node:crypto"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { eq } from "drizzle-orm"
import type { Test } from "supertest"
import { PASSWORD_HASHER } from "../src/auth/password"
import type { PasswordHasher } from "../src/auth/password"
import { items, playerStates } from "../src/db/schema"
import { fakeHasher } from "./helpers/fakeHasher"
import { createMovableClock } from "./helpers/fixtures"
import { grantForTest } from "./helpers/ledger"
import { createTestApp } from "./helpers/testApp"
import type { TestApp, TestSession } from "./helpers/testApp"
import { minMsToReachWave } from "@/data/runLimits"
import type {
  AccountResponse,
  PlayerStateDto,
  StartRunResponse,
  TokenPairResponse,
  UpgradeResponse,
} from "@/types/api"
import { toItemId, toStageId } from "@/types/ids"

// Feature 007 T043 (US4, FR-019a): the account mapping of the 006 auth routes carries
// `hasProgress`, read from `player_states.progressed_at`, with the same value as
// `PlayerStateDto.hasProgress`.

const START = new Date("2026-10-15T10:00:00.000Z")
const DEVICE_KEY = "2b0f3c2e-8f4a-4b6e-9d1a-5c7e2f3a4b5c"
const STAGE_1 = toStageId("stage_1")

describe("hasProgress on the account", () => {
  let testApp: TestApp
  let time: ReturnType<typeof createMovableClock>

  beforeEach(async () => {
    time = createMovableClock(START)
    testApp = await createTestApp({ clock: time.clock })
    const hasher = testApp.app.get<PasswordHasher>(PASSWORD_HASHER)
    hasher.hash = fakeHasher.hash
    hasher.verify = fakeHasher.verify
  })

  afterEach(async () => {
    await testApp.close()
  })

  const authorized = (request: Test, who: TestSession): Test =>
    request.set("Authorization", `Bearer ${who.accessToken}`).set("X-Device-Key", DEVICE_KEY)

  const stateOf = async (who: TestSession): Promise<PlayerStateDto> => {
    const response = await authorized(testApp.http.get("/player/state"), who)
    expect(response.status).toBe(200)
    return response.body as PlayerStateDto
  }

  const meOf = async (who: TestSession): Promise<boolean> => {
    const response = await authorized(testApp.http.get("/auth/me"), who)
    expect(response.status).toBe(200)
    return (response.body as AccountResponse).account.hasProgress
  }

  // Both views must agree; returns the shared value.
  const hasProgressOf = async (who: TestSession): Promise<boolean> => {
    const fromAccount = await meOf(who)
    const fromState = (await stateOf(who)).hasProgress
    expect(fromAccount).toBe(fromState)
    return fromAccount
  }

  const startRun = async (who: TestSession): Promise<StartRunResponse> => {
    const response = await authorized(
      testApp.http.post("/runs").send({
        requestId: randomUUID(),
        stageId: STAGE_1,
        difficulty: "normal",
      }),
      who
    )
    expect(response.status, JSON.stringify(response.body)).toBe(201)
    return response.body as StartRunResponse
  }

  const refresh = async (who: TestSession): Promise<TokenPairResponse> => {
    const response = await testApp.http
      .post("/auth/refresh")
      .send({ refreshToken: who.refreshToken })
      .expect(200)
    return response.body as TokenPairResponse
  }

  it("is false for a new guest, in the token pair and in /auth/me", async () => {
    const pair = (await testApp.http.post("/auth/guest").expect(201)).body as TokenPairResponse

    expect(pair.account.hasProgress).toBe(false)
    expect(
      await hasProgressOf({
        accountId: pair.account.id,
        sessionId: "",
        accessToken: pair.accessToken,
        refreshToken: pair.refreshToken,
      })
    ).toBe(false)
  })

  it("is false for a newly registered account", async () => {
    const response = await testApp.http
      .post("/auth/register")
      .set("X-Forwarded-For", "10.9.0.1")
      .send({ email: "fresh@mail.com", password: "password1" })
      .expect(201)

    expect((response.body as TokenPairResponse).account.hasProgress).toBe(false)
  })

  it("is still false after only starting a run", async () => {
    const session = await testApp.createSession("guest")

    await startRun(session)

    expect(await hasProgressOf(session)).toBe(false)
  })

  it("becomes true after a run claim", async () => {
    const session = await testApp.createSession("guest")
    const run = await startRun(session)
    time.set(new Date(START.getTime() + minMsToReachWave(STAGE_1, "normal", 10)))

    const claim = await authorized(
      testApp.http.post(`/runs/${run.runId}/claims`).send({ kind: "gear", index: 0, wave: 3 }),
      session
    )
    expect(claim.status, JSON.stringify(claim.body)).toBe(200)

    expect(await hasProgressOf(session)).toBe(true)
  })

  it("becomes true after a run ends", async () => {
    const session = await testApp.createSession("guest")
    const run = await startRun(session)
    time.set(new Date(START.getTime() + minMsToReachWave(STAGE_1, "normal", 6)))

    const end = await authorized(
      testApp.http.post(`/runs/${run.runId}/end`).send({
        requestId: randomUUID(),
        outcome: "death",
        survivedWaves: 6,
        killGold: 0,
      }),
      session
    )
    expect(end.status, JSON.stringify(end.body)).toBe(200)

    expect(await hasProgressOf(session)).toBe(true)
  })

  it("becomes true after a player action", async () => {
    const session = await testApp.createSession("guest")
    const [swordId] = await grantForTest(
      testApp.db,
      session.accountId,
      { items: [{ baseId: "dex_sword", rarity: "common" }] },
      time.clock
    )
    // The grant is itself progress; clear it so the action is the first change.
    await testApp.db
      .update(playerStates)
      .set({ progressedAt: null })
      .where(eq(playerStates.accountId, session.accountId))
    expect(await hasProgressOf(session)).toBe(false)

    const action = await authorized(
      testApp.http.post("/player/actions").send({
        requestId: randomUUID(),
        action: { type: "dismantleItem", itemId: toItemId(swordId) },
      }),
      session
    )
    expect(action.status, JSON.stringify(action.body)).toBe(200)

    expect(await hasProgressOf(session)).toBe(true)
    const remaining = await testApp.db.select().from(items).where(eq(items.id, swordId))
    expect(remaining).toHaveLength(0)
  })

  it("is false on refresh and login for an account that has no progress", async () => {
    const guest = (await testApp.http.post("/auth/guest").expect(201)).body as TokenPairResponse
    const refreshedGuest = await refresh({
      accountId: guest.account.id,
      sessionId: "",
      accessToken: guest.accessToken,
      refreshToken: guest.refreshToken,
    })
    expect(refreshedGuest.account.hasProgress).toBe(false)

    await testApp.http
      .post("/auth/register")
      .set("X-Forwarded-For", "10.9.0.3")
      .send({ email: "unused@mail.com", password: "password1" })
      .expect(201)
    const login = await testApp.http
      .post("/auth/login")
      .set("X-Forwarded-For", "10.9.0.4")
      .send({ email: "unused@mail.com", password: "password1" })
      .expect(200)
    expect((login.body as TokenPairResponse).account.hasProgress).toBe(false)
  })

  it("is the same value on every route that returns an account", async () => {
    const session = await testApp.createSession("guest")
    await grantForTest(testApp.db, session.accountId, { gold: 5 }, time.clock)

    const refreshed = await refresh(session)
    expect(refreshed.account.hasProgress).toBe(true)

    const upgraded = await testApp.http
      .post("/auth/upgrade")
      .set("Authorization", `Bearer ${refreshed.accessToken}`)
      .send({ email: "kept@mail.com", password: "password1" })
      .expect(200)
    expect((upgraded.body as UpgradeResponse).account.hasProgress).toBe(true)

    const login = await testApp.http
      .post("/auth/login")
      .set("X-Forwarded-For", "10.9.0.2")
      .send({ email: "kept@mail.com", password: "password1" })
      .expect(200)
    expect((login.body as TokenPairResponse).account.hasProgress).toBe(true)
  })
})
