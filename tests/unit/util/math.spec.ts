import { describe, it, expect } from "vitest"
import { nearestTarget } from "@/game/util/math"

const target = (x: number, y: number, alive = true) => ({ alive, sprite: { x, y } })
const origin = { x: 0, y: 0 }
const RANGE_SQ = 500 * 500

describe("nearestTarget", () => {
  it("prefers a closer regular enemy over a farther boss", () => {
    const enemy = target(100, 0)
    const boss = target(300, 0)
    expect(nearestTarget(origin, [enemy], [boss], RANGE_SQ)).toBe(enemy)
  })

  it("prefers a closer boss over a farther enemy", () => {
    const enemy = target(300, 0)
    const boss = target(100, 0)
    expect(nearestTarget(origin, [enemy], [boss], RANGE_SQ)).toBe(boss)
  })

  it("ignores out-of-range and dead targets", () => {
    const deadEnemy = target(10, 0, false)
    const farBoss = target(900, 0)
    const deadBoss = target(20, 0, false)
    const liveEnemy = target(400, 0)
    expect(nearestTarget(origin, [deadEnemy, liveEnemy], [farBoss, deadBoss], RANGE_SQ)).toBe(
      liveEnemy
    )
  })

  it("returns the nearest enemy when there are no bosses", () => {
    const near = target(50, 0)
    const far = target(200, 0)
    expect(nearestTarget(origin, [far, near], [], RANGE_SQ)).toBe(near)
  })

  it("returns null when nothing is in range", () => {
    expect(nearestTarget(origin, [target(900, 0)], [target(0, 900)], RANGE_SQ)).toBeNull()
    expect(nearestTarget(origin, [], [], RANGE_SQ)).toBeNull()
  })
})
