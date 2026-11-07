import { describe, expect, it } from "vitest"
import { createRng, deriveSeed, fromState } from "@/data/rng"
import { createRunRandom, RUN_STREAM_NAMES } from "@/data/runRandom"

// Feature 007 T006 and T064 (research R3): the seeded generator behind every server-started run.
// The sfc32 expected values below were produced by the textbook sfc32 generator (the published
// reference: `t = a + b + counter; counter++`) with 12 warm-up draws, written in a scratch script
// that does not import rng.ts. `referenceSfc32` below is the same textbook code and is compared
// draw by draw with `createRng`. The deriveSeed values are pinned from the implementation of the
// design in R3 (FNV-1a over the label's UTF-8 bytes, mixed with the seed words through a
// splitmix32 finalizer); they are a regression lock, not an independent check. If any of these
// values change, saved runs and the server's replay of drops change too.

const SEED = "00112233445566778899aabbccddeeff"
const ZERO_SEED = "00000000000000000000000000000000"

/** Textbook sfc32 with the same seed layout (four big-endian hex words) and 12 warm-up draws. */
const referenceSfc32 = (seed: string): (() => number) => {
  let a = parseInt(seed.slice(0, 8), 16) | 0
  let b = parseInt(seed.slice(8, 16), 16) | 0
  let c = parseInt(seed.slice(16, 24), 16) | 0
  let d = parseInt(seed.slice(24, 32), 16) | 0
  const next = (): number => {
    const t = (((a + b) | 0) + d) | 0
    d = (d + 1) | 0
    a = b ^ (b >>> 9)
    b = (c + (c << 3)) | 0
    c = (c << 21) | (c >>> 11)
    c = (c + t) | 0
    return (t >>> 0) / 4294967296
  }
  for (let warmUp = 0; warmUp < 12; warmUp++) next()
  return next
}

const draw = (next: () => number, count: number): number[] =>
  Array.from({ length: count }, () => next())

describe("createRng", () => {
  it("gives the same sequence for the same seed", () => {
    expect(draw(createRng(SEED).next, 50)).toEqual(draw(createRng(SEED).next, 50))
  })

  it("gives different sequences for different seeds", () => {
    const other = "ffeeddccbbaa99887766554433221100"
    expect(draw(createRng(SEED).next, 5)).not.toEqual(draw(createRng(other).next, 5))
  })

  it("produces fixed first values (stable across runs)", () => {
    expect(draw(createRng(SEED).next, 4)).toEqual([
      0.11666528880596161, 0.7716983302962035, 0.37013086676597595, 0.9636023829225451,
    ])
    expect(draw(createRng(ZERO_SEED).next, 4)).toEqual([
      0.9396795427892357, 0.317481443984434, 0.03381406492553651, 0.1883028249721974,
    ])
  })

  it("matches the textbook sfc32 reference draw by draw", () => {
    for (const seed of [SEED, ZERO_SEED, "ffeeddccbbaa99887766554433221100"]) {
      expect(draw(createRng(seed).next, 1_000)).toEqual(draw(referenceSfc32(seed), 1_000))
    }
  })

  it("gives values in [0, 1)", () => {
    const { next } = createRng(SEED)
    for (const value of draw(next, 10_000)) {
      expect(value).toBeGreaterThanOrEqual(0)
      expect(value).toBeLessThan(1)
    }
  })

  it("has a mean of 0.5 within 0.02 over 10,000 draws", () => {
    const values = draw(createRng(SEED).next, 10_000)
    const mean = values.reduce((sum, value) => sum + value, 0) / values.length
    expect(Math.abs(mean - 0.5)).toBeLessThan(0.02)
  })

  it("works when next is detached from the generator (passed as a plain Rng)", () => {
    const { next } = createRng(SEED)
    const detached = next
    expect(detached()).toBe(0.11666528880596161)
  })

  it.each([
    "",
    "abc",
    "00112233445566778899aabbccddeef",
    "00112233445566778899aabbccddeeffaa",
    "zz112233445566778899aabbccddeeff",
  ])("rejects the invalid seed %j", (badSeed) => {
    expect(() => createRng(badSeed)).toThrow()
  })
})

