import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { describe, expect, it } from "vitest"
import {
  arrowSideOffset,
  cleaveHits,
  lockedTargetIndex,
  nearestTargetsInto,
  nearestUnchosenInto,
  nextChainTarget,
  steerArrow,
  writeArrowLane,
} from "@/data/basicAttackTargeting.rules"
import type { ArrowLane, PointTarget } from "@/data/basicAttackTargeting.rules"
import type { ViewRect } from "@/data/visibleView.rules"
import {
  ARROW_HOMING_DELAY_MS,
  ARROW_HOMING_TURN_GROWTH_DEG_PER_S2,
  ARROW_HOMING_TURN_START_DEG_PER_S,
} from "@/data/basicAttackCards.config"
import { BASIC_ATTACK_CONFIG } from "@/data/basicAttack.config"
import { ENEMY_ARCHETYPE_STATS } from "@/data/enemies.config"
import { BOW_KICK_TIMING } from "@/data/heroArt.config"
import { PHYSICS_SLICE_MAX_MS } from "@/data/runClock.rules"

// Feature 040 T004 (contracts/basic-attack-rules.md "Targeting", research R6).

interface TestTarget extends PointTarget {
  readonly name: string
  alive: boolean
}

const target = (name: string, x: number, y: number, alive = true): TestTarget => ({
  name,
  alive,
  sprite: { x, y },
})

const namesOf = (targets: readonly TestTarget[]): string[] => targets.map((entry) => entry.name)

/**
 * Feature 043 T009 (research R7): a view that holds every test point, for the cases that are about
 * range, order or exclusion and not about the view.
 */
const WIDE_VIEW: ViewRect = { left: -1e6, top: -1e6, right: 1e6, bottom: 1e6 }

describe("nearestTargetsInto", () => {
  it("fills out nearest first across enemies and bosses together", () => {
    const enemies = [target("e far", 50, 0), target("e near", 10, 0)]
    const bosses = [target("boss mid", 30, 0)]
    const out: TestTarget[] = []
    const written = nearestTargetsInto(out, 0, 0, enemies, bosses, 100 * 100, 5, WIDE_VIEW)
    expect(written).toBe(3)
    expect(namesOf(out)).toEqual(["e near", "boss mid", "e far"])
  })

  it("keeps only `count` targets, the nearest", () => {
    const enemies = [target("a", 40, 0), target("b", 10, 0), target("c", 30, 0), target("d", 20, 0)]
    const out: TestTarget[] = []
    expect(nearestTargetsInto(out, 0, 0, enemies, [], 1e6, 2, WIDE_VIEW)).toBe(2)
    expect(namesOf(out)).toEqual(["b", "d"])
  })

  it("clears the output first", () => {
    const out = [target("stale", 0, 0)]
    expect(nearestTargetsInto(out, 0, 0, [target("a", 5, 0)], [], 100, 3, WIDE_VIEW)).toBe(1)
    expect(namesOf(out)).toEqual(["a"])
    expect(nearestTargetsInto(out, 0, 0, [], [], 100, 3, WIDE_VIEW)).toBe(0)
    expect(out).toHaveLength(0)
  })

  it("includes a target exactly at the range edge and leaves out one beyond it", () => {
    const enemies = [target("edge", 10, 0), target("beyond", 10.01, 0)]
    const out: TestTarget[] = []
    nearestTargetsInto(out, 0, 0, enemies, [], 100, 5, WIDE_VIEW)
    expect(namesOf(out)).toEqual(["edge"])
  })

  it("skips dead and excluded targets", () => {
    const dead = target("dead", 1, 0, false)
    const excluded = target("excluded", 2, 0)
    const kept = target("kept", 3, 0)
    const out: TestTarget[] = []
    nearestTargetsInto(
      out,
      0,
      0,
      [dead, excluded, kept],
      [],
      100,
      5,
      WIDE_VIEW,
      new Set([excluded])
    )
    expect(namesOf(out)).toEqual(["kept"])
  })

  it("keeps list order on ties, enemies before bosses", () => {
    const enemies = [target("e1", 10, 0), target("e2", 0, 10)]
    const bosses = [target("boss", -10, 0)]
    const out: TestTarget[] = []
    nearestTargetsInto(out, 0, 0, enemies, bosses, 1000, 3, WIDE_VIEW)
    expect(namesOf(out)).toEqual(["e1", "e2", "boss"])
    nearestTargetsInto(out, 0, 0, enemies, bosses, 1000, 2, WIDE_VIEW)
    expect(namesOf(out)).toEqual(["e1", "e2"])
  })

  it("a count of 0 writes nothing", () => {
    const out: TestTarget[] = []
    expect(nearestTargetsInto(out, 0, 0, [target("a", 1, 0)], [], 100, 0, WIDE_VIEW)).toBe(0)
    expect(out).toHaveLength(0)
  })

  it("measures from the given origin", () => {
    const enemies = [target("left", -100, 50), target("right", 100, 50)]
    const out: TestTarget[] = []
    nearestTargetsInto(out, 90, 50, enemies, [], 1e6, 1, WIDE_VIEW)
    expect(namesOf(out)).toEqual(["right"])
  })
})

describe("nextChainTarget (today's pickNextChainTarget cases)", () => {
  it("picks the nearest alive enemy not excluded", () => {
    const near = target("near", 10, 0)
    const far = target("far", 30, 0)
    expect(nextChainTarget(0, 0, [far, near], new Set(), 100 * 100, WIDE_VIEW)).toBe(near)
    expect(nextChainTarget(0, 0, [far, near], new Set([near]), 100 * 100, WIDE_VIEW)).toBe(far)
  })

  it("skips dead enemies", () => {
    const dead = target("dead", 5, 0, false)
    const alive = target("alive", 20, 0)
    expect(nextChainTarget(0, 0, [dead, alive], new Set(), 1e6, WIDE_VIEW)).toBe(alive)
  })

  it("respects the reach with a strict comparison", () => {
    const atReach = target("atReach", 10, 0)
    expect(nextChainTarget(0, 0, [atReach], new Set(), 100, WIDE_VIEW)).toBeNull()
    expect(nextChainTarget(0, 0, [atReach], new Set(), 100.01, WIDE_VIEW)).toBe(atReach)
  })

  it("returns null when nothing qualifies, and works from the hop origin", () => {
    expect(nextChainTarget(0, 0, [], new Set(), 1e6, WIDE_VIEW)).toBeNull()
    const a = target("a", 100, 0)
    const b = target("b", 120, 0)
    expect(nextChainTarget(118, 0, [a, b], new Set(), 1e6, WIDE_VIEW)).toBe(b)
  })

  it("only looks at the enemy list it is given (a boss is never hopped to)", () => {
    const boss = target("boss", 1, 0)
    const enemy = target("enemy", 50, 0)
    // The caller passes enemies only; a boss in a separate list can never be returned.
    expect(nextChainTarget(0, 0, [enemy], new Set(), 1e6, WIDE_VIEW)).toBe(enemy)
    expect(nextChainTarget(0, 0, [enemy], new Set(), 1e6, WIDE_VIEW)).not.toBe(boss)
  })
})

