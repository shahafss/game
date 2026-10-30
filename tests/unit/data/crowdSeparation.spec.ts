import { afterEach, describe, expect, it, vi } from "vitest"
import {
  ARCHETYPE_MASS,
  ATTACK_EXIT_MARGIN_PX,
  CROWD_RADIUS_PX,
  ELITE_CROWD_RADIUS_MULTIPLIER,
  ENEMY_CAP,
  GRID_CELL_PX,
  HOLD_ENABLED,
  HOLD_FLANK_MIN_SIN,
  HOLD_SLIDE_SHARE,
  SEPARATION_SPACING_MAX,
  SEPARATION_SPACING,
  SEPARATION_STRENGTH,
  SNAPSHOT_MAX_GEMS,
  SNAPSHOT_MAX_REGULAR_ENEMIES,
  HERO_BODY_RADIUS,
  HERO_KEEP_OUT_OVERLAP_MARGIN_PX,
  HOLD_CONE_HALF_ANGLE_RAD,
  HOLD_RELEASE_FACTOR,
  SEPARATION_MAX_CANDIDATES,
  SEPARATION_MAX_NEIGHBOURS,
  STOP_DISTANCE,
} from "@/data/crowd.config"
import {
  composeEnemyVelocity,
  computeSeparation,
  createCrowdBuffers,
  heroBodyOffsetX,
  heroKeepOutDistance,
  keepOutsideHero,
} from "@/data/crowdSeparation.rules"
import type { CrowdBuffers } from "@/data/crowdSeparation.rules"
import { createRng } from "@/data/rng"

// Feature 015 T007 (research R10; FR-024..FR-027, SC-005): the soft crowd separation.
const GRUNT_RADIUS = CROWD_RADIUS_PX
// A grunt late in a high stage (70 px/s x the time rise of up to 1.55 x the stage speed of up to
// 1.2). It must be fast enough to cover the 562 px from a 600 px start to the stop distance in the
// 5 s simulation below, or the "spacing 0" blob check could not reach the hero.
const GRUNT_SPEED = 120
const RUNNER_SPEED = 160
const SEED = "0123456789abcdef0123456789abcdef"
const BIG_VIEW = { left: -1000, top: -1000, right: 1000, bottom: 1000 }

interface Body {
  x: number
  y: number
  radius?: number
  mass?: number
  speed?: number
}

const fill = (buffers: CrowdBuffers, bodies: readonly Body[]): void => {
  bodies.forEach((body, index) => {
    buffers.x[index] = body.x
    buffers.y[index] = body.y
    buffers.radius[index] = body.radius ?? GRUNT_RADIUS
    buffers.mass[index] = body.mass ?? ARCHETYPE_MASS.grunt
    buffers.speed[index] = body.speed ?? GRUNT_SPEED
  })
}

