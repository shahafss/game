// A UUID v4 built on crypto.getRandomValues. crypto.randomUUID needs a secure context, and a phone
// that tests the game over the LAN (plain http) has none. Used for request ids and the device key.

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const UUID_BYTE_COUNT = 16
const VERSION_4_MASK = 0x0f
const VERSION_4_BITS = 0x40
const VARIANT_MASK = 0x3f
const VARIANT_BITS = 0x80

const toHex = (bytes: Uint8Array): string =>
  Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")

export const randomUuid = (): string => {
  const bytes = new Uint8Array(UUID_BYTE_COUNT)
  crypto.getRandomValues(bytes)
  bytes[6] = (bytes[6] & VERSION_4_MASK) | VERSION_4_BITS
  bytes[8] = (bytes[8] & VARIANT_MASK) | VARIANT_BITS
  const hex = toHex(bytes)
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

export const isUuid = (value: unknown): value is string =>
  typeof value === "string" && UUID_PATTERN.test(value)