// ─── The visible view (feature 043 T009; FR-019, SC-007, research R7) ───────────────────────────

/** The hero, away from the world border. */
const HERO_X = 1_500
const HERO_Y = 1_500
/** A phone portrait view (390 x 844) centred on the hero. */
const PHONE_VIEW: ViewRect = {
  left: HERO_X - 195,
  top: HERO_Y - 422,
  right: HERO_X + 195,
  bottom: HERO_Y + 422,
}
/** A desktop view (1920 x 1080) centred on the hero. */
const DESKTOP_VIEW: ViewRect = {
  left: HERO_X - 960,
  top: HERO_Y - 540,
  right: HERO_X + 960,
  bottom: HERO_Y + 540,
}
/** Today's basic-attack and active-skill target range (520 px). */
const RANGE_SQ = 520 * 520
/** 300 px to the side: in range, but off a phone view. */
const OFF_VIEW_X = HERO_X + 300
/** The same enemy once it walked 20 px into the view. */
const JUST_IN_VIEW_X = PHONE_VIEW.right - 20

describe("nearestTargetsInto and the visible view (SC-007)", () => {
  it("leaves out an enemy 300 px to the side on a phone even though it is in range", () => {
    const offView = target("off view", OFF_VIEW_X, HERO_Y)
    const out: TestTarget[] = []
    expect(nearestTargetsInto(out, HERO_X, HERO_Y, [offView], [], RANGE_SQ, 3, PHONE_VIEW)).toBe(0)
    expect(out).toHaveLength(0)
  })

  it("chooses it once it is 20 px inside the view", () => {
    const inView = target("in view", JUST_IN_VIEW_X, HERO_Y)
    const out: TestTarget[] = []
    expect(nearestTargetsInto(out, HERO_X, HERO_Y, [inView], [], RANGE_SQ, 3, PHONE_VIEW)).toBe(1)
    expect(namesOf(out)).toEqual(["in view"])
  })

  it("leaves out an off-view boss too, and fills the shot with the in-view targets only", () => {
    const nearOffView = target("near off view", HERO_X - 210, HERO_Y)
    const farInView = target("far in view", HERO_X, HERO_Y + 400)
    const offViewBoss = target("boss off view", HERO_X + 250, HERO_Y)
    const inViewBoss = target("boss in view", HERO_X, HERO_Y - 300)
    const out: TestTarget[] = []
    const written = nearestTargetsInto(
      out,
      HERO_X,
      HERO_Y,
      [nearOffView, farInView],
      [offViewBoss, inViewBoss],
      RANGE_SQ,
      5,
      PHONE_VIEW
    )
    expect(written).toBe(2)
    expect(namesOf(out)).toEqual(["boss in view", "far in view"])
  })

  it("still leaves out an in-view enemy beyond the range (the view never extends reach)", () => {
    const beyondRange = target("beyond range", HERO_X + 700, HERO_Y)
    const out: TestTarget[] = []
    expect(
      nearestTargetsInto(out, HERO_X, HERO_Y, [beyondRange], [], RANGE_SQ, 3, DESKTOP_VIEW)
    ).toBe(0)
  })

  it("counts a target on the view edge as in view", () => {
    const onEdge = target("on edge", PHONE_VIEW.right, HERO_Y)
    const out: TestTarget[] = []
    expect(nearestTargetsInto(out, HERO_X, HERO_Y, [onEdge], [], RANGE_SQ, 1, PHONE_VIEW)).toBe(1)
  })

  it("applies the view and the exclusion together", () => {
    const excluded = target("excluded", HERO_X + 10, HERO_Y)
    const offView = target("off view", OFF_VIEW_X, HERO_Y)
    const kept = target("kept", HERO_X, HERO_Y + 100)
    const out: TestTarget[] = []
    nearestTargetsInto(
      out,
      HERO_X,
      HERO_Y,
      [excluded, offView, kept],
      [],
      RANGE_SQ,
      5,
      PHONE_VIEW,
      new Set([excluded])
    )
    expect(namesOf(out)).toEqual(["kept"])
  })
})

describe("nextChainTarget and the visible view (SC-007)", () => {
  it("does not hop to an enemy 300 px to the side on a phone even though it is within reach", () => {
    const offView = target("off view", OFF_VIEW_X, HERO_Y)
    expect(nextChainTarget(HERO_X, HERO_Y, [offView], new Set(), RANGE_SQ, PHONE_VIEW)).toBeNull()
  })

  it("hops to it once it is 20 px inside the view", () => {
    const inView = target("in view", JUST_IN_VIEW_X, HERO_Y)
    expect(nextChainTarget(HERO_X, HERO_Y, [inView], new Set(), RANGE_SQ, PHONE_VIEW)).toBe(inView)
  })

  it("passes over a nearer off-view enemy for a farther one in view", () => {
    // The hop starts from the last target hit, near the view's right edge
    const fromX = PHONE_VIEW.right - 10
    const nearOffView = target("near off view", PHONE_VIEW.right + 30, HERO_Y)
    const farInView = target("far in view", HERO_X - 100, HERO_Y)
    expect(
      nextChainTarget(fromX, HERO_Y, [nearOffView, farInView], new Set(), RANGE_SQ, PHONE_VIEW)
    ).toBe(farInView)
  })

  it("still respects the reach for an in-view enemy", () => {
    const beyondReach = target("beyond reach", HERO_X + 700, HERO_Y)
    expect(
      nextChainTarget(HERO_X, HERO_Y, [beyondReach], new Set(), RANGE_SQ, DESKTOP_VIEW)
    ).toBeNull()
  })
})

