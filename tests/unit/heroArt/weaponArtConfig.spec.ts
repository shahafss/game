import { describe, expect, it } from "vitest"
import {
  BOW_KICK_TIMING,
  NO_ARM_POSE,
  WEAPON_ARM,
  WEAPON_ARM_POSE,
  WEAPON_ART,
  WEAPON_HAND,
} from "@/data/heroArt.config"
import type { WeaponArtId } from "@/types/heroArt"

// Feature 017 T040, rewritten in T048 (art source change, R19.6): the shape of the starting
// values only. The numbers themselves (handle point, angle, offset, heightPx, flipX, hand) are
// judged by eye at T052.

const IDS: readonly WeaponArtId[] = ["sword", "bow", "staff"]

describe("WEAPON_HAND", () => {
  it("is one of the two hands", () => {
    expect(["Right_Hand", "Left_Hand"]).toContain(WEAPON_HAND)
  })
})

describe("WEAPON_ART", () => {
  it.each(IDS)("%s has no per-direction override and no layer (feature 017: R19.6)", (id) => {
    expect(WEAPON_ART[id]).not.toHaveProperty("byDirection")
    expect(WEAPON_ART[id]).not.toHaveProperty("layer")
  })

  it.each(IDS)("%s has a boolean flipX", (id) => {
    expect(typeof WEAPON_ART[id].flipX).toBe("boolean")
  })

  it.each(IDS)("%s has a height in game px between 20 and 100", (id) => {
    expect(WEAPON_ART[id].heightPx).toBeGreaterThanOrEqual(20)
    expect(WEAPON_ART[id].heightPx).toBeLessThanOrEqual(100)
  })

  it.each(IDS)("%s has finite angle and offsets", (id) => {
    const { angle, dx, dy } = WEAPON_ART[id]
    for (const value of [angle, dx, dy]) expect(Number.isFinite(value)).toBe(true)
  })

  it.each(IDS)("%s has an opaque box inside the PNG that contains its handle point", (id) => {
    const { opaque, handleX, handleY } = WEAPON_ART[id]
    expect(opaque.x0).toBeGreaterThanOrEqual(0)
    expect(opaque.y0).toBeGreaterThanOrEqual(0)
    expect(opaque.x1).toBeLessThanOrEqual(1)
    expect(opaque.y1).toBeLessThanOrEqual(1)
    expect(opaque.x0).toBeLessThan(opaque.x1)
    expect(opaque.y0).toBeLessThan(opaque.y1)
    expect(handleX).toBeGreaterThanOrEqual(opaque.x0)
    expect(handleX).toBeLessThanOrEqual(opaque.x1)
    expect(handleY).toBeGreaterThanOrEqual(opaque.y0)
    expect(handleY).toBeLessThanOrEqual(opaque.y1)
  })
})

// feature 018 T012 (research R4): the beam start of a weapon art, one point per weapon image
describe("WEAPON_ART beamStart (feature 018)", () => {
  it("the staff has a beam start", () => {
    expect(WEAPON_ART.staff.beamStart).toBeDefined()
  })

  it.each(IDS)("%s has no beam start, or one inside its opaque box", (id) => {
    const { beamStart, opaque } = WEAPON_ART[id]
    if (beamStart === undefined) return
    expect(beamStart.x).toBeGreaterThanOrEqual(opaque.x0)
    expect(beamStart.x).toBeLessThanOrEqual(opaque.x1)
    expect(beamStart.y).toBeGreaterThanOrEqual(opaque.y0)
    expect(beamStart.y).toBeLessThanOrEqual(opaque.y1)
  })

  it("the sword and the bow have none", () => {
    expect(WEAPON_ART.sword.beamStart).toBeUndefined()
    expect(WEAPON_ART.bow.beamStart).toBeUndefined()
  })
})

// feature 019 T010 (research R5): the arrow start of a weapon art, one point per weapon image
describe("WEAPON_ART arrowStart (feature 019)", () => {
  it("the bow has an arrow start", () => {
    expect(WEAPON_ART.bow.arrowStart).toBeDefined()
  })

  it.each(IDS)("%s has no arrow start, or one inside its opaque box", (id) => {
    const { arrowStart, opaque } = WEAPON_ART[id]
    if (arrowStart === undefined) return
    expect(arrowStart.x).toBeGreaterThanOrEqual(opaque.x0)
    expect(arrowStart.x).toBeLessThanOrEqual(opaque.x1)
    expect(arrowStart.y).toBeGreaterThanOrEqual(opaque.y0)
    expect(arrowStart.y).toBeLessThanOrEqual(opaque.y1)
  })

  it("the sword and the staff have none", () => {
    expect(WEAPON_ART.sword.arrowStart).toBeUndefined()
    expect(WEAPON_ART.staff.arrowStart).toBeUndefined()
  })
})

// feature 017: T056 re-check, R19.11 (T059): one timing value for the bow's kick and the arrow's
// release, shape only (the milliseconds are judged by eye).
describe("BOW_KICK_TIMING (T059)", () => {
  it("has a release time and a recovery time in a sane range, and the same for both users", () => {
    expect(BOW_KICK_TIMING.releaseMs).toBeGreaterThan(0)
    expect(BOW_KICK_TIMING.releaseMs).toBeLessThanOrEqual(150)
    expect(BOW_KICK_TIMING.recoverMs).toBeGreaterThan(0)
  })
})

// feature 017: T056 second re-check, R19.12 (T062): the adjustable weapon arm pose, all zero at
// first so nothing changes on screen until the user asks for a value (tuned by eye since, R19.13).
describe("WEAPON_ARM and WEAPON_ARM_POSE (T062)", () => {
  it("WEAPON_ARM is the arm on the same side as WEAPON_HAND", () => {
    expect(WEAPON_ARM).toBe(WEAPON_HAND === "Right_Hand" ? "Right_Arm" : "Left_Arm")
  })

  it("has an entry per weapon art id and nothing else", () => {
    expect(Object.keys(WEAPON_ARM_POSE).sort()).toEqual([...IDS].sort())
  })

  // The poses are tuned by eye (R19.13), so only their shape and a sane range are checked.
  it.each(IDS)("%s has finite numbers of small magnitude", (id) => {
    const pose = WEAPON_ARM_POSE[id]
    expect(Object.keys(pose).sort()).toEqual(["angle", "dx", "dy"])
    for (const value of [pose.dx, pose.dy, pose.angle]) expect(Number.isFinite(value)).toBe(true)
    expect(Math.abs(pose.dx)).toBeLessThanOrEqual(10)
    expect(Math.abs(pose.dy)).toBeLessThanOrEqual(10)
    expect(Math.abs(pose.angle)).toBeLessThanOrEqual(1)
  })

  it("NO_ARM_POSE (bare hands) is all zero", () => {
    expect(NO_ARM_POSE).toEqual({ dx: 0, dy: 0, angle: 0 })
  })
})
