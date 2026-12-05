import { describe, it, expect } from "vitest"
import {
  FALLBACK_VIEW_HEIGHT_PX,
  FALLBACK_VIEW_WIDTH_PX,
  MIN_SPAWN_DIST_PX,
  ON_SCREEN_SPAWN_SHARE,
  SPAWN_AREA_TRIES,
  SPAWN_OUTER_MARGIN_PX,
  SPAWN_WORLD_PAD_PX,
  areaSpawnPoint,
  clampToSpawnArea,
  standInView,
} from "@/data/spawnPoints.rules"
import { isInView } from "@/data/visibleView.rules"
import type { ViewRect } from "@/data/visibleView.rules"
import { swarmerOffsets } from "@/data/enemyBehaviour.rules"
import {
  SWARMER_GROUP_MAX,
  SWARMER_GROUP_MIN,
  SWARMER_GROUP_RADIUS_PX,
} from "@/data/enemyTypes.config"
import { WORLD_MAX_PX, WORLD_MIN_PX } from "@/data/world.config"
import { makeTestRng } from "../../helpers/runRandomFixture"

// Feature 034 T014 (research R5; contract C2): the spawn point as a pure rule; near a border it
// never leaves the spawn area.
// Feature 043 T010 (research R8; contracts/rules.md "Spawns", "Spawn details"; FR-022, SC-007):
// edgeSpawnPoint (a point on a line 60 px outside the view, 2 draws) is replaced by areaSpawnPoint:
// a quarter of the spawns on screen, the rest in a 100 px band around the view, always at least
// 220 px from the hero. The exact-position and the 2-draw cases of edgeSpawnPoint were rewritten
// for the new rule (feature 043, research R8); the clamp and border cases are kept.

const WORLD_MIN = -1_000
const WORLD_MAX = 1_000
const MIN = WORLD_MIN + SPAWN_WORLD_PAD_PX
const MAX = WORLD_MAX - SPAWN_WORLD_PAD_PX
const VIEW: ViewRect = { left: -400, top: -300, right: 400, bottom: 300 }
/** Small float slack for distances that come out of a push onto the 220 px circle. */
const EPSILON = 1e-6

/** An rng that hands out the given values in order, then `fallback`, and counts the draws. */
const scriptedRng = (values: readonly number[], fallback = 0.5) => {
  const state = { draws: 0 }
  return {
    state,
    rng: () => {
      const value = state.draws < values.length ? values[state.draws] : fallback
      state.draws += 1
      return value
    },
  }
}

const pointFor = (
  view: ViewRect,
  draws: readonly number[],
  heroX: number,
  heroY: number,
  keepOut = 0,
  fallback = 0.5
) => {
  const out = { x: 0, y: 0 }
  const scripted = scriptedRng(draws, fallback)
  areaSpawnPoint(view, scripted.rng, heroX, heroY, MIN, MAX, keepOut, out)
  return { out, draws: scripted.state.draws }
}

/** A view of `width` x `height` centred on (centreX, centreY). */
const centredView = (
  centreX: number,
  centreY: number,
  width: number,
  height: number
): ViewRect => ({
  left: centreX - width / 2,
  top: centreY - height / 2,
  right: centreX + width / 2,
  bottom: centreY + height / 2,
})

/** The view grown by SPAWN_OUTER_MARGIN_PX on every side (the spawn area's outer limit). */
const grownView = (view: ViewRect): ViewRect => ({
  left: view.left - SPAWN_OUTER_MARGIN_PX,
  top: view.top - SPAWN_OUTER_MARGIN_PX,
  right: view.right + SPAWN_OUTER_MARGIN_PX,
  bottom: view.bottom + SPAWN_OUTER_MARGIN_PX,
})

describe("spawn point constants", () => {
  it("keeps the values the director used", () => {
    expect(SPAWN_WORLD_PAD_PX).toBe(48)
    expect(MIN_SPAWN_DIST_PX).toBe(220)
  })

  it("names the spawn area of feature 043 (research R8)", () => {
    expect(SPAWN_OUTER_MARGIN_PX).toBe(100)
    expect(SPAWN_AREA_TRIES).toBe(8)
    expect(ON_SCREEN_SPAWN_SHARE).toBe(0.25)
    expect(FALLBACK_VIEW_WIDTH_PX).toBe(390)
    expect(FALLBACK_VIEW_HEIGHT_PX).toBe(844)
  })
})