// Feature 043 T009 (research R7, constitution IX): Toxic Pool's scan for the next pool target,
// moved out of ToxicPool.ts into the pure rules.
describe("nearestUnchosenInto", () => {
  const nothingChosen = (): boolean => false

  it("returns the nearest alive enemy or boss in range, or null", () => {
    const far = target("far", 300, 0)
    const near = target("near", 100, 0)
    const dead = target("dead", 10, 0, false)
    const boss = target("boss", 0, 200)
    expect(
      nearestUnchosenInto(0, 0, [far, dead, near], [boss], RANGE_SQ, WIDE_VIEW, nothingChosen)
    ).toBe(near)
    expect(nearestUnchosenInto(0, 0, [far], [boss], RANGE_SQ, WIDE_VIEW, nothingChosen)).toBe(boss)
    expect(nearestUnchosenInto(0, 0, [], [], RANGE_SQ, WIDE_VIEW, nothingChosen)).toBeNull()
  })

  it("skips the targets already chosen", () => {
    const first = target("first", 100, 0)
    const second = target("second", 200, 0)
    const isChosen = (candidate: TestTarget): boolean => candidate === first
    expect(nearestUnchosenInto(0, 0, [first, second], [], RANGE_SQ, WIDE_VIEW, isChosen)).toBe(
      second
    )
  })

  it("includes a target exactly at the range edge and leaves out one beyond it", () => {
    const edge = target("edge", 10, 0)
    const beyond = target("beyond", 10.01, 0)
    expect(nearestUnchosenInto(0, 0, [edge], [], 100, WIDE_VIEW, nothingChosen)).toBe(edge)
    expect(nearestUnchosenInto(0, 0, [beyond], [], 100, WIDE_VIEW, nothingChosen)).toBeNull()
  })

  it("gives a tie to the later candidate, a boss after the enemies (Toxic Pool's order)", () => {
    const enemyA = target("a", 100, 0)
    const enemyB = target("b", 0, 100)
    const boss = target("boss", -100, 0)
    expect(
      nearestUnchosenInto(0, 0, [enemyA, enemyB], [], RANGE_SQ, WIDE_VIEW, nothingChosen)
    ).toBe(enemyB)
    expect(
      nearestUnchosenInto(0, 0, [enemyA, enemyB], [boss], RANGE_SQ, WIDE_VIEW, nothingChosen)
    ).toBe(boss)
  })

  it("leaves out an enemy 300 px to the side on a phone even though it is in range (SC-007)", () => {
    const offView = target("off view", OFF_VIEW_X, HERO_Y)
    const offViewBoss = target("boss off view", HERO_X - 300, HERO_Y)
    expect(
      nearestUnchosenInto(
        HERO_X,
        HERO_Y,
        [offView],
        [offViewBoss],
        RANGE_SQ,
        PHONE_VIEW,
        nothingChosen
      )
    ).toBeNull()
  })

  it("chooses it once it is 20 px inside the view, and keeps the range", () => {
    const inView = target("in view", JUST_IN_VIEW_X, HERO_Y)
    expect(
      nearestUnchosenInto(HERO_X, HERO_Y, [inView], [], RANGE_SQ, PHONE_VIEW, nothingChosen)
    ).toBe(inView)
    const beyondRange = target("beyond range", HERO_X + 700, HERO_Y)
    expect(
      nearestUnchosenInto(HERO_X, HERO_Y, [beyondRange], [], RANGE_SQ, DESKTOP_VIEW, nothingChosen)
    ).toBeNull()
  })

  it("allocates nothing: it reads the lists by index and length only", () => {
    const indexOnly = <T extends object>(list: T[]): T[] =>
      new Proxy(list, {
        get(listTarget, property) {
          if (property === "length") return listTarget.length
          if (typeof property === "string" && /^\d+$/.test(property)) {
            return listTarget[Number(property)]
          }
          throw new Error(`nearestUnchosenInto read ${String(property)}`)
        },
      })
    const enemies = Array.from({ length: 50 }, (_unused, index) =>
      target(`e${index}`, index + 1, 0)
    )
    const isChosen = (candidate: TestTarget): boolean => candidate === enemies[0]
    expect(
      nearestUnchosenInto(0, 0, indexOnly(enemies), indexOnly([]), RANGE_SQ, WIDE_VIEW, isChosen)
    ).toBe(enemies[1])
  })
})

describe("arrowSideOffset", () => {
  it("gives +1, -1, +2, -2 steps for k = 0..3", () => {
    const step = 0.25
    expect([0, 1, 2, 3].map((index) => arrowSideOffset(index, step))).toEqual([
      step,
      -step,
      2 * step,
      -2 * step,
    ])
  })
})

// ─── Volley lanes (feature 040 Revision 2 T027; spec FR-015b, research R21) ─────────────────────

const DEG = Math.PI / 180
/** The spec's values (research R21): lanes 24 px apart, side arrows 16° apart, 18 px hero offset. */
const LANE_PX = 24
const SIDE_STEP_RAD = 16 * DEG
const HERO_OFFSET_PX = 18
/** How far an arrow flies: 540 px/s for 1,400 ms (ProjectileAttack). */
const FLIGHT_PX = 756

const newLane = (): ArrowLane => ({ x: 0, y: 0, angle: 0 })

/** The smallest signed angle from `from` to `to`, in (-PI, PI]. */
const angleDelta = (to: number, from: number): number =>
  Math.atan2(Math.sin(to - from), Math.cos(to - from))

/** Signed distance of (x, y) from the base point across the first direction (+ = the (-sin, cos) side). */
const acrossOf = (x: number, y: number, baseX: number, baseY: number, firstAngle: number): number =>
  -(x - baseX) * Math.sin(firstAngle) + (y - baseY) * Math.cos(firstAngle)

/** Distance of (x, y) from the base point along the first direction. */
const alongOf = (x: number, y: number, baseX: number, baseY: number, firstAngle: number): number =>
  (x - baseX) * Math.cos(firstAngle) + (y - baseY) * Math.sin(firstAngle)

