import { describe, expect, it } from "vitest"
import {
  KILL_COIN_COLLECT_RADIUS,
  KILL_COIN_HOMING_SPEED,
  KILL_COIN_PILE_EVERY,
  KILL_COIN_POOL_CAP,
  KILL_COIN_POOL_INITIAL,
  KILL_COIN_REST_MS,
  KILL_COIN_SCALE,
  addKillGold,
  createKillCoinPurse,
  takePurse,
} from "@/data/killCoins.rules"
import { createRng, deriveSeed } from "@/data/rng"
import { TEST_RUN_SEED } from "../../helpers/runRandomFixture"

// Feature 037 Revision 2 T016 (research R12; FR-021, SC-007): kill gold waits in a purse and drops
// as a coin pile on every tenth gold-giving kill and on every boss kill. No random draw.

describe("kill coin constants (research R12, R13)", () => {
  it("are the planned values", () => {
    expect(KILL_COIN_PILE_EVERY).toBe(10)
    expect(KILL_COIN_REST_MS).toBe(1_000)
    expect(KILL_COIN_POOL_CAP).toBe(48)
    expect(KILL_COIN_POOL_INITIAL).toBe(48)
    expect(KILL_COIN_HOMING_SPEED).toBe(420)
    expect(KILL_COIN_COLLECT_RADIUS).toBe(18)
    expect(KILL_COIN_SCALE).toBe(0.7)
  })
})

describe("createKillCoinPurse", () => {
  it("starts empty", () => {
    expect(createKillCoinPurse()).toEqual({ gold: 0, kills: 0 })
  })

  it("gives a new purse on every call", () => {
    expect(createKillCoinPurse()).not.toBe(createKillCoinPurse())
  })
})

describe("addKillGold", () => {
  it("changes nothing for a kill with gold 0 (a swarmer)", () => {
    const purse = createKillCoinPurse()
    addKillGold(purse, 7, false)

    expect(addKillGold(purse, 0, false)).toBe(0)

    expect(purse).toEqual({ gold: 7, kills: 1 })
  })

  it("never counts gold-0 kills toward the pile", () => {
    const purse = createKillCoinPurse()
    for (let kill = 0; kill < 25; kill++) expect(addKillGold(purse, 0, false)).toBe(0)

    expect(purse).toEqual({ gold: 0, kills: 0 })
  })

  it("returns 0 for nine kills and the sum of all ten on the tenth", () => {
    const purse = createKillCoinPurse()
    const golds = [3, 4, 5, 6, 7, 8, 9, 10, 11]
    for (const gold of golds) expect(addKillGold(purse, gold, false)).toBe(0)
    expect(purse).toEqual({ gold: 63, kills: 9 })

    expect(addKillGold(purse, 12, false)).toBe(75)

    expect(purse).toEqual({ gold: 0, kills: 0 })
  })

  it("starts counting again after a pile", () => {
    const purse = createKillCoinPurse()
    for (let kill = 0; kill < KILL_COIN_PILE_EVERY; kill++) addKillGold(purse, 2, false)

    for (let kill = 0; kill < KILL_COIN_PILE_EVERY - 1; kill++) {
      expect(addKillGold(purse, 1, false)).toBe(0)
    }
    expect(addKillGold(purse, 1, false)).toBe(KILL_COIN_PILE_EVERY)
  })

  it("does not count a swarmer between gold-giving kills", () => {
    const purse = createKillCoinPurse()
    for (let kill = 0; kill < 9; kill++) {
      addKillGold(purse, 2, false)
      addKillGold(purse, 0, false)
    }

    expect(addKillGold(purse, 2, false)).toBe(20)
  })

  it("drops the purse plus a boss's own gold on a boss kill, below ten kills", () => {
    const purse = createKillCoinPurse()
    addKillGold(purse, 5, false)
    addKillGold(purse, 6, false)

    expect(addKillGold(purse, 100, true)).toBe(111)

    expect(purse).toEqual({ gold: 0, kills: 0 })
  })

  it("drops a boss's own gold with an empty purse", () => {
    const purse = createKillCoinPurse()

    expect(addKillGold(purse, 80, true)).toBe(80)
    expect(purse).toEqual({ gold: 0, kills: 0 })
  })
})

describe("takePurse", () => {
  it("returns the unpiled gold and empties the purse", () => {
    const purse = createKillCoinPurse()
    addKillGold(purse, 9, false)
    addKillGold(purse, 4, false)

    expect(takePurse(purse)).toBe(13)

    expect(purse).toEqual({ gold: 0, kills: 0 })
    expect(takePurse(purse)).toBe(0)
  })

  it("restarts the count, so the next pile needs ten new kills", () => {
    const purse = createKillCoinPurse()
    for (let kill = 0; kill < 9; kill++) addKillGold(purse, 1, false)
    takePurse(purse)

    expect(addKillGold(purse, 1, false)).toBe(0)
  })
})

describe("kill gold total (SC-007)", () => {
  it("piles plus the final purse equal the gold of every kill over a long seeded run", () => {
    const random = createRng(deriveSeed(TEST_RUN_SEED, "killCoins")).next
    const purse = createKillCoinPurse()
    let killGold = 0
    let piledGold = 0
    let piles = 0
    for (let kill = 0; kill < 5_000; kill++) {
      const roll = random()
      // About one kill in twenty is a swarmer (no gold), one in five hundred a boss.
      const gold = roll < 0.05 ? 0 : 1 + Math.floor(random() * 40)
      const isBoss = roll > 0.998
      killGold += gold
      const pile = addKillGold(purse, gold, isBoss)
      if (pile > 0) piles++
      piledGold += pile
    }

    expect(piles).toBeGreaterThan(400)
    expect(piledGold + takePurse(purse)).toBe(killGold)
  })
})
