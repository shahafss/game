import { describe, expect, it } from "vitest"
import { arrowTouchesCircle } from "@/data/arrowHitbox.rules"

// Feature 019 T006 (contracts/arrow-projectile.md "Narrow phase"; research R4; spec FR-010a,
// SC-002a): an oriented rectangle (the arrow) against a circle (the enemy), at every angle.

const HALF_LENGTH = 17
const HALF_WIDTH = 3.5
const RADIUS = 18
const EPSILON = 0.01
const ARROW_X = 120
const ARROW_Y = -40
const ANGLES_DEG = [0, 30, 45, 90, 135, -120]
const SENTINEL = -999

interface Point {
  x: number
  y: number
}

// The arrow's frame at `angleDeg`: a point `along` its flight and `across` it, in world space.
const frameAt = (angleDeg: number) => {
  const angle = (angleDeg * Math.PI) / 180
  const dirX = Math.cos(angle)
  const dirY = Math.sin(angle)
  const pointAt = (along: number, across: number): Point => ({
    x: ARROW_X + along * dirX - across * dirY,
    y: ARROW_Y + along * dirY + across * dirX,
  })
  const touches = (along: number, across: number, contact: Point): boolean => {
    const circle = pointAt(along, across)
    return arrowTouchesCircle(
      ARROW_X,
      ARROW_Y,
      dirX,
      dirY,
      HALF_LENGTH,
      HALF_WIDTH,
      circle.x,
      circle.y,
      RADIUS,
      contact
    )
  }
  return { dirX, dirY, pointAt, touches }
}

const freshContact = (): Point => ({ x: SENTINEL, y: SENTINEL })

describe("arrowTouchesCircle", () => {
  describe.each(ANGLES_DEG)("arrow flying at %i degrees", (angleDeg) => {
    const { pointAt, touches } = frameAt(angleDeg)

    it("touches when the circle reaches the tip along the flight, misses just beyond it", () => {
      expect(touches(HALF_LENGTH + RADIUS - EPSILON, 0, freshContact())).toBe(true)
      expect(touches(HALF_LENGTH + RADIUS + EPSILON, 0, freshContact())).toBe(false)
    })

    it("touches when the circle reaches the tail, misses just beyond it", () => {
      expect(touches(-(HALF_LENGTH + RADIUS - EPSILON), 0, freshContact())).toBe(true)
      expect(touches(-(HALF_LENGTH + RADIUS + EPSILON), 0, freshContact())).toBe(false)
    })

    it("touches a side graze within half width plus radius, misses just beyond", () => {
      expect(touches(0, HALF_WIDTH + RADIUS - EPSILON, freshContact())).toBe(true)
      expect(touches(0, HALF_WIDTH + RADIUS + EPSILON, freshContact())).toBe(false)
      expect(touches(0, -(HALF_WIDTH + RADIUS - EPSILON), freshContact())).toBe(true)
      expect(touches(0, -(HALF_WIDTH + RADIUS + EPSILON), freshContact())).toBe(false)
    })

    it("touches at a rectangle corner within the radius of the corner, misses just beyond", () => {
      const diagonal = Math.SQRT1_2
      const reach = (distance: number) => ({
        along: HALF_LENGTH + distance * diagonal,
        across: HALF_WIDTH + distance * diagonal,
      })
      const near = reach(RADIUS - EPSILON)
      const far = reach(RADIUS + EPSILON)
      expect(touches(near.along, near.across, freshContact())).toBe(true)
      expect(touches(far.along, far.across, freshContact())).toBe(false)
    })

    it("misses a point inside the broad box but farther than the radius from the corner", () => {
      // Within halfLength + radius along and halfWidth + radius across, yet the corner is 24 px away
      const along = HALF_LENGTH + RADIUS - 1
      const across = HALF_WIDTH + RADIUS - 1
      expect(touches(along, across, freshContact())).toBe(false)
    })

    it("writes the tip as the contact point of a head-on touch", () => {
      const contact = freshContact()
      expect(touches(HALF_LENGTH + RADIUS - 2, 0, contact)).toBe(true)
      const tip = pointAt(HALF_LENGTH, 0)
      expect(contact.x).toBeCloseTo(tip.x, 6)
      expect(contact.y).toBeCloseTo(tip.y, 6)
    })

    it("writes the circle centre as the contact point when the centre is inside the rectangle", () => {
      const contact = freshContact()
      expect(touches(5, 1, contact)).toBe(true)
      const centre = pointAt(5, 1)
      expect(contact.x).toBeCloseTo(centre.x, 6)
      expect(contact.y).toBeCloseTo(centre.y, 6)
    })

    it("writes the closest point of a side graze as the contact point", () => {
      const contact = freshContact()
      expect(touches(6, HALF_WIDTH + RADIUS - 2, contact)).toBe(true)
      const edge = pointAt(6, HALF_WIDTH)
      expect(contact.x).toBeCloseTo(edge.x, 6)
      expect(contact.y).toBeCloseTo(edge.y, 6)
    })

    it("leaves the contact point untouched on a miss", () => {
      const contact = freshContact()
      expect(touches(HALF_LENGTH + RADIUS + 5, 0, contact)).toBe(false)
      expect(contact).toEqual({ x: SENTINEL, y: SENTINEL })
    })
  })
})
