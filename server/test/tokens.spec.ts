import { describe, expect, it } from "vitest"
import { generateToken, hashToken } from "../src/auth/tokens"

describe("tokens", () => {
  it("generates base64url of 32 random bytes", () => {
    expect(generateToken()).toMatch(/^[A-Za-z0-9_-]{43}$/)
  })

  it("generates different tokens", () => {
    expect(generateToken()).not.toBe(generateToken())
  })

  it("hashes to a deterministic 64-char lowercase hex SHA-256", () => {
    const hash = hashToken("some-token")
    expect(hash).toMatch(/^[0-9a-f]{64}$/)
    expect(hashToken("some-token")).toBe(hash)
    expect(hashToken("other-token")).not.toBe(hash)
  })
})
