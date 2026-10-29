import { createRng, deriveSeed } from "@/data/rng"
import type { Rng } from "@/data/rng"
import { createRunRandom } from "@/data/runRandom"
import type { MidRunSnapshot } from "@/types/save"

/** A valid run seed (32 lowercase hex characters) for specs that need one. */
export const TEST_RUN_SEED = "00112233445566778899aabbccddeeff"

/**
 * The random fields every `MidRunSnapshot` carries (feature 007, R3): fresh stream states and
 * drop counters at 0. Spread it into a snapshot fixture.
 */
export const buildRunRandomFields = (
  seed: string = TEST_RUN_SEED
): Pick<
  MidRunSnapshot,
  "rngState" | "nextGearDropIndex" | "nextMiniChestIndex" | "nextChestIndex"
> => ({
  rngState: createRunRandom(seed).snapshot(),
  nextGearDropIndex: 0,
  nextMiniChestIndex: 0,
  nextChestIndex: 0,
})

/** A fixed-seed random function for specs: the same numbers on every run. */
export const makeTestRng = (label: string = "test"): Rng =>
  createRng(deriveSeed(TEST_RUN_SEED, label)).next