describe("clampToSpawnArea", () => {
  it("clamps a value into the range and leaves an inside value alone", () => {
    expect(clampToSpawnArea(-5_000, MIN, MAX)).toBe(MIN)
    expect(clampToSpawnArea(5_000, MIN, MAX)).toBe(MAX)
    expect(clampToSpawnArea(123.5, MIN, MAX)).toBe(123.5)
  })
})

describe("standInView", () => {
  it("returns a view that has a size unchanged (the same object)", () => {
    const out: ViewRect = { left: 0, top: 0, right: 0, bottom: 0 }
    expect(standInView(VIEW, 10, 20, out)).toBe(VIEW)
    expect(out).toEqual({ left: 0, top: 0, right: 0, bottom: 0 })
  })

  it("writes the 390 x 844 view centred on the hero for a zero-size view", () => {
    const out: ViewRect = { left: 0, top: 0, right: 0, bottom: 0 }
    const zero: ViewRect = { left: 0, top: 0, right: 0, bottom: 0 }
    expect(standInView(zero, 100, -50, out)).toBe(out)
    expect(out).toEqual({ left: -95, top: -472, right: 295, bottom: 372 })
  })

  it("treats a view with no width or no height as empty", () => {
    const out: ViewRect = { left: 0, top: 0, right: 0, bottom: 0 }
    expect(standInView({ left: 5, top: 0, right: 5, bottom: 300 }, 0, 0, out)).toBe(out)
    expect(standInView({ left: 0, top: 7, right: 300, bottom: 7 }, 0, 0, out)).toBe(out)
  })
})