/** One arrow of a shot: where it leaves, its angle, its lane units and whether it had a target. */
interface ShotArrow {
  readonly x: number
  readonly y: number
  readonly angle: number
  readonly laneUnits: number
  readonly targeted: boolean
}

/**
 * Fires a shot the way ProjectileAttack does: arrow 0 from the base point at the first target
 * (18 px ahead along its direction without the bow start), arrows 1+ through writeArrowLane, arrow
 * k aimed at target k when there is one.
 */
const fireShot = (
  arrows: number,
  targets: readonly (readonly [number, number])[],
  baseX: number,
  baseY: number,
  atBow: boolean
): ShotArrow[] => {
  const firstAngle = Math.atan2(targets[0][1] - baseY, targets[0][0] - baseX)
  const offset = atBow ? 0 : HERO_OFFSET_PX
  const shot: ShotArrow[] = [
    {
      x: baseX + Math.cos(firstAngle) * offset,
      y: baseY + Math.sin(firstAngle) * offset,
      angle: firstAngle,
      laneUnits: 0,
      targeted: true,
    },
  ]
  const lane = newLane()
  for (let arrowIndex = 1; arrowIndex < arrows; arrowIndex++) {
    const hasTarget = arrowIndex < targets.length
    const [targetX, targetY] = hasTarget ? targets[arrowIndex] : [0, 0]
    writeArrowLane(arrowIndex, firstAngle, baseX, baseY, hasTarget, targetX, targetY, atBow, lane)
    // The lane point is the fire point less the hero offset along the arrow's own direction
    const laneX = lane.x - Math.cos(lane.angle) * offset
    const laneY = lane.y - Math.sin(lane.angle) * offset
    shot.push({
      x: lane.x,
      y: lane.y,
      angle: lane.angle,
      laneUnits: Math.round(acrossOf(laneX, laneY, baseX, baseY, firstAngle) / LANE_PX),
      targeted: hasTarget,
    })
  }
  return shot
}

const crossProduct = (
  originX: number,
  originY: number,
  pointX: number,
  pointY: number,
  otherX: number,
  otherY: number
): number => (pointX - originX) * (otherY - originY) - (pointY - originY) * (otherX - originX)

/** Whether the flight paths of two arrows (FLIGHT_PX long from where they leave) cross. */
const pathsCross = (first: ShotArrow, second: ShotArrow): boolean => {
  const firstEndX = first.x + Math.cos(first.angle) * FLIGHT_PX
  const firstEndY = first.y + Math.sin(first.angle) * FLIGHT_PX
  const secondEndX = second.x + Math.cos(second.angle) * FLIGHT_PX
  const secondEndY = second.y + Math.sin(second.angle) * FLIGHT_PX
  const firstSideOfStart = crossProduct(first.x, first.y, firstEndX, firstEndY, second.x, second.y)
  const firstSideOfEnd = crossProduct(
    first.x,
    first.y,
    firstEndX,
    firstEndY,
    secondEndX,
    secondEndY
  )
  const secondSideOfStart = crossProduct(
    second.x,
    second.y,
    secondEndX,
    secondEndY,
    first.x,
    first.y
  )
  const secondSideOfEnd = crossProduct(
    second.x,
    second.y,
    secondEndX,
    secondEndY,
    firstEndX,
    firstEndY
  )
  return firstSideOfStart * firstSideOfEnd < 0 && secondSideOfStart * secondSideOfEnd < 0
}

/** Rotates the point (x, y) by `angle` around (0, 0), then moves it by (shiftX, shiftY). */
const placed = (
  x: number,
  y: number,
  angle: number,
  shiftX: number,
  shiftY: number
): readonly [number, number] => [
  shiftX + x * Math.cos(angle) - y * Math.sin(angle),
  shiftY + x * Math.sin(angle) + y * Math.cos(angle),
]

