import { describe, it, expect } from "vitest"
import { nearestTarget, nearestUnhitTarget } from "@/game/util/math"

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

// Feature 028 T016 (research R7): the nearest target a projectile has not hit yet.
describe("nearestUnhitTarget", () => {
  const none: ReadonlySet<unknown> = new Set()

  it("skips dead targets and the excluded sprites", () => {
    const dead = target(10, 0, false)
    const hit = target(20, 0)
    const free = target(300, 0)
    const bossHit = target(30, 0)
    const excluded = new Set<unknown>([hit.sprite, bossHit.sprite])
    expect(nearestUnhitTarget(origin, [dead, hit, free], [bossHit], RANGE_SQ, excluded)).toBe(free)
  })

  it("respects the range", () => {
    expect(
      nearestUnhitTarget(origin, [target(600, 0)], [target(0, 700)], RANGE_SQ, none)
    ).toBeNull()
    expect(nearestUnhitTarget(origin, [target(100, 0)], [], 99 * 99, none)).toBeNull()
  })

  it("picks the nearest across enemies and bosses, a tie going to the regular enemy", () => {
    const enemy = target(200, 0)
    const closerBoss = target(0, 100)
    expect(nearestUnhitTarget(origin, [enemy], [closerBoss], RANGE_SQ, none)).toBe(closerBoss)
    const tiedBoss = target(0, 200)
    expect(nearestUnhitTarget(origin, [enemy], [tiedBoss], RANGE_SQ, none)).toBe(enemy)
  })

  it("returns null when everything is excluded or the lists are empty", () => {
    const only = target(50, 0)
    expect(nearestUnhitTarget(origin, [only], [], RANGE_SQ, new Set([only.sprite]))).toBeNull()
    expect(nearestUnhitTarget(origin, [], [], RANGE_SQ, none)).toBeNull()
  })

  it("allocates nothing: it reads the lists by index and length only", () => {
    // A Proxy that throws on any other access catches filter, map, spread and for...of.
    const indexOnly = <T extends object>(list: T[]): T[] =>
      new Proxy(list, {
        get(listTarget, property) {
          if (property === "length") return listTarget.length
          if (typeof property === "string" && /^\d+$/.test(property)) {
            return listTarget[Number(property)]
          }
          throw new Error(`nearestUnhitTarget read ${String(property)}`)
        },
      })
    const enemies = Array.from({ length: 200 }, (_unused, index) => target(index + 1, 0))
    const bosses = [target(5, 5)]
    const excluded = new Set<unknown>([enemies[0].sprite])
    const guardedEnemies = indexOnly(enemies)
    const guardedBosses = indexOnly(bosses)

    expect(nearestUnhitTarget(origin, guardedEnemies, guardedBosses, RANGE_SQ, excluded)).toBe(
      enemies[1]
    )
  })
})
