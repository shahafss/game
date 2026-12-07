import { describe, it, expect } from "vitest"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { nearestTarget, nearestUnhitTarget } from "@/game/util/math"
import type { ViewRect } from "@/data/visibleView.rules"

const target = (x: number, y: number, alive = true) => ({ alive, sprite: { x, y } })
const origin = { x: 0, y: 0 }
const RANGE_SQ = 500 * 500
/**
 * Feature 043 T009 (research R7): a view that holds every test point, for the cases that are about
 * range, order or exclusion and not about the view.
 */
const WIDE_VIEW: ViewRect = { left: -1e6, top: -1e6, right: 1e6, bottom: 1e6 }

describe("nearestTarget", () => {
  it("prefers a closer regular enemy over a farther boss", () => {
    const enemy = target(100, 0)
    const boss = target(300, 0)
    expect(nearestTarget(origin, [enemy], [boss], RANGE_SQ, WIDE_VIEW)).toBe(enemy)
  })

  it("prefers a closer boss over a farther enemy", () => {
    const enemy = target(300, 0)
    const boss = target(100, 0)
    expect(nearestTarget(origin, [enemy], [boss], RANGE_SQ, WIDE_VIEW)).toBe(boss)
  })

  it("ignores out-of-range and dead targets", () => {
    const deadEnemy = target(10, 0, false)
    const farBoss = target(900, 0)
    const deadBoss = target(20, 0, false)
    const liveEnemy = target(400, 0)
    expect(
      nearestTarget(origin, [deadEnemy, liveEnemy], [farBoss, deadBoss], RANGE_SQ, WIDE_VIEW)
    ).toBe(liveEnemy)
  })

  it("returns the nearest enemy when there are no bosses", () => {
    const near = target(50, 0)
    const far = target(200, 0)
    expect(nearestTarget(origin, [far, near], [], RANGE_SQ, WIDE_VIEW)).toBe(near)
  })

  it("returns null when nothing is in range", () => {
    expect(
      nearestTarget(origin, [target(900, 0)], [target(0, 900)], RANGE_SQ, WIDE_VIEW)
    ).toBeNull()
    expect(nearestTarget(origin, [], [], RANGE_SQ, WIDE_VIEW)).toBeNull()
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
    expect(
      nearestUnhitTarget(origin, [dead, hit, free], [bossHit], RANGE_SQ, excluded, WIDE_VIEW)
    ).toBe(free)
  })

  it("respects the range", () => {
    expect(
      nearestUnhitTarget(origin, [target(600, 0)], [target(0, 700)], RANGE_SQ, none, WIDE_VIEW)
    ).toBeNull()
    expect(nearestUnhitTarget(origin, [target(100, 0)], [], 99 * 99, none, WIDE_VIEW)).toBeNull()
  })

  it("picks the nearest across enemies and bosses, a tie going to the regular enemy", () => {
    const enemy = target(200, 0)
    const closerBoss = target(0, 100)
    expect(nearestUnhitTarget(origin, [enemy], [closerBoss], RANGE_SQ, none, WIDE_VIEW)).toBe(
      closerBoss
    )
    const tiedBoss = target(0, 200)
    expect(nearestUnhitTarget(origin, [enemy], [tiedBoss], RANGE_SQ, none, WIDE_VIEW)).toBe(enemy)
  })

  it("returns null when everything is excluded or the lists are empty", () => {
    const only = target(50, 0)
    expect(
      nearestUnhitTarget(origin, [only], [], RANGE_SQ, new Set([only.sprite]), WIDE_VIEW)
    ).toBeNull()
    expect(nearestUnhitTarget(origin, [], [], RANGE_SQ, none, WIDE_VIEW)).toBeNull()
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

    expect(
      nearestUnhitTarget(origin, guardedEnemies, guardedBosses, RANGE_SQ, excluded, WIDE_VIEW)
    ).toBe(enemies[1])
  })
})

// ─── The visible view (feature 043 T009; FR-019, SC-007, research R7) ───────────────────────────