describe("writeArrowLane (feature 040 Revision 2, FR-015b)", () => {
  const firstAngle = 0.6
  const baseX = 40
  const baseY = -30
  /** A target far ahead on the first direction, so a targeted arrow aims normally. */
  const aheadX = baseX + Math.cos(firstAngle) * 300
  const aheadY = baseY + Math.sin(firstAngle) * 300

  it("puts a 5-arrow shot's lanes at 0, +24, -24, +48, -48 px across the first direction", () => {
    for (const hasTarget of [false, true]) {
      // Arrow 0 leaves from the base point itself (lane 0); arrows 1-4 from their lanes
      const points: [number, number][] = [[baseX, baseY]]
      for (let arrowIndex = 1; arrowIndex < 5; arrowIndex++) {
        const lane = newLane()
        writeArrowLane(arrowIndex, firstAngle, baseX, baseY, hasTarget, aheadX, aheadY, true, lane)
        points.push([lane.x, lane.y])
      }

      const across = points.map(([x, y]) => acrossOf(x, y, baseX, baseY, firstAngle))
      const along = points.map(([x, y]) => alongOf(x, y, baseX, baseY, firstAngle))
      ;[0, 24, -24, 48, -48].forEach((expected, index) =>
        expect(across[index]).toBeCloseTo(expected, 9)
      )
      for (const distance of along) expect(distance).toBeCloseTo(0, 9)
      for (let first = 0; first < points.length; first++) {
        for (let second = first + 1; second < points.length; second++) {
          const gap = Math.hypot(
            points[first][0] - points[second][0],
            points[first][1] - points[second][1]
          )
          expect(gap).toBeGreaterThanOrEqual(LANE_PX - 1e-9)
        }
      }
    }
  })

  it("turns an untargeted arrow toward its own lane's side, farther lanes more: +16°, -16°, +32°, -32°", () => {
    const lane = newLane()
    ;[16, -16, 32, -32].forEach((expectedDeg, index) => {
      const arrowIndex = index + 1
      writeArrowLane(arrowIndex, firstAngle, baseX, baseY, false, 0, 0, true, lane)
      const offset = angleDelta(lane.angle, firstAngle)
      expect(offset).toBeCloseTo(expectedDeg * DEG, 9)
      expect(Math.sign(offset)).toBe(Math.sign(acrossOf(lane.x, lane.y, baseX, baseY, firstAngle)))
    })
    expect(SIDE_STEP_RAD).toBeCloseTo(16 * DEG, 12)
  })

  // The plan review's last Critical (lane crossing): with the old pairing (side arrows counted from
  // arrowIndex - targetCount) arrow 2 of a 2-target volley sat in lane -1 but turned +14°, across
  // arrow 0's path. Now an untargeted arrow always turns toward its own lane's side.
  describe("untargeted arrows never cross the volley", () => {
    /** Target layouts in the shot's order (arrow k aims at target k), the first 150 px along +x. */
    const twoTargetLayouts: readonly (readonly (readonly [number, number])[])[] = [
      // the second target on the + side, then on the - side, then nearly behind
      [
        [150, 0],
        [60, 120],
      ],
      [
        [150, 0],
        [60, -120],
      ],
      [
        [150, 0],
        [-140, -60],
      ],
    ]
    const fourTargetLayouts: readonly (readonly (readonly [number, number])[])[] = [
      [
        [150, 0],
        [100, 90],
        [-80, -150],
        [40, -190],
      ],
      [
        [150, 0],
        [30, -160],
        [-170, 20],
        [120, 140],
      ],
    ]
    /** First directions to rotate the layouts to (PI - 0.01 checks the wrap at +-PI). */
    const rotations = [0, 1.1, 2.5, -2.0, Math.PI - 0.01]

    const cases: { arrows: number; layouts: typeof twoTargetLayouts; label: string }[] = [
      { arrows: 3, layouts: twoTargetLayouts, label: "level 3, 2 targets" },
      { arrows: 5, layouts: twoTargetLayouts, label: "level 5, 2 targets" },
      { arrows: 5, layouts: fourTargetLayouts, label: "level 5, 4 targets" },
    ]

    it.each(cases)(
      "$label: every untargeted arrow turns toward its lane's side and crosses no untargeted path or arrow 0's",
      ({ arrows, layouts }) => {
        let untargetedChecked = 0
        for (const layout of layouts) {
          for (const rotation of rotations) {
            for (const atBow of [true, false]) {
              const targets = layout.map(([x, y]) => placed(x, y, rotation, baseX, baseY))
              const shot = fireShot(arrows, targets, baseX, baseY, atBow)
              const firstArrow = shot[0]
              const untargeted = shot.filter((arrow) => !arrow.targeted)
              expect(untargeted).toHaveLength(arrows - layout.length)
              for (const arrow of untargeted) {
                untargetedChecked++
                const offset = angleDelta(arrow.angle, firstArrow.angle)
                expect(arrow.laneUnits).not.toBe(0)
                expect(Math.sign(offset)).toBe(Math.sign(arrow.laneUnits))
                expect(Math.abs(offset)).toBeCloseTo(Math.abs(arrow.laneUnits) * SIDE_STEP_RAD, 9)
                expect(pathsCross(firstArrow, arrow)).toBe(false)
                for (const other of untargeted) {
                  if (other !== arrow) expect(pathsCross(arrow, other)).toBe(false)
                }
              }
            }
          }
        }
        expect(untargetedChecked).toBeGreaterThan(0)
      }
    )

    it("level 5 with 2 targets: the side arrows of lanes -1, +2, -2 turn -16°, +32°, -32° (was +14°, -14°, +28°)", () => {
      const shot = fireShot(5, twoTargetLayouts[0], 0, 0, true)
      expect(shot.map((arrow) => arrow.laneUnits)).toEqual([0, 1, -1, 2, -2])
      expect(shot.slice(2).map((arrow) => angleDelta(arrow.angle, shot[0].angle))).toEqual([
        expect.closeTo(-16 * DEG, 9),
        expect.closeTo(32 * DEG, 9),
        expect.closeTo(-32 * DEG, 9),
      ])
    })

    it("the path checker does see a crossing (the old pairing's arrow 2 crosses arrow 0)", () => {
      const firstArrow: ShotArrow = { x: 0, y: 0, angle: 0, laneUnits: 0, targeted: true }
      // lane -1 (24 px to the - side) turned +14° toward the + side: it crosses arrow 0's path
      const oldArrow: ShotArrow = { x: 0, y: -24, angle: 14 * DEG, laneUnits: -1, targeted: false }
      expect(pathsCross(firstArrow, oldArrow)).toBe(true)
    })
  })

  it("aims a targeted arrow from its lane point at its target", () => {
    const lane = newLane()
    // First direction along +x from (0, 0): lane +1 is (0, 24), lane -1 is (0, -24)
    writeArrowLane(1, 0, 0, 0, true, 100, 80, true, lane)
    expect(lane.x).toBeCloseTo(0, 9)
    expect(lane.y).toBeCloseTo(24, 9)
    expect(lane.angle).toBeCloseTo(Math.atan2(80 - 24, 100), 9)

    writeArrowLane(2, 0, 0, 0, true, -50, 120, true, lane)
    expect(lane.x).toBeCloseTo(0, 9)
    expect(lane.y).toBeCloseTo(-24, 9)
    expect(lane.angle).toBeCloseTo(Math.atan2(120 + 24, -50), 9)

    // A turned first direction: lane +2 is 48 px to its (-sin, cos) side
    writeArrowLane(3, firstAngle, baseX, baseY, true, 200, 260, true, lane)
    const laneX = baseX - Math.sin(firstAngle) * 48
    const laneY = baseY + Math.cos(firstAngle) * 48
    expect(lane.x).toBeCloseTo(laneX, 9)
    expect(lane.y).toBeCloseTo(laneY, 9)
    expect(lane.angle).toBeCloseTo(Math.atan2(260 - laneY, 200 - laneX), 9)
  })

  it("keeps arrow 0's angle when the lane point is closer than 24 px to its target", () => {
    const lane = newLane()
    // Lane +1 of a +x shot from (0, 0) is (0, 24)
    writeArrowLane(1, 0, 0, 0, true, 10, 30, true, lane)
    expect(lane.angle).toBe(0)
    expect(lane.x).toBeCloseTo(0, 9)
    expect(lane.y).toBeCloseTo(24, 9)
    writeArrowLane(1, 0, 0, 0, true, 0, 47.9, true, lane)
    expect(lane.angle).toBe(0)
    // Exactly 24 px away is not closer: the arrow aims at it (straight along +y)
    writeArrowLane(1, 0, 0, 0, true, 0, 48, true, lane)
    expect(lane.angle).toBeCloseTo(Math.PI / 2, 9)

    // A turned first direction, without the bow start: arrow 0's angle, and the 18 px along it
    const laneX = baseX - Math.sin(firstAngle) * -24
    const laneY = baseY + Math.cos(firstAngle) * -24
    writeArrowLane(2, firstAngle, baseX, baseY, true, laneX + 5, laneY - 7, false, lane)
    expect(lane.angle).toBe(firstAngle)
    expect(lane.x).toBeCloseTo(laneX + Math.cos(firstAngle) * HERO_OFFSET_PX, 9)
    expect(lane.y).toBeCloseTo(laneY + Math.sin(firstAngle) * HERO_OFFSET_PX, 9)
  })

  it("adds 18 px along the arrow's own direction without the bow start, and nothing at the bow", () => {
    const atBowLane = newLane()
    const heroLane = newLane()
    for (const hasTarget of [true, false]) {
      for (let arrowIndex = 1; arrowIndex < 5; arrowIndex++) {
        writeArrowLane(arrowIndex, firstAngle, baseX, baseY, hasTarget, 300, 200, true, atBowLane)
        writeArrowLane(arrowIndex, firstAngle, baseX, baseY, hasTarget, 300, 200, false, heroLane)

        // Same angle (aimed from the lane point either way)
        expect(heroLane.angle).toBe(atBowLane.angle)
        // At the bow the arrow leaves from the lane point itself
        expect(alongOf(atBowLane.x, atBowLane.y, baseX, baseY, firstAngle)).toBeCloseTo(0, 9)
        // Without it, 18 px further along its own direction
        expect(heroLane.x - atBowLane.x).toBeCloseTo(Math.cos(heroLane.angle) * HERO_OFFSET_PX, 9)
        expect(heroLane.y - atBowLane.y).toBeCloseTo(Math.sin(heroLane.angle) * HERO_OFFSET_PX, 9)
      }
    }
  })

  it("writes into the caller's object and returns nothing (FR-024: no allocation per arrow)", () => {
    const lane = newLane()
    const result: unknown = writeArrowLane(1, firstAngle, baseX, baseY, false, 0, 0, true, lane)
    expect(result).toBeUndefined()
    const first = { ...lane }
    writeArrowLane(2, firstAngle, baseX, baseY, false, 0, 0, true, lane)
    expect(Object.keys(lane).sort()).toEqual(["angle", "x", "y"])
    expect(lane).not.toEqual(first)
  })
})

