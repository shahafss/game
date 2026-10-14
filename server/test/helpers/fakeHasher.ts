import type { PasswordHasher } from "../../src/auth/password"

// A cheap, reversible stand-in for scrypt. Real hashing stays covered by password.spec.ts. Any
// real scrypt string (such as DUMMY_PASSWORD_HASH) never matches, like a real mismatch.
export const fakeHasher: PasswordHasher = {
  hash: async (plain) => `fake$${plain}`,
  verify: async (plain, stored) => stored === `fake$${plain}`,
}
