import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { eq } from "drizzle-orm"
import { PASSWORD_HASHER } from "../src/auth/password"
import { AuthService } from "../src/auth/auth.service"
import { RevocationList } from "../src/auth/revocation-list"
import type { PasswordHasher } from "../src/auth/password"
import { randomUUID } from "node:crypto"
import {
  accounts,
  actionRequests,
  emailTokens,
  items,
  ledgerEntries,
  playerStates,
  reviewFlags,
  runClaims,
  runs,
  sessions,
} from "../src/db/schema"
import { grantForTest } from "./helpers/ledger"
import { createMovableClock } from "./helpers/fixtures"
import { fakeHasher } from "./helpers/fakeHasher"
import { createTestApp } from "./helpers/testApp"
import type { TestApp, TestSession } from "./helpers/testApp"
import type { TokenPairResponse } from "@/types/api"

const WINDOW_MS = 15 * 60_000
const EMAIL = "player@mail.com"
const PASSWORD = "password1"

describe("POST /auth/account/delete", () => {
  let testApp: TestApp
  let time: ReturnType<typeof createMovableClock>

  beforeEach(async () => {
    time = createMovableClock(new Date("2026-03-01T10:00:00.000Z"))
    testApp = await createTestApp({ clock: time.clock })
    // A cheap fake instead of scrypt.
    const hasher = testApp.app.get<PasswordHasher>(PASSWORD_HASHER)
    hasher.hash = fakeHasher.hash
    hasher.verify = fakeHasher.verify
  })

  afterEach(async () => {
    await testApp.close()
  })

  const deleteWith = (accessToken: string, body: Record<string, unknown>) =>
    testApp.http
      .post("/auth/account/delete")
      .set("Authorization", `Bearer ${accessToken}`)
      .send(body)

  const register = async (email = EMAIL): Promise<TokenPairResponse> => {
    const response = await testApp.http
      .post("/auth/register")
      .send({ email, password: PASSWORD })
      .expect(201)
    return response.body as TokenPairResponse
  }

  const accountExists = async (accountId: string): Promise<boolean> => {
    const rows = await testApp.db.select().from(accounts).where(eq(accounts.id, accountId))
    return rows.length > 0
  }

  it("refuses the wrong password and keeps the account", async () => {
    const tokens = await register()
    const response = await deleteWith(tokens.accessToken, { password: "wrong-password" }).expect(
      401
    )
    expect(response.body).toMatchObject({ code: "INVALID_CREDENTIALS" })
    expect(await accountExists(tokens.account.id)).toBe(true)
  })

  it("refuses a missing password", async () => {
    const tokens = await register()
    const response = await deleteWith(tokens.accessToken, {}).expect(401)
    expect(response.body).toMatchObject({ code: "INVALID_CREDENTIALS" })
    expect(await accountExists(tokens.account.id)).toBe(true)
  })

  it("counts wrong passwords toward the per-email sign-in limit", async () => {
    const tokens = await register()
    for (let attempt = 0; attempt < 5; attempt++) {
      await deleteWith(tokens.accessToken, { password: "wrong-password" }).expect(401)
    }
    const blocked = await deleteWith(tokens.accessToken, { password: PASSWORD }).expect(429)
    expect(blocked.body).toMatchObject({ code: "RATE_LIMITED" })
    expect(Number(blocked.headers["retry-after"])).toBe(WINDOW_MS / 1000)
    expect(await accountExists(tokens.account.id)).toBe(true)

    // The access token expires meanwhile, so sign in again once the window has passed.
    time.advanceMs(WINDOW_MS)
    const fresh = (
      await testApp.http.post("/auth/login").send({ email: EMAIL, password: PASSWORD }).expect(200)
    ).body as TokenPairResponse
    await deleteWith(fresh.accessToken, { password: PASSWORD }).expect(204)
  })

  it("shares the failure limit with sign-in", async () => {
    const tokens = await register()
    for (let attempt = 0; attempt < 5; attempt++) {
      await deleteWith(tokens.accessToken, { password: "wrong-password" }).expect(401)
    }
    await testApp.http.post("/auth/login").send({ email: EMAIL, password: PASSWORD }).expect(429)
  })

  it("shares the failure limit with sign-in the other way round", async () => {
    const tokens = await register()
    for (let attempt = 0; attempt < 5; attempt++) {
      await testApp.http
        .post("/auth/login")
        .send({ email: EMAIL, password: "wrong-password" })
        .expect(401)
    }
    await deleteWith(tokens.accessToken, { password: PASSWORD }).expect(429)
  })

  it("deletes nothing when the password changes between the check and the delete", async () => {
    const tokens = await register()
    const hasher = testApp.app.get<PasswordHasher>(PASSWORD_HASHER)
    hasher.verify = async (plain, stored) => {
      // A password reset lands while the check is running.
      await testApp.db
        .update(accounts)
        .set({ passwordHash: "fake$another-password" })
        .where(eq(accounts.id, tokens.account.id))
      return fakeHasher.verify(plain, stored)
    }

    const response = await deleteWith(tokens.accessToken, { password: PASSWORD }).expect(401)

    expect(response.body).toMatchObject({ code: "INVALID_CREDENTIALS" })
    expect(await accountExists(tokens.account.id)).toBe(true)
    expect(
      await testApp.db.select().from(sessions).where(eq(sessions.accountId, tokens.account.id))
    ).toHaveLength(1)
  })

  it("deletes nothing when a guest upgrades between the check and the delete", async () => {
    const guest = await testApp.createSession("guest")
    const original = testApp.app.get(AuthService).loadAccount.bind(testApp.app.get(AuthService))
    // The upgrade lands right after the controller loaded the guest row.
    testApp.app.get(AuthService).loadAccount = async (accountId) => {
      const row = await original(accountId)
      await testApp.db
        .update(accounts)
        .set({ kind: "email", email: EMAIL, passwordHash: "fake$password1" })
        .where(eq(accounts.id, accountId))
      return row
    }

    const response = await deleteWith(guest.accessToken, {}).expect(401)

    expect(response.body).toMatchObject({ code: "INVALID_CREDENTIALS" })
    expect(await accountExists(guest.accountId)).toBe(true)
  })

  it("deletes the account and everything it owns with the correct password", async () => {
    const tokens = await register()
    const accountId = tokens.account.id
    expect(
      await testApp.db.select().from(emailTokens).where(eq(emailTokens.accountId, accountId))
    ).not.toHaveLength(0)

    await deleteWith(tokens.accessToken, { password: PASSWORD }).expect(204)

    expect(await accountExists(accountId)).toBe(false)
    expect(
      await testApp.db.select().from(sessions).where(eq(sessions.accountId, accountId))
    ).toHaveLength(0)
    expect(
      await testApp.db.select().from(emailTokens).where(eq(emailTokens.accountId, accountId))
    ).toHaveLength(0)
  })

  // Feature 007 T017 (FR-022, R15): the cascades remove everything the account owns, and only that.
  it("removes all player data of the account and leaves other accounts untouched", async () => {
    const tokens = await register()
    const doomed = tokens.account.id
    const survivor = (await testApp.createSession("guest")).accountId

    const fill = async (accountId: string): Promise<void> => {
      await grantForTest(testApp.db, accountId, {
        gold: 10,
        items: [{ baseId: "dex_sword", rarity: "common" }],
      })
      const [run] = await testApp.db
        .insert(runs)
        .values({
          accountId,
          status: "ended",
          endReason: "death",
          heroId: "warrior",
          loadout: {} as never,
          stageId: "stage_1" as never,
          difficulty: "normal",
          seed: "00112233445566778899aabbccddeeff",
          deviceKey: randomUUID(),
          dev: false,
          startedAt: time.clock(),
          lastActivityAt: time.clock(),
        })
        .returning({ id: runs.id })
      await testApp.db.insert(runClaims).values({
        runId: run.id,
        kind: "gear",
        claimKey: 0,
        stageTimeMs: 0,
        accountId,
        granted: { itemIds: [], gold: 0, diamonds: 0 },
        createdAt: time.clock(),
      })
      await testApp.db.insert(actionRequests).values({
        accountId,
        requestId: randomUUID(),
        kind: "action",
        result: { kind: "ok" },
        createdAt: time.clock(),
      })
      await testApp.db.insert(reviewFlags).values({
        accountId,
        runId: run.id,
        reason: "duration",
        details: {},
        createdAt: time.clock(),
      })
    }
    await fill(doomed)
    await fill(survivor)

    await deleteWith(tokens.accessToken, { password: PASSWORD }).expect(204)

    const tables = [
      playerStates,
      items,
      runs,
      runClaims,
      ledgerEntries,
      actionRequests,
      reviewFlags,
    ] as const
    for (const table of tables) {
      const forDoomed = await testApp.db.select().from(table).where(eq(table.accountId, doomed))
      expect(forDoomed, "rows left for the deleted account").toHaveLength(0)
      const forSurvivor = await testApp.db.select().from(table).where(eq(table.accountId, survivor))
      expect(forSurvivor.length, "rows lost by another account").toBeGreaterThan(0)
    }
  })

  it("refuses every token of the account at once, with no clock advance", async () => {
    const first = await register()
    const second = (
      await testApp.http.post("/auth/login").send({ email: EMAIL, password: PASSWORD }).expect(200)
    ).body as TokenPairResponse

    await deleteWith(first.accessToken, { password: PASSWORD }).expect(204)

    // /auth/me would fail anyway because the row is gone, so check the revocation list itself.
    const revocations = testApp.app.get(RevocationList)
    for (const tokens of [first, second]) {
      const claims = JSON.parse(
        Buffer.from(tokens.accessToken.split(".")[1], "base64url").toString("utf8")
      ) as { sid: string }
      expect(revocations.isRevoked(claims.sid)).toBe(true)
    }
    for (const tokens of [first, second]) {
      const me = await testApp.http
        .get("/auth/me")
        .set("Authorization", `Bearer ${tokens.accessToken}`)
        .expect(401)
      expect(me.body).toMatchObject({ code: "SESSION_INVALID" })
      await testApp.http
        .post("/auth/refresh")
        .send({ refreshToken: tokens.refreshToken })
        .expect(401)
    }
  })

  it("frees the email: the old credentials fail and a new registration gets a new id", async () => {
    const tokens = await register()
    await deleteWith(tokens.accessToken, { password: PASSWORD }).expect(204)

    const login = await testApp.http
      .post("/auth/login")
      .send({ email: EMAIL, password: PASSWORD })
      .expect(401)
    expect(login.body).toMatchObject({ code: "INVALID_CREDENTIALS" })

    const again = await register()
    expect(again.account.id).not.toBe(tokens.account.id)
  })

  it("deletes a guest with an empty body", async () => {
    const guest = await testApp.createSession("guest")
    await deleteWith(guest.accessToken, {}).expect(204)
    expect(await accountExists(guest.accountId)).toBe(false)
  })

  it("deletes a freshly created guest with its own new access token (two-tab orphan)", async () => {
    const created = (await testApp.http.post("/auth/guest").expect(201)).body as TokenPairResponse
    await deleteWith(created.accessToken, {}).expect(204)
    expect(await accountExists(created.account.id)).toBe(false)
  })

  it("reads the kind from the row, not from the token claim", async () => {
    const guest: TestSession = await testApp.createSession("guest")
    await testApp.http
      .post("/auth/upgrade")
      .set("Authorization", `Bearer ${guest.accessToken}`)
      .send({ email: EMAIL, password: PASSWORD })
      .expect(200)

    // The pre-upgrade token still says "guest", but the row is an email account now.
    const response = await deleteWith(guest.accessToken, {}).expect(401)
    expect(response.body).toMatchObject({ code: "INVALID_CREDENTIALS" })
    expect(await accountExists(guest.accountId)).toBe(true)
  })

  it("rejects an unknown field with 400", async () => {
    const guest = await testApp.createSession("guest")
    await deleteWith(guest.accessToken, { force: true }).expect(400)
    expect(await accountExists(guest.accountId)).toBe(true)
  })
})
