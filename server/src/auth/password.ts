import { randomBytes, scrypt, timingSafeEqual } from "node:crypto"

const COST = 32768
const BLOCK_SIZE = 8
const PARALLELISM = 1
const KEY_LENGTH = 64
const SALT_BYTES = 16
const MAX_MEMORY_BYTES = 64 * 1024 * 1024

function deriveKey(
  password: string,
  salt: Buffer,
  cost: number,
  blockSize: number,
  parallelism: number
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(
      password,
      salt,
      KEY_LENGTH,
      { N: cost, r: blockSize, p: parallelism, maxmem: MAX_MEMORY_BYTES },
      (error, derivedKey) => (error ? reject(error) : resolve(derivedKey))
    )
  })
}

/** Format: scrypt$N$r$p$salt$hash (salt and hash are base64). */
export async function hashPassword(plain: string): Promise<string> {
  const salt = randomBytes(SALT_BYTES)
  const key = await deriveKey(plain, salt, COST, BLOCK_SIZE, PARALLELISM)
  return `scrypt$${COST}$${BLOCK_SIZE}$${PARALLELISM}$${salt.toString("base64")}$${key.toString("base64")}`
}

export async function verifyPassword(plain: string, stored: string): Promise<boolean> {
  const parts = stored.split("$")
  if (parts.length !== 6 || parts[0] !== "scrypt") return false
  const [, rawCost, rawBlockSize, rawParallelism, rawSalt, rawHash] = parts
  const cost = Number(rawCost)
  const blockSize = Number(rawBlockSize)
  const parallelism = Number(rawParallelism)
  if (![cost, blockSize, parallelism].every((value) => Number.isInteger(value) && value > 0)) {
    return false
  }
  const salt = Buffer.from(rawSalt, "base64")
  const expected = Buffer.from(rawHash, "base64")
  if (salt.length === 0 || expected.length !== KEY_LENGTH) return false
  try {
    const actual = await deriveKey(plain, salt, cost, blockSize, parallelism)
    return timingSafeEqual(actual, expected)
  } catch {
    return false
  }
}

/**
 * A well-formed hash nobody knows the password for. Verifying against it costs the same as a real
 * check, so unknown-email logins take as long as wrong-password ones.
 */
export const DUMMY_PASSWORD_HASH =
  "scrypt$32768$8$1$AAECAwQFBgcICQoLDA0ODw==$WlpaWlpaWlpaWlpaWlpaWlpaWlpaWlpaWlpaWlpaWlpaWlpaWlpaWlpaWlpaWlpaWlpaWlpaWlpaWlpaWlpaWg=="

export const PASSWORD_HASHER = Symbol("PASSWORD_HASHER")

/** The injectable face of this file: services use it instead of importing the functions. */
export interface PasswordHasher {
  hash: (plain: string) => Promise<string>
  verify: (plain: string, stored: string) => Promise<boolean>
}

/** A fresh object per application, so a test can replace its methods without leaking. */
export const createPasswordHasher = (): PasswordHasher => ({
  hash: hashPassword,
  verify: verifyPassword,
})
