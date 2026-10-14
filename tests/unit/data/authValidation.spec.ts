import { describe, it, expect } from "vitest"
import {
  validateCredentials,
  normalizeEmail,
  PASSWORD_MIN_LENGTH,
  PASSWORD_MAX_LENGTH,
  EMAIL_MAX_LENGTH,
} from "@/data/authValidation"

describe("authValidation constants", () => {
  it("exports the documented limits", () => {
    expect(PASSWORD_MIN_LENGTH).toBe(8)
    expect(PASSWORD_MAX_LENGTH).toBe(128)
    expect(EMAIL_MAX_LENGTH).toBe(254)
  })
})

describe("normalizeEmail", () => {
  it("trims and lower-cases", () => {
    expect(normalizeEmail(" Player@Mail.com ")).toBe("player@mail.com")
  })
})

describe("validateCredentials", () => {
  it("flags an address without @ and domain", () => {
    expect(validateCredentials("x", "password1")).toEqual({ email: "invalid" })
  })

  it("flags an address longer than the limit", () => {
    const longEmail = `${"a".repeat(EMAIL_MAX_LENGTH)}@mail.com`
    expect(validateCredentials(longEmail, "password1")).toEqual({ email: "invalid" })
  })

  it("flags a 7-character password as too short", () => {
    expect(validateCredentials("player@mail.com", "1234567")).toEqual({ password: "too-short" })
  })

  it("accepts an 8-character and a 128-character password", () => {
    expect(validateCredentials("player@mail.com", "12345678")).toEqual({})
    expect(validateCredentials("player@mail.com", "a".repeat(128))).toEqual({})
  })

  it("flags a 129-character password as too long", () => {
    expect(validateCredentials("player@mail.com", "a".repeat(129))).toEqual({
      password: "too-long",
    })
  })

  it("reports both fields at once", () => {
    expect(validateCredentials("x", "1")).toEqual({ email: "invalid", password: "too-short" })
  })

  it("normalizes the email before checking it", () => {
    expect(validateCredentials("  Player@Mail.com ", "password1")).toEqual({})
  })

  it("returns an empty object for valid input", () => {
    expect(validateCredentials("player@mail.com", "password1")).toEqual({})
  })
})