describe("nearestTarget and nearestUnhitTarget with the visible view (SC-007)", () => {
  const none: ReadonlySet<unknown> = new Set()
  const hero = { x: 1_500, y: 1_500 }
  /** A phone portrait view (390 x 844) centred on the hero. */
  const phoneView: ViewRect = { left: 1_305, top: 1_078, right: 1_695, bottom: 1_922 }
  /** A desktop view (1920 x 1080) centred on the hero. */
  const desktopView: ViewRect = { left: 540, top: 960, right: 2_460, bottom: 2_040 }
  /** Today's active-skill and basic-attack range (520 px). */
  const range520Sq = 520 * 520

  it("leaves out an enemy and a boss 300 px to the side on a phone even though they are in range", () => {
    const offView = target(hero.x + 300, hero.y)
    const offViewBoss = target(hero.x - 300, hero.y)
    expect(nearestTarget(hero, [offView], [offViewBoss], range520Sq, phoneView)).toBeNull()
    expect(
      nearestUnhitTarget(hero, [offView], [offViewBoss], range520Sq, none, phoneView)
    ).toBeNull()
  })

  it("chooses the enemy once it is 20 px inside the view", () => {
    const inView = target(phoneView.right - 20, hero.y)
    expect(nearestTarget(hero, [inView], [], range520Sq, phoneView)).toBe(inView)
    expect(nearestUnhitTarget(hero, [inView], [], range520Sq, none, phoneView)).toBe(inView)
  })

  it("passes over a nearer off-view enemy for a farther one in view", () => {
    const nearOffView = target(hero.x - 210, hero.y)
    const farInView = target(hero.x, hero.y + 400)
    expect(nearestTarget(hero, [nearOffView, farInView], [], range520Sq, phoneView)).toBe(farInView)
    expect(
      nearestUnhitTarget(hero, [nearOffView, farInView], [], range520Sq, none, phoneView)
    ).toBe(farInView)
  })

  it("still leaves out an in-view enemy beyond the range (the view never extends reach)", () => {
    const beyondRange = target(hero.x + 700, hero.y)
    expect(nearestTarget(hero, [beyondRange], [], range520Sq, desktopView)).toBeNull()
    expect(nearestUnhitTarget(hero, [beyondRange], [], range520Sq, none, desktopView)).toBeNull()
  })

  it("counts a target on the view edge as in view", () => {
    const onCorner = target(phoneView.right, phoneView.bottom - 400)
    expect(nearestTarget(hero, [onCorner], [], range520Sq, phoneView)).toBe(onCorner)
    expect(nearestUnhitTarget(hero, [onCorner], [], range520Sq, none, phoneView)).toBe(onCorner)
  })

  it("nearestTarget allocates nothing: it reads the lists by index and length only", () => {
    const indexOnly = <T extends object>(list: T[]): T[] =>
      new Proxy(list, {
        get(listTarget, property) {
          if (property === "length") return listTarget.length
          if (typeof property === "string" && /^\d+$/.test(property)) {
            return listTarget[Number(property)]
          }
          throw new Error(`nearestTarget read ${String(property)}`)
        },
      })
    const enemies = Array.from({ length: 50 }, (_unused, index) => target(index + 1, 0))
    expect(nearestTarget(origin, indexOnly(enemies), indexOnly([]), RANGE_SQ, WIDE_VIEW)).toBe(
      enemies[0]
    )
  })

  it("creates no function per call: the targeting helpers hold no arrow function of their own", () => {
    const source = readFileSync(resolve(__dirname, "../../../src/game/util/math.ts"), "utf8")
    // Each exported helper runs from its declaration to the next top-level declaration; its own
    // `=>` is the only one allowed (a callback written inside would be a new function per call)
    for (const name of ["nearestTarget", "nearestUnhitTarget"]) {
      const start = source.indexOf(`export const ${name} =`)
      expect(start).toBeGreaterThanOrEqual(0)
      const rest = source.slice(start + 1)
      const nextDeclaration = rest.search(/\n(export )?(const|interface|type) /)
      const body = nextDeclaration < 0 ? rest : rest.slice(0, nextDeclaration)
      expect(body.match(/=>/g) ?? []).toHaveLength(1)
    }
  })
})
