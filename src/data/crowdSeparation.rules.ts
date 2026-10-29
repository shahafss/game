import {
  ATTACK_EXIT_MARGIN_PX,
  GRID_CELL_PX,
  GRID_VIEW_MARGIN_PX,
  HERO_BODY_RADIUS,
  HERO_KEEP_OUT_OVERLAP_MARGIN_PX,
  HERO_KEEP_OUT_STOP_GAP_PX,
  HOLD_ENABLED,
  HOLD_CONE_HALF_ANGLE_RAD,
  HOLD_FLANK_MIN_SIN,
  HOLD_RELEASE_FACTOR,
  HOLD_SLIDE_SHARE,
  SEPARATION_MAX_CANDIDATES,
  SEPARATION_MAX_NEIGHBOURS,
  SEPARATION_STRENGTH,
  STOP_DISTANCE,
} from "@/data/crowd.config"

// Feature 015 T007 (research R10; FR-024..FR-027): the soft crowd separation as pure rules. A
// uniform grid with linked lists in typed arrays finds each enemy's neighbours; nothing is
// allocated after `createCrowdBuffers`.

/** The grid never grows beyond this many cells per axis; enemies past it count as outside. */
const MAX_GRID_CELLS_PER_AXIS = 256
const STOP_DISTANCE_SQ = STOP_DISTANCE * STOP_DISTANCE
const ATTACK_EXIT_DISTANCE_SQ = (STOP_DISTANCE + ATTACK_EXIT_MARGIN_PX) ** 2
const NO_ENEMY = -1
const HOLD_CONE_COS = Math.cos(HOLD_CONE_HALF_ANGLE_RAD)
const HOLD_CONE_COS_SQ = HOLD_CONE_COS * HOLD_CONE_COS
// Plain module constants for the hot loop: no property lookup on an import binding per use.
const CELL_PX = GRID_CELL_PX
const MAX_NEIGHBOURS = SEPARATION_MAX_NEIGHBOURS
const MAX_CANDIDATES = SEPARATION_MAX_CANDIDATES
const RELEASE_FACTOR = HOLD_RELEASE_FACTOR
const PUSH_STRENGTH = SEPARATION_STRENGTH

/**
 * The 3x3 block of cells around an enemy, nearest first: its own cell, the four side cells, then
 * the four corner cells. Allocated once. Pairs of (column offset, row offset). Enemies with an odd
 * index scan the side and corner cells in the reverse order, so with the candidate cap no side is
 * always the one that gets cut.
 */
const CELL_SCAN_ORDER = new Int8Array([0, 0, -1, 0, 1, 0, 0, -1, 0, 1, -1, -1, 1, -1, -1, 1, 1, 1])
const CELL_SCAN_STEPS = CELL_SCAN_ORDER.length / 2
const FLANK_MIN_SIN_SQ = HOLD_FLANK_MIN_SIN * HOLD_FLANK_MIN_SIN

/** Typed arrays allocated once per run. The caller fills x, y, radius, mass and speed. */
export interface CrowdBuffers {
  capacity: number
  x: Float32Array
  y: Float32Array
  radius: Float32Array
  mass: Float32Array
  speed: Float32Array
  /**
   * 1 = the enemy holds its place (FR-027a). The caller fills it with last frame's flag of the
   * enemy (a holder keeps holding a little longer, see HOLD_RELEASE_FACTOR); the pass overwrites
   * it with this frame's flag.
   */
  hold: Uint8Array
  /**
   * 1 = the enemy may hold (the default); 0 for a boss or a charging rush enemy, which never
   * hold and get no hold slide. Only read when the hold rule is on.
   */
  holdAllowed: Uint8Array
  /** Result: separation velocity in px/s. */
  outX: Float32Array
  outY: Float32Array
  /** Grid: first enemy of each cell, and the next enemy in the same cell. */
  cellHead: Int32Array
  next: Int32Array
}

export const createCrowdBuffers = (capacity: number): CrowdBuffers => ({
  capacity,
  x: new Float32Array(capacity),
  y: new Float32Array(capacity),
  radius: new Float32Array(capacity),
  mass: new Float32Array(capacity),
  speed: new Float32Array(capacity),
  hold: new Uint8Array(capacity),
  holdAllowed: new Uint8Array(capacity).fill(1),
  outX: new Float32Array(capacity),
  outY: new Float32Array(capacity),
  cellHead: new Int32Array(MAX_GRID_CELLS_PER_AXIS * MAX_GRID_CELLS_PER_AXIS),
  next: new Int32Array(capacity),
})