describe("getState / fromState", () => {
  it("continues the identical sequence from a saved state", () => {
    const original = createRng(SEED)
    draw(original.next, 5)
    const saved = original.getState()

    const resumed = fromState(saved)

    expect(draw(resumed.next, 20)).toEqual(draw(original.next, 20))
  })

  it("exposes the 128-bit state as four 32-bit words", () => {
    const rng = createRng(SEED)
    draw(rng.next, 5)
    expect(rng.getState()).toEqual([2121730547, 1775474904, 1327500157, 3437096720])
  })

  it("survives a JSON round trip", () => {
    const original = createRng(SEED)
    draw(original.next, 7)
    const restored = fromState(JSON.parse(JSON.stringify(original.getState())))

    expect(draw(restored.next, 10)).toEqual(draw(original.next, 10))
  })

  it("does not change the generator when the state is read", () => {
    const rng = createRng(SEED)
    rng.getState()
    expect(rng.next()).toBe(0.11666528880596161)
  })
})

describe("fromState with malformed state", () => {
  it.each([
    ["too few words", [1, 2, 3]],
    ["too many words", [1, 2, 3, 4, 5]],
    ["an empty array", []],
    ["a NaN word", [1, 2, 3, Number.NaN]],
    ["an infinite word", [1, 2, Number.POSITIVE_INFINITY, 4]],
    ["a negative word", [1, 2, 3, -1]],
    ["a word above 32 bits", [1, 2, 3, 4_294_967_296]],
    ["a fractional word", [1, 2.5, 3, 4]],
    ["a string word", [1, 2, "3", 4]],
    ["null", null],
    ["an object", { 0: 1, 1: 2, 2: 3, 3: 4 }],
  ])("rejects %s", (_label, badState) => {
    expect(() => fromState(badState as never)).toThrow()
  })

  it("accepts the largest 32-bit unsigned word", () => {
    expect(() => fromState([0, 4_294_967_295, 0, 4_294_967_295])).not.toThrow()
  })
})

describe("deriveSeed", () => {
  it("is stable across runs (fixed expected values)", () => {
    expect(deriveSeed(SEED, "gear:3")).toBe("ecc849227dc9096657e9cdac2a52a759")
    expect(deriveSeed(SEED, "gear:4")).toBe("c4de55c047cf9a4ec89dd5eb4d0fefc4")
    expect(deriveSeed(SEED, "elite:3")).toBe("3067f26393bb5d40c37b0edefd25cd25")
    expect(deriveSeed(SEED, "chest:0")).toBe("4b45ee3739a04981b50d67a5b85eb5f0")
    expect(deriveSeed(SEED, "spawn")).toBe("22aa0e649964d46f86a27444dbb23e9d")
    expect(deriveSeed(ZERO_SEED, "gear:0")).toBe("78f302153e783dd70e4ea67e13386ba5")
  })

  it("hashes the label's UTF-8 bytes", () => {
    expect(deriveSeed(SEED, "é")).toBe("18308f2ed1570fb57951f421f0dcdf09")
  })

  it("differs per label", () => {
    const labels = ["gear:0", "gear:1", "gear:3", "elite:3", "chest:3", "spawn", "combat"]
    const seeds = labels.map((label) => deriveSeed(SEED, label))
    expect(new Set(seeds).size).toBe(labels.length)
  })

  it("differs per run seed for the same label", () => {
    expect(deriveSeed(SEED, "gear:3")).not.toBe(deriveSeed(ZERO_SEED, "gear:3"))
  })

  it("returns a valid 32-hex seed that createRng accepts", () => {
    const derived = deriveSeed(SEED, "gear:3")
    expect(derived).toMatch(/^[0-9a-f]{32}$/)
    expect(() => createRng(derived)).not.toThrow()
  })

  it("gives independent-looking streams for neighbouring labels", () => {
    expect(draw(createRng(deriveSeed(SEED, "gear:3")).next, 5)).not.toEqual(
      draw(createRng(deriveSeed(SEED, "gear:4")).next, 5)
    )
  })

  it("rejects an invalid run seed", () => {
    expect(() => deriveSeed("not-a-seed", "gear:0")).toThrow()
  })
})

