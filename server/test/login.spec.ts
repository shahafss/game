import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { eq } from "drizzle-orm"
import { DUMMY_PASSWORD_HASH, PASSWORD_HASHER } from "../src/auth/password"
import type { PasswordHasher } from "../src/auth/password"
import { accounts, sessions } from "../src/db/schema"
import { createMovableClock } from "./helpers/fixtures"
import { fakeHasher } from "./helpers/fakeHasher"
import { createTestApp } from "./helpers/testApp"
import type { TestApp } from "./helpers/testApp"
import type { AccountResponse, TokenPairResponse } from "@/types/api"

const DAY_MS = 24 * 3_600_000
const WINDOW_MS = 15 * 60_000
const EMAIL = "player@mail.com"
const PASSWORD = "password1"

const decodeClaims = (jwt: string): Record<string, unknown> =>
  JSON.parse(Buffer.from(jwt.split(".")[1], "base64url").toString("utf8")) as Record<
    string,
    unknown
  >

describe("POST /auth/login", () => {
  let testApp: TestApp
  let time: ReturnType<typeof createMovableClock>
  let upgradeSessionId: string
  let upgradeAccessToken: string
  let hasher: PasswordHasher
  let verifyCalls: number
  let verifiedHashes: string[]

  beforeEach(async () => {
    time = createMovableClock(new Date("2026-03-01T10:00:00.000Z"))
    testApp = await createTestApp({ clock: time.clock })
    // A cheap fake instead of scrypt, wrapped to count and record every verify call.
    hasher = testApp.app.get<PasswordHasher>(PASSWORD_HASHER)
    hasher.hash = fakeHasher.hash
    verifyCalls = 0
    verifiedHashes = []
    hasher.verify = (plain, stored) => {
      verifyCalls += 1
      verifiedHashes.push(stored)
      return fakeHasher.verify(plain, stored)
    }
    // An email account, made the way a player would before register exists: upgrade a guest.
    const guest = await testApp.createSession("guest")
    await testApp.http
      .post("/auth/upgrade")
      .set("Authorization", `Bearer ${guest.accessToken}`)
      .send({ email: EMAIL, password: PASSWORD })
      .expect(200)
    upgradeSessionId = guest.sessionId
    upgradeAccessToken = guest.accessToken
    verifyCalls = 0
    verifiedHashes = []
  })

  afterEach(async () => {
    await testApp.close()
  })

  let ipCounter = 0
  const login = (body: Record<string, unknown>, forwardedFor?: string) => {
    ipCounter += 1
    return testApp.http
      .post("/auth/login")
      .set(
        "X-Forwarded-For",
        forwardedFor ?? `10.1.${Math.floor(ipCounter / 250)}.${ipCounter % 250}`
      )
      .send(body)
  }

  it("signs in with different email case and spaces and creates a new session", async () => {
    const response = await login({ email: "  Player@MAIL.com ", password: PASSWORD }).expect(200)
    const body = response.body as TokenPairResponse

    expect(body.account.kind).toBe("email")
    expect(body.account.email).toBe(EMAIL)
    expect(body.refreshToken).toHaveLength(43)
    const claims = decodeClaims(body.accessToken)
    expect(claims.sid).not.toBe(upgradeSessionId)
    expect(claims.kind).toBe("email")

    const [row] = await testApp.db
      .select()
      .from(sessions)
      .where(eq(sessions.id, claims.sid as string))
    expect(row.absoluteExpiresAt?.getTime()).toBe(time.clock().getTime() + 90 * DAY_MS)
  })

  it("keeps both sessions working", async () => {
    const response = await login({ email: EMAIL, password: PASSWORD }).expect(200)
    const body = response.body as TokenPairResponse

    for (const token of [upgradeAccessToken, body.accessToken]) {
      const me = await testApp.http
        .get("/auth/me")
        .set("Authorization", `Bearer ${token}`)
        .expect(200)
      expect((me.body as AccountResponse).account.email).toBe(EMAIL)
    }
  })

  it("answers a wrong password and an unknown email identically, verifying once each", async () => {
    const wrong = await login({ email: EMAIL, password: "wrong-password" }).expect(401)
    expect(verifyCalls).toBe(1)
    const unknown = await login({ email: "nobody@mail.com", password: "wrong-password" }).expect(
      401
    )
    expect(verifyCalls).toBe(2)
    expect(verifiedHashes).toEqual(["fake$password1", DUMMY_PASSWORD_HASH])

    expect(wrong.body).toMatchObject({ code: "INVALID_CREDENTIALS" })
    expect(unknown.status).toBe(wrong.status)
    expect(unknown.body).toEqual(wrong.body)
  })

  it("refuses the 6th attempt for an unknown email too", async () => {
    for (let attempt = 0; attempt < 5; attempt++) {
      await login({ email: "nobody@mail.com", password: PASSWORD }).expect(401)
    }

    const response = await login({ email: "nobody@mail.com", password: PASSWORD }).expect(429)

    expect(response.body).toMatchObject({ code: "RATE_LIMITED" })
    expect(response.headers["retry-after"]).toBe("900")
    expect(verifyCalls).toBe(5)
  })

  it("lets at most 5 of 6 parallel wrong-password attempts reach verify", async () => {
    hasher.verify = async (plain, stored) => {
      verifyCalls += 1
      await new Promise((resolve) => setTimeout(resolve, 50))
      return fakeHasher.verify(plain, stored)
    }

    const responses = await Promise.all(
      Array.from({ length: 6 }, () => login({ email: EMAIL, password: "wrong-password" }))
    )

    expect(verifyCalls).toBe(5)
    expect(responses.map((response) => response.status).sort()).toEqual([
      401, 401, 401, 401, 401, 429,
    ])
  })

  it("refuses the correct password after 5 failures until the window ends", async () => {
    for (let attempt = 0; attempt < 5; attempt++) {
      await login({ email: EMAIL, password: "wrong-password" }).expect(401)
    }
    verifyCalls = 0

    const blocked = await login({ email: EMAIL, password: PASSWORD }).expect(429)
    expect(blocked.body).toMatchObject({ code: "RATE_LIMITED" })
    expect(blocked.headers["retry-after"]).toBe("900")
    expect(verifyCalls).toBe(0)

    time.advanceMs(WINDOW_MS)
    await login({ email: EMAIL, password: PASSWORD }).expect(200)
  })

  it("resets the failure count after a success", async () => {
    for (let attempt = 0; attempt < 4; attempt++) {
      await login({ email: EMAIL, password: "wrong-password" }).expect(401)
    }
    await login({ email: EMAIL, password: PASSWORD }).expect(200)

    for (let attempt = 0; attempt < 4; attempt++) {
      await login({ email: EMAIL, password: "wrong-password" }).expect(401)
    }
    await login({ email: EMAIL, password: PASSWORD }).expect(200)
  })

  it("does not count a validation failure", async () => {
    for (let attempt = 0; attempt < 6; attempt++) {
      await login({ email: EMAIL, password: "short" }).expect(400)
    }

    await login({ email: EMAIL, password: PASSWORD }).expect(200)
  })

  it("rate limits the 21st request from one IP within 15 minutes", async () => {
    for (let attempt = 0; attempt < 20; attempt++) {
      await login({ email: `nobody${attempt}@mail.com`, password: PASSWORD }, "10.9.9.9").expect(
        401
      )
    }

    const response = await login(
      { email: "nobody99@mail.com", password: PASSWORD },
      "10.9.9.9"
    ).expect(429)

    expect(response.body).toMatchObject({ code: "RATE_LIMITED" })
  })

  it("fails with INVALID_CREDENTIALS and creates no session when the password changes mid-verify", async () => {
    const [before] = await testApp.db.select().from(sessions)
    expect(before).toBeDefined()
    const sessionsBefore = (await testApp.db.select().from(sessions)).length
    hasher.verify = async () => {
      await testApp.db
        .update(accounts)
        .set({ passwordHash: "scrypt$changed" })
        .where(eq(accounts.email, EMAIL))
      return true
    }

    const response = await login({ email: EMAIL, password: PASSWORD }).expect(401)

    expect(response.body).toMatchObject({ code: "INVALID_CREDENTIALS" })
    expect((await testApp.db.select().from(sessions)).length).toBe(sessionsBefore)
  })
})
