// Kill coins (feature 037 Revision 2, research R12, R13; FR-021 to FR-023). Kill gold waits in a
// purse and drops as a coin pile on every tenth gold-giving kill and on every boss kill. No random
// draw is used, so the run's streams and drop numbers stay as they were (FR-014). Pure rules layer
// (`src/data`).

/** A pile drops on every this-many gold-giving kills since the last pile (FR-021). */
export const KILL_COIN_PILE_EVERY = 10

/** A landed pile rests this long before it flies to the hero, in game ms (FR-022). */
export const KILL_COIN_REST_MS = 1_000

/** Most coin piles alive at once (their own limit, apart from the 60 ground drops; FR-023). */
export const KILL_COIN_POOL_CAP = 48

/** Coins built at scene create: the whole cap, so the pool never grows during a run. */
export const KILL_COIN_POOL_INITIAL = 48

/** Speed of a pile flying to the hero, in px/s (XP gems fly at 320). */
export const KILL_COIN_HOMING_SPEED = 420

/** Distance from the hero, in px, at which a flying pile is collected (same as XP gems). */
export const KILL_COIN_COLLECT_RADIUS = 18

/** A pile's size as a share of a chest gold pile on the ground (FR-022). */
export const KILL_COIN_SCALE = 0.7

/** Gold from gold-giving kills since the last pile, and how many such kills there were. */
export interface KillCoinPurse {
  gold: number
  kills: number
}

export const createKillCoinPurse = (): KillCoinPurse => ({ gold: 0, kills: 0 })

/**
 * Returns the purse's gold and empties it (victory, a new pile). The kill count starts again, so
 * the next pile needs `KILL_COIN_PILE_EVERY` new gold-giving kills.
 */
export const takePurse = (purse: KillCoinPurse): number => {
  const gold = purse.gold
  purse.gold = 0
  purse.kills = 0
  return gold
}

/**
 * Adds a kill's gold (`goldForKill`, gold bonus included) to the purse and returns the gold of the
 * pile that kill drops, or 0. A regular kill with gold 0 (a swarmer) changes nothing. Every
 * `KILL_COIN_PILE_EVERY`-th gold-giving kill, and every boss kill, empties the purse into a pile.
 * Mutates the purse; allocates nothing.
 */
export const addKillGold = (purse: KillCoinPurse, gold: number, isBoss: boolean): number => {
  if (isBoss) {
    purse.gold += gold
    return takePurse(purse)
  }
  if (gold <= 0) return 0
  purse.gold += gold
  purse.kills += 1
  if (purse.kills < KILL_COIN_PILE_EVERY) return 0
  return takePurse(purse)
}
