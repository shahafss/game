import { describe, expect, it, vi } from "vitest"
import { Player } from "@/game/entities/Player"

// Feature 014 T020: the hero remembers the exact direction of its last movement.
// A full Player needs a rendering scene, so move() runs against the fields it touches.

const createSubject = () => ({
  aimX: 1,
  aimY: 0,
  facingX: 1,
  hurtFlashMs: 0,
  moveSpeed: 100,
  container: { x: 0, y: 0, scaleX: 1, alpha: 1 },
  animator: { update: vi.fn() },
})

const move = (subject: ReturnType<typeof createSubject>, x: number, y: number) =>
  Player.prototype.move.call(subject as unknown as Player, { x, y }, 16, -1000, 1000)

const aimOf = (subject: ReturnType<typeof createSubject>) =>
  Player.prototype.getAimDirection.call(subject as unknown as Player)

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