// ─── Locked volley arrows (feature 040 Revision 3 T031; spec FR-015c, FR-015d, research R23) ─────

describe("lockedTargetIndex", () => {
  const locksOf = (arrows: number, targetCount: number): number[] =>
    Array.from({ length: arrows }, (_, arrowIndex) => lockedTargetIndex(arrowIndex, targetCount))

  it("one target: every arrow of a 2-, 3- or 5-arrow shot is locked on it", () => {
    expect(locksOf(2, 1)).toEqual([0, 0])
    expect(locksOf(3, 1)).toEqual([0, 0, 0])
    expect(locksOf(5, 1)).toEqual([0, 0, 0, 0, 0])
  })

  it("two targets: each keeps its own, the arrows left over take them in turn, nearest first", () => {
    expect(locksOf(2, 2)).toEqual([0, 1])
    expect(locksOf(3, 2)).toEqual([0, 1, 0])
    expect(locksOf(5, 2)).toEqual([0, 1, 0, 1, 0])
  })

  it("three targets: 3 arrows one each; 5 arrows 0, 1, 2, then 0, 1", () => {
    expect(locksOf(3, 3)).toEqual([0, 1, 2])
    expect(locksOf(5, 3)).toEqual([0, 1, 2, 0, 1])
  })

  it("as many targets as arrows: each arrow is locked on its own target", () => {
    expect(locksOf(5, 5)).toEqual([0, 1, 2, 3, 4])
  })

  it("no target gives no lock (-1)", () => {
    expect(lockedTargetIndex(0, 0)).toBe(-1)
    expect(lockedTargetIndex(3, 0)).toBe(-1)
  })
})