/**
 * Writes the separation velocity of enemies [0, count) into `outX` / `outY` and the hold flag
 * into `hold`. For every neighbour closer than `(rA + rB) x spacing` an enemy gets a push away
 * from it that grows with the overlap and is split by mass. A faster enemy with a slower
 * neighbour ahead also gets a sideways push (FR-026). The result is clamped to
 * `SEPARATION_STRENGTH x speed`; spacing 0 gives zeros.
 *
 * The work per enemy is bounded (FR-027): the own cell is scanned first, then the side and corner
 * cells, and the scan stops after SEPARATION_MAX_NEIGHBOURS neighbours inside the personal space
 * or SEPARATION_MAX_CANDIDATES candidates, so a packed crowd costs about as much as a loose one.
 *
 * Hold (FR-027a): an enemy is blocked when a neighbour inside its personal space is closer to
 * the hero and inside the forward cone of its heading to the hero. An enemy that held last frame
 * (the caller leaves its flag in `hold`) keeps holding while the blocker is within
 * HOLD_RELEASE_FACTOR x the personal space.
 *
 * `holdEnabled` (default HOLD_ENABLED) switches the whole hold rule: off, no enemy holds, no
 * slide or wedge is added and none of that work is done.
 *
 * Returns the number of candidates examined in all (for tests and the DEV readout).
 */
