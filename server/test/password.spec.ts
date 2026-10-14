import { describe, expect, it } from "vitest"
import { DUMMY_PASSWORD_HASH, hashPassword, verifyPassword } from "../src/auth/password"

describe("password hashing", () => {
  it("stores scrypt$N$r$p$salt$hash", async () => {
    const stored = await hashPassword("correct horse")
    expect(stored).toMatch(/^scrypt\$32768\$8\$1\$[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+$/)
  })

  it("produces different hashes for the same password (salt)", async () => {
    expect(await hashPassword("same password")).not.toBe(await hashPassword("same password"))
  })

  it("verifies the right password and rejects a wrong one", async () => {
    const stored = await hashPassword("right password")
    expect(await verifyPassword("right password", stored)).toBe(true)
    expect(await verifyPassword("wrong password", stored)).toBe(false)
  })

  it("returns false without throwing for a malformed stored string", async () => {
    expect(await verifyPassword("x", "")).toBe(false)
    expect(await verifyPassword("x", "not-a-hash")).toBe(false)
    expect(await verifyPassword("x", "scrypt$32768$8$1$only-salt")).toBe(false)
    expect(await verifyPassword("x", "scrypt$abc$8$1$AAAA$BBBB")).toBe(false)
  })

  it("never verifies against DUMMY_PASSWORD_HASH", async () => {
    expect(await verifyPassword("anything", DUMMY_PASSWORD_HASH)).toBe(false)
    expect(await verifyPassword("", DUMMY_PASSWORD_HASH)).toBe(false)
  })
})
