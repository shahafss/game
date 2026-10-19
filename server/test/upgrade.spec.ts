import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { eq } from "drizzle-orm"
import { AccessTokensService } from "../src/auth/access-tokens.service"
import { PASSWORD_HASHER } from "../src/auth/password"
import type { PasswordHasher } from "../src/auth/password"
import { accounts, ledgerEntries, playerStates, sessions } from "../src/db/schema"
import { EMAIL_SENDER } from "../src/email/email-sender"
import type { EmailSender } from "../src/email/email-sender"
import { fakeHasher } from "./helpers/fakeHasher"
import { createMovableClock } from "./helpers/fixtures"
import { createTestApp } from "./helpers/testApp"
import type { TestApp, TestSession } from "./helpers/testApp"
import type { AccountResponse, TokenPairResponse, UpgradeResponse } from "@/types/api"

const DAY_MS = 24 * 3_600_000
const HOUR_MS = 3_600_000

const decodeClaims = (jwt: string): Record<string, unknown> =>
  JSON.parse(Buffer.from(jwt.split(".")[1], "base64url").toString("utf8")) as Record<
    string,
    unknown
  >

describe("POST /auth/upgrade", () => {
  let testApp: TestApp
  let time: ReturnType<typeof createMovableClock>
  let hasher: PasswordHasher
  let realHasher: PasswordHasher

  beforeEach(async () => {
    time = createMovableClock(new Date("2026-03-01T10:00:00.000Z"))
    testApp = await createTestApp({ clock: time.clock })
    // Cheap hashing keeps the suite fast under load; real scrypt is covered by password.spec.ts
    // and by the stored-format test below.
    hasher = testApp.app.get<PasswordHasher>(PASSWORD_HASHER)
    realHasher = { hash: hasher.hash, verify: hasher.verify }
    hasher.hash = fakeHasher.hash
    hasher.verify = fakeHasher.verify
  })

  afterEach(async () => {
    await testApp.close()
  })

  const upgrade = (
    session: TestSession,
    body: Record<string, unknown>,
    forwardedFor = "10.0.0.1"
  ) =>
    testApp.http
      .post("/auth/upgrade")
      .set("Authorization", `Bearer ${session.accessToken}`)
      .set("X-Forwarded-For", forwardedFor)
      .send(body)

  const validBody = { email: " New@Mail.com ", password: "password1" }

  it("keeps the guest's player state and ledger unchanged", async () => {
    const guest = await testApp.createSession("guest")
    const stateBefore = await testApp.db
      .select()
      .from(playerStates)
      .where(eq(playerStates.accountId, guest.accountId))
    const ledgerBefore = await testApp.db
      .select()
      .from(ledgerEntries)
      .where(eq(ledgerEntries.accountId, guest.accountId))
    expect(stateBefore).toHaveLength(1)

    await upgrade(guest, validBody).expect(200)

    expect(
      await testApp.db
        .select()
        .from(playerStates)
        .where(eq(playerStates.accountId, guest.accountId))
    ).toEqual(stateBefore)
    expect(
      await testApp.db
        .select()
        .from(ledgerEntries)
        .where(eq(ledgerEntries.accountId, guest.accountId))
    ).toEqual(ledgerBefore)
  })

  it("turns a guest into an email account with the same id and session", async () => {
    const guest = await testApp.createSession("guest")

    const response = await upgrade(guest, validBody).expect(200)
    const body = response.body as UpgradeResponse

    expect(body.account.id).toBe(guest.accountId)
    expect(body.account.kind).toBe("email")
    expect(body.account.email).toBe("new@mail.com")
    expect(body.account.emailVerified).toBe(false)
    expect(body.accessTokenExpiresIn).toBe(600)
    const claims = decodeClaims(body.accessToken)
    expect(claims.kind).toBe("email")
    expect(claims.sid).toBe(guest.sessionId)
    expect(claims.sub).toBe(guest.accountId)
  })

  it("returns no refresh token, keeps the old one valid and sets the 90 day limit", async () => {
    const guest = await testApp.createSession("guest")

    const response = await upgrade(guest, validBody).expect(200)
    expect(response.body).not.toHaveProperty("refreshToken")
    expect(JSON.stringify(response.body)).not.toMatch(/password|scrypt\$/)

    const [row] = await testApp.db.select().from(sessions).where(eq(sessions.id, guest.sessionId))
    expect(row.absoluteExpiresAt?.getTime()).toBe(time.clock().getTime() + 90 * DAY_MS)

    const refreshed = await testApp.http
      .post("/auth/refresh")
      .send({ refreshToken: guest.refreshToken })
      .expect(200)
    expect((refreshed.body as TokenPairResponse).account.kind).toBe("email")
  })

  it("stores a password hash, not the password", async () => {
    hasher.hash = realHasher.hash
    hasher.verify = realHasher.verify
    const guest = await testApp.createSession("guest")
    await upgrade(guest, validBody).expect(200)

    const [row] = await testApp.db.select().from(accounts).where(eq(accounts.id, guest.accountId))
    expect(row.passwordHash).toMatch(/^scrypt\$/)
    expect(row.passwordHash).not.toContain("password1")
    expect(row.upgradedAt?.getTime()).toBe(time.clock().getTime())
  })

  it("answers NOT_GUEST when the upgrade is repeated", async () => {
    const guest = await testApp.createSession("guest")
    await upgrade(guest, validBody).expect(200)

    const response = await upgrade(guest, validBody).expect(409)

    expect(response.body).toMatchObject({ code: "NOT_GUEST" })
  })

  it("sends one verification email after the upgrade", async () => {
    const guest = await testApp.createSession("guest")
    await upgrade(guest, validBody).expect(200)

    expect(testApp.outbox).toHaveLength(1)
    expect(testApp.outbox[0].to).toBe("new@mail.com")
    expect(testApp.outbox[0].subject).toBe("Confirm your Gem Survivor email")
    expect(testApp.outbox[0].text).toContain("http://localhost:3000/auth/verify-email?token=")
  })

  it("answers EMAIL_TAKEN for an address in use (any case) and leaves the guest unchanged", async () => {
    const owner = await testApp.createSession("email")
    const [ownerRow] = await testApp.db
      .select()
      .from(accounts)
      .where(eq(accounts.id, owner.accountId))
    const guest = await testApp.createSession("guest")

    const response = await upgrade(guest, {
      email: ownerRow.email?.toUpperCase(),
      password: "password1",
    }).expect(409)
    expect(response.body).toMatchObject({ code: "EMAIL_TAKEN" })

    const me = await testApp.http
      .get("/auth/me")
      .set("Authorization", `Bearer ${guest.accessToken}`)
      .expect(200)
    expect((me.body as AccountResponse).account.kind).toBe("guest")
    expect(testApp.outbox).toHaveLength(0)
  })

  it("answers NOT_GUEST for an email account", async () => {
    const emailAccount = await testApp.createSession("email")

    const response = await upgrade(emailAccount, validBody).expect(409)

    expect(response.body).toMatchObject({ code: "NOT_GUEST" })
  })

  it("reads the kind from the account row, not from the token claim", async () => {
    const guest = await testApp.createSession("guest")
    await upgrade(guest, validBody).expect(200)

    // guest.accessToken still says kind = guest
    const response = await upgrade(guest, {
      email: "other@mail.com",
      password: "password1",
    }).expect(409)

    expect(response.body).toMatchObject({ code: "NOT_GUEST" })
  })

  it("rejects a short password with fields.password", async () => {
    const guest = await testApp.createSession("guest")

    const response = await upgrade(guest, { email: "a@b.co", password: "short" }).expect(400)

    expect(response.body).toMatchObject({ code: "VALIDATION_FAILED" })
    expect((response.body as { fields: object }).fields).toHaveProperty("password")
  })

  it.each([
    ["a bad email", "not-an-email"],
    ["an address with no dot after the @", "a@b"],
    ["a 255 character address", `${"a".repeat(243)}@example.com`],
    ["a non-string email", 123],
  ])("rejects %s with fields.email", async (_label, email) => {
    const guest = await testApp.createSession("guest")

    const response = await upgrade(guest, { email, password: "password1" }).expect(400)

    expect(response.body).toMatchObject({ code: "VALIDATION_FAILED" })
    expect((response.body as { fields: object }).fields).toHaveProperty("email")
  })

  it("rejects an unknown field", async () => {
    const guest = await testApp.createSession("guest")

    const response = await upgrade(guest, { ...validBody, extra: true }).expect(400)

    expect(response.body).toMatchObject({ code: "VALIDATION_FAILED" })
  })

  it("still answers 200 when the verification email cannot be sent", async () => {
    const guest = await testApp.createSession("guest")
    testApp.app.get<EmailSender>(EMAIL_SENDER).send = async () => false

    await upgrade(guest, validBody).expect(200)
  })

  it("refuses a request without an access token", async () => {
    const response = await testApp.http.post("/auth/upgrade").send(validBody).expect(401)

    expect(response.body).toMatchObject({ code: "SESSION_INVALID" })
  })

  it("rate limits the 11th attempt from one IP within an hour", async () => {
    for (let attempt = 0; attempt < 10; attempt++) {
      const guest = await testApp.createSession("guest")
      await upgrade(guest, { email: `user${attempt}@mail.com`, password: "password1" }).expect(200)
    }
    const guest = await testApp.createSession("guest")

    const response = await upgrade(guest, { email: "late@mail.com", password: "password1" }).expect(
      429
    )

    expect(response.body).toMatchObject({ code: "RATE_LIMITED" })
    const retryAfter = Number(response.headers["retry-after"])
    expect(retryAfter).toBeGreaterThan(3500)
    expect(retryAfter).toBeLessThanOrEqual(3600)
  })

  it("rate limits the 6th attempt for one account and resets after an hour", async () => {
    const owner = await testApp.createSession("email")
    const [ownerRow] = await testApp.db
      .select()
      .from(accounts)
      .where(eq(accounts.id, owner.accountId))
    const guest = await testApp.createSession("guest")
    const takenBody = { email: ownerRow.email, password: "password1" }

    for (let attempt = 0; attempt < 5; attempt++) {
      await upgrade(guest, takenBody, `10.0.1.${attempt}`).expect(409)
    }
    const limited = await upgrade(guest, takenBody, "10.0.1.99").expect(429)
    expect(limited.body).toMatchObject({ code: "RATE_LIMITED" })
    expect(limited.headers["retry-after"]).toBe("3600")

    const freshToken = () =>
      testApp.app.get(AccessTokensService).issue({
        accountId: guest.accountId,
        sessionId: guest.sessionId,
        kind: "guest",
      }).token
    time.advanceMs(10 * 60_000)
    const stillLimited = await upgrade(
      { ...guest, accessToken: freshToken() },
      takenBody,
      "10.0.1.101"
    ).expect(429)
    expect(stillLimited.headers["retry-after"]).toBe("3000")

    time.advanceMs(HOUR_MS)
    await upgrade({ ...guest, accessToken: freshToken() }, takenBody, "10.0.1.100").expect(409)
  })
})
