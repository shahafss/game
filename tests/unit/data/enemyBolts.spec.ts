import { describe, expect, it } from "vitest"
import { HERO_BODY_RADIUS } from "@/data/crowd.config"
import { aliveBolts, createBoltBuffers, fireBolt, stepBolts } from "@/data/enemyBolts.rules"
import {
  ENEMY_BOLT_LIFE_MS,
  ENEMY_BOLT_POOL_SIZE,
  ENEMY_BOLT_RADIUS_PX,
  ENEMY_BOLT_SPEED_PX_S,
} from "@/data/enemyTypes.config"

const HIT_RADIUS = HERO_BODY_RADIUS + ENEMY_BOLT_RADIUS_PX
const FRAME_MS = 16

describe("fireBolt", () => {
  it("aims at the target point at the bolt speed", () => {
    const buffers = createBoltBuffers(ENEMY_BOLT_POOL_SIZE)
    const slot = fireBolt(buffers, 0, 0, 0, 100, 5)
    expect(slot).toBe(0)
    expect(buffers.vx[slot]).toBeCloseTo(0)
    expect(buffers.vy[slot]).toBeCloseTo(ENEMY_BOLT_SPEED_PX_S)
    expect(buffers.damage[slot]).toBe(5)
    expect(buffers.lifeMs[slot]).toBe(ENEMY_BOLT_LIFE_MS)
    expect(aliveBolts(buffers)).toBe(1)
  })

  it("returns -1 when all 200 slots are alive", () => {
    const buffers = createBoltBuffers(ENEMY_BOLT_POOL_SIZE)
    for (let index = 0; index < ENEMY_BOLT_POOL_SIZE; index++) {
      expect(fireBolt(buffers, 0, 0, 10, 0, 1)).toBe(index)
    }
    expect(fireBolt(buffers, 0, 0, 10, 0, 1)).toBe(-1)
  })

  it("does not produce NaN when fired at its own position", () => {
    const buffers = createBoltBuffers(4)
    const slot = fireBolt(buffers, 5, 5, 5, 5, 1)
    expect(Number.isFinite(buffers.vx[slot])).toBe(true)
    expect(Number.isFinite(buffers.vy[slot])).toBe(true)
  })
})

describe("stepBolts", () => {
  const simulate = (distance: number): number => {
    const buffers = createBoltBuffers(4)
    fireBolt(buffers, 0, 0, distance, 0, 1)
    let hitSlot = -1
    for (
      let elapsed = 0;
      elapsed <= ENEMY_BOLT_LIFE_MS + FRAME_MS && hitSlot < 0;
      elapsed += FRAME_MS
    ) {
      hitSlot = stepBolts(buffers, FRAME_MS, distance, 0, HIT_RADIUS)
    }
    return hitSlot
  }

  it("hits a hero who stands still from 260 px and from 320 px", () => {
    expect(simulate(260)).toBe(0)
    expect(simulate(320)).toBe(0)
  })

  it("expires bolts after 3,000 ms", () => {
    const buffers = createBoltBuffers(4)
    fireBolt(buffers, 0, 0, 1000, 0, 1)
    for (let elapsed = 0; elapsed < ENEMY_BOLT_LIFE_MS - FRAME_MS; elapsed += FRAME_MS) {
      stepBolts(buffers, FRAME_MS, 5000, 5000, HIT_RADIUS)
    }
    expect(aliveBolts(buffers)).toBe(1)
    stepBolts(buffers, 2 * FRAME_MS, 5000, 5000, HIT_RADIUS)
    expect(aliveBolts(buffers)).toBe(0)
  })

  it("kills the bolt that hits, so it hits once", () => {
    const buffers = createBoltBuffers(4)
    fireBolt(buffers, 0, 0, 10, 0, 1)
    expect(stepBolts(buffers, FRAME_MS, 2, 0, HIT_RADIUS)).toBe(0)
    expect(aliveBolts(buffers)).toBe(0)
    expect(stepBolts(buffers, FRAME_MS, 2, 0, HIT_RADIUS)).toBe(-1)
  })

  it("returns the first slot when several are in range, and the other stays alive", () => {
    const buffers = createBoltBuffers(4)
    fireBolt(buffers, 0, 0, 10, 0, 1)
    fireBolt(buffers, 0, 0, 10, 0, 1)
    expect(stepBolts(buffers, FRAME_MS, 2, 0, HIT_RADIUS)).toBe(0)
    expect(aliveBolts(buffers)).toBe(1)
  })

  it("misses a hero strafing at 220 px/s from 260 px (10 of 10 shots)", () => {
    let hits = 0
    for (let shot = 0; shot < 10; shot++) {
      const buffers = createBoltBuffers(4)
      // The shaman aims at where the hero is now; the hero then strafes sideways.
      fireBolt(buffers, 0, 0, 260, 0, 1)
      let heroY = 0
      for (let elapsed = 0; elapsed <= ENEMY_BOLT_LIFE_MS; elapsed += FRAME_MS) {
        heroY += (220 * FRAME_MS) / 1000
        if (stepBolts(buffers, FRAME_MS, 260, heroY, HIT_RADIUS) >= 0) hits++
      }
    }
    expect(hits).toBe(0)
  })
})

describe("aliveBolts", () => {
  it("counts the live bolts", () => {
    const buffers = createBoltBuffers(8)
    expect(aliveBolts(buffers)).toBe(0)
    fireBolt(buffers, 0, 0, 1, 0, 1)
    fireBolt(buffers, 0, 0, 1, 0, 1)
    expect(aliveBolts(buffers)).toBe(2)
  })
})