describe("areaSpawnPoint in the middle of the map", () => {
  // The 800 x 600 view grown by 100 px is -500..500 by -400..400; the hero stands at the origin.
  // Band strips: top and bottom 1000 x 100 (100,000 each), left and right 100 x 600 (60,000
  // each), 320,000 in all. The draws below are exact binary fractions, so the points are exact.
  it("puts a screen try (first draw below 0.25) at left + a * width, top + b * height", () => {
    const { out, draws } = pointFor(VIEW, [0.125, 0.875, 0.5], 0, 0)
    expect(out).toEqual({ x: 300, y: 0 })
    expect(draws).toBe(3)
  })

  it("puts a band try in the top strip: depth from the rest of a, position along from b", () => {
    // a = 5/32: 50,000 of 320,000 falls in the top strip, half way across it (50 px deep).
    const { out, draws } = pointFor(VIEW, [0.5, 0.15625, 0.5], 0, 0)
    expect(out).toEqual({ x: 0, y: -350 })
    expect(draws).toBe(3)
  })

  it("puts a band try in the bottom strip (the full grown width)", () => {
    // a = 15/32: 150,000 is 50,000 into the bottom strip; b = 0.25 is 250 px along -500..500.
    expect(pointFor(VIEW, [0.5, 0.46875, 0.25], 0, 0).out).toEqual({ x: -250, y: 350 })
  })

  it("puts a band try in the left strip (the view's height)", () => {
    // a = 23/32: 230,000 is 30,000 into the left strip (half of it): 50 px left of the view.
    expect(pointFor(VIEW, [0.5, 0.71875, 0.5], 0, 0).out).toEqual({ x: -450, y: 0 })
  })

  it("puts a band try in the right strip", () => {
    // a = 29/32: 290,000 is 30,000 into the right strip; b = 0.25 is 150 px down from the top.
    expect(pointFor(VIEW, [0.5, 0.90625, 0.25], 0, 0).out).toEqual({ x: 450, y: -150 })
  })

  it("tries again when a try is closer than 220 px to the hero: 1 + 2 draws per try", () => {
    // Screen: the first try lands on the hero, the second at (300, 0).
    const screen = pointFor(VIEW, [0.125, 0.5, 0.5, 0.875, 0.5], 0, 0)
    expect(screen.out).toEqual({ x: 300, y: 0 })
    expect(screen.draws).toBe(5)
    // Band: (450, 0) is 150 px from a hero at (300, 0); the next try (0, -350) is 461 px away.
    const band = pointFor(VIEW, [0.5, 0.71875 + 0.1875, 0.5, 0.15625, 0.5], 300, 0)
    expect(band.out).toEqual({ x: 0, y: -350 })
    expect(band.draws).toBe(5)
  })

  it("pushes the last try out to exactly 220 px when no try wins (17 draws)", () => {
    // Seven tries on the hero, the eighth at (100, 0): pushed out along +x to (220, 0).
    const draws = [0.125]
    for (let attempt = 0; attempt < SPAWN_AREA_TRIES - 1; attempt++) draws.push(0.5, 0.5)
    draws.push(0.625, 0.5)
    const { out, draws: used } = pointFor(VIEW, draws, 0, 0)
    expect(out).toEqual({ x: 220, y: 0 })
    expect(used).toBe(1 + 2 * SPAWN_AREA_TRIES)
  })

  it("pushes a swarmer group's last try out to 220 px + the group radius", () => {
    const draws = [0.125]
    for (let attempt = 0; attempt < SPAWN_AREA_TRIES - 1; attempt++) draws.push(0.5, 0.5)
    draws.push(0.625, 0.5)
    const { out } = pointFor(VIEW, draws, 0, 0, SWARMER_GROUP_RADIUS_PX)
    expect(out).toEqual({ x: MIN_SPAWN_DIST_PX + SWARMER_GROUP_RADIUS_PX, y: 0 })
  })

  // Phase C decision (contracts/rules.md "Spawn details"): a group's fallback that is still more
  // than 100 - 40 px beyond the view moves to 260 px from the hero along the view's longer axis.
  it("moves a group's pushed fallback that leaves the area onto the view's longer axis", () => {
    // Phone view on the hero. The last screen try (97.5, -13.1875) is pushed out to 260 px, about
    // 258 px to the right: 63 px beyond the 195 px half width, more than 60. The longer axis is
    // the vertical one; the last try is above the hero, so the group starts 260 px above him.
    const phone = centredView(0, 0, FALLBACK_VIEW_WIDTH_PX, FALLBACK_VIEW_HEIGHT_PX)
    const draws = [0.125]
    for (let attempt = 0; attempt < SPAWN_AREA_TRIES - 1; attempt++) draws.push(0.5, 0.5)
    draws.push(0.75, 0.484375)
    const group = pointFor(phone, draws, 0, 0, SWARMER_GROUP_RADIUS_PX)
    expect(group.out).toEqual({ x: 0, y: -260 })
    expect(group.draws).toBe(1 + 2 * SPAWN_AREA_TRIES)
    // One enemy keeps the radial push: 220 px is only 25 px beyond the view.
    const single = pointFor(phone, draws, 0, 0)
    expect(Math.hypot(single.out.x, single.out.y)).toBeCloseTo(MIN_SPAWN_DIST_PX, 9)
    expect(single.out.x).toBeGreaterThan(200)
  })

  it("moves a group whose every band try is too deep onto the view's longer axis", () => {
    // a = 31/32 is 50,000 into the right strip: 83 px beyond the view. One enemy wins at once; a
    // group loses every try, the push leaves the point where it is, so it moves 260 px along the
    // longer (horizontal) axis of the 800 x 600 view, on the side of the last try.
    const draws = [0.5]
    for (let attempt = 0; attempt < SPAWN_AREA_TRIES; attempt++) draws.push(0.96875, 0.5)
    const single = pointFor(VIEW, draws, 0, 0)
    expect(single.out.x).toBeCloseTo(400 + 250 / 3, 9)
    expect(single.out.y).toBe(0)
    expect(pointFor(VIEW, draws, 0, 0, SWARMER_GROUP_RADIUS_PX).out).toEqual({ x: 260, y: 0 })
  })

  it("uses a length of at least 1 when the last try is on the hero", () => {
    const { out } = pointFor(VIEW, [0.125], 0, 0)
    expect(out).toEqual({ x: 0, y: 0 })
  })

  it("keeps a swarmer group's centre 220 + 40 px from the hero", () => {
    // (240, 0) wins for one enemy but not for a group; the group's next try (300, 0) wins.
    const single = pointFor(VIEW, [0.125, 0.8, 0.5], 0, 0)
    expect(single.out.x).toBeCloseTo(240, 9)
    expect(single.draws).toBe(3)
    const group = pointFor(VIEW, [0.125, 0.8, 0.5, 0.875, 0.5], 0, 0, SWARMER_GROUP_RADIUS_PX)
    expect(group.out).toEqual({ x: 300, y: 0 })
    expect(group.draws).toBe(5)
  })

  it("keeps a swarmer group's band try at most 100 - 40 px beyond the view", () => {
    // a = 7/32: 70,000 into the top strip, 70 px beyond the view: fine for one enemy only.
    expect(pointFor(VIEW, [0.5, 0.21875, 0.5], 0, 0).out).toEqual({ x: 0, y: -370 })
    const group = pointFor(VIEW, [0.5, 0.21875, 0.5, 0.15625, 0.5], 0, 0, SWARMER_GROUP_RADIUS_PX)
    expect(group.out).toEqual({ x: 0, y: -350 })
    expect(group.draws).toBe(5)
  })

  it("measures 'beyond the view' on both axes for a group in a corner of the top strip", () => {
    // b = 1/128 puts the try 92 px left of the view at a depth of 50 px: one enemy is fine, a
    // group of radius 40 would reach past the grown view, so it tries again.
    const corner = [0.5, 0.15625, 0.0078125]
    expect(pointFor(VIEW, corner, 0, 0).out).toEqual({ x: -492.1875, y: -350 })
    const group = pointFor(VIEW, [...corner, 0.15625, 0.5], 0, 0, SWARMER_GROUP_RADIUS_PX)
    expect(group.out).toEqual({ x: 0, y: -350 })
  })

  it("clamps the winning point after the win test", () => {
    // The view reaches past the right border: a = 13/16 is the start of the right strip, so the
    // try (1_100, 0) wins (1_100 px from the hero), then clamps to the margin.
    const view: ViewRect = { left: 300, top: -300, right: 1_100, bottom: 300 }
    expect(pointFor(view, [0.5, 0.8125, 0.5], 0, 0).out).toEqual({ x: MAX, y: 0 })
  })

  it("treats a zero-size view as the 390 x 844 view centred on the hero", () => {
    const zero: ViewRect = { left: 0, top: 0, right: 0, bottom: 0 }
    const phone = centredView(120, -80, FALLBACK_VIEW_WIDTH_PX, FALLBACK_VIEW_HEIGHT_PX)
    for (let seed = 0; seed < 200; seed++) {
      const fromZero = { x: 0, y: 0 }
      const fromPhone = { x: 0, y: 0 }
      areaSpawnPoint(zero, makeTestRng(`zero-${seed}`), 120, -80, MIN, MAX, 0, fromZero)
      areaSpawnPoint(phone, makeTestRng(`zero-${seed}`), 120, -80, MIN, MAX, 0, fromPhone)
      expect(fromZero).toEqual(fromPhone)
    }
  })

  it("gives the same point for the same seed", () => {
    const first = { x: 0, y: 0 }
    const second = { x: 0, y: 0 }
    areaSpawnPoint(VIEW, makeTestRng("same"), 30, 40, MIN, MAX, 0, first)
    areaSpawnPoint(VIEW, makeTestRng("same"), 30, 40, MIN, MAX, 0, second)
    expect(first).toEqual(second)
  })
})

