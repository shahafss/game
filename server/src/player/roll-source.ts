import { randomInt } from "node:crypto"

/** Draws an upgrade roll in [0, 1). Tests replace the provider with scripted rolls. */
export type RollSource = () => number

export const ROLL_SOURCE = Symbol("ROLL_SOURCE")

const ROLL_RESOLUTION = 1_000_000

/** The production source: a cryptographically secure draw (contracts/player-api.md "Upgrade"). */
export const secureRollSource: RollSource = () => randomInt(0, ROLL_RESOLUTION) / ROLL_RESOLUTION
