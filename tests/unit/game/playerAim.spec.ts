import { describe, expect, it, vi } from "vitest"
import { Player, PLAYER_BODY_RADIUS, configureHeroBody } from "@/game/entities/Player"

// Feature 014 T020: the hero remembers the exact direction of its last movement.
// A full Player needs a rendering scene, so move() runs against the fields it touches.

const createSubject = () => ({
  aimX: 1,
  aimY: 0,
  hurtFlashMs: 0,
  moveSpeed: 100,
  container: { x: 0, y: 0, scaleX: 1, alpha: 1 },
  // Feature 017: the hero is drawn by HeroRig (the old animator is gone)
  rig: { setMovement: vi.fn(), update: vi.fn() },
})

const move = (subject: ReturnType<typeof createSubject>, x: number, y: number) =>
  Player.prototype.move.call(subject as unknown as Player, { x, y }, 16, -1000, 1000)

// Feature 040 T012: the aim is written into the caller's object (was getAimDirection, which made a
// new object per call).
const aimOf = (subject: ReturnType<typeof createSubject>) => {
  const aim = { x: Number.NaN, y: Number.NaN }
  Player.prototype.writeAimDirection.call(subject as unknown as Player, aim)
  return aim
}

describe("Player aim direction", () => {
  it("starts facing right", () => {
    expect(aimOf(createSubject())).toEqual({ x: 1, y: 0 })
  })

  it("keeps the last direction after the movement stops", () => {
    const subject = createSubject()
    move(subject, 0, -1)
    move(subject, 0, 0)
    expect(aimOf(subject)).toEqual({ x: 0, y: -1 })
  })

  it("normalizes a diagonal vector without snapping it", () => {
    const subject = createSubject()
    move(subject, -3, 4)
    const aim = aimOf(subject)
    expect(aim.x).toBeCloseTo(-0.6, 6)
    expect(aim.y).toBeCloseTo(0.8, 6)
  })
})

// Feature 017 T015, kept at T049 (R19.4): the facing mirror is the rig's, so the container is never flipped.
describe("Player facing (feature 017)", () => {
  it("keeps the container scaleX at 1 when moving left and right", () => {
    const subject = createSubject()
    move(subject, -1, 0)
    expect(subject.container.scaleX).toBe(1)
    move(subject, 1, 0)
    expect(subject.container.scaleX).toBe(1)
  })
})

// Feature 017 (R19.4): the hero is mirrored inside the rig (parts.scaleX), never as a container
// flip, so the physics body is centred once and `Player.move` never changes its offset. This
// replaces the T038 case that moved body.offset.x with the facing (feature 017: the container no
// longer flips).
describe("Player body stays centred at both facings (R19.4)", () => {
  // Phaser's Body.updateFromGameObject: position = x + scaleX * (offset - displayOriginX); the
  // centre is position + floor(width / 2), with width = 2 x radius x |scale|.
  const bodyCentreX = (container: { x: number; scaleX: number }, offsetX: number): number =>
    container.x +
    container.scaleX * (offsetX - PLAYER_BODY_RADIUS) +
    Math.floor((2 * PLAYER_BODY_RADIUS * Math.abs(container.scaleX)) / 2)

  const createBody = () => ({
    offset: { x: 0 },
    setCircle: vi.fn(),
    setAllowGravity: vi.fn(),
    setImmovable: vi.fn(),
  })

  it("configureHeroBody sets the circle with offset 0 and nothing else moves it", () => {
    const body = createBody()

    configureHeroBody(body as unknown as Parameters<typeof configureHeroBody>[0])

    expect(body.setCircle).toHaveBeenCalledTimes(1)
    expect(body.setCircle).toHaveBeenCalledWith(PLAYER_BODY_RADIUS, 0, 0)
    expect(body.setAllowGravity).toHaveBeenCalledWith(false)
    expect(body.setImmovable).toHaveBeenCalledWith(true)
  })

  it("keeps body.offset.x unchanged when moving left and right, and the centre on container.x", () => {
    const body = createBody()
    configureHeroBody(body as unknown as Parameters<typeof configureHeroBody>[0])
    const subject = { ...createSubject(), container: { x: 500, y: 0, scaleX: 1, alpha: 1, body } }
    const offsets: number[] = []

    for (const direction of [-1, 1, -1, -1, 1]) {
      subject.container.x = 500
      move(subject, direction, 0)
      offsets.push(body.offset.x)
      expect(subject.container.scaleX).toBe(1)
      expect(bodyCentreX(subject.container, body.offset.x)).toBe(subject.container.x)
    }
    expect(new Set(offsets)).toEqual(new Set([0]))
  })
})
