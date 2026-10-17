import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { eq } from "drizzle-orm"
import { accounts, ledgerEntries, playerStates, sessions } from "../src/db/schema"
import { createMovableClock } from "./helpers/fixtures"
import { createTestApp } from "./helpers/testApp"
import type { TestApp } from "./helpers/testApp"
import type { AccountResponse, TokenPairResponse } from "@/types/api"

// hasProgress was added by feature 007 (T012).
const ACCOUNT_KEYS = ["createdAt", "email", "emailVerified", "hasProgress", "id", "kind"]
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

const decodeClaims = (jwt: string): Record<string, unknown> =>
  JSON.parse(Buffer.from(jwt.split(".")[1], "base64url").toString("utf8")) as Record<
    string,
    unknown
  >

describe("POST /auth/guest and GET /auth/me", () => {
  let testApp: TestApp
  let time: ReturnType<typeof createMovableClock>

  beforeEach(async () => {
    time = createMovableClock(new Date("2026-03-01T10:00:00.000Z"))
    testApp = await createTestApp({ clock: time.clock })
  })

  afterEach(async () => {
    await testApp.close()
  })

  it("creates a guest account and returns a token pair", async () => {
    const response = await testApp.http.post("/auth/guest").expect(201)
    const body = response.body as TokenPairResponse

    expect(body.refreshToken).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(decodeClaims(body.accessToken).kind).toBe("guest")
    expect(body.accessTokenExpiresIn).toBe(600)
    expect(body.account.id).toMatch(UUID_PATTERN)
    expect(body.account.kind).toBe("guest")
    expect(body.account.email).toBeNull()
    expect(body.account.emailVerified).toBe(false)
    expect(new Date(body.account.createdAt).toISOString()).toBe(body.account.createdAt)
    expect(Object.keys(body.account).sort()).toEqual(ACCOUNT_KEYS)
  })

  // T067: a placeholder until T043/T044 read progressed_at. It must err on the side of "has
  // progress", so a client never treats an account with progress as empty.
  it("reports hasProgress true until it is read from the player state (placeholder)", async () => {
    const body = (await testApp.http.post("/auth/guest").expect(201)).body as TokenPairResponse

    expect(body.account.hasProgress).toBe(true)
  })

  it("stores a session without an absolute limit", async () => {
    const body = (await testApp.http.post("/auth/guest").expect(201)).body as TokenPairResponse
    const rows = await testApp.db
      .select()
      .from(sessions)
      .where(eq(sessions.accountId, body.account.id))

    expect(rows).toHaveLength(1)
    expect(rows[0].absoluteExpiresAt).toBeNull()
  })

  it("creates the starting player state and its account_created entry with the account", async () => {
    const body = (await testApp.http.post("/auth/guest").expect(201)).body as TokenPairResponse
    const states = await testApp.db
      .select()
      .from(playerStates)
      .where(eq(playerStates.accountId, body.account.id))
    const entries = await testApp.db
      .select()
      .from(ledgerEntries)
      .where(eq(ledgerEntries.accountId, body.account.id))

    expect(states).toHaveLength(1)
    expect(states[0]).toMatchObject({ gold: 0, diamonds: 0, selectedStageId: "stage_1" })
    expect(states[0].progressedAt).toBeNull()
    expect(entries.map((entry) => entry.reason)).toEqual(["account_created"])
  })

  it("returns the same account from GET /auth/me", async () => {
    const pair = (await testApp.http.post("/auth/guest").expect(201)).body as TokenPairResponse
    const response = await testApp.http
      .get("/auth/me")
      .set("Authorization", `Bearer ${pair.accessToken}`)
      .expect(200)
    const body = response.body as AccountResponse

    expect(body.account.id).toBe(pair.account.id)
    expect(Object.keys(body.account).sort()).toEqual(ACCOUNT_KEYS)
    expect(JSON.stringify(response.body)).not.toMatch(/password|scrypt\$/)
    expect(JSON.stringify(pair)).not.toMatch(/password|scrypt\$/)
  })

  it("creates a different account on every call", async () => {
    const first = (await testApp.http.post("/auth/guest").expect(201)).body as TokenPairResponse
    const second = (await testApp.http.post("/auth/guest").expect(201)).body as TokenPairResponse

    expect(first.account.id).not.toBe(second.account.id)
  })

  it("rate limits the 11th guest from one IP within an hour", async () => {
    for (let attempt = 0; attempt < 10; attempt++) {
      await testApp.http.post("/auth/guest").expect(201)
    }
    const response = await testApp.http.post("/auth/guest").expect(429)

    expect(response.body).toMatchObject({ code: "RATE_LIMITED" })
    expect(Number(response.headers["retry-after"])).toBeGreaterThan(0)
  })

  it("refuses GET /auth/me without a token", async () => {
    const response = await testApp.http.get("/auth/me").expect(401)

    expect(response.body).toMatchObject({ code: "SESSION_INVALID" })
  })

  it("refuses GET /auth/me when the account row is gone", async () => {
    const pair = (await testApp.http.post("/auth/guest").expect(201)).body as TokenPairResponse
    await testApp.db.delete(accounts).where(eq(accounts.id, pair.account.id))

    const response = await testApp.http
      .get("/auth/me")
      .set("Authorization", `Bearer ${pair.accessToken}`)
      .expect(401)

    expect(response.body).toMatchObject({ code: "SESSION_INVALID" })
  })

  it("touches last_used_at through GET /auth/me only when it is older than an hour", async () => {
    const pair = (await testApp.http.post("/auth/guest").expect(201)).body as TokenPairResponse
    const readLastUsed = async (): Promise<Date> => {
      const [row] = await testApp.db
        .select()
        .from(sessions)
        .where(eq(sessions.accountId, pair.account.id))
      return row.lastUsedAt
    }
    const callMe = () =>
      testApp.http.get("/auth/me").set("Authorization", `Bearer ${pair.accessToken}`).expect(200)

    const created = await readLastUsed()
    time.advanceMs(5 * 60_000)
    await callMe()
    expect((await readLastUsed()).getTime()).toBe(created.getTime())

    await testApp.db
      .update(sessions)
      .set({ lastUsedAt: new Date(time.clock().getTime() - 2 * 3_600_000) })
      .where(eq(sessions.accountId, pair.account.id))
    await callMe()
    expect((await readLastUsed()).getTime()).toBe(time.clock().getTime())
  })
})
