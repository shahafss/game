import { Logger } from "@nestjs/common"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { eq } from "drizzle-orm"
import { PASSWORD_HASHER } from "../src/auth/password"
import type { PasswordHasher } from "../src/auth/password"
import { accounts, ledgerEntries, playerStates, sessions } from "../src/db/schema"
import { EMAIL_SENDER } from "../src/email/email-sender"
import type { EmailSender } from "../src/email/email-sender"
import { createMovableClock } from "./helpers/fixtures"
import { fakeHasher } from "./helpers/fakeHasher"
import { createTestApp } from "./helpers/testApp"
import type { TestApp } from "./helpers/testApp"
import type { TokenPairResponse } from "@/types/api"

const DAY_MS = 24 * 3_600_000

describe("POST /auth/register", () => {
  let testApp: TestApp
  let time: ReturnType<typeof createMovableClock>

  beforeEach(async () => {
    time = createMovableClock(new Date("2026-03-01T10:00:00.000Z"))
    testApp = await createTestApp({ clock: time.clock })
    // Cheap hashing keeps the suite fast; real scrypt is covered by password.spec.ts.
    const hasher = testApp.app.get<PasswordHasher>(PASSWORD_HASHER)
    hasher.hash = fakeHasher.hash
    hasher.verify = fakeHasher.verify
  })

  afterEach(async () => {
    vi.restoreAllMocks()
    await testApp.close()
  })

  const register = (body: Record<string, unknown>, forwardedFor = "10.0.0.1") =>
    testApp.http.post("/auth/register").set("X-Forwarded-For", forwardedFor).send(body)

  const validBody = { email: " Player@Mail.com ", password: "password1" }

  it("creates an email account with a 90 day session", async () => {
    const response = await register(validBody).expect(201)
    const body = response.body as TokenPairResponse

    expect(body.account.kind).toBe("email")
    expect(body.account.email).toBe("player@mail.com")
    expect(body.account.emailVerified).toBe(false)
    expect(body.accessTokenExpiresIn).toBe(600)
    expect(body.refreshToken).toHaveLength(43)

    const [row] = await testApp.db
      .select()
      .from(sessions)
      .where(eq(sessions.accountId, body.account.id))
    expect(row.absoluteExpiresAt?.getTime()).toBe(time.clock().getTime() + 90 * DAY_MS)
  })

  it("lets the new session be used and refreshed", async () => {
    const response = await register(validBody).expect(201)
    const body = response.body as TokenPairResponse

    await testApp.http
      .get("/auth/me")
      .set("Authorization", `Bearer ${body.accessToken}`)
      .expect(200)
    await testApp.http.post("/auth/refresh").send({ refreshToken: body.refreshToken }).expect(200)
  })

  it("sends one verification email", async () => {
    await register(validBody).expect(201)

    expect(testApp.outbox).toHaveLength(1)
    expect(testApp.outbox[0].to).toBe("player@mail.com")
    expect(testApp.outbox[0].subject).toBe("Confirm your Gem Survivor email")
    expect(testApp.outbox[0].text).toContain("http://localhost:3000/auth/verify-email?token=")
  })

  it("answers EMAIL_TAKEN for the same address in another case and creates nothing", async () => {
    await register(validBody).expect(201)

    const response = await register({ email: "PLAYER@mail.com", password: "password1" }).expect(409)

    expect(response.body).toMatchObject({ code: "EMAIL_TAKEN" })
    expect(await testApp.db.select().from(accounts)).toHaveLength(1)
    expect(testApp.outbox).toHaveLength(1)
  })

  it("still answers 201 when the verification email cannot be sent", async () => {
    testApp.app.get<EmailSender>(EMAIL_SENDER).send = async () => false

    await register(validBody).expect(201)

    const rows = await testApp.db.select().from(accounts)
    expect(rows).toHaveLength(1)
    expect(rows[0].email).toBe("player@mail.com")
  })

  it("still answers 201 and logs only the error description when the sender throws", async () => {
    const logged: string[] = []
    vi.spyOn(Logger.prototype, "error").mockImplementation((message: unknown) => {
      logged.push(String(message))
    })
    testApp.app.get<EmailSender>(EMAIL_SENDER).send = async () => {
      throw new Error("smtp down for player@mail.com")
    }

    await register(validBody).expect(201)

    expect(await testApp.db.select().from(accounts)).toHaveLength(1)
    expect(logged).toHaveLength(1)
    expect(logged[0]).toContain("Verification email failed: Error")
    expect(logged[0]).not.toContain("player@mail.com")
  })

  it("returns exactly the public account fields and no password data", async () => {
    const response = await register(validBody).expect(201)
    const body = response.body as TokenPairResponse

    expect(Object.keys(body.account).sort()).toEqual(
      ["createdAt", "email", "emailVerified", "hasProgress", "id", "kind"].sort()
    )
    expect(JSON.stringify(body)).not.toMatch(/password|scrypt\$|fake\$/)
  })

  it("creates the starting player state and its account_created entry with the account", async () => {
    const response = await register(validBody).expect(201)
    const body = response.body as TokenPairResponse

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
    expect(entries.map((entry) => entry.reason)).toEqual(["account_created"])
  })

  it("leaves no player state behind when the email is already taken", async () => {
    await register(validBody).expect(201)
    await register(validBody, "10.0.0.2").expect(409)

    expect(await testApp.db.select().from(playerStates)).toHaveLength(1)
    expect(await testApp.db.select().from(ledgerEntries)).toHaveLength(1)
  })

  it("rate limits the 11th registration from one IP within an hour", async () => {
    for (let attempt = 0; attempt < 10; attempt++) {
      await register({ email: `user${attempt}@mail.com`, password: "password1" }).expect(201)
    }

    const response = await register({ email: "late@mail.com", password: "password1" }).expect(429)

    expect(response.body).toMatchObject({ code: "RATE_LIMITED" })
    const retryAfter = Number(response.headers["retry-after"])
    expect(retryAfter).toBeGreaterThan(3500)
    expect(retryAfter).toBeLessThanOrEqual(3600)
  })

  it("rejects a short password with fields.password", async () => {
    const response = await register({ email: "a@b.co", password: "short" }).expect(400)

    expect(response.body).toMatchObject({ code: "VALIDATION_FAILED" })
    expect((response.body as { fields: object }).fields).toHaveProperty("password")
  })

  it.each([
    ["a bad email", "not-an-email"],
    ["an address with no dot after the @", "a@b"],
    ["a 255 character address", `${"a".repeat(243)}@example.com`],
    ["a non-string email", 123],
  ])("rejects %s with fields.email", async (_label, email) => {
    const response = await register({ email, password: "password1" }).expect(400)

    expect(response.body).toMatchObject({ code: "VALIDATION_FAILED" })
    expect((response.body as { fields: object }).fields).toHaveProperty("email")
  })

  it("rejects an unknown field", async () => {
    const response = await register({ ...validBody, extra: true }).expect(400)

    expect(response.body).toMatchObject({ code: "VALIDATION_FAILED" })
  })
})
