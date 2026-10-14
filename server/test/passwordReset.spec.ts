import { Logger } from "@nestjs/common"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { eq } from "drizzle-orm"
import { PASSWORD_HASHER } from "../src/auth/password"
import type { PasswordHasher } from "../src/auth/password"
import {
  renderInvalidLinkPage,
  renderPasswordChangedPage,
  renderResetFormPage,
} from "../src/auth/pages"
import { EmailTokensService } from "../src/auth/email-tokens.service"
import { PasswordResetService } from "../src/auth/password-reset.service"
import { emailTokens } from "../src/db/schema"
import { EMAIL_SENDER } from "../src/email/email-sender"
import type { EmailMessage, EmailSender } from "../src/email/email-sender"
import { createMovableClock } from "./helpers/fixtures"
import { fakeHasher } from "./helpers/fakeHasher"
import { createTestApp } from "./helpers/testApp"
import type { TestApp } from "./helpers/testApp"
import type { AccountResponse, TokenPairResponse } from "@/types/api"

const HOUR_MS = 3_600_000
const MINUTE_MS = 60_000
const EMAIL = "player@mail.com"
const OLD_PASSWORD = "password1"
const NEW_PASSWORD = "password1234"
const RESET_SUBJECT = "Reset your Gem Survivor password"
const EXPECTED_CSP =
  "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'"
const SETTLE_MS = 100

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, SETTLE_MS))

