import { createHash, randomBytes } from "node:crypto"

const TOKEN_BYTES = 32

/** Opaque random token (refresh and email tokens): base64url of 32 random bytes. */
export function generateToken(): string {
  return randomBytes(TOKEN_BYTES).toString("base64url")
}

/** Lowercase hex SHA-256; only this hash is ever stored. */
export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex")
}
