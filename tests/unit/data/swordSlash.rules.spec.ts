import { describe, expect, it } from "vitest"
import type { Facing } from "@/types/heroArt"
import {
  SLASH_ART_ARC_DEG,
  SLASH_FORWARD_ANGLE_RAD,
  SLASH_REACH_FRACTION,
} from "@/data/effectArt.config"
import { writeSlashPlacement } from "@/data/swordSlash.rules"
import type { SlashPlacement } from "@/data/swordSlash.rules"

// Feature 023 T006 (contracts/sword-slash.md "Placement rule", data-model "Slash placement",
// research R4, spec FR-003, FR-004, SC-003): the pure rule that turns the slash art to the aim,
// mirrors it with the hero's facing and fits it to the attack's range and arc.

const RANGE = 90
const ARC_DEG = 90
const SOURCE_WIDTH = 400
const FULL_TURN = Math.PI * 2
const AIM_ANGLES_DEG = [0, 20, 45, 90, 180, -135]
const FACINGS: readonly Facing[] = [1, -1]

function emptyPlacement(): SlashPlacement {
  return { rotation: 0, scaleX: 0, scaleY: 0 }
}

function placementFor(
  aimAngleDeg: number,
  facing: Facing,
  range = RANGE,
  arcDeg = ARC_DEG
): SlashPlacement {
  const aimAngleRad = (aimAngleDeg * Math.PI) / 180
  const out = emptyPlacement()
  writeSlashPlacement(
    Math.cos(aimAngleRad),
    Math.sin(aimAngleRad),
    facing,
    range,
    arcDeg,
    SOURCE_WIDTH,
    out
  )
  return out
}

// Where a source direction (radians, y down) ends up on screen: mirrored art (negative scaleY)
// flips the angle about the sprite's forward axis.
function mappedDirection(placement: SlashPlacement, sourceAngleRad: number): number {
  return placement.scaleY < 0
    ? placement.rotation - sourceAngleRad
    : placement.rotation + sourceAngleRad
}

// The difference between two angles folded into (-PI, PI].
function foldedDifference(angleA: number, angleB: number): number {
  let difference = (angleA - angleB) % FULL_TURN
  if (difference > Math.PI) difference -= FULL_TURN
  if (difference <= -Math.PI) difference += FULL_TURN
  return difference
}

describe("writeSlashPlacement", () => {
  for (const facing of FACINGS) {
    for (const aimAngleDeg of AIM_ANGLES_DEG) {
      const aimAngleRad = (aimAngleDeg * Math.PI) / 180

      it(`maps the art's forward onto the aim at ${aimAngleDeg} deg, facing ${facing}`, () => {
        const placement = placementFor(aimAngleDeg, facing)
        const forward = mappedDirection(placement, SLASH_FORWARD_ANGLE_RAD)
        expect(Math.abs(foldedDifference(forward, aimAngleRad))).toBeLessThan(1e-9)
      })

      it(`sweeps like the sword at ${aimAngleDeg} deg, facing ${facing}`, () => {
        const placement = placementFor(aimAngleDeg, facing)
        const sixtyDeg = (60 * Math.PI) / 180
        const fortyDeg = (40 * Math.PI) / 180
        const startSide = mappedDirection(placement, SLASH_FORWARD_ANGLE_RAD + sixtyDeg)
        const endSide = mappedDirection(placement, SLASH_FORWARD_ANGLE_RAD - fortyDeg)
        // Positive = increasing angle with y down = clockwise on screen.
        const sweep = foldedDifference(endSide, startSide)
        if (facing === 1) expect(sweep).toBeGreaterThan(0)
        else expect(sweep).toBeLessThan(0)
        expect(Math.abs(sweep)).toBeCloseTo((100 * Math.PI) / 180, 9)
      })
    }
  }

  it("scales the art so its reach maps to the range, mirrored (negative scaleY) facing right", () => {
    const expectedScale = RANGE / (SLASH_REACH_FRACTION * SOURCE_WIDTH)
    const facingRight = placementFor(30, 1)
    expect(facingRight.scaleX).toBeCloseTo(expectedScale, 12)
    expect(facingRight.scaleY).toBeCloseTo(-expectedScale, 12)
    const facingLeft = placementFor(30, -1)
    expect(facingLeft.scaleX).toBeCloseTo(expectedScale, 12)
    expect(facingLeft.scaleY).toBeCloseTo(expectedScale, 12)
  })

  it("scales both axes with the range", () => {
    for (const facing of FACINGS) {
      const base = placementFor(0, facing, RANGE)
      const doubled = placementFor(0, facing, RANGE * 2)
      expect(Math.abs(doubled.scaleX)).toBeCloseTo(Math.abs(base.scaleX) * 2, 12)
      expect(Math.abs(doubled.scaleY)).toBeCloseTo(Math.abs(base.scaleY) * 2, 12)
    }
  })

  it("scales only the across axis with the arc", () => {
    for (const facing of FACINGS) {
      const base = placementFor(0, facing, RANGE, ARC_DEG)
      const wider = placementFor(0, facing, RANGE, 120)
      expect(wider.scaleX).toBeCloseTo(base.scaleX, 12)
      expect(Math.abs(wider.scaleY)).toBeCloseTo(
        Math.abs(base.scaleY) * (120 / SLASH_ART_ARC_DEG),
        12
      )
    }
  })

  it("writes only into the given object and returns nothing", () => {
    const out = emptyPlacement()
    const result = writeSlashPlacement(1, 0, 1, RANGE, ARC_DEG, SOURCE_WIDTH, out)
    expect(result).toBeUndefined()
    expect(Object.keys(out).sort()).toEqual(["rotation", "scaleX", "scaleY"])
    expect(out.scaleX).toBeGreaterThan(0)
  })
})