describe("password reset", () => {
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

  const resetMessages = (): EmailMessage[] =>
    testApp.outbox.filter((message) => message.subject === RESET_SUBJECT)

  const tokenFrom = (message: EmailMessage): string => {
    const match = /\/auth\/password-reset\?token=([\w-]+)/.exec(message.text)
    if (!match) throw new Error("No reset link in the message")
    return match[1]
  }

  const register = async (email = EMAIL, password = OLD_PASSWORD): Promise<TokenPairResponse> => {
    const response = await testApp.http
      .post("/auth/register")
      .set("X-Forwarded-For", "10.9.9.9")
      .send({ email, password })
      .expect(201)
    return response.body as TokenPairResponse
  }

  const login = (password: string, email = EMAIL) =>
    testApp.http.post("/auth/login").set("X-Forwarded-For", "10.8.8.8").send({ email, password })

  const requestReset = (email: string = EMAIL, forwardedFor = "10.0.0.1") =>
    testApp.http
      .post("/auth/password-reset/request")
      .set("X-Forwarded-For", forwardedFor)
      .send({ email })

  // Requests a reset for the registered account and returns the raw token from the email.
  const requestToken = async (): Promise<string> => {
    const before = resetMessages().length
    await requestReset().expect(202)
    await vi.waitFor(() => expect(resetMessages()).toHaveLength(before + 1))
    return tokenFrom(resetMessages()[before])
  }

  const getPage = (token: string) => testApp.http.get("/auth/password-reset").query({ token })

  const postReset = (body: Record<string, unknown>) =>
    testApp.http.post("/auth/password-reset").type("form").send(body)

  const expectPageHeaders = (response: { headers: Record<string, unknown> }) => {
    expect(String(response.headers["content-type"])).toMatch(/^text\/html; charset=utf-8/)
    expect(response.headers["cache-control"]).toBe("no-store")
    expect(response.headers["referrer-policy"]).toBe("no-referrer")
    expect(response.headers["content-security-policy"]).toBe(EXPECTED_CSP)
  }

  describe("POST /auth/password-reset/request", () => {
    it("answers 202 {} for a registered and an unknown email before any send completes", async () => {
      await register()
      const sender = testApp.app.get<EmailSender>(EMAIL_SENDER)
      const realSend = sender.send.bind(sender)
      let release: () => void = () => {}
      const gate = new Promise<void>((resolve) => {
        release = resolve
      })
      // The token issue and the send stay pending until the test lets them go.
      sender.send = async (message) => {
        await gate
        return realSend(message)
      }
      const tokens = testApp.app.get(EmailTokensService)
      const realIssue = tokens.issue.bind(tokens)
      tokens.issue = async (accountId, purpose) => {
        await gate
        return realIssue(accountId, purpose)
      }

      const known = await requestReset(EMAIL).expect(202)
      const unknown = await requestReset("nobody@mail.com").expect(202)

      expect(known.body).toEqual({})
      expect(unknown.body).toEqual(known.body)
      expect(resetMessages()).toHaveLength(0)

      release()
      await vi.waitFor(() => expect(resetMessages()).toHaveLength(1))
      await settle()
      expect(resetMessages()).toHaveLength(1)
      expect(resetMessages()[0].to).toBe(EMAIL)
      expect(resetMessages()[0].text).toContain("http://localhost:3000/auth/password-reset?token=")
    })

    it("normalizes the email before the lookup", async () => {
      await register()

      await requestReset("  PLAYER@Mail.com ").expect(202)

      await vi.waitFor(() => expect(resetMessages()).toHaveLength(1))
    })

    it("sends nothing and creates no token for an unknown email", async () => {
      await requestReset("nobody@mail.com").expect(202)
      await settle()

      expect(resetMessages()).toHaveLength(0)
      expect(await testApp.db.select().from(emailTokens)).toHaveLength(0)
    })

    it("invalidates the first link when a second one is requested", async () => {
      await register()
      const first = await requestToken()
      const second = await requestToken()

      expect(second).not.toBe(first)
      const stale = await postReset({ token: first, password: NEW_PASSWORD }).expect(200)
      expect(stale.text).toContain("no longer valid")
      const fresh = await postReset({ token: second, password: NEW_PASSWORD }).expect(200)
      expect(fresh.text).toContain("Password changed")
    })

    it("answers the 4th request in an hour with 202, sends nothing and changes no token", async () => {
      await register()
      let token = ""
      for (let attempt = 0; attempt < 3; attempt++) token = await requestToken()

      await requestReset().expect(202)
      await settle()

      expect(resetMessages()).toHaveLength(3)
      // The previous link still works: no token was issued or invalidated.
      const response = await postReset({ token, password: NEW_PASSWORD }).expect(200)
      expect(response.text).toContain("Password changed")
    })

    it("counts requests for an email with no account toward its cap", async () => {
      for (let attempt = 0; attempt < 3; attempt++) {
        await requestReset().expect(202)
        await settle()
      }
      await register()

      await requestReset().expect(202)
      await settle()

      expect(resetMessages()).toHaveLength(0)
      expect(await testApp.db.select().from(emailTokens)).toHaveLength(
        // The registration's verification token only.
        1
      )
      const resetTokens = await testApp.db
        .select()
        .from(emailTokens)
        .where(eq(emailTokens.purpose, "reset_password"))
      expect(resetTokens).toHaveLength(0)
    })

    it("starts a new cap window after an hour", async () => {
      await register()
      for (let attempt = 0; attempt < 3; attempt++) await requestToken()
      await requestReset().expect(202)
      await settle()
      expect(resetMessages()).toHaveLength(3)

      time.advanceMs(HOUR_MS + MINUTE_MS)
      await requestReset().expect(202)

      await vi.waitFor(() => expect(resetMessages()).toHaveLength(4))
    })

    it("rate limits the 11th request from one IP within an hour", async () => {
      for (let attempt = 0; attempt < 10; attempt++) {
        await requestReset(`user${attempt}@mail.com`, "10.1.1.1").expect(202)
      }

      const response = await requestReset("late@mail.com", "10.1.1.1").expect(429)

      expect(response.body).toMatchObject({ code: "RATE_LIMITED" })
      expect(Number(response.headers["retry-after"])).toBeGreaterThan(0)
    })

    it.each([
      ["a bad email", "not-an-email"],
      ["an address with no dot after the @", "a@b"],
      ["a non-string email", 123],
    ])("rejects %s with 400", async (_label, email) => {
      const response = await testApp.http
        .post("/auth/password-reset/request")
        .send({ email })
        .expect(400)

      expect(response.body).toMatchObject({ code: "VALIDATION_FAILED" })
    })

    it("rejects an unknown field", async () => {
      await testApp.http
        .post("/auth/password-reset/request")
        .send({ email: EMAIL, extra: true })
        .expect(400)
    })

    it("still answers 202 and logs only the error description when the sender throws", async () => {
      await register()
      const logged: string[] = []
      vi.spyOn(Logger.prototype, "error").mockImplementation((message: unknown) => {
        logged.push(String(message))
      })
      testApp.app.get<EmailSender>(EMAIL_SENDER).send = async () => {
        throw new Error(`smtp down for ${EMAIL}`)
      }

      await requestReset().expect(202)

      await vi.waitFor(() => expect(logged).toHaveLength(1))
      expect(logged[0]).toContain("Error")
      expect(logged[0]).not.toContain(EMAIL)
    })
  })

  describe("GET /auth/password-reset", () => {
    it("renders the form with the security headers and does not consume the token", async () => {
      await register()
      const token = await requestToken()

      const first = await getPage(token).expect(200)
      await getPage(token).expect(200)

      expectPageHeaders(first)
      expect(first.text).toContain('<form method="post" action="/auth/password-reset">')
      expect(first.text).toContain(`<input type="hidden" name="token" value="${token}">`)
      expect(first.text).toMatch(/<input[^>]*type="password"[^>]*minlength="8"/)
      const posted = await postReset({ token, password: NEW_PASSWORD }).expect(200)
      expect(posted.text).toContain("Password changed")
    })

    it("renders the no longer valid page for unknown and expired tokens", async () => {
      await register()
      const token = await requestToken()

      const unknown = await getPage("A".repeat(43)).expect(200)
      time.advanceMs(HOUR_MS + MINUTE_MS)
      const expired = await getPage(token).expect(200)

      for (const response of [unknown, expired]) {
        expectPageHeaders(response)
        expect(response.text).toContain("no longer valid")
        expect(response.text).not.toContain("<form")
      }
    })

    it("renders HTML for a missing, repeated or hostile token", async () => {
      const missing = await testApp.http.get("/auth/password-reset").expect(200)
      const repeated = await testApp.http.get("/auth/password-reset?token=a&token=b").expect(200)
      const hostile = await getPage('"><script>alert(1)</script>').expect(200)

      for (const response of [missing, repeated, hostile]) {
        expectPageHeaders(response)
        expect(response.text).toContain("no longer valid")
        expect(response.text).not.toContain("<script>")
      }
    })
  })

  describe("POST /auth/password-reset", () => {
    it("changes the password and renders the Password changed page", async () => {
      await register()
      const token = await requestToken()

      const response = await postReset({ token, password: NEW_PASSWORD }).expect(200)

      expectPageHeaders(response)
      expect(response.text).toContain("Password changed")
      await login(OLD_PASSWORD).expect(401)
      await login(NEW_PASSWORD).expect(200)
    })

    it("signs out every session at once and verifies the email", async () => {
      const registered = await register()
      const second = (await login(OLD_PASSWORD).expect(200)).body as TokenPairResponse
      const token = await requestToken()
      expect(registered.account.emailVerified).toBe(false)

      await postReset({ token, password: NEW_PASSWORD }).expect(200)

      // No clock advance: the revocation list stops the access tokens immediately (SC-011).
      for (const session of [registered, second]) {
        const me = await testApp.http
          .get("/auth/me")
          .set("Authorization", `Bearer ${session.accessToken}`)
          .expect(401)
        expect(me.body).toMatchObject({ code: "SESSION_INVALID" })
        const refresh = await testApp.http
          .post("/auth/refresh")
          .send({ refreshToken: session.refreshToken })
          .expect(401)
        expect(refresh.body).toMatchObject({ code: "SESSION_INVALID" })
      }

      // Same second, fixed clock: the new session works (revocation is by sid, not by iat).
      const fresh = (await login(NEW_PASSWORD).expect(200)).body as TokenPairResponse
      const me = await testApp.http
        .get("/auth/me")
        .set("Authorization", `Bearer ${fresh.accessToken}`)
        .expect(200)
      expect((me.body as AccountResponse).account.emailVerified).toBe(true)
    })

    it("renders the no longer valid page when the link is reused", async () => {
      await register()
      const token = await requestToken()
      await postReset({ token, password: NEW_PASSWORD }).expect(200)

      const reused = await postReset({ token, password: "another-password" }).expect(200)

      expect(reused.text).toContain("no longer valid")
      await login("another-password").expect(401)
      await login(NEW_PASSWORD).expect(200)
    })

    it("renders the no longer valid page for an expired and for an unknown token", async () => {
      await register()
      const token = await requestToken()
      const unknown = await postReset({ token: "B".repeat(43), password: NEW_PASSWORD }).expect(200)
      time.advanceMs(61 * MINUTE_MS)

      const expired = await postReset({ token, password: NEW_PASSWORD }).expect(200)

      expect(unknown.text).toContain("no longer valid")
      expect(expired.text).toContain("no longer valid")
      await login(OLD_PASSWORD).expect(200)
    })

    it("renders the form again with an error for a short password and keeps the token", async () => {
      await register()
      const token = await requestToken()

      const response = await postReset({ token, password: "short" }).expect(200)

      expectPageHeaders(response)
      expect(response.text).toContain("<form")
      expect(response.text).toContain("at least 8 characters")
      expect(response.text).toContain(`value="${token}"`)
      const rows = await testApp.db
        .select({ usedAt: emailTokens.usedAt })
        .from(emailTokens)
        .where(eq(emailTokens.purpose, "reset_password"))
      expect(rows.every((row) => row.usedAt === null)).toBe(true)
      const retry = await postReset({ token, password: NEW_PASSWORD }).expect(200)
      expect(retry.text).toContain("Password changed")
    })

    it("rejects a password over 128 characters with the form and an error", async () => {
      await register()
      const token = await requestToken()

      const response = await postReset({ token, password: "p".repeat(129) }).expect(200)

      expect(response.text).toContain("<form")
      expect(response.text).toContain("128")
    })

    it("ignores an unknown extra form field", async () => {
      await register()
      const token = await requestToken()

      const response = await postReset({ token, password: NEW_PASSWORD, extra: "x" }).expect(200)

      expect(response.text).toContain("Password changed")
    })

    it("always answers HTML: no body, no token, no password, wrong types, JSON body", async () => {
      await register()
      const token = await requestToken()
      const responses = [
        await testApp.http.post("/auth/password-reset").expect(200),
        await postReset({ password: NEW_PASSWORD }).expect(200),
        await postReset({ token }).expect(200),
        await postReset({ token: [token, token], password: NEW_PASSWORD }).expect(200),
        await testApp.http
          .post("/auth/password-reset")
          .send({ token: 5, password: { a: 1 } })
          .expect(200),
      ]

      for (const response of responses) {
        expectPageHeaders(response)
        expect(response.text.startsWith("<!doctype html>")).toBe(true)
      }
      // The missing password re-rendered the form for the valid token, and nothing was consumed.
      expect(responses[2].text).toContain("<form")
      const ok = await postReset({ token, password: NEW_PASSWORD }).expect(200)
      expect(ok.text).toContain("Password changed")
    })

    it("answers HTML for a JSON string body, malformed JSON and an oversized form", async () => {
      const responses = [
        await testApp.http
          .post("/auth/password-reset")
          .set("Content-Type", "application/json")
          .send('"abc"'),
        await testApp.http
          .post("/auth/password-reset")
          .set("Content-Type", "application/json")
          .send("{bad"),
        await testApp.http
          .post("/auth/password-reset")
          .type("form")
          .send({ token: "t".repeat(200_000), password: NEW_PASSWORD }),
      ]

      for (const response of responses) {
        expect(response.status).toBe(200)
        expectPageHeaders(response)
        expect(response.text).toContain("no longer valid")
      }
    })

    it("answers HTML for malformed JSON on a mixed-case path", async () => {
      const response = await testApp.http
        .post("/AUTH/Password-Reset")
        .set("Content-Type", "application/json")
        .send("{bad")

      expect(response.status).toBe(200)
      expectPageHeaders(response)
      expect(response.text).toContain("no longer valid")
    })

    it("answers a generic HTML page with a 500 when a handler throws", async () => {
      const service = testApp.app.get(PasswordResetService)
      vi.spyOn(service, "isTokenUsable").mockRejectedValue(new Error("db down"))
      vi.spyOn(service, "resetPassword").mockRejectedValue(new Error("db down"))
      const token = "A".repeat(43)

      const responses = [await getPage(token), await postReset({ token, password: NEW_PASSWORD })]

      for (const response of responses) {
        expect(response.status).toBe(500)
        expectPageHeaders(response)
        expect(response.text).toContain("Something went wrong")
        expect(response.text.startsWith("<!doctype html>")).toBe(true)
      }
    })

    it("keeps JSON errors for the request route", async () => {
      const response = await testApp.http
        .post("/auth/password-reset/request")
        .set("Content-Type", "application/json")
        .send("{bad")
        .expect(400)

      expect(response.body).toMatchObject({ code: "VALIDATION_FAILED" })
    })

    it("is not rate limited by the throttler", async () => {
      for (let attempt = 0; attempt < 130; attempt++) {
        await testApp.http.get("/auth/password-reset").query({ token: "x" }).expect(200)
      }
    })
  })

  describe("page rendering", () => {
    const hostile = "\"><script>alert(1)</script>&'`"

    it("escapes every interpolated value", () => {
      const pages = [
        renderResetFormPage({ token: hostile, error: hostile }),
        renderPasswordChangedPage(),
        renderInvalidLinkPage(),
      ]

      for (const page of pages) {
        expect(page).not.toContain("<script>")
        expect(page).not.toContain("alert(1)</script>")
      }
      expect(pages[0]).toContain("&quot;&gt;&lt;script&gt;")
    })

    it("contains no script element or event handler", () => {
      const page = renderResetFormPage({ token: "abc", error: null })

      expect(page).not.toMatch(/<script|\son\w+=/i)
    })
  })
})