describe("createRunRandom", () => {
  it("has the seven named streams, the two added by feature 011 last", () => {
    expect([...RUN_STREAM_NAMES].sort()).toEqual(
      [
        "combat",
        "dropChance",
        "effects",
        "levelup",
        "scrollDrops",
        "skills",
        "spawn",
        "stoneDrops",
      ].sort()
    )
    // Feature 012 T016 appends `scrollDrops` after the 011 streams (optional on restore, like them).
    expect(RUN_STREAM_NAMES.slice(-3)).toEqual(["stoneDrops", "effects", "scrollDrops"])
    expect(Object.keys(createRunRandom(SEED).streams).sort()).toEqual([...RUN_STREAM_NAMES].sort())
  })

  it("derives each stream from deriveSeed(seed, name)", () => {
    const runRandom = createRunRandom(SEED)
    for (const name of RUN_STREAM_NAMES) {
      const expected = createRng(deriveSeed(SEED, name))
      expect(draw(runRandom.streams[name], 5)).toEqual(draw(expected.next, 5))
    }
  })

  it("is deterministic for the same seed", () => {
    const first = createRunRandom(SEED)
    const second = createRunRandom(SEED)
    for (const name of RUN_STREAM_NAMES) {
      expect(draw(first.streams[name], 10)).toEqual(draw(second.streams[name], 10))
    }
  })

  it("keeps the streams independent: drawing from one does not move another", () => {
    const busy = createRunRandom(SEED)
    const untouched = createRunRandom(SEED)
    draw(busy.streams.spawn, 100)
    draw(busy.streams.combat, 100)

    expect(draw(busy.streams.levelup, 10)).toEqual(draw(untouched.streams.levelup, 10))
    expect(draw(busy.streams.dropChance, 10)).toEqual(draw(untouched.streams.dropChance, 10))
  })

  it("gives different streams different values", () => {
    const runRandom = createRunRandom(SEED)
    const firstValues = RUN_STREAM_NAMES.map((name) => runRandom.streams[name]())
    expect(new Set(firstValues).size).toBe(RUN_STREAM_NAMES.length)
  })

  it("restores a pre-011 snapshot: the 5 old streams continue, the newer ones start fresh", () => {
    const original = createRunRandom(SEED)
    for (const name of RUN_STREAM_NAMES) draw(original.streams[name], 9)
    const {
      stoneDrops: _stones,
      effects: _effects,
      scrollDrops: _scrolls,
      ...oldState
    } = original.snapshot()

    const resumed = createRunRandom(SEED)
    resumed.restore(JSON.parse(JSON.stringify(oldState)))

    const fresh = createRunRandom(SEED)
    for (const name of ["spawn", "combat", "levelup", "skills", "dropChance"] as const) {
      expect(draw(resumed.streams[name], 5)).toEqual(draw(original.streams[name], 5))
    }
    expect(draw(resumed.streams.stoneDrops, 5)).toEqual(draw(fresh.streams.stoneDrops, 5))
    expect(draw(resumed.streams.effects, 5)).toEqual(draw(fresh.streams.effects, 5))
    expect(draw(resumed.streams.scrollDrops, 5)).toEqual(draw(fresh.streams.scrollDrops, 5))
  })

  // Feature 012 T016: `scrollDrops` is optional on restore, like the 011 streams.
  it("restores a pre-012 snapshot: the 011 streams continue, scrollDrops starts fresh", () => {
    const original = createRunRandom(SEED)
    for (const name of RUN_STREAM_NAMES) draw(original.streams[name], 9)
    const { scrollDrops: _scrolls, ...oldState } = original.snapshot()

    const resumed = createRunRandom(SEED)
    resumed.restore(JSON.parse(JSON.stringify(oldState)))

    const fresh = createRunRandom(SEED)
    expect(draw(resumed.streams.stoneDrops, 5)).toEqual(draw(original.streams.stoneDrops, 5))
    expect(draw(resumed.streams.effects, 5)).toEqual(draw(original.streams.effects, 5))
    expect(draw(resumed.streams.scrollDrops, 5)).toEqual(draw(fresh.streams.scrollDrops, 5))
  })

  it("continues a saved scrollDrops stream exactly", () => {
    const original = createRunRandom(SEED)
    draw(original.streams.scrollDrops, 11)
    const saved = JSON.parse(JSON.stringify(original.snapshot()))

    const resumed = createRunRandom(SEED)
    resumed.restore(saved)

    expect(draw(resumed.streams.scrollDrops, 5)).toEqual(draw(original.streams.scrollDrops, 5))
  })

  it("still throws when an old stream is missing from the snapshot", () => {
    const { spawn: _spawn, ...withoutSpawn } = createRunRandom(SEED).snapshot()

    expect(() => createRunRandom(SEED).restore(withoutSpawn as never)).toThrow()
  })

  it("snapshots every stream", () => {
    const snapshot = createRunRandom(SEED).snapshot()
    expect(Object.keys(snapshot).sort()).toEqual([...RUN_STREAM_NAMES].sort())
  })

  it("restores a snapshot into a fresh instance and continues every stream identically", () => {
    const original = createRunRandom(SEED)
    for (const name of RUN_STREAM_NAMES) draw(original.streams[name], 13)
    const saved = JSON.parse(JSON.stringify(original.snapshot()))

    const resumed = createRunRandom(SEED)
    resumed.restore(saved)

    for (const name of RUN_STREAM_NAMES) {
      expect(draw(resumed.streams[name], 10)).toEqual(draw(original.streams[name], 10))
    }
  })

  it("keeps a stream function handed out before restore() working after it", () => {
    const original = createRunRandom(SEED)
    draw(original.streams.combat, 4)
    const saved = original.snapshot()

    const resumed = createRunRandom(SEED)
    const combatBeforeRestore = resumed.streams.combat
    resumed.restore(saved)

    expect(draw(combatBeforeRestore, 5)).toEqual(draw(original.streams.combat, 5))
  })

  it("rejects a malformed snapshot and leaves every stream untouched", () => {
    const runRandom = createRunRandom(SEED)
    const untouched = createRunRandom(SEED)
    const good = untouched.snapshot()
    const badStates = [
      { ...good, combat: [1, 2, 3] },
      { ...good, spawn: [1, 2, 3, Number.NaN] },
      { ...good, levelup: [1, 2, 3, -5] },
      { ...good, skills: undefined },
      { spawn: good.spawn },
    ]
    for (const badState of badStates) {
      expect(() => runRandom.restore(badState as never)).toThrow()
    }
    for (const name of RUN_STREAM_NAMES) {
      expect(draw(runRandom.streams[name], 5)).toEqual(draw(untouched.streams[name], 5))
    }
  })

  it("does not change the streams when a snapshot is taken", () => {
    const withSnapshot = createRunRandom(SEED)
    const without = createRunRandom(SEED)
    withSnapshot.snapshot()
    expect(draw(withSnapshot.streams.spawn, 5)).toEqual(draw(without.streams.spawn, 5))
  })

  it("rejects an invalid seed", () => {
    expect(() => createRunRandom("nope")).toThrow()
  })
})