export const computeSeparation = (
  buffers: CrowdBuffers,
  count: number,
  heroX: number,
  heroY: number,
  viewLeft: number,
  viewTop: number,
  viewRight: number,
  viewBottom: number,
  spacing: number,
  holdEnabled: boolean = HOLD_ENABLED
): number => {
  const { x, y, radius, mass, speed, hold, holdAllowed, outX, outY, cellHead, next } = buffers
  for (let index = 0; index < count; index++) outX[index] = 0
  for (let index = 0; index < count; index++) outY[index] = 0
  if (spacing <= 0 || count === 0) {
    for (let index = 0; index < count; index++) hold[index] = 0
    return 0
  }

  const originX = viewLeft - GRID_VIEW_MARGIN_PX
  const originY = viewTop - GRID_VIEW_MARGIN_PX
  const columns = Math.min(
    MAX_GRID_CELLS_PER_AXIS,
    Math.ceil((viewRight - viewLeft + 2 * GRID_VIEW_MARGIN_PX) / CELL_PX)
  )
  const rows = Math.min(
    MAX_GRID_CELLS_PER_AXIS,
    Math.ceil((viewBottom - viewTop + 2 * GRID_VIEW_MARGIN_PX) / CELL_PX)
  )
  cellHead.fill(NO_ENEMY, 0, columns * rows)

  for (let index = 0; index < count; index++) {
    const column = Math.floor((x[index] - originX) / CELL_PX)
    const row = Math.floor((y[index] - originY) / CELL_PX)
    if (column < 0 || column >= columns || row < 0 || row >= rows) continue
    const cell = row * columns + column
    next[index] = cellHead[cell]
    cellHead[cell] = index
  }

  let candidatesExamined = 0
  for (let index = 0; index < count; index++) {
    const column = Math.floor((x[index] - originX) / CELL_PX)
    const row = Math.floor((y[index] - originY) / CELL_PX)
    if (column < 0 || column >= columns || row < 0 || row >= rows) {
      hold[index] = 0
      continue
    }

    const selfX = x[index]
    const selfY = y[index]
    const selfRadius = radius[index]
    const selfMass = mass[index]
    const selfSpeed = speed[index]
    const heroOffsetX = heroX - selfX
    const heroOffsetY = heroY - selfY
    const heroDistanceSq = heroOffsetX * heroOffsetX + heroOffsetY * heroOffsetY
    const heroDistance = Math.sqrt(heroDistanceSq)
    const headingX = heroDistance > 0 ? heroOffsetX / heroDistance : 0
    const headingY = heroDistance > 0 ? heroOffsetY / heroDistance : 0
    const holdOn = holdEnabled && holdAllowed[index] === 1
    const reachFactor = holdOn && hold[index] === 1 ? RELEASE_FACTOR : 1
    let pushX = 0
    let pushY = 0
    let neighbours = 0
    let candidates = 0
    let blocked = false
    // Slide (FR-027a): true when a blocker in attack range is ahead.
    let slideEligible = false
    // Wedged (T043): touching neighbours beside it on both sides, and one of the neighbours
    // touching it is nearer the hero. Such an enemy cannot walk on, so it holds.
    let leftTight = false
    let rightTight = false
    let nearerNeighbour = false
    const reverseScan = (index & 1) === 1

    scan: for (let scanStep = 0; scanStep < CELL_SCAN_STEPS; scanStep++) {
      const cellStep = 2 * (reverseScan && scanStep > 0 ? CELL_SCAN_STEPS - scanStep : scanStep)
      const neighbourColumn = column + CELL_SCAN_ORDER[cellStep]
      const neighbourRow = row + CELL_SCAN_ORDER[cellStep + 1]
      if (
        neighbourColumn < 0 ||
        neighbourColumn >= columns ||
        neighbourRow < 0 ||
        neighbourRow >= rows
      ) {
        continue
      }
      let other = cellHead[neighbourRow * columns + neighbourColumn]
      while (other !== NO_ENEMY) {
        if (other !== index) {
          candidates++
          const offsetX = selfX - x[other]
          const offsetY = selfY - y[other]
          const personalSpace = (selfRadius + radius[other]) * spacing
          const reach = personalSpace * reachFactor
          const distanceSq = offsetX * offsetX + offsetY * offsetY
          const lateral = holdOn ? headingX * -offsetY - headingY * -offsetX : 0
          const aheadDistance = holdOn ? -offsetX * headingX - offsetY * headingY : 0
          if (distanceSq < reach * reach) {
            // Blocked: the neighbour is closer to the hero and dead ahead, inside the cone. Only
            // a blocker that is itself in attack range makes its follower slide: the front row
            // flows around the ring into the free slots, the rows behind wait for it to move.
            if (holdOn && (!blocked || !slideEligible)) {
              const otherHeroX = heroX - x[other]
              const otherHeroY = heroY - y[other]
              const otherHeroDistanceSq = otherHeroX * otherHeroX + otherHeroY * otherHeroY
              if (
                otherHeroDistanceSq < heroDistanceSq &&
                aheadDistance > 0 &&
                aheadDistance * aheadDistance >= HOLD_CONE_COS_SQ * distanceSq
              ) {
                blocked = true
                if (otherHeroDistanceSq <= ATTACK_EXIT_DISTANCE_SQ) slideEligible = true
              }
            }
            if (distanceSq < personalSpace * personalSpace) {
              const distance = Math.sqrt(distanceSq)
              const overlap = (personalSpace - distance) / personalSpace
              // Two equal masses at full overlap give the full strength; the lighter one is pushed more.
              const massShare = (2 * mass[other]) / (selfMass + mass[other])
              const magnitude = PUSH_STRENGTH * selfSpeed * overlap * massShare
              // Enemies on the very same point separate along x, opposite for the lower index.
              const awayX = distance > 0 ? offsetX / distance : index < other ? -1 : 1
              const awayY = distance > 0 ? offsetY / distance : 0
              pushX += awayX * magnitude
              // Touching neighbours beside it (not mostly behind it), on either side, and one
              // nearer the hero: it is wedged in a gap.
              if (
                holdOn &&
                lateral * lateral >= FLANK_MIN_SIN_SQ * distanceSq &&
                (aheadDistance >= 0 || aheadDistance * aheadDistance < 0.25 * distanceSq)
              ) {
                if (lateral > 0) leftTight = true
                else rightTight = true
              }
              if (holdOn && !nearerNeighbour) {
                const toHeroX = heroX - x[other]
                const toHeroY = heroY - y[other]
                if (toHeroX * toHeroX + toHeroY * toHeroY < heroDistanceSq) nearerNeighbour = true
              }
              pushY += awayY * magnitude
              // Steering: a faster enemy with a slower neighbour ahead slips to the side.
              const aheadDot = -offsetX * headingX - offsetY * headingY
              if (aheadDot > 0 && speed[other] < selfSpeed) {
                const neighbourSide = headingX * -offsetY - headingY * -offsetX
                const sideSign = neighbourSide > 0 ? 1 : -1
                const steer = PUSH_STRENGTH * selfSpeed * overlap
                pushX += sideSign * headingY * steer
                pushY += sideSign * -headingX * steer
              }
              neighbours++
              if (neighbours >= MAX_NEIGHBOURS) break scan
            }
          }
          if (candidates >= MAX_CANDIDATES) break scan
        }
        other = next[other]
      }
    }
    candidatesExamined += candidates
    if (holdOn && leftTight && rightTight && nearerNeighbour) blocked = true
    hold[index] = blocked ? 1 : 0

    const maxPush = PUSH_STRENGTH * selfSpeed
    const pushLength = Math.sqrt(pushX * pushX + pushY * pushY)
    const scale = pushLength > maxPush ? maxPush / pushLength : 1
    outX[index] = pushX * scale
    outY[index] = pushY * scale
    // Every blocked front-row enemy slides the same way round the hero (towards +1, the right of
    // its heading), so they flow as one stream around the ring; it stops when a neighbour touches
    // it on that side.
    if (holdOn && slideEligible && heroDistanceSq > ATTACK_EXIT_DISTANCE_SQ && !rightTight) {
      const slide = HOLD_SLIDE_SHARE * selfSpeed
      outX[index] += slide * headingY
      outY[index] -= slide * headingX
    }
  }
  return candidatesExamined
}

