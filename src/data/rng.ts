// Seeded random numbers (feature 007, research R3). Pure and dependency-free: the server and the
// game both import this file, so the same seed gives the same numbers on both sides.

/** The only random source the rule functions take: any function that returns a number in [0, 1). */
export type Rng = () => number

/** The 128-bit generator state as four 32-bit words (sfc32). Plain numbers, so JSON keeps it. */
export type RngState = readonly [number, number, number, number]

export interface SeededRng {
  /** Next value in [0, 1). A closure, so it can be passed around as a plain `Rng`. */
  readonly next: Rng
  getState: () => RngState
}

const SEED_PATTERN = /^[0-9a-f]{32}$/
const WARM_UP_DRAWS = 12
const UINT32_RANGE = 4_294_967_296
const MAX_UINT32 = UINT32_RANGE - 1
const STATE_WORD_COUNT = 4
const GOLDEN_RATIO_INCREMENT = 0x9e3779b9
const FNV_OFFSET_BASIS = 0x811c9dc5
const FNV_PRIME = 0x01000193
const labelEncoder = new TextEncoder()

const seedToWords = (seed: string): [number, number, number, number] => {
  if (!SEED_PATTERN.test(seed)) {
    throw new Error("A seed must be 32 lowercase hex characters")
  }
  return [
    parseInt(seed.slice(0, 8), 16) >>> 0,
    parseInt(seed.slice(8, 16), 16) >>> 0,
    parseInt(seed.slice(16, 24), 16) >>> 0,
    parseInt(seed.slice(24, 32), 16) >>> 0,
  ]
}

const wordsToSeed = (words: readonly number[]): string =>
  words.map((word) => (word >>> 0).toString(16).padStart(8, "0")).join("")

/** Throws unless `state` is exactly four finite, whole 32-bit unsigned numbers. */
export const assertValidRngState: (state: unknown) => asserts state is RngState = (state) => {
  const isValid =
    Array.isArray(state) &&
    state.length === STATE_WORD_COUNT &&
    state.every(
      (word) =>
        typeof word === "number" && Number.isInteger(word) && word >= 0 && word <= MAX_UINT32
    )
  if (!isValid) {
    throw new Error("A generator state must be four 32-bit unsigned whole numbers")
  }
}

/** sfc32 over the given state. Mutates its own copy of the state, never the caller's. */
const sfc32 = (initial: RngState): SeededRng => {
  let a = initial[0] | 0
  let b = initial[1] | 0
  let c = initial[2] | 0
  let d = initial[3] | 0

  const next: Rng = () => {
    const t = (((a + b) | 0) + d) | 0
    d = (d + 1) | 0
    a = b ^ (b >>> 9)
    b = (c + (c << 3)) | 0
    c = (c << 21) | (c >>> 11)
    c = (c + t) | 0
    return (t >>> 0) / UINT32_RANGE
  }

  return { next, getState: () => [a >>> 0, b >>> 0, c >>> 0, d >>> 0] }
}

/** A generator for a 32-hex seed. The first draws are discarded so weak seeds still mix well. */
export const createRng = (seed: string): SeededRng => {
  const rng = sfc32(seedToWords(seed))
  for (let draw = 0; draw < WARM_UP_DRAWS; draw++) rng.next()
  return rng
}

/**
 * Continues a generator exactly where `getState()` left it (no warm-up). Throws on a malformed
 * state, because a restored run must never continue from a half-valid generator.
 */
export const fromState = (state: RngState): SeededRng => {
  assertValidRngState(state)
  return sfc32(state)
}

const hashLabel = (label: string): number => {
  let hash = FNV_OFFSET_BASIS
  for (const byte of labelEncoder.encode(label)) {
    hash ^= byte
    hash = Math.imul(hash, FNV_PRIME)
  }
  return hash >>> 0
}

const finalizeWord = (word: number): number => {
  let mixed = Math.imul(word ^ (word >>> 16), 0x85ebca6b)
  mixed = Math.imul(mixed ^ (mixed >>> 13), 0xc2b2ae35)
  return (mixed ^ (mixed >>> 16)) >>> 0
}

/**
 * An independent 32-hex seed for `label` (for example `"gear:3"`): FNV-1a over the label's UTF-8
 * bytes, mixed with each word of the run seed through a splitmix32 finalizer.
 */
export const deriveSeed = (seed: string, label: string): string => {
  const seedWords = seedToWords(seed)
  let state = hashLabel(label)
  const derivedWords: number[] = []
  for (const seedWord of seedWords) {
    state = ((state ^ seedWord) + GOLDEN_RATIO_INCREMENT) >>> 0
    derivedWords.push(finalizeWord(state))
  }
  return wordsToSeed(derivedWords)
}