// SC-007 (FR-022): phone and desktop views centred on a hero in the middle of the real field.
describe("areaSpawnPoint over many seeds (SC-007)", () => {
  const SPAWN_MIN = WORLD_MIN_PX + SPAWN_WORLD_PAD_PX
  const SPAWN_MAX = WORLD_MAX_PX - SPAWN_WORLD_PAD_PX
  const HERO_X = 140
  const HERO_Y = -60
  const VIEWS = [
    { name: "phone", view: centredView(HERO_X, HERO_Y, 390, 844) },
    { name: "desktop", view: centredView(HERO_X, HERO_Y, 1_920, 1_080) },
  ]
  const offsetX = new Float32Array(SWARMER_GROUP_MAX)
  const offsetY = new Float32Array(SWARMER_GROUP_MAX)

  /** Pushes `label` into `failures` unless (x, y) is in the grown view and 220 px from the hero. */
  const checkInArea = (x: number, y: number, view: ViewRect, label: string, failures: string[]) => {
    const inGrownView = isInView(x, y, grownView(view))
    const farEnough = Math.hypot(x - HERO_X, y - HERO_Y) >= MIN_SPAWN_DIST_PX - EPSILON
    if (!inGrownView || !farEnough) failures.push(`${label}: (${x}, ${y})`)
  }

  for (const { name, view } of VIEWS) {
    it(`keeps every regular and mini-boss point in the area on a ${name} view (1,000 seeds)`, () => {
      const out = { x: 0, y: 0 }
      const failures: string[] = []
      for (let seed = 0; seed < 1_000; seed++) {
        const rng = makeTestRng(`area-${name}-${seed}`)
        // A few spawns per seed, so later tries of the same stream are covered as well.
        for (let spawn = 0; spawn < 4; spawn++) {
          areaSpawnPoint(view, rng, HERO_X, HERO_Y, SPAWN_MIN, SPAWN_MAX, 0, out)
          checkInArea(out.x, out.y, view, `seed ${seed} spawn ${spawn}`, failures)
        }
      }
      expect(failures).toEqual([])
    })

    it(`keeps every swarmer group member in the area on a ${name} view (1,000 seeds)`, () => {
      const out = { x: 0, y: 0 }
      const failures: string[] = []
      for (let seed = 0; seed < 1_000; seed++) {
        const rng = makeTestRng(`group-${name}-${seed}`)
        for (let spawn = 0; spawn < 4; spawn++) {
          areaSpawnPoint(
            view,
            rng,
            HERO_X,
            HERO_Y,
            SPAWN_MIN,
            SPAWN_MAX,
            SWARMER_GROUP_RADIUS_PX,
            out
          )
          for (let size = SWARMER_GROUP_MIN; size <= SWARMER_GROUP_MAX; size++) {
            swarmerOffsets(size, offsetX, offsetY)
            for (let member = 0; member < size; member++) {
              checkInArea(
                out.x + offsetX[member],
                out.y + offsetY[member],
                view,
                `seed ${seed} spawn ${spawn} group ${size} member ${member}`,
                failures
              )
            }
          }
        }
      }
      expect(failures).toEqual([])
    })

    it(`puts 20% to 30% of the spawns on screen and the rest in the band on a ${name} view`, () => {
      const out = { x: 0, y: 0 }
      let onScreen = 0
      const total = 4_000
      for (let seed = 0; seed < total; seed++) {
        areaSpawnPoint(
          view,
          makeTestRng(`share-${name}-${seed}`),
          HERO_X,
          HERO_Y,
          SPAWN_MIN,
          SPAWN_MAX,
          0,
          out
        )
        if (isInView(out.x, out.y, view)) {
          onScreen += 1
        } else {
          expect(isInView(out.x, out.y, grownView(view))).toBe(true)
        }
      }
      expect(onScreen / total).toBeGreaterThanOrEqual(0.2)
      expect(onScreen / total).toBeLessThanOrEqual(0.3)
    })
  }
})

