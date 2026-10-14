import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { BadRequestException } from "@nestjs/common"
import { renderErrorPage } from "../src/auth/pages"
import { AuthService } from "../src/auth/auth.service"
import { EMAIL_SENDER } from "../src/email/email-sender"
import type { EmailMessage } from "../src/email/email-sender"
import { createMovableClock } from "./helpers/fixtures"
import { createTestApp } from "./helpers/testApp"
import type { TestApp, TestSession } from "./helpers/testApp"
import type { AccountResponse, ApiErrorBody } from "@/types/api"

const HOUR_MS = 3_600_000
const MINUTE_MS = 60_000
const VERIFY_SUBJECT = "Confirm your Gem Survivor email"
const EXPECTED_CSP =
  "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'"

describe("email verification", () => {
  let testApp: TestApp
  let time: ReturnType<typeof createMovableClock>

  beforeEach(async () => {
    time = createMovableClock(new Date("2026-03-01T10:00:00.000Z"))
    testApp = await createTestApp({ clock: time.clock })
  })

  afterEach(async () => {
    vi.restoreAllMocks()
    await testApp.close()
  })

  const verifyMessages = (): EmailMessage[] =>
    testApp.outbox.filter((message) => message.subject === VERIFY_SUBJECT)

  const tokenFrom = (message: EmailMessage): string => {
    const match = /\/auth\/verify-email\?token=([\w-]+)/.exec(message.text)
    if (!match) throw new Error("No verification link in the message")
    return match[1]
  }

  // Registers through the API, so the first verification email is in the outbox.
  const register = async (): Promise<TestSession & { token: string }> => {
    const response = await testApp.http
      .post("/auth/register")
      .set("X-Forwarded-For", "10.9.9.9")
      .send({ email: "player@mail.com", password: "password1" })
      .expect(201)
    const body = response.body as {
      accessToken: string
      refreshToken: string
      account: { id: string }
    }
    return {
      accountId: body.account.id,
      sessionId: "",
      accessToken: body.accessToken,
      refreshToken: body.refreshToken,
      token: tokenFrom(verifyMessages()[0]),
    }
  }

  // Access tokens last 10 minutes, so a test that moves the clock signs in again first.
  const renew = async (session: TestSession): Promise<void> => {
    const response = await testApp.http
      .post("/auth/refresh")
      .send({ refreshToken: session.refreshToken })
      .expect(200)
    const body = response.body as { accessToken: string; refreshToken: string }
    session.accessToken = body.accessToken
    session.refreshToken = body.refreshToken
  }

  const resend = (session: TestSession, forwardedFor = "10.0.0.1") =>
    testApp.http
      .post("/auth/verification/resend")
      .set("Authorization", `Bearer ${session.accessToken}`)
      .set("X-Forwarded-For", forwardedFor)

  const getPage = (token: string) => testApp.http.get("/auth/verify-email").query({ token })

  const me = async (session: TestSession): Promise<AccountResponse> => {
    const response = await testApp.http
      .get("/auth/me")
      .set("Authorization", `Bearer ${session.accessToken}`)
      .expect(200)
    return response.body as AccountResponse
  }

  const expectPageHeaders = (response: { headers: Record<string, unknown> }) => {
    expect(String(response.headers["content-type"])).toMatch(/^text\/html; charset=utf-8/)
    expect(response.headers["cache-control"]).toBe("no-store")
    expect(response.headers["referrer-policy"]).toBe("no-referrer")
    expect(response.headers["content-security-policy"]).toBe(EXPECTED_CSP)
  }

  describe("GET /auth/verify-email", () => {
    it("verifies the account and renders the success page with the page headers", async () => {
      const session = await register()

      const response = await getPage(session.token).expect(200)

      expectPageHeaders(response)
      expect(response.text).toContain("Email verified")
      expect((await me(session)).account.emailVerified).toBe(true)
    })

    it("renders the no longer valid page when the link is opened again", async () => {
      const session = await register()
      await getPage(session.token).expect(200)

      const second = await getPage(session.token).expect(200)

      expectPageHeaders(second)
      expect(second.text).toContain("no longer valid")
      expect(second.text).toContain("account screen")
    })

    it("renders the no longer valid page for an expired and for an unknown token", async () => {
      const session = await register()
      time.advanceMs(25 * HOUR_MS)

      const expired = await getPage(session.token).expect(200)
      const unknown = await getPage("A".repeat(43)).expect(200)
      const malformed = await testApp.http.get("/auth/verify-email").expect(200)

      for (const response of [expired, unknown, malformed]) {
        expectPageHeaders(response)
        expect(response.text).toContain("no longer valid")
        expect(response.text).toContain("account screen")
      }
      await renew(session)
      expect((await me(session)).account.emailVerified).toBe(false)
    })

    it("renders the verify text, not the reset text, for a 4xx on this route", async () => {
      vi.spyOn(testApp.app.get(AuthService), "verifyEmail").mockRejectedValue(
        new BadRequestException("bad")
      )

      const response = await getPage("A".repeat(43)).expect(200)

      expectPageHeaders(response)
      expect(response.text).toContain("account screen")
      expect(response.text).not.toContain("sign-in screen")
    })

    it("renders the verify text for a 4xx on a mixed-case path", async () => {
      vi.spyOn(testApp.app.get(AuthService), "verifyEmail").mockRejectedValue(
        new BadRequestException("bad")
      )

      const response = await testApp.http
        .get("/AUTH/Verify-Email")
        .query({ token: "A".repeat(43) })
        .expect(200)

      expectPageHeaders(response)
      expect(response.text).toContain("account screen")
      expect(response.text).not.toContain("sign-in screen")
    })

    it("answers HEAD with the page headers", async () => {
      vi.spyOn(testApp.app.get(AuthService), "verifyEmail").mockRejectedValue(
        new BadRequestException("bad")
      )

      const response = await testApp.http
        .head("/auth/verify-email")
        .query({ token: "A".repeat(43) })
        .expect(200)

      expectPageHeaders(response)
    })

    it("keeps the token usable when the account update fails", async () => {
      const session = await register()
      const realTransaction = testApp.db.transaction.bind(testApp.db)
      // Inside the verify transaction the token update (first) succeeds and the account update
      // (second) fails, so the token must not stay used.
      const spy = vi.spyOn(testApp.db, "transaction").mockImplementationOnce((run) =>
        realTransaction(async (tx) => {
          const realTxUpdate = tx.update.bind(tx)
          let updates = 0
          tx.update = ((table: Parameters<typeof tx.update>[0]) => {
            updates += 1
            if (updates === 2) throw new Error("db down")
            return realTxUpdate(table)
          }) as typeof tx.update
          return run(tx)
        })
      )

      await getPage(session.token).expect(500)
      spy.mockRestore()

      const retry = await getPage(session.token).expect(200)
      expect(retry.text).toContain("Email verified")
    })

    it("renders the generic page with a 500 when the handler throws", async () => {
      vi.spyOn(testApp.app.get(AuthService), "verifyEmail").mockRejectedValue(new Error("db down"))

      const response = await getPage("A".repeat(43)).expect(500)

      expectPageHeaders(response)
      expect(response.text).toBe(renderErrorPage())
    })

    it("is not rate limited by the throttler", async () => {
      for (let attempt = 0; attempt < 130; attempt++) {
        await testApp.http.get("/auth/verify-email").query({ token: "x" }).expect(200)
      }
    })
  })

  describe("POST /auth/verification/resend", () => {
    it("sends a new link, answers 204 and kills the previous link", async () => {
      const session = await register()

      await resend(session).expect(204)

      expect(verifyMessages()).toHaveLength(2)
      const fresh = tokenFrom(verifyMessages()[1])
      expect((await getPage(session.token)).text).toContain("no longer valid")
      expect((await getPage(fresh)).text).toContain("Email verified")
    })

    it("answers 204 and sends nothing when the account is already verified", async () => {
      const session = await register()
      await getPage(session.token).expect(200)

      await resend(session).expect(204)

      expect(verifyMessages()).toHaveLength(1)
    })

    it("answers 409 NOT_GUEST for a guest, reading the kind from the account row", async () => {
      const guest = await testApp.createSession("guest")

      const response = await resend(guest).expect(409)

      expect((response.body as ApiErrorBody).code).toBe("NOT_GUEST")
      expect(testApp.outbox).toHaveLength(0)
    })

    it("answers 429 with the real Retry-After on the 4th resend and keeps the earlier link", async () => {
      const session = await register()
      for (let attempt = 0; attempt < 3; attempt++) await resend(session).expect(204)
      expect(verifyMessages()).toHaveLength(4)
      const lastToken = tokenFrom(verifyMessages()[3])
      time.advanceMs(20 * MINUTE_MS)
      await renew(session)

      const response = await resend(session).expect(429)

      expect((response.body as ApiErrorBody).code).toBe("RATE_LIMITED")
      expect(Number(response.headers["retry-after"])).toBe(40 * 60)
      expect(verifyMessages()).toHaveLength(4)
      expect((await getPage(lastToken)).text).toContain("Email verified")
    })

    it("counts per account and allows sending again after the hour", async () => {
      const session = await register()
      for (let attempt = 0; attempt < 3; attempt++) await resend(session).expect(204)
      await resend(session).expect(429)
      const other = await testApp.createSession("email")
      await resend(other).expect(204)

      time.advanceMs(HOUR_MS + MINUTE_MS)
      await renew(session)
      await resend(session).expect(204)
    })

    it("reads the kind from the row: a pre-upgrade guest token still resends", async () => {
      const guest = await testApp.createSession("guest")
      await testApp.http
        .post("/auth/upgrade")
        .set("Authorization", `Bearer ${guest.accessToken}`)
        .set("X-Forwarded-For", "10.7.7.7")
        .send({ email: "up@mail.com", password: "password1" })
        .expect(200)
      expect(verifyMessages()).toHaveLength(1)

      await resend(guest).expect(204)

      expect(verifyMessages()).toHaveLength(2)
    })

    it("answers 401 without an access token", async () => {
      const response = await testApp.http.post("/auth/verification/resend").expect(401)

      expect((response.body as ApiErrorBody).code).toBe("SESSION_INVALID")
    })

    it("keeps working when the email cannot be sent", async () => {
      const session = await register()
      const sender = testApp.app.get<{ send: () => Promise<boolean> }>(EMAIL_SENDER)
      vi.spyOn(sender, "send").mockResolvedValue(false)

      await resend(session).expect(204)
    })
  })
})