describe("steerArrow", () => {
  const DELAY_MS = ARROW_HOMING_DELAY_MS
  const out = { x: 0, y: 0 }
  const outAngle = (): number => Math.atan2(out.y, out.x)
  /** The turn rate of research R23 at `flightMs`, in radians per second. */
  const rateRadPerS = (flightMs: number): number =>
    (ARROW_HOMING_TURN_START_DEG_PER_S +
      (ARROW_HOMING_TURN_GROWTH_DEG_PER_S2 * (flightMs - DELAY_MS)) / 1000) *
    DEG

  it("keeps the direction before the delay, wherever the target is (the fan shows)", () => {
    for (const flightMs of [0, 16, DELAY_MS - 1, DELAY_MS]) {
      steerArrow(1, 0, 0, 0, 0, 100, flightMs, 16, out)
      expect(out).toEqual({ x: 1, y: 0 })
    }
  })

  it("after the delay turns toward the target by the turn rate times the step, no more", () => {
    const flightMs = DELAY_MS + 200
    const maxTurn = (rateRadPerS(flightMs) * 16) / 1000
    // The target is 90° to the +y side of the flight, then 90° to the -y side
    steerArrow(1, 0, 0, 0, 0, 100, flightMs, 16, out)
    expect(outAngle()).toBeCloseTo(maxTurn, 12)
    steerArrow(1, 0, 0, 0, 0, -100, flightMs, 16, out)
    expect(outAngle()).toBeCloseTo(-maxTurn, 12)
  })

  it("turns only for the part of a step that lies after the delay", () => {
    const flightMs = DELAY_MS + 5
    steerArrow(1, 0, 0, 0, 0, 100, flightMs, 16, out)
    expect(outAngle()).toBeCloseTo((rateRadPerS(flightMs) * 5) / 1000, 12)
  })

  it("never overshoots: a target within the step's turn gives exactly its direction", () => {
    const targetAngle = 2 * DEG
    steerArrow(
      1,
      0,
      10,
      20,
      10 + Math.cos(targetAngle) * 300,
      20 + Math.sin(targetAngle) * 300,
      DELAY_MS + 500,
      33,
      out
    )
    expect(outAngle()).toBeCloseTo(targetAngle, 12)
    // A direction already on the target stays on it
    steerArrow(0, 1, 0, 0, 0, 50, DELAY_MS + 500, 33, out)
    expect(out.x).toBeCloseTo(0, 12)
    expect(out.y).toBeCloseTo(1, 12)
  })

  it("returns a unit vector", () => {
    for (let dirIndex = 0; dirIndex < 12; dirIndex++) {
      const dirAngle = dirIndex * 30 * DEG + 0.1
      for (let targetIndex = 0; targetIndex < 12; targetIndex++) {
        const targetAngle = targetIndex * 30 * DEG
        for (const flightMs of [50, DELAY_MS + 1, DELAY_MS + 300, 1400]) {
          for (const deltaMs of [1, 16, 33, 100]) {
            steerArrow(
              Math.cos(dirAngle),
              Math.sin(dirAngle),
              7,
              -3,
              7 + Math.cos(targetAngle) * 120,
              -3 + Math.sin(targetAngle) * 120,
              flightMs,
              deltaMs,
              out
            )
            expect(Math.hypot(out.x, out.y)).toBeCloseTo(1, 12)
          }
        }
      }
    }
  })

  it("the turn rate grows with flight time: the same step turns more later in the flight", () => {
    const turns = [DELAY_MS + 50, DELAY_MS + 300, DELAY_MS + 800].map((flightMs) => {
      steerArrow(1, 0, 0, 0, 0, 100, flightMs, 16, out)
      return outAngle()
    })
    expect(turns[1]).toBeGreaterThan(turns[0])
    expect(turns[2]).toBeGreaterThan(turns[1])
  })

  it("turns one way round for a target straight behind; a target on the arrow changes nothing", () => {
    const flightMs = DELAY_MS + 200
    steerArrow(1, 0, 0, 0, -100, 0, flightMs, 16, out)
    expect(Math.abs(outAngle())).toBeCloseTo((rateRadPerS(flightMs) * 16) / 1000, 12)
    expect(Math.hypot(out.x, out.y)).toBeCloseTo(1, 12)

    steerArrow(0.6, 0.8, 5, 5, 5, 5, flightMs, 16, out)
    expect(out).toEqual({ x: 0.6, y: 0.8 })
  })

  it("writes into the caller's object and returns nothing (no allocation per step)", () => {
    const target = { x: 0, y: 0 }
    const result: unknown = steerArrow(1, 0, 0, 0, 50, 50, DELAY_MS + 100, 16, target)
    expect(result).toBeUndefined()
    expect(Object.keys(target).sort()).toEqual(["x", "y"])
    expect(target.y).toBeGreaterThan(0)
  })
})

// Research R23 "Reach guarantee": the test is the contract for the three ARROW_HOMING_* values. A
// stepped simulation of 2-, 3- and 5-arrow shots, launched as ProjectileAttack launches them (lanes
// and side angles through writeArrowLane, `fireShot` above), every arrow locked on one target.
// Each frame the physics moves the arrow and the target in equal slices of at most 20 ms (feature
// 039) and tests the hit after each slice; then the projectile's update counts the frame against
// its 1,400 ms range and steers from its new position toward the target's new position.
describe("locked volley arrows reach a lone target (research R23 reach guarantee)", () => {
  const ARROW_SPEED_PX_PER_S = 540
  const ARROW_RANGE_MS = 1400
  /** The arrow's hit distance is the target radius plus this (research R23). */
  const ARROW_HIT_EXTRA_PX = 4.5
  /**
   * An estimate of the bow's fire point relative to the hero (see `arrowStart` in heroArt.config.ts),
   * facing right; mirrored when the target is on the left. The hero-start case covers offset 0.
   */
  const BOW_OFFSET_X = 12
  const BOW_OFFSET_Y = -16
  const DISTANCES = [40, 100, 200, BASIC_ATTACK_CONFIG.bow.range]
  const DIRECTIONS = 16
  /** Standard enemy (18 px) and swarmer (11 px) radii. */
  const RADII = [18, 11]
  const SIDEWAYS_SPEED = ENEMY_ARCHETYPE_STATS.swarmer.moveSpeed
  const STEP_SIZES = [16, 33, 100]

  interface MovingTarget {
    x: number
    y: number
    readonly vx: number
    readonly vy: number
  }

  /**
   * Flies one locked arrow until it comes within the hit distance of `target` (returns the flight
   * time in ms) or its range ends (returns null). Moves `target` along.
   */
  const flyLockedArrow = (
    arrow: ShotArrow,
    target: MovingTarget,
    hitDistance: number,
    stepMs: number
  ): number | null => {
    const direction = { x: Math.cos(arrow.angle), y: Math.sin(arrow.angle) }
    let arrowX = arrow.x
    let arrowY = arrow.y
    let remainingMs = ARROW_RANGE_MS
    let flightMs = 0
    const slices = Math.ceil(stepMs / PHYSICS_SLICE_MAX_MS)
    const sliceMs = stepMs / slices
    for (;;) {
      for (let slice = 1; slice <= slices; slice++) {
        arrowX += (direction.x * ARROW_SPEED_PX_PER_S * sliceMs) / 1000
        arrowY += (direction.y * ARROW_SPEED_PX_PER_S * sliceMs) / 1000
        target.x += (target.vx * sliceMs) / 1000
        target.y += (target.vy * sliceMs) / 1000
        if (Math.hypot(arrowX - target.x, arrowY - target.y) <= hitDistance) {
          return flightMs + slice * sliceMs
        }
      }
      remainingMs -= stepMs
      if (remainingMs <= 0) return null
      flightMs += stepMs
      steerArrow(
        direction.x,
        direction.y,
        arrowX,
        arrowY,
        target.x,
        target.y,
        flightMs,
        stepMs,
        direction
      )
    }
  }

  it("every arrow of the shot comes within hit distance before its 1,400 ms flight ends", () => {
    expect(SIDEWAYS_SPEED).toBe(
      Math.max(...Object.values(ENEMY_ARCHETYPE_STATS).map((stats) => stats.moveSpeed))
    )
    const misses: string[] = []
    let latestHitMs = 0
    for (const stepMs of STEP_SIZES) {
      for (const arrows of [2, 3, 5]) {
        for (const atBow of [true, false]) {
          for (const distance of DISTANCES) {
            for (let directionIndex = 0; directionIndex < DIRECTIONS; directionIndex++) {
              const angle = (directionIndex * 2 * Math.PI) / DIRECTIONS
              const attackX = Math.cos(angle) * distance
              const attackY = Math.sin(angle) * distance
              const facing = attackX >= 0 ? 1 : -1
              const baseX = atBow ? BOW_OFFSET_X * facing : 0
              const baseY = atBow ? BOW_OFFSET_Y : 0
              // The launch aims at the target's position at the attack (ProjectileAttack)
              const shot = fireShot(arrows, [[attackX, attackY]], baseX, baseY, atBow)
              for (const sideways of [0, SIDEWAYS_SPEED, -SIDEWAYS_SPEED]) {
                for (const radius of RADII) {
                  shot.forEach((arrow, arrowIndex) => {
                    const vx = -Math.sin(angle) * sideways
                    const vy = Math.cos(angle) * sideways
                    // The target moves on during the bow's kick, before the arrows leave
                    const releaseSeconds = BOW_KICK_TIMING.releaseMs / 1000
                    const target: MovingTarget = {
                      x: attackX + vx * releaseSeconds,
                      y: attackY + vy * releaseSeconds,
                      vx,
                      vy,
                    }
                    const hitMs = flyLockedArrow(arrow, target, radius + ARROW_HIT_EXTRA_PX, stepMs)
                    if (hitMs === null) {
                      misses.push(
                        `${stepMs} ms steps, ${arrows} arrows, ${atBow ? "bow" : "hero"} start, ` +
                          `${distance} px at ${directionIndex * 22.5}°, sideways ${sideways}, ` +
                          `radius ${radius}: arrow ${arrowIndex} missed`
                      )
                    } else {
                      latestHitMs = Math.max(latestHitMs, hitMs)
                    }
                  })
                }
              }
            }
          }
        }
      }
    }
    expect(misses).toEqual([])
    expect(latestHitMs).toBeLessThan(ARROW_RANGE_MS)
  })
})