describe("areaSpawnPoint near the border", () => {
  const NEAR = 900
  const HEROES = [
    [-NEAR, -NEAR],
    [NEAR, -NEAR],
    [-NEAR, NEAR],
    [NEAR, NEAR],
    [0, -NEAR],
    [0, NEAR],
    [-NEAR, 0],
    [NEAR, 0],
  ]
  const PART_DRAWS = [0.1, 0.6]
  const A_DRAWS = [0, 0.1, 0.3, 0.6, 0.9, 0.99]
  const B_DRAWS = [0, 0.3, 0.5, 0.99]

  it("stays inside the spawn area for every corner, edge midpoint, part and position draw", () => {
    for (const [heroX, heroY] of HEROES) {
      const view = centredView(heroX, heroY, 800, 600)
      for (const partDraw of PART_DRAWS) {
        for (const aDraw of A_DRAWS) {
          for (const bDraw of B_DRAWS) {
            for (const keepOut of [0, SWARMER_GROUP_RADIUS_PX]) {
              // Every try uses the same a and b, so a losing pair ends in the push fallback.
              const draws = [partDraw]
              for (let attempt = 0; attempt < SPAWN_AREA_TRIES; attempt++) draws.push(aDraw, bDraw)
              const { out } = pointFor(view, draws, heroX, heroY, keepOut)
              expect(out.x).toBeGreaterThanOrEqual(MIN)
              expect(out.x).toBeLessThanOrEqual(MAX)
              expect(out.y).toBeGreaterThanOrEqual(MIN)
              expect(out.y).toBeLessThanOrEqual(MAX)
            }
          }
        }
      }
    }
  })

  it("pushes, then clamps: a push that leaves the map ends on the margin", () => {
    // Hero 100 px from the right and bottom borders. Every try is the screen point (950, 900),
    // 50 px from the hero; the fallback pushes it to x = 1_120, and the clamp wins.
    const view: ViewRect = { left: 500, top: 600, right: 1_300, bottom: 1_200 }
    const draws = [0.125]
    for (let attempt = 0; attempt < SPAWN_AREA_TRIES; attempt++) draws.push(0.5625, 0.5)
    const { out } = pointFor(view, draws, 900, 900)
    expect(out).toEqual({ x: MAX, y: 900 })
    expect(Math.hypot(out.x - 900, out.y - 900)).toBeLessThan(MIN_SPAWN_DIST_PX)
  })
})
