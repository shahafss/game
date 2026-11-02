import { describe, expect, it, vi } from "vitest"
import { Player } from "@/game/entities/Player"
import { createObstacleField, isInsideObstacle } from "@/data/obstacleCollision.rules"
import type { ObstacleField } from "@/data/obstacleCollision.rules"
import type { ObstaclePlacement } from "@/data/obstacleLayout.rules"
import { HERO_BODY_RADIUS } from "@/data/crowd.config"
import type { ObstaclePiece } from "@/types/stageLooks"

// Feature 021 T009 (FR-005, US3 scenario 4; contracts/obstacles-in-run.md "Movement"; research R4):
// the hero's `move` resolves its position against the obstacle field after the world clamp. A full
// Player needs a rendering scene, so move() runs against the fields it touches (pattern of
// playerAim.spec.ts).

const shapePiece = (
  halfWidth: number,
  halfHeight: number,
  cornerRadius: number
): ObstaclePiece => ({
  frame: "test",
  weight: 1,
  shape: { offsetX: 0, offsetY: 0, halfWidth, halfHeight, cornerRadius },
})

const fieldWith = (piece: ObstaclePiece): ObstacleField => {
  const layout: ObstaclePlacement[] = [{ x: 0, y: 0, pieceIndex: 0, flipX: false }]
  return createObstacleField(layout, [piece])
}

// Inner rectangle 16 x 11, corner radius 4.
const BOX = shapePiece(20, 15, 4)
const BOX_INNER_HALF_WIDTH = 16
const BOX_CORNER_RADIUS = 4
// A thin stump: 20 px thick.
const STUMP = shapePiece(10, 30, 4)

const createSubject = (x: number, y: number, moveSpeed = 100) => ({
  aimX: 1,
  aimY: 0,
  hurtFlashMs: 0,
  moveSpeed,
  container: { x, y, scaleX: 1, alpha: 1 },
  rig: { setMovement: vi.fn(), update: vi.fn() },
  // The scratch point Player.move writes the resolved position into.
  obstacleScratch: { x: 0, y: 0 },
})

type Subject = ReturnType<typeof createSubject>

const move = (
  subject: Subject,
  vectorX: number,
  vectorY: number,
  deltaMs: number,
  obstacles?: ObstacleField | null
) =>
  Player.prototype.move.call(
    subject as unknown as Player,
    { x: vectorX, y: vectorY },
    deltaMs,
    -1000,
    1000,
    obstacles
  )

describe("Player.move with obstacles", () => {
  it("stops a straight move into a box at the corner radius plus the hero radius from the inner rectangle", () => {
    const field = fieldWith(BOX)
    const subject = createSubject(-100, 0)

    for (let step = 0; step < 100; step++) move(subject, 1, 0, 16, field)

    expect(subject.container.x).toBeCloseTo(
      -(BOX_INNER_HALF_WIDTH + BOX_CORNER_RADIUS + HERO_BODY_RADIUS),
      3
    )
    expect(subject.container.y).toBeCloseTo(0, 6)
  })

  it("keeps sliding along the side at 45 degrees and passes the corner", () => {
    const field = fieldWith(BOX)
    const stopX = -(BOX_INNER_HALF_WIDTH + BOX_CORNER_RADIUS + HERO_BODY_RADIUS)
    const subject = createSubject(stopX, -10)

    for (let step = 0; step < 300; step++) move(subject, 1, 1, 16, field)

    // It slid down past the box, then moved on in x.
    expect(subject.container.y).toBeGreaterThan(40)
    expect(subject.container.x).toBeGreaterThan(30)
    expect(
      isInsideObstacle(field, subject.container.x, subject.container.y, HERO_BODY_RADIUS)
    ).toBe(false)
  })

  it("pushes a hero placed inside out on a move with a zero vector", () => {
    const field = fieldWith(BOX)
    const subject = createSubject(2, 1)

    move(subject, 0, 0, 16, field)

    expect(
      isInsideObstacle(field, subject.container.x, subject.container.y, HERO_BODY_RADIUS)
    ).toBe(false)
  })

  it("stops a 40 px step into a thin stump before it, never on the far side", () => {
    const field = fieldWith(STUMP)
    // 200 px/s for 200 ms = 40 px, from -30 it would end at +10 (past the centre).
    const subject = createSubject(-30, 0, 200)

    move(subject, 1, 0, 200, field)

    expect(subject.container.x).toBeLessThan(0)
    expect(subject.container.x).toBeCloseTo(-(6 + BOX_CORNER_RADIUS + HERO_BODY_RADIUS), 3)
  })

  it("gives the same positions as today with obstacles omitted or null", () => {
    const withoutParameter = createSubject(5, 5)
    const withNull = createSubject(5, 5)
    const withEmptyScratch = createSubject(5, 5)

    for (let step = 0; step < 20; step++) {
      move(withoutParameter, 1, 0.5, 16)
      move(withNull, 1, 0.5, 16, null)
      move(withEmptyScratch, 1, 0.5, 16, undefined)
    }

    expect(withNull.container).toEqual(withoutParameter.container)
    expect(withEmptyScratch.container).toEqual(withoutParameter.container)
    expect(withoutParameter.container.x).toBeGreaterThan(5)
  })
})
