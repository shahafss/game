import { describe, it, expect } from "vitest"
import { messageFor } from "@/data/authMessages"
import type { AuthErrorKind } from "@/types/auth"

const GENERIC = "Something went wrong. Try again."

describe("messageFor for account deletion", () => {
  it("words a wrong password without mentioning the email", () => {
    expect(messageFor("INVALID_CREDENTIALS", "delete")).toBe("The password is incorrect.")
  })

  it("keeps every other text the same", () => {
    expect(messageFor("RATE_LIMITED", "delete")).toBe(messageFor("RATE_LIMITED"))
    expect(messageFor("INVALID_CREDENTIALS")).toBe("Email or password is incorrect.")
  })
})

describe("messageFor", () => {
  const cases: Array<[AuthErrorKind, string]> = [
    ["VALIDATION_FAILED", "Check the details you entered and try again."],
    ["offline", "You're offline. Connect to the internet and try again."],
    ["timeout", "Can't reach the server right now. Try again later."],
    ["unreachable", "Can't reach the server right now. Try again later."],
    ["disabled", "Accounts aren't available in this version."],
    ["INVALID_CREDENTIALS", "Email or password is incorrect."],
    ["EMAIL_TAKEN", "That email already has an account."],
    ["RATE_LIMITED", "Too many attempts. Wait a few minutes and try again."],
    ["SESSION_EXPIRED", "Your session expired. Sign in again."],
    ["SESSION_INVALID", "You've been signed out. Sign in again."],
    ["INTERNAL", GENERIC],
  ]

  it.each(cases)("maps %s to its text", (kind, text) => {
    expect(messageFor(kind)).toBe(text)
  })

  it.each<AuthErrorKind>(["TOKEN_EXPIRED", "NOT_GUEST"])(
    "falls back to the generic text for %s",
    (kind) => {
      expect(messageFor(kind)).toBe(GENERIC)
    }
  )
})