describe("cleaveHits", () => {
  const range = 100 * 100
  const cosHalf = (arcDeg: number): number => Math.cos(((arcDeg / 2) * Math.PI) / 180)
  // Aim along +x; an offset at `deg` degrees from the aim at 50 px.
  const hitAt = (deg: number, arcDeg: number, backSlash: boolean, fullCircle = false): boolean => {
    const rad = (deg * Math.PI) / 180
    return cleaveHits(
      Math.cos(rad) * 50,
      Math.sin(rad) * 50,
      range,
      cosHalf(arcDeg),
      1,
      0,
      backSlash,
      fullCircle
    )
  }

  it("90 degree front arc: hits to 45 degrees either side, not beyond", () => {
    expect(hitAt(0, 90, false)).toBe(true)
    expect(hitAt(44, 90, false)).toBe(true)
    expect(hitAt(-44, 90, false)).toBe(true)
    expect(hitAt(46, 90, false)).toBe(false)
    expect(hitAt(180, 90, false)).toBe(false)
  })

  it("130 degree front arc: hits to 65 degrees", () => {
    expect(hitAt(64, 130, false)).toBe(true)
    expect(hitAt(66, 130, false)).toBe(false)
    expect(hitAt(-64, 130, false)).toBe(true)
  })

  it("back slash adds the arc behind the hero", () => {
    expect(hitAt(180, 130, true)).toBe(true)
    expect(hitAt(180 - 64, 130, true)).toBe(true)
    expect(hitAt(180 - 66, 130, true)).toBe(false)
    expect(hitAt(90, 130, true)).toBe(false)
  })

  it("full circle hits every direction", () => {
    for (const deg of [0, 45, 90, 135, 180, -90, -170])
      expect(hitAt(deg, 360, false, true)).toBe(true)
  })

  it("is false beyond the range and true at it", () => {
    expect(cleaveHits(100.1, 0, range, cosHalf(90), 1, 0, false, true)).toBe(false)
    expect(cleaveHits(100, 0, range, cosHalf(90), 1, 0, false, false)).toBe(true)
    expect(cleaveHits(0, 100.1, range, cosHalf(360), 1, 0, true, true)).toBe(false)
  })

  it("always hits a target closer than 1 px, whatever the aim", () => {
    expect(cleaveHits(0.5, 0, range, cosHalf(90), -1, 0, false, false)).toBe(true)
    expect(cleaveHits(0, 0, range, cosHalf(90), 0, 1, false, false)).toBe(true)
  })

  it("aims along any direction", () => {
    // Aim along +y: a target straight down the +y axis is in front, +x is out of a 90 degree arc.
    expect(cleaveHits(0, 50, range, cosHalf(90), 0, 1, false, false)).toBe(true)
    expect(cleaveHits(50, 0, range, cosHalf(90), 0, 1, false, false)).toBe(false)
  })
})

describe("module shape (Principle IX, FR-024)", () => {
  const source = readFileSync(
    resolve(__dirname, "../../../src/data/basicAttackTargeting.rules.ts"),
    "utf8"
  )

  it("is pure: no phaser, vue, DOM or game imports", () => {
    expect(source).not.toMatch(/from\s+["'](phaser|vue)/)
    expect(source).not.toMatch(/from\s+["']@\/game/)
    expect(source).not.toMatch(/\b(window|document)\./)
  })

  it("allocates nothing per call: no array or object creation, array callbacks or spreads", () => {
    const code = source
      .split("\n")
      .filter((line) => !line.trim().startsWith("//") && !line.trim().startsWith("*"))
      .join("\n")
    expect(code).not.toMatch(/=\s*\[/)
    expect(code).not.toMatch(/new\s+(Array|Set|Map)/)
    expect(code).not.toMatch(/\.(map|filter|slice|concat|forEach)\(/)
    expect(code).not.toMatch(/\.\.\./)
    expect(code).not.toMatch(/return\s*\{/)
  })
})