const separate = (
  bodies: readonly Body[],
  options: {
    heroX?: number
    heroY?: number
    spacing?: number
    view?: typeof BIG_VIEW
    /** Forces the hold rule on or off; omitted = the shipped HOLD_ENABLED. */
    hold?: boolean
    holdAllowed?: boolean
  } = {}
): CrowdBuffers => {
  const buffers = createCrowdBuffers(Math.max(bodies.length, 1))
  fill(buffers, bodies)
  if (options.holdAllowed === false) buffers.holdAllowed.fill(0)
  const view = options.view ?? BIG_VIEW
  computeSeparation(
    buffers,
    bodies.length,
    options.heroX ?? 0,
    options.heroY ?? 0,
    view.left,
    view.top,
    view.right,
    view.bottom,
    options.spacing ?? SEPARATION_SPACING,
    options.hold
  )
  return buffers
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("crowd.config", () => {
  it("pins the tuning", () => {
    // Phase D play-test: cap raised to 3,000
    expect(ENEMY_CAP).toBe(3_000)
    expect(SEPARATION_SPACING).toBeGreaterThanOrEqual(0.25)
    expect(SEPARATION_SPACING).toBeLessThanOrEqual(0.5)
    expect(SEPARATION_STRENGTH).toBe(1.2)
    expect(STOP_DISTANCE).toBe(38)
    expect(ATTACK_EXIT_MARGIN_PX).toBe(8)
    expect(SNAPSHOT_MAX_REGULAR_ENEMIES).toBe(2_000)
    expect(SNAPSHOT_MAX_GEMS).toBe(500)
    // feature 016: the caster is replaced by the Shaman (mass 1); the new types are added (R1)
    expect(ARCHETYPE_MASS).toEqual({
      grunt: 1,
      runner: 1,
      brute: 3,
      swarmer: 1,
      shaman: 1,
      bomber: 1,
      shieldbearer: 3,
      splitter: 2,
      splitterCopy: 1,
      elite: 4,
      boss: 10,
    })
  })
})

describe("computeSeparation", () => {
  it("gives two grunts on the same point opposite pushes of equal size", () => {
    const buffers = separate([
      { x: 200, y: 0 },
      { x: 200, y: 0 },
    ])
    expect(buffers.outX[0]).toBeCloseTo(-buffers.outX[1], 6)
    expect(buffers.outY[0]).toBeCloseTo(-buffers.outY[1], 6)
    expect(Math.hypot(buffers.outX[0], buffers.outY[0])).toBeGreaterThan(0)
  })

  it("pushes a grunt 3 times as hard as the brute it overlaps", () => {
    const buffers = separate(
      [
        { x: 200, y: 0, mass: ARCHETYPE_MASS.grunt },
        { x: 205, y: 0, mass: ARCHETYPE_MASS.brute },
      ],
      { heroY: 5_000 }
    )
    const gruntPush = Math.hypot(buffers.outX[0], buffers.outY[0])
    const brutePush = Math.hypot(buffers.outX[1], buffers.outY[1])
    expect(gruntPush / brutePush).toBeCloseTo(3, 6)
    expect(buffers.outX[0]).toBeLessThan(0)
    expect(buffers.outX[1]).toBeGreaterThan(0)
  })

  it("gives zero with spacing 0", () => {
    const buffers = separate(
      [
        { x: 200, y: 0 },
        { x: 200, y: 0 },
        { x: 203, y: 1 },
      ],
      { spacing: 0 }
    )
    for (let index = 0; index < 3; index++) {
      expect(buffers.outX[index]).toBe(0)
      expect(buffers.outY[index]).toBe(0)
    }
  })

  it("gives zero for a pair farther apart than (rA + rB) x spacing", () => {
    const personalSpace = 2 * GRUNT_RADIUS * SEPARATION_SPACING
    const buffers = separate([
      { x: 200, y: 0 },
      { x: 200 + personalSpace + 0.5, y: 0 },
    ])
    for (let index = 0; index < 2; index++) {
      expect(buffers.outX[index]).toBe(0)
      expect(buffers.outY[index]).toBe(0)
    }
  })

  it("steers a runner behind a slower grunt sideways, but not a grunt behind a runner", () => {
    const runnerBehind = separate([
      { x: 100, y: 0, speed: GRUNT_SPEED },
      { x: 110, y: 0, speed: RUNNER_SPEED },
    ])
    expect(Math.abs(runnerBehind.outY[1])).toBeGreaterThan(0)
    expect(runnerBehind.outY[0]).toBe(0)

    const gruntBehind = separate([
      { x: 100, y: 0, speed: RUNNER_SPEED },
      { x: 110, y: 0, speed: GRUNT_SPEED },
    ])
    expect(gruntBehind.outY[1]).toBe(0)
  })

  it("steers to the side away from a neighbour that is off the line", () => {
    // The hero is at the origin, so the runner heads in -x. A neighbour at y = -4 is on one side of
    // the line and a neighbour at y = +4 on the other; the runner slips the opposite way each time.
    const neighbourAtMinusY = separate([
      { x: 100, y: -4, speed: GRUNT_SPEED },
      { x: 110, y: 0, speed: RUNNER_SPEED },
    ])
    const neighbourAtPlusY = separate([
      { x: 100, y: 4, speed: GRUNT_SPEED },
      { x: 110, y: 0, speed: RUNNER_SPEED },
    ])
    expect(neighbourAtMinusY.outY[1]).toBeGreaterThan(0)
    expect(neighbourAtPlusY.outY[1]).toBeLessThan(0)
  })

  it("keeps the magnitude at or below SEPARATION_STRENGTH x speed", () => {
    const bodies: Body[] = []
    for (let index = 0; index < 30; index++) bodies.push({ x: 300 + (index % 3), y: index % 2 })
    const buffers = separate(bodies)
    for (let index = 0; index < bodies.length; index++) {
      const magnitude = Math.hypot(buffers.outX[index], buffers.outY[index])
      expect(magnitude).toBeLessThanOrEqual(
        (SEPARATION_STRENGTH + HOLD_SLIDE_SHARE) * GRUNT_SPEED + 1e-3
      )
    }
  })

  it("gives zero to an enemy outside the view plus margin", () => {
    const view = { left: -100, top: -100, right: 100, bottom: 100 }
    const buffers = separate(
      [
        { x: 900, y: 900 },
        { x: 900, y: 900 },
        { x: 0, y: 0 },
        { x: 0, y: 0 },
      ],
      { view }
    )
    expect(buffers.outX[0]).toBe(0)
    expect(buffers.outY[0]).toBe(0)
    expect(buffers.outX[1]).toBe(0)
    expect(Math.hypot(buffers.outX[2], buffers.outY[2])).toBeGreaterThan(0)
  })

  it("allocates nothing after createCrowdBuffers", () => {
    const buffers = createCrowdBuffers(100)
    const bodies: Body[] = []
    for (let index = 0; index < 100; index++) {
      bodies.push({ x: (index % 10) * 8, y: Math.floor(index / 10) * 8 })
    }
    fill(buffers, bodies)
    let constructed = 0
    const counting = <T extends object>(original: T): T =>
      new Proxy(original, {
        construct(target, args, newTarget) {
          constructed += 1
          return Reflect.construct(target as never, args, newTarget)
        },
      })
    vi.stubGlobal("Float32Array", counting(Float32Array))
    vi.stubGlobal("Int32Array", counting(Int32Array))
    vi.stubGlobal("Float64Array", counting(Float64Array))
    vi.stubGlobal("Uint8Array", counting(Uint8Array))
    const { outX } = buffers
    for (let call = 0; call < 100; call++) {
      computeSeparation(buffers, 100, 0, 0, -300, -300, 300, 300, SEPARATION_SPACING)
    }
    expect(constructed).toBe(0)
    expect(buffers.outX).toBe(outX)
  })
})

describe("composeEnemyVelocity", () => {
  const out = { vx: 0, vy: 0, inAttack: false }
  const compose = (distance: number, sepX: number, sepY: number, inAttack: boolean): void => {
    composeEnemyVelocity(distance, 0, distance * distance, GRUNT_SPEED, sepX, sepY, inAttack, out)
  }

  it("walks as chase + separation", () => {
    compose(100, -10, 5, false)
    expect(out.inAttack).toBe(false)
    expect(out.vx).toBeCloseTo(GRUNT_SPEED - 10, 9)
    expect(out.vy).toBeCloseTo(5, 9)
  })

  it("enters attack at STOP_DISTANCE and uses the separation only", () => {
    compose(STOP_DISTANCE, 3, -2, false)
    expect(out.inAttack).toBe(true)
    expect(out.vx).toBe(3)
    expect(out.vy).toBe(-2)
    compose(STOP_DISTANCE + 0.5, 0, 0, false)
    expect(out.inAttack).toBe(false)
  })

  it("leaves attack only beyond STOP_DISTANCE + ATTACK_EXIT_MARGIN_PX", () => {
    compose(STOP_DISTANCE + ATTACK_EXIT_MARGIN_PX, 0, 0, true)
    expect(out.inAttack).toBe(true)
    expect(out.vx).toBe(0)
    compose(STOP_DISTANCE + ATTACK_EXIT_MARGIN_PX + 0.5, 0, 0, true)
    expect(out.inAttack).toBe(false)
    expect(out.vx).toBeCloseTo(GRUNT_SPEED, 9)
  })

  it("lets a push of 1.2 x speed straight outward beat the inward chase", () => {
    compose(100, -SEPARATION_STRENGTH * GRUNT_SPEED, 0, false)
    expect(out.vx).toBeLessThan(0)
  })

  it("gives today's chase-and-stop velocities with a zero push", () => {
    compose(100, 0, 0, false)
    expect(out.vx).toBeCloseTo(GRUNT_SPEED, 9)
    expect(out.vy).toBeCloseTo(0, 9)
    compose(STOP_DISTANCE - 1, 0, 0, false)
    expect(out.vx).toBe(0)
    expect(out.vy).toBe(0)
  })

  it("stands still on the hero without a NaN", () => {
    composeEnemyVelocity(0, 0, 0, GRUNT_SPEED, 0, 0, false, out)
    expect(out.vx).toBe(0)
    expect(out.vy).toBe(0)
  })
})

describe("the crowd settles around a standing hero (SC-005, US4 AS1)", () => {
  const FRAME_MS = 1000 / 60
  const ENEMY_COUNT = 40
  const SECONDS = 5

  /** Steps the two game functions for 5 s and returns the end positions. */
  const simulate = (spacing: number): { x: number[]; y: number[] } => {
    const rng = createRng(SEED).next
    const buffers = createCrowdBuffers(ENEMY_COUNT)
    const bodies: Body[] = []
    for (let index = 0; index < ENEMY_COUNT; index++) {
      const angle = rng() * Math.PI * 2
      const distance = 300 + rng() * 300
      bodies.push({ x: Math.cos(angle) * distance, y: Math.sin(angle) * distance })
    }
    fill(buffers, bodies)
    const inAttack = new Array<boolean>(ENEMY_COUNT).fill(false)
    const velocity = { vx: 0, vy: 0, inAttack: false }
    const frames = Math.round((SECONDS * 1000) / FRAME_MS)
    for (let frame = 0; frame < frames; frame++) {
      computeSeparation(buffers, ENEMY_COUNT, 0, 0, -700, -700, 700, 700, spacing)
      for (let index = 0; index < ENEMY_COUNT; index++) {
        const dx = -buffers.x[index]
        const dy = -buffers.y[index]
        composeEnemyVelocity(
          dx,
          dy,
          dx * dx + dy * dy,
          GRUNT_SPEED,
          buffers.outX[index],
          buffers.outY[index],
          inAttack[index],
          velocity
        )
        inAttack[index] = velocity.inAttack
        buffers.x[index] += (velocity.vx * FRAME_MS) / 1000
        buffers.y[index] += (velocity.vy * FRAME_MS) / 1000
      }
    }
    return { x: Array.from(buffers.x), y: Array.from(buffers.y) }
  }

  const distancesToHero = (end: { x: number[]; y: number[] }): number[] =>
    end.x.map((x, index) => Math.hypot(x, end.y[index]))

  const nearestNeighbourDistances = (end: { x: number[]; y: number[] }): number[] =>
    end.x.map((x, index) => {
      let nearest = Infinity
      for (let other = 0; other < end.x.length; other++) {
        if (other === index) continue
        nearest = Math.min(nearest, Math.hypot(x - end.x[other], end.y[index] - end.y[other]))
      }
      return nearest
    })

  it("brings all 40 grunts within 200 px, not all within the stop distance, as a crowd", () => {
    const end = simulate(SEPARATION_SPACING)
    const distances = distancesToHero(end)
    for (const distance of distances) expect(distance).toBeLessThanOrEqual(200)
    expect(distances.some((distance) => distance > STOP_DISTANCE)).toBe(true)
    const nearest = nearestNeighbourDistances(end).sort((first, second) => first - second)
    const median = nearest[Math.floor(nearest.length / 2)]
    expect(median).toBeGreaterThanOrEqual(0.5 * SEPARATION_SPACING * 2 * GRUNT_RADIUS)
  })

  it("with spacing 0 ends with every grunt within the stop distance (today's blob)", () => {
    const end = simulate(0)
    for (const distance of distancesToHero(end)) expect(distance).toBeLessThanOrEqual(STOP_DISTANCE)
  })
})

describe("the hero is an immovable body (T038, FR-024, FR-025)", () => {
  const FRAME_MS = 1000 / 60
  const COUNT = 200
  // Physics body radii in world px: a regular enemy (20 - 2) and a mini-boss (1.5 x that).
  const REGULAR_BODY_RADIUS = 18
  const MINI_BOSS_BODY_RADIUS = 27
  const RING = heroKeepOutDistance(REGULAR_BODY_RADIUS)

  it("keeps the ring (it only stops crowd-pushed walkers) inside the bodies' touch distance and below the stop distance (damage comes from the attack state)", () => {
    for (const bodyRadius of [REGULAR_BODY_RADIUS, MINI_BOSS_BODY_RADIUS]) {
      const ring = heroKeepOutDistance(bodyRadius)
      expect(ring).toBeLessThan(HERO_BODY_RADIUS + bodyRadius)
      expect(ring).toBeLessThan(STOP_DISTANCE)
    }
    expect(RING).toBe(HERO_BODY_RADIUS + REGULAR_BODY_RADIUS - HERO_KEEP_OUT_OVERLAP_MARGIN_PX)
    expect(heroKeepOutDistance(1000)).toBeLessThan(STOP_DISTANCE)
  })

  it("puts the hero body centre on the container x in both facings (Phaser body math)", () => {
    const containerWidth = 2 * HERO_BODY_RADIUS
    for (const facing of [1, -1]) {
      const position =
        500 + facing * (heroBodyOffsetX(HERO_BODY_RADIUS, facing) - containerWidth / 2)
      expect(position + HERO_BODY_RADIUS).toBe(500)
    }
  })

  it("removes only the inward part of the velocity near the ring", () => {
    const out = { vx: 100, vy: 30 }
    keepOutsideHero(RING + 1, 0, (RING + 1) ** 2, RING, 1 / 60, GRUNT_SPEED, out)
    expect(out.vx).toBeCloseTo(60, 6)
    expect(out.vy).toBe(30)
    const far = { vx: 100, vy: 0 }
    keepOutsideHero(300, 0, 300 * 300, RING, 1 / 60, GRUNT_SPEED, far)
    expect(far.vx).toBe(100)
  })

  it("200 grunts converging on a still hero never come closer than the ring and still attack", () => {
    const rng = createRng(SEED).next
    const buffers = createCrowdBuffers(COUNT)
    const bodies: Body[] = []
    for (let index = 0; index < COUNT; index++) {
      const angle = rng() * Math.PI * 2
      const distance = 200 + rng() * 300
      bodies.push({ x: Math.cos(angle) * distance, y: Math.sin(angle) * distance })
    }
    fill(buffers, bodies)
    const inAttack = new Array<boolean>(COUNT).fill(false)
    const velocity = { vx: 0, vy: 0, inAttack: false }
    let closest = Infinity
    const frames = Math.round(5000 / FRAME_MS)
    for (let frame = 0; frame < frames; frame++) {
      computeSeparation(buffers, COUNT, 0, 0, -700, -700, 700, 700, SEPARATION_SPACING)
      for (let index = 0; index < COUNT; index++) {
        const dx = -buffers.x[index]
        const dy = -buffers.y[index]
        const distSq = dx * dx + dy * dy
        composeEnemyVelocity(
          dx,
          dy,
          distSq,
          GRUNT_SPEED,
          buffers.outX[index],
          buffers.outY[index],
          inAttack[index],
          velocity
        )
        keepOutsideHero(dx, dy, distSq, RING, FRAME_MS / 1000, GRUNT_SPEED, velocity)
        inAttack[index] = velocity.inAttack
        buffers.x[index] += (velocity.vx * FRAME_MS) / 1000
        buffers.y[index] += (velocity.vy * FRAME_MS) / 1000
        closest = Math.min(closest, Math.hypot(buffers.x[index], buffers.y[index]))
      }
    }
    expect(closest).toBeGreaterThanOrEqual(RING - 0.5)
    expect(inAttack.filter(Boolean).length).toBeGreaterThanOrEqual(5)
  })
})

describe("physics bodies are centred on their game objects (T038)", () => {
  // Phaser's Body.updateFromGameObject: position = x + scaleX * (offset - displayOriginX); the
  // centre is position + floor(width / 2), with width = 2 x radius x |scale|.
  const bodyCentreX = (
    objectX: number,
    scaleX: number,
    offsetX: number,
    displayOriginX: number,
    radius: number
  ): number => {
    const width = 2 * radius * Math.abs(scaleX)
    return objectX + scaleX * (offsetX - displayOriginX) + Math.floor(width / 2)
  }

  it("enemy body: centred on the sprite at the regular and the mini-boss scale", () => {
    const frame = 480
    const enemySize = 40
    const radius = (enemySize / 2 - 2) * (frame / enemySize)
    const offset = (frame - 2 * radius) / 2
    for (const sizeFactor of [1, 1.5]) {
      const scale = (enemySize / frame) * sizeFactor
      expect(bodyCentreX(300, scale, offset, frame / 2, radius)).toBeCloseTo(300, 9)
    }
  })

  it("hero body: centred on the hero in both facings", () => {
    for (const facing of [1, -1]) {
      const offset = heroBodyOffsetX(HERO_BODY_RADIUS, facing)
      expect(bodyCentreX(500, facing, offset, HERO_BODY_RADIUS, HERO_BODY_RADIUS)).toBe(500)
    }
  })
})

// ─── Phase 11 (round 2): packed crowd frame drop, 2026-10-29 ─────────────────────────────────────

/** `count` bodies on a sunflower spiral inside a disc of `discRadius` around (0, 0). */
const discOfBodies = (count: number, discRadius: number): Body[] => {
  const bodies: Body[] = []
  for (let index = 0; index < count; index++) {
    const distance = discRadius * Math.sqrt((index + 0.5) / count)
    const angle = index * 2.39996
    bodies.push({ x: distance * Math.cos(angle), y: distance * Math.sin(angle) })
  }
  return bodies
}

describe("bounded separation cost (T042, FR-027)", () => {
  const VIEW = { left: -900, top: -900, right: 900, bottom: 900 }
  const PACKED_COUNT = 3_000

  const candidatesFor = (bodies: readonly Body[]): number => {
    const buffers = createCrowdBuffers(bodies.length)
    fill(buffers, bodies)
    return computeSeparation(
      buffers,
      bodies.length,
      0,
      0,
      VIEW.left,
      VIEW.top,
      VIEW.right,
      VIEW.bottom,
      SEPARATION_SPACING
    )
  }

  it("pins the caps and the hold constants", () => {
    expect(SEPARATION_MAX_NEIGHBOURS).toBe(10)
    expect(SEPARATION_MAX_CANDIDATES).toBe(24)
    expect(HOLD_CONE_HALF_ANGLE_RAD).toBeCloseTo(Math.PI / 4, 9)
    expect(HOLD_RELEASE_FACTOR).toBeGreaterThan(1)
  })

  it("checks at most SEPARATION_MAX_CANDIDATES per enemy in a packed 3,000 crowd (300 px disc)", () => {
    const checks = candidatesFor(discOfBodies(PACKED_COUNT, 300))
    expect(checks).toBeLessThanOrEqual(PACKED_COUNT * SEPARATION_MAX_CANDIDATES)
    expect(checks).toBeGreaterThan(0)
  })

  it("costs about the same at 4 times the density, past the cap", () => {
    const packed = candidatesFor(discOfBodies(PACKED_COUNT, 300))
    const doubled = candidatesFor(discOfBodies(PACKED_COUNT, 150))
    const loose = candidatesFor(discOfBodies(PACKED_COUNT, 600))
    // Past the cap the work no longer grows with the density.
    expect(doubled / packed).toBeLessThanOrEqual(1.25)
    expect(packed).toBeGreaterThanOrEqual(loose)
    expect(packed / PACKED_COUNT).toBeLessThanOrEqual(SEPARATION_MAX_CANDIDATES)
  })

  it("costs at most 2.5 x a crowd of the same size spread over the whole view (pair-check counter)", () => {
    const spread: Body[] = []
    for (let index = 0; index < PACKED_COUNT; index++) {
      spread.push({
        x: -400 + 800 * ((index * 0.61803398875) % 1),
        y: -800 + 1600 * ((index * 0.7548776662) % 1),
      })
    }
    const spreadChecks = candidatesFor(spread)
    const packedChecks = candidatesFor(discOfBodies(PACKED_COUNT, 300))
    expect(packedChecks / spreadChecks).toBeLessThanOrEqual(2.5)
  })

  it("stops scanning after SEPARATION_MAX_NEIGHBOURS neighbours inside the personal space", () => {
    // 60 enemies on top of each other: every one has 59 neighbours inside its space.
    const stacked: Body[] = []
    for (let index = 0; index < 60; index++) stacked.push({ x: 200 + (index % 3) * 0.1, y: 0 })
    const checks = candidatesFor(stacked)
    expect(checks).toBeLessThanOrEqual(60 * (SEPARATION_MAX_NEIGHBOURS + 1))
  })

  it("is deterministic: the same crowd gives the same pushes twice", () => {
    const bodies = discOfBodies(400, 120)
    const first = separate(bodies, { view: VIEW })
    const second = separate(bodies, { view: VIEW })
    expect(Array.from(second.outX)).toEqual(Array.from(first.outX))
    expect(Array.from(second.outY)).toEqual(Array.from(first.outY))
  })

  it("still pushes a close pair apart in the middle of a packed crowd (own cell first)", () => {
    const bodies = discOfBodies(2_000, 250)
    const buffers = separate(bodies, { view: VIEW })
    // Nearly every enemy in a crowd this dense has a neighbour inside its personal space.
    let pushed = 0
    for (let index = 0; index < bodies.length; index++) {
      if (Math.hypot(buffers.outX[index], buffers.outY[index]) > 0) pushed++
    }
    expect(pushed).toBeGreaterThan(bodies.length * 0.5)
  })
})

describe("composeEnemyVelocity holding (T043, FR-027a)", () => {
  const out = { vx: 0, vy: 0, inAttack: false }

  it("does not chase while holding, but keeps the push", () => {
    composeEnemyVelocity(100, 0, 100 * 100, GRUNT_SPEED, -4, 2, false, out, true)
    expect(out.inAttack).toBe(false)
    expect(out.vx).toBe(-4)
    expect(out.vy).toBe(2)
  })

  it("still enters the attack state while holding", () => {
    composeEnemyVelocity(STOP_DISTANCE, 0, STOP_DISTANCE ** 2, GRUNT_SPEED, 1, 1, false, out, true)
    expect(out.inAttack).toBe(true)
  })
})

describe("blocked enemies hold their place (T043, FR-027a)", () => {
  // The hero is at the origin. The blocker sits between the follower and the hero.
  const holdOf = (bodies: readonly Body[], previousHold = 0): Uint8Array => {
    const buffers = createCrowdBuffers(bodies.length)
    fill(buffers, bodies)
    for (let index = 0; index < bodies.length; index++) buffers.hold[index] = previousHold
    computeSeparation(
      buffers,
      bodies.length,
      0,
      0,
      -1000,
      -1000,
      1000,
      1000,
      SEPARATION_SPACING,
      true
    )
    return buffers.hold
  }
  const SPACE = 2 * GRUNT_RADIUS * SEPARATION_SPACING

  it("marks the follower, not the blocker", () => {
    const hold = holdOf([
      { x: 200, y: 0 }, // follower
      { x: 200 - SPACE * 0.8, y: 0 }, // blocker, closer to the hero and dead ahead
    ])
    expect(hold[0]).toBe(1)
    expect(hold[1]).toBe(0)
  })

  it("does not hold for a neighbour beside it (outside the forward cone)", () => {
    const hold = holdOf([
      { x: 200, y: 0 },
      { x: 200 - SPACE * 0.1, y: SPACE * 0.8 }, // almost exactly sideways
    ])
    expect(hold[0]).toBe(0)
    expect(hold[1]).toBe(0)
  })

  it("does not hold for a neighbour behind it", () => {
    const hold = holdOf([
      { x: 200, y: 0 },
      { x: 200 + SPACE * 0.8, y: 0 },
    ])
    expect(hold[0]).toBe(0)
  })

  it("does not hold for a neighbour outside the personal space", () => {
    const hold = holdOf([
      { x: 200, y: 0 },
      { x: 200 - SPACE * 1.1, y: 0 },
    ])
    expect(hold[0]).toBe(0)
  })

  it("keeps holding a little farther out (release margin), but not beyond it", () => {
    const inside = holdOf(
      [
        { x: 200, y: 0 },
        { x: 200 - SPACE * (HOLD_RELEASE_FACTOR - 0.05), y: 0 },
      ],
      1
    )
    expect(inside[0]).toBe(1)
    const outside = holdOf(
      [
        { x: 200, y: 0 },
        { x: 200 - SPACE * (HOLD_RELEASE_FACTOR + 0.05), y: 0 },
      ],
      1
    )
    expect(outside[0]).toBe(0)
  })

  it("is 0 for every enemy with spacing 0 and outside the grid", () => {
    const bodies: Body[] = [
      { x: 200, y: 0 },
      { x: 190, y: 0 },
    ]
    const buffers = createCrowdBuffers(2)
    fill(buffers, bodies)
    buffers.hold[0] = 1
    buffers.hold[1] = 1
    computeSeparation(buffers, 2, 0, 0, -1000, -1000, 1000, 1000, 0)
    expect(Array.from(buffers.hold)).toEqual([0, 0])
  })
})

// The hold rule ships off (HOLD_ENABLED = false); these tests force it on to keep the rule covered.
// The kite tests (e) document that the rule refills the ring after a kite only with the slide;
// the shipped game does not use it.
describe("a packed crowd settles in rings (T043, FR-027a, US4, hold forced on)", () => {
  const FRAME_MS = 1000 / 60
  const RING = heroKeepOutDistance(18)

  interface Crowd {
    buffers: CrowdBuffers
    count: number
    inAttack: Uint8Array
    /** Sum of the applied speeds over the frames since the last reset, and the frame count. */
    speedSum: number
    /** Sum of the separation push magnitudes over the same frames (the crowd "pressing"). */
    pushSum: number
    speedSamples: number
    closest: number
    heroX: number
    heroY: number
    /** Forces the hold rule; undefined = the shipped HOLD_ENABLED. */
    holdEnabled: boolean | undefined
  }

  const createCrowd = (count: number, nearest: number, farthest: number): Crowd => {
    const rng = createRng(SEED).next
    const buffers = createCrowdBuffers(count)
    const bodies: Body[] = new Array<Body>(count)
    for (let index = 0; index < count; index++) {
      const angle = rng() * Math.PI * 2
      const distance = nearest + rng() * (farthest - nearest)
      bodies[index] = { x: Math.cos(angle) * distance, y: Math.sin(angle) * distance }
    }
    fill(buffers, bodies)
    return {
      buffers,
      count,
      inAttack: new Uint8Array(count),
      speedSum: 0,
      pushSum: 0,
      speedSamples: 0,
      closest: Infinity,
      heroX: 0,
      heroY: 0,
      holdEnabled: true,
    }
  }

  const velocity = { vx: 0, vy: 0, inAttack: false }

  const step = (crowd: Crowd): void => {
    const { buffers, count, inAttack, heroX, heroY } = crowd
    computeSeparation(
      buffers,
      count,
      heroX,
      heroY,
      heroX - 900,
      heroY - 900,
      heroX + 900,
      heroY + 900,
      SEPARATION_SPACING,
      crowd.holdEnabled
    )
    for (let index = 0; index < count; index++) {
      const dx = heroX - buffers.x[index]
      const dy = heroY - buffers.y[index]
      const distSq = dx * dx + dy * dy
      composeEnemyVelocity(
        dx,
        dy,
        distSq,
        GRUNT_SPEED,
        buffers.outX[index],
        buffers.outY[index],
        inAttack[index] === 1,
        velocity,
        buffers.hold[index] === 1
      )
      keepOutsideHero(dx, dy, distSq, RING, FRAME_MS / 1000, GRUNT_SPEED, velocity)
      inAttack[index] = velocity.inAttack ? 1 : 0
      // An attacker is not holding (as Enemy.trackTarget does), so the flag it feeds back is 0.
      if (velocity.inAttack) buffers.hold[index] = 0
      buffers.x[index] += (velocity.vx * FRAME_MS) / 1000
      buffers.y[index] += (velocity.vy * FRAME_MS) / 1000
      crowd.pushSum += Math.hypot(buffers.outX[index], buffers.outY[index])
      crowd.speedSum += Math.hypot(velocity.vx, velocity.vy)
      crowd.speedSamples++
      crowd.closest = Math.min(
        crowd.closest,
        Math.hypot(buffers.x[index] - heroX, buffers.y[index] - heroY)
      )
    }
  }

  const run = (crowd: Crowd, seconds: number): void => {
    const frames = Math.round((seconds * 1000) / FRAME_MS)
    for (let frame = 0; frame < frames; frame++) step(crowd)
  }

  const meanSpeed = (crowd: Crowd): number => crowd.speedSum / Math.max(1, crowd.speedSamples)

  const meanPush = (crowd: Crowd): number => crowd.pushSum / Math.max(1, crowd.speedSamples)

  const resetSpeed = (crowd: Crowd): void => {
    crowd.speedSum = 0
    crowd.pushSum = 0
    crowd.speedSamples = 0
  }

  const countHolding = (crowd: Crowd): number => {
    let holding = 0
    for (let index = 0; index < crowd.count; index++) holding += crowd.buffers.hold[index]
    return holding
  }

  const countWithin = (crowd: Crowd, radius: number): number => {
    let within = 0
    for (let index = 0; index < crowd.count; index++) {
      if (
        Math.hypot(crowd.buffers.x[index] - crowd.heroX, crowd.buffers.y[index] - crowd.heroY) <=
        radius
      )
        within++
    }
    return within
  }

  /** Removes (swap-with-last) every enemy within `radius` of the hero; returns how many went. */
  const removeWithin = (crowd: Crowd, radius: number): number => {
    const { buffers } = crowd
    let removed = 0
    let index = 0
    while (index < crowd.count) {
      if (Math.hypot(buffers.x[index], buffers.y[index]) <= radius) {
        const last = crowd.count - 1
        buffers.x[index] = buffers.x[last]
        buffers.y[index] = buffers.y[last]
        buffers.radius[index] = buffers.radius[last]
        buffers.mass[index] = buffers.mass[last]
        buffers.speed[index] = buffers.speed[last]
        buffers.hold[index] = buffers.hold[last]
        crowd.inAttack[index] = crowd.inAttack[last]
        crowd.count--
        removed++
      } else {
        index++
      }
    }
    return removed
  }

  const COUNT = 600

  it("(a) most enemies hold and the mean speed falls near 0 once the crowd has settled", () => {
    const crowd = createCrowd(COUNT, 250, 700)
    run(crowd, 25)
    resetSpeed(crowd)
    run(crowd, 2)
    const attackers = Array.from(crowd.inAttack).filter((flag) => flag === 1).length
    // Enemies that are neither attacking nor holding are still walking in.
    expect(countHolding(crowd)).toBeGreaterThan(0.6 * (COUNT - attackers))
    expect(meanSpeed(crowd)).toBeLessThan(0.2 * GRUNT_SPEED)
  })

  it("(a) the settled crowd presses far less than the same crowd without holding", () => {
    const withHold = createCrowd(COUNT, 250, 700)
    run(withHold, 25)
    resetSpeed(withHold)
    run(withHold, 2)

    // Control: the hold flags are cleared every frame, so every enemy keeps chasing into the push.
    const withoutHold = createCrowd(COUNT, 250, 700)
    const frames = Math.round((27 * 1000) / FRAME_MS)
    for (let frame = 0; frame < frames; frame++) {
      step(withoutHold)
      withoutHold.buffers.hold.fill(0)
      if (frame === Math.round((25 * 1000) / FRAME_MS)) resetSpeed(withoutHold)
    }
    expect(meanPush(withHold)).toBeLessThan(0.5 * meanPush(withoutHold))
    expect(meanSpeed(withHold)).toBeLessThan(0.5 * meanSpeed(withoutHold))
  })

  it("(b) walks on and fills the ring when the inner enemies are removed", () => {
    const crowd = createCrowd(COUNT, 250, 700)
    run(crowd, 25)
    const removed = removeWithin(crowd, 90)
    expect(removed).toBeGreaterThan(10)
    expect(countWithin(crowd, 90)).toBe(0)
    run(crowd, 6)
    expect(countWithin(crowd, 90)).toBeGreaterThanOrEqual(Math.floor(0.6 * removed))
  })

  it("(c) attackers still reach the attack state, by distance", () => {
    const crowd = createCrowd(COUNT, 250, 700)
    run(crowd, 25)
    const attackers: number[] = []
    for (let index = 0; index < crowd.count; index++) {
      if (crowd.inAttack[index] === 1) {
        attackers.push(Math.hypot(crowd.buffers.x[index], crowd.buffers.y[index]))
      }
    }
    expect(attackers.length).toBeGreaterThanOrEqual(5)
    for (const distance of attackers) {
      expect(distance).toBeLessThanOrEqual(STOP_DISTANCE + ATTACK_EXIT_MARGIN_PX)
    }
  })

  const attackerCount = (crowd: Crowd): number => {
    let attackers = 0
    for (let index = 0; index < crowd.count; index++) attackers += crowd.inAttack[index]
    return attackers
  }

  const meanDistance = (crowd: Crowd): number => {
    let total = 0
    for (let index = 0; index < crowd.count; index++) {
      total += Math.hypot(
        crowd.buffers.x[index] - crowd.heroX,
        crowd.buffers.y[index] - crowd.heroY
      )
    }
    return total / crowd.count
  }

  /** The hero walks `distance` px along +x at 100 px/s and stops. */
  const kite = (crowd: Crowd, distance: number): void => {
    const frames = Math.round(((distance / 100) * 1000) / FRAME_MS)
    for (let frame = 0; frame < frames; frame++) {
      crowd.heroX += (100 * FRAME_MS) / 1000
      step(crowd)
    }
  }

  for (const kiteCount of [40, 200, 600]) {
    it(`(e) after the hero kites 300 px and stops, ${kiteCount} grunts fill the ring again (16 s)`, () => {
      const crowd = createCrowd(kiteCount, 200, 500)
      run(crowd, 25)
      const attackersBefore = attackerCount(crowd)
      const distanceBefore = meanDistance(crowd)
      kite(crowd, 300)
      run(crowd, 8)
      run(crowd, 8)
      expect(attackerCount(crowd)).toBeGreaterThanOrEqual(Math.floor(0.7 * attackersBefore))
      // The trail the crowd left behind the walking hero is still closing up.
      expect(meanDistance(crowd)).toBeLessThanOrEqual(2.5 * distanceBefore)
    })
  }

  it("(e) the crowd that refilled the ring comes to rest again", () => {
    const crowd = createCrowd(200, 200, 500)
    run(crowd, 25)
    kite(crowd, 300)
    run(crowd, 20)
    resetSpeed(crowd)
    run(crowd, 2)
    expect(meanSpeed(crowd)).toBeLessThan(0.1 * GRUNT_SPEED)
  })

  it("(d) the hero keep-out ring still holds", () => {
    const crowd = createCrowd(COUNT, 250, 700)
    run(crowd, 25)
    expect(crowd.closest).toBeGreaterThanOrEqual(RING - 0.5)
  })
})

describe("the hold slide (FR-027a) and the grid bounds", () => {
  const SPACE = 2 * GRUNT_RADIUS * SEPARATION_SPACING
  // The hero is at the origin and looks along -x for a follower at x = 200.
  const pushOf = (bodies: readonly Body[], holdAllowed = true): CrowdBuffers =>
    separate(bodies, { view: BIG_VIEW, hold: true, holdAllowed })

  it("pins the slide constants", () => {
    expect(HOLD_SLIDE_SHARE).toBeGreaterThan(0)
    expect(HOLD_SLIDE_SHARE).toBeLessThan(1)
    expect(HOLD_FLANK_MIN_SIN).toBeGreaterThan(0)
  })

  // A follower just outside the attack range, with a blocker inside it.
  const FOLLOWER_X = STOP_DISTANCE + ATTACK_EXIT_MARGIN_PX + 4

  it("slides a blocked front-row enemy round the hero, the same way whichever side the blocker is", () => {
    const geometry = (x: number, blockerY: number): Body[] => [
      { x, y: 0 },
      { x: x - SPACE * 0.7, y: blockerY },
    ]
    for (const blockerY of [SPACE * 0.3, -SPACE * 0.3]) {
      const frontRow = pushOf(geometry(FOLLOWER_X, blockerY))
      const secondRow = pushOf(geometry(300, blockerY))
      expect(frontRow.hold[0]).toBe(1)
      // The hero is at the origin, the follower looks along -x: its slide is along +y.
      expect(frontRow.outY[0] - secondRow.outY[0]).toBeCloseTo(HOLD_SLIDE_SHARE * GRUNT_SPEED, 3)
    }
  })

  it("stays put when neighbours occupy both sides (a full ring)", () => {
    const boxed = pushOf([
      { x: FOLLOWER_X, y: 0 },
      { x: FOLLOWER_X - SPACE * 0.7, y: 0.5 }, // blocker ahead
      { x: FOLLOWER_X, y: SPACE * 0.9 }, // beside, left
      { x: FOLLOWER_X, y: -SPACE * 0.9 }, // beside, right
    ])
    expect(boxed.hold[0]).toBe(1)
    expect(Math.abs(boxed.outY[0])).toBeLessThan(0.1 * HOLD_SLIDE_SHARE * GRUNT_SPEED)
  })

  it("holds an enemy wedged between two neighbours when one is nearer the hero", () => {
    const withNearer = pushOf([
      { x: 200, y: 0 },
      { x: 200 - SPACE * 0.45, y: SPACE * 0.75 },
      { x: 201, y: -SPACE * 0.8 },
    ])
    expect(withNearer.hold[0]).toBe(1)
    // Nobody nearer the hero: the ring-mates beside it do not stop it walking in.
    const nobodyNearer = pushOf([
      { x: 200, y: 0 },
      { x: 201, y: SPACE * 0.8 },
      { x: 201, y: -SPACE * 0.8 },
    ])
    expect(nobodyNearer.hold[0]).toBe(0)
  })

  it("does not slide an enemy already in attack range", () => {
    const geometry = (x: number): Body[] => [
      { x, y: 0 },
      { x: x - SPACE * 0.7, y: SPACE * 0.3 },
    ]
    const attacking = pushOf(geometry(STOP_DISTANCE - 4))
    const following = pushOf(geometry(FOLLOWER_X))
    // Same relative geometry, same overlap push; only the follower also slides.
    expect(following.outY[0]).toBeCloseTo(attacking.outY[0] + HOLD_SLIDE_SHARE * GRUNT_SPEED, 3)
  })

  it("slides only for a blocker that is in attack range itself", () => {
    const geometry = (x: number): Body[] => [
      { x, y: 0 },
      { x: x - SPACE * 0.7, y: SPACE * 0.3 },
    ]
    const frontRow = pushOf(geometry(STOP_DISTANCE - 4))
    const secondRow = pushOf(geometry(300))
    // The row far from the hero is blocked (it holds) but only gets the overlap push.
    expect(secondRow.hold[0]).toBe(1)
    expect(secondRow.outY[0]).toBeCloseTo(frontRow.outY[0], 3)
  })

  it("derives the grid cell from the biggest bodies at the top of the spacing range (W1)", () => {
    const eliteRadius = CROWD_RADIUS_PX * ELITE_CROWD_RADIUS_MULTIPLIER
    expect(SEPARATION_SPACING).toBeLessThanOrEqual(SEPARATION_SPACING_MAX)
    expect(GRID_CELL_PX).toBeGreaterThanOrEqual(2 * eliteRadius * SEPARATION_SPACING_MAX)
    // The hold reach of two regular enemies at the top of the range fits in the 3x3 block too.
    expect(GRID_CELL_PX).toBeGreaterThanOrEqual(
      2 * CROWD_RADIUS_PX * SEPARATION_SPACING_MAX * HOLD_RELEASE_FACTOR
    )
  })

  it("pushes two elites apart across a cell border at spacing 0.5 (W1)", () => {
    const eliteRadius = CROWD_RADIUS_PX * ELITE_CROWD_RADIUS_MULTIPLIER
    const personalSpace = 2 * eliteRadius * SEPARATION_SPACING_MAX
    // Straddle a cell border with a gap just under the personal space.
    const border = Math.ceil(300 / GRID_CELL_PX) * GRID_CELL_PX
    const buffers = separate(
      [
        { x: border - 0.1, y: 100, radius: eliteRadius },
        { x: border - 0.1 + personalSpace - 1, y: 100, radius: eliteRadius },
      ],
      { spacing: SEPARATION_SPACING_MAX }
    )
    expect(Math.hypot(buffers.outX[0], buffers.outY[0])).toBeGreaterThan(0)
    expect(Math.hypot(buffers.outX[1], buffers.outY[1])).toBeGreaterThan(0)
  })

  it("keeps all columns of a 4K-wide view in the grid (W2)", () => {
    const wide = { left: -2_000, top: -300, right: 2_000, bottom: 300 }
    const buffers = separate(
      [
        { x: 1_900, y: 0 },
        { x: 1_900, y: 0 },
      ],
      { view: wide }
    )
    expect(Math.hypot(buffers.outX[0], buffers.outY[0])).toBeGreaterThan(0)
  })

  it("does not always cut the same side when the candidate cap bites (W3)", () => {
    // Two crowds mirror each other in x; enemies with an even and an odd index scan in opposite
    // orders, so the pushes they get differ from a single fixed order only through the index.
    const bodies: Body[] = []
    for (let row = 0; row < 12; row++) {
      for (let column = 0; column < 12; column++) {
        bodies.push({ x: 300 + column * 6, y: row * 6 })
      }
    }
    const buffers = separate(bodies)
    const reversed = separate(bodies.slice().reverse())
    // With the same neighbour sets the result would be the mirror image of the reversed crowd;
    // alternating the scan direction makes the cap fair, so the total push stays balanced.
    let sumX = 0
    let sumReversedX = 0
    for (let index = 0; index < bodies.length; index++) {
      sumX += buffers.outX[index]
      sumReversedX += reversed.outX[index]
    }
    const scale = bodies.length * SEPARATION_STRENGTH * GRUNT_SPEED
    expect(Math.abs(sumX) / scale).toBeLessThan(0.05)
    expect(Math.abs(sumReversedX) / scale).toBeLessThan(0.05)
  })
})

describe("the hold rule is off as shipped (HOLD_ENABLED)", () => {
  it("ships off", () => {
    expect(HOLD_ENABLED).toBe(false)
  })

  const packed = (): Body[] => discOfBodies(400, 120)

  it("no enemy holds and the pushes equal the explicit no-hold pass", () => {
    const bodies = packed()
    const shipped = createCrowdBuffers(bodies.length)
    const explicitOff = createCrowdBuffers(bodies.length)
    fill(shipped, bodies)
    fill(explicitOff, bodies)
    // Stale flags from a previous run must not make anyone hold.
    shipped.hold.fill(1)
    explicitOff.hold.fill(1)
    const view = { left: -900, top: -900, right: 900, bottom: 900 }
    const run = (buffers: CrowdBuffers, hold?: boolean): number =>
      computeSeparation(
        buffers,
        bodies.length,
        0,
        0,
        view.left,
        view.top,
        view.right,
        view.bottom,
        SEPARATION_SPACING,
        hold
      )
    run(shipped)
    run(explicitOff, false)
    expect(shipped.hold.every((flag) => flag === 0)).toBe(true)
    expect(Array.from(shipped.outX)).toEqual(Array.from(explicitOff.outX))
    expect(Array.from(shipped.outY)).toEqual(Array.from(explicitOff.outY))
  })

  it("adds no slide and no wedge hold: an enemy behind a front-row blocker gets the plain push", () => {
    const followerX = STOP_DISTANCE + ATTACK_EXIT_MARGIN_PX + 4
    const space = 2 * GRUNT_RADIUS * SEPARATION_SPACING
    const bodies: Body[] = [
      { x: followerX, y: 0 },
      { x: followerX - space * 0.7, y: space * 0.3 },
    ]
    const off = separate(bodies)
    const on = separate(bodies, { hold: true })
    expect(off.hold[0]).toBe(0)
    expect(on.hold[0]).toBe(1)
    // On adds the slide, off is the pure overlap push.
    expect(on.outY[0] - off.outY[0]).toBeCloseTo(HOLD_SLIDE_SHARE * GRUNT_SPEED, 3)
  })

  it("a settled crowd with the shipped value never holds and moves like the no-hold crowd", () => {
    // Same stepping as the settle tests, once with the shipped default and once forced off.
    const stepCrowd = (hold: boolean | undefined): { x: number[]; held: number } => {
      const rng = createRng(SEED).next
      const count = 120
      const buffers = createCrowdBuffers(count)
      const bodies: Body[] = []
      for (let index = 0; index < count; index++) {
        const angle = rng() * Math.PI * 2
        const distance = 200 + rng() * 300
        bodies.push({ x: Math.cos(angle) * distance, y: Math.sin(angle) * distance })
      }
      fill(buffers, bodies)
      const inAttack = new Uint8Array(count)
      const velocity = { vx: 0, vy: 0, inAttack: false }
      let held = 0
      for (let frame = 0; frame < 600; frame++) {
        computeSeparation(buffers, count, 0, 0, -900, -900, 900, 900, SEPARATION_SPACING, hold)
        for (let index = 0; index < count; index++) {
          const dx = -buffers.x[index]
          const dy = -buffers.y[index]
          held += buffers.hold[index]
          composeEnemyVelocity(
            dx,
            dy,
            dx * dx + dy * dy,
            GRUNT_SPEED,
            buffers.outX[index],
            buffers.outY[index],
            inAttack[index] === 1,
            velocity,
            buffers.hold[index] === 1
          )
          inAttack[index] = velocity.inAttack ? 1 : 0
          buffers.x[index] += velocity.vx / 60
          buffers.y[index] += velocity.vy / 60
        }
      }
      return { x: Array.from(buffers.x), held }
    }
    const shipped = stepCrowd(undefined)
    const off = stepCrowd(false)
    expect(shipped.held).toBe(0)
    expect(shipped.x).toEqual(off.x)
  })

  it("bosses and charging enemies get no hold and no slide even with the rule forced on", () => {
    const followerX = STOP_DISTANCE + ATTACK_EXIT_MARGIN_PX + 4
    const space = 2 * GRUNT_RADIUS * SEPARATION_SPACING
    const bodies: Body[] = [
      { x: followerX, y: 0 },
      { x: followerX - space * 0.7, y: space * 0.3 },
    ]
    const allowed = separate(bodies, { hold: true })
    const forbidden = separate(bodies, { hold: true, holdAllowed: false })
    const plain = separate(bodies, { hold: false })
    expect(allowed.hold[0]).toBe(1)
    expect(forbidden.hold[0]).toBe(0)
    expect(forbidden.outX[0]).toBe(plain.outX[0])
    expect(forbidden.outY[0]).toBe(plain.outY[0])
  })
})