/**
 * The one velocity rule of an enemy (research R10): `dx` / `dy` is the offset to the hero.
 * Walk: chase + separation. Attack (entered at STOP_DISTANCE, left only beyond
 * STOP_DISTANCE + ATTACK_EXIT_MARGIN_PX): separation only. A holding enemy (FR-027a) that is not
 * attacking does not chase either: separation only. Writes `vx`, `vy` and the next `inAttack`
 * into `out`.
 */
export const composeEnemyVelocity = (
  dx: number,
  dy: number,
  distSq: number,
  speed: number,
  sepX: number,
  sepY: number,
  inAttack: boolean,
  out: { vx: number; vy: number; inAttack: boolean },
  holding = false
): void => {
  const attacking = distSq <= (inAttack ? ATTACK_EXIT_DISTANCE_SQ : STOP_DISTANCE_SQ)
  out.inAttack = attacking
  if (attacking || holding) {
    out.vx = sepX
    out.vy = sepY
    return
  }
  const distance = Math.sqrt(distSq)
  out.vx = (dx / distance) * speed + sepX
  out.vy = (dy / distance) * speed + sepY
}

/**
 * Closest an enemy whose physics body has this radius may get to the hero's centre (T038): inside
 * the touch distance of the two bodies, so the enemy at the ring can still deal damage.
 */
export const heroKeepOutDistance = (enemyBodyRadius: number): number =>
  Math.min(
    HERO_BODY_RADIUS + enemyBodyRadius - HERO_KEEP_OUT_OVERLAP_MARGIN_PX,
    STOP_DISTANCE - HERO_KEEP_OUT_STOP_GAP_PX
  )

/**
 * Horizontal Arcade body offset that puts the hero's circle body centre on the container's x in
 * both facings. Phaser places the body at `x + scaleX * (offset - width / 2)`, and the hero's
 * container (width 2 x radius) is flipped with scaleX = facing (1 or -1).
 */
export const heroBodyOffsetX = (heroRadius: number, facingX: number): number =>
  heroRadius - heroRadius * facingX

/**
 * Keeps the hero an immovable body (T038): removes the part of the velocity `out.vx` / `out.vy`
 * that would take the enemy inside `keepOutDistance` of the hero within one frame of `dtSeconds`,
 * so a crowd behind cannot push the front enemies into the hero. An enemy already inside is
 * moved back out (at most `speed`). `dx` / `dy` is the offset to the hero. Allocation-free.
 */
export const keepOutsideHero = (
  dx: number,
  dy: number,
  distSq: number,
  keepOutDistance: number,
  dtSeconds: number,
  speed: number,
  out: { vx: number; vy: number }
): void => {
  if (dtSeconds <= 0) return
  const distance = Math.sqrt(distSq)
  // On the very same point there is no direction; leave the enemy to the separation pass.
  if (distance === 0) return
  const inwardX = dx / distance
  const inwardY = dy / distance
  const inward = out.vx * inwardX + out.vy * inwardY
  const allowedInward = Math.max(-speed, (distance - keepOutDistance) / dtSeconds)
  if (inward <= allowedInward) return
  const excess = inward - allowedInward
  out.vx -= inwardX * excess
  out.vy -= inwardY * excess
}
