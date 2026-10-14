import { Logger } from "@nestjs/common"
import { Test } from "@nestjs/testing"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  ConsoleEmailSender,
  EMAIL_SENDER,
  InMemoryEmailSender,
  ResendEmailSender,
} from "../src/email/email-sender"
import type { EmailMessage } from "../src/email/email-sender"
import { EmailModule, createEmailSender } from "../src/email/email.module"
import { buildResetEmail, buildVerifyEmail } from "../src/email/templates"
import { CONFIG } from "../src/config/config"
import { ConfigModule } from "../src/config/config.module"
import { TEST_CONFIG } from "./helpers/testApp"

const MESSAGE: EmailMessage = {
  to: "player@example.com",
  subject: "Confirm your Gem Survivor email",
  text: "Open https://api.example.com/auth/verify-email?token=SECRETTOKEN",
  html: "<p>Open the link</p>",
}

describe("email", () => {
  const logged: string[] = []

  beforeEach(() => {
    logged.length = 0
    for (const method of ["log", "warn", "error", "debug", "verbose", "fatal"] as const) {
      vi.spyOn(Logger.prototype, method).mockImplementation((...args: unknown[]) => {
        logged.push(
          args.map((arg) => (typeof arg === "string" ? arg : JSON.stringify(arg))).join(" ")
        )
      })
    }
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  describe("ResendEmailSender", () => {
    it("posts to the Resend API once with the key, sender and message", async () => {
      const fetchFn = vi.fn(async () => new Response("{}", { status: 200 }))
      const sender = new ResendEmailSender("re_key", "Gem <noreply@example.com>", fetchFn)

      await expect(sender.send(MESSAGE)).resolves.toBe(true)

      expect(fetchFn).toHaveBeenCalledTimes(1)
      const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit]
      expect(url).toBe("https://api.resend.com/emails")
      expect(init.method).toBe("POST")
      const headers = new Headers(init.headers)
      expect(headers.get("authorization")).toBe("Bearer re_key")
      expect(headers.get("content-type")).toBe("application/json")
      expect(JSON.parse(String(init.body))).toEqual({
        from: "Gem <noreply@example.com>",
        to: ["player@example.com"],
        subject: MESSAGE.subject,
        text: MESSAGE.text,
        html: MESSAGE.html,
      })
    })

    it("resolves false on a non-2xx response and logs neither the address nor the link", async () => {
      const fetchFn = vi.fn(
        async () => new Response("rejected player@example.com", { status: 422 })
      )
      const sender = new ResendEmailSender("re_key", "noreply@example.com", fetchFn)

      await expect(sender.send(MESSAGE)).resolves.toBe(false)

      const output = logged.join("\n")
      expect(output).not.toContain("player@example.com")
      expect(output).not.toContain("SECRETTOKEN")
    })

    it("resolves false when fetch throws and logs neither the address nor the link", async () => {
      const fetchFn = vi.fn(async () => {
        throw new Error("network down for player@example.com SECRETTOKEN")
      })
      const sender = new ResendEmailSender("re_key", "noreply@example.com", fetchFn)

      await expect(sender.send(MESSAGE)).resolves.toBe(false)

      const output = logged.join("\n")
      expect(output).not.toContain("player@example.com")
      expect(output).not.toContain("SECRETTOKEN")
    })
  })

  it("ConsoleEmailSender logs the text body and resolves true", async () => {
    await expect(new ConsoleEmailSender().send(MESSAGE)).resolves.toBe(true)
    expect(logged.join("\n")).toContain("SECRETTOKEN")
  })

  it("InMemoryEmailSender records messages in the outbox", async () => {
    const sender = new InMemoryEmailSender()
    await expect(sender.send(MESSAGE)).resolves.toBe(true)
    expect(sender.outbox).toEqual([MESSAGE])
  })

  describe("EmailModule", () => {
    async function senderFor(mode: "resend" | "console"): Promise<unknown> {
      const moduleRef = await Test.createTestingModule({ imports: [ConfigModule, EmailModule] })
        .overrideProvider(CONFIG)
        .useValue({
          ...TEST_CONFIG,
          email:
            mode === "resend"
              ? { mode, resendApiKey: "re_key", from: "noreply@example.com" }
              : { mode, resendApiKey: null, from: null },
        })
        .compile()
      return moduleRef.get(EMAIL_SENDER)
    }

    it("picks the Resend sender when email.mode is resend", async () => {
      expect(await senderFor("resend")).toBeInstanceOf(ResendEmailSender)
    })

    it("refuses to start in resend mode without a key or sender", async () => {
      expect(() =>
        createEmailSender({
          ...TEST_CONFIG,
          email: { mode: "resend", resendApiKey: null, from: "noreply@example.com" },
        })
      ).toThrow("RESEND_API_KEY")
      expect(() =>
        createEmailSender({
          ...TEST_CONFIG,
          email: { mode: "resend", resendApiKey: "re_key", from: null },
        })
      ).toThrow("EMAIL_FROM")
    })

    it("picks the console sender otherwise", async () => {
      expect(await senderFor("console")).toBeInstanceOf(ConsoleEmailSender)
    })
  })

  describe("templates", () => {
    const LINK = "https://api.example.com/auth/verify-email?token=abc"

    it("builds the verification email", () => {
      const email = buildVerifyEmail(LINK)
      expect(email.subject).toBe("Confirm your Gem Survivor email")
      expect(email.text).toContain(LINK)
      expect(email.html).toContain(LINK)
      expect(email.text).toContain("24 hours")
      expect(email.text).toContain("If this wasn't you, you can ignore this email.")
    })

    it("builds the reset email", () => {
      const link = "https://api.example.com/auth/password-reset?token=abc"
      const email = buildResetEmail(link)
      expect(email.subject).toBe("Reset your Gem Survivor password")
      expect(email.text).toContain(link)
      expect(email.html).toContain(link)
      expect(email.text).toContain("1 hour")
      expect(email.text).toContain("If you didn't ask for this, you can ignore this email.")
    })
  })
})
