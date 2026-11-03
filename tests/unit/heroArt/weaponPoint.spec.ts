import { describe, expect, it } from "vitest"
import { WEAPON_ART, WEAPON_IMAGE_PX } from "@/data/heroArt.config"
import { weaponImagePointToParts } from "@/heroArt/frames"

// Feature 018 T012 (research R4, contracts/lightning-effects.md "Beam start point"): a point of the
// weapon image mapped through the weapon's drawn transform, in the parts container's frame.

const IDENTITY = { x: 0, y: 0, angle: 0, scaleX: 1, scaleY: 1 }
const ART = { handleX: 0.28, handleY: 0.8 }

const mapPoint = (
  transform: Parameters<typeof weaponImagePointToParts>[0],
  art: Parameters<typeof weaponImagePointToParts>[1],
  u: number,
  v: number
) => {
  const out = { x: Number.NaN, y: Number.NaN }
  weaponImagePointToParts(transform, art, u, v, out)
  return out
}

describe("weaponImagePointToParts", () => {
  it("maps the handle point to the transform's position", () => {
    const out = mapPoint({ ...IDENTITY, x: 7, y: -3 }, ART, ART.handleX, ART.handleY)

    expect(out.x).toBeCloseTo(7, 9)
    expect(out.y).toBeCloseTo(-3, 9)
  })

  it("maps a point 0.25 image widths right of the handle at scale 0.5 to 32 px right", () => {
    const out = mapPoint(
      { ...IDENTITY, scaleX: 0.5, scaleY: 0.5 },
      ART,
      ART.handleX + 0.25,
      ART.handleY
    )

    expect(out.x).toBeCloseTo(32, 9)
    expect(out.y).toBeCloseTo(0, 9)
  })

  it("turns the offset by the angle (pi/2 turns right into down, y down)", () => {
    const out = mapPoint(
      { ...IDENTITY, angle: Math.PI / 2, scaleX: 0.5, scaleY: 0.5 },
      ART,
      ART.handleX + 0.25,
      ART.handleY
    )

    expect(out.x).toBeCloseTo(0, 9)
    expect(out.y).toBeCloseTo(32, 9)
  })

  it("mirrors the local x with a negative scaleX (flipX)", () => {
    const out = mapPoint(
      { ...IDENTITY, scaleX: -0.5, scaleY: 0.5 },
      ART,
      ART.handleX + 0.25,
      ART.handleY
    )

    expect(out.x).toBeCloseTo(-32, 9)
    expect(out.y).toBeCloseTo(0, 9)
  })

  it("scales y with scaleY and adds the position after the turn", () => {
    const out = mapPoint(
      { x: 10, y: 20, angle: 0, scaleX: 1, scaleY: 0.5 },
      ART,
      ART.handleX,
      ART.handleY - 0.5
    )

    expect(out.x).toBeCloseTo(10, 9)
    expect(out.y).toBeCloseTo(20 - 0.5 * WEAPON_IMAGE_PX * 0.5, 9)
  })

  it("writes into the given object and returns nothing", () => {
    const out = { x: 0, y: 0 }

    const result = weaponImagePointToParts(IDENTITY, ART, 0.5, 0.5, out)

    expect(result).toBeUndefined()
    expect(out.x).not.toBe(0)
  })

  // The staff's beam start lies inside the transformed opaque box, at any drawn transform
  it("puts the staff's beam start inside the transformed opaque box", () => {
    const art = WEAPON_ART.staff
    const beamStart = art.beamStart
    expect(beamStart).toBeDefined()
    if (!beamStart) return
    const transform = {
      x: 12,
      y: -8,
      angle: art.angle + 0.3,
      scaleX: art.heightPx / WEAPON_IMAGE_PX,
      scaleY: art.heightPx / WEAPON_IMAGE_PX,
    }
    const tip = mapPoint(transform, art, beamStart.x, beamStart.y)
    const corners = [
      mapPoint(transform, art, art.opaque.x0, art.opaque.y0),
      mapPoint(transform, art, art.opaque.x1, art.opaque.y0),
      mapPoint(transform, art, art.opaque.x1, art.opaque.y1),
      mapPoint(transform, art, art.opaque.x0, art.opaque.y1),
    ]

    // Inside a convex quad: the cross products with every edge share a sign
    const crosses = corners.map((corner, index) => {
      const next = corners[(index + 1) % corners.length]
      return (next.x - corner.x) * (tip.y - corner.y) - (next.y - corner.y) * (tip.x - corner.x)
    })
    const allPositive = crosses.every((cross) => cross >= 0)
    const allNegative = crosses.every((cross) => cross <= 0)
    expect(allPositive || allNegative).toBe(true)
  })
})
