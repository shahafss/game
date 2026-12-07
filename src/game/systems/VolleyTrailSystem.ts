import type * as Phaser from "phaser"
import type { Projectile } from "@/game/entities/Projectile"
import type { VolleyTrailEffects } from "@/game/systems/attacks/AttackStrategy"
import { mixColor } from "@/data/effectRecolour.rules"
import {
  VOLLEY_ARROW_POOL_SIZE,
  VOLLEY_GLOW_ALPHA,
  VOLLEY_GLOW_COLOR,
  VOLLEY_GLOW_DEPTH,
  VOLLEY_GLOW_HEIGHT_PX,
  VOLLEY_GLOW_WIDTH_PX,
  VOLLEY_SPARKLE_COLOR,
  VOLLEY_SPARKLE_DEPTH,
  VOLLEY_SPARKLE_FADE_MS,
  VOLLEY_SPARKLE_INTERVAL_MS,
  VOLLEY_SPARKLE_MAX_RADIUS_PX,
  VOLLEY_SPARKLE_MIN_RADIUS_PX,
  VOLLEY_SPARKLE_POOL_SIZE,
  VOLLEY_TRAIL_ALPHA,
  VOLLEY_TRAIL_DEPTH,
  VOLLEY_TRAIL_HEAD_COLOR,
  VOLLEY_TRAIL_HEAD_WIDTH_PX,
  VOLLEY_TRAIL_LENGTH_PX,
  VOLLEY_TRAIL_PATH_SAMPLES,
  VOLLEY_TRAIL_TAIL_COLOR,
  VOLLEY_TRAIL_TAIL_WIDTH_PX,
} from "@/data/effectArt.config"

// Feature 040 Revision 1 (spec FR-015a, research R17 and "plan-review round 2"): the Hunter's
// Volley "Gold comet + sparkles" look (preview C). Every volley arrow the bow attaches gets a soft
// gold glow and a gold-to-orange light trail that follow it until it is released or fired again,
// and it drops a sparkle at a random point along its trail every VOLLEY_SPARKLE_INTERVAL_MS of game
// time; a sparkle stays where it was dropped and fades out. The three textures are drawn in the game
// once per game; the fixed pools are built in the constructor, the only place that creates game
// objects. attach, update and clear allocate nothing (Principle V). RunScene builds it only on a
// Multishot run and steps it on game time, so the trails pause and slow down with the game.
//
// Feature 040 Revision 3 (research R23): a locked volley arrow curves onto its enemy, so the trail
// follows its path instead of its rotation (a 90 px streak turned with the arrow would swing like a
// stick). Each entry records the arrow's path in a fixed ring made with it: one point every
// PATH_SAMPLE_SPACING_PX of path flown (by distance, not per frame, so the trail is the same at any
// frame rate). The streak is laid from the head to the recorded point a full trail length of path
// behind it (angle and length from that chord, capped at the trail length) and the sparkles sit on
// the recorded path. On a straight flight this draws the trail of Revision 1 exactly.

/** The soft gold ellipse around a volley arrow. */
export const VOLLEY_GLOW_TEXTURE_KEY = "volley_glow"

/** The light strip behind a volley arrow: tail at the left edge, head at the right. */
export const VOLLEY_TRAIL_TEXTURE_KEY = "volley_trail"

/** The four-point star with a white centre. */
export const VOLLEY_SPARKLE_TEXTURE_KEY = "volley_sparkle"

/** Radius of the drawn star, px: twice the largest sparkle, so every sparkle is drawn scaled down. */
export const VOLLEY_SPARKLE_TEXTURE_RADIUS_PX = VOLLEY_SPARKLE_MAX_RADIUS_PX * 2

// Stacked ellipses that build the glow's falloff (more = a smoother edge).
const GLOW_RINGS = 12

// Half the base width of a star point, and the white centre's radius, as shares of the star radius.
const STAR_POINT_HALF_WIDTH = 0.22
const STAR_CORE_RATIO = 0.28

// The four star points: up, right, down, left (unit vectors, y down).
const STAR_POINT_DIRECTIONS: readonly (readonly [number, number])[] = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
]

// A sparkle lands this far to either side of the trail at most: half the trail's head width.
const SPARKLE_SIDE_SPREAD_PX = VOLLEY_TRAIL_HEAD_WIDTH_PX / 2
const SPARKLE_RADIUS_SPAN_PX = VOLLEY_SPARKLE_MAX_RADIUS_PX - VOLLEY_SPARKLE_MIN_RADIUS_PX

// The path recorded behind each arrow: a point every PATH_SAMPLE_SPACING_PX of path, sample k
// (counted from the fire point, sample 0) kept in slot k % PATH_RING_SIZE. One sample more than
// VOLLEY_TRAIL_PATH_SAMPLES, so the point a full trail length behind the head always lies between
// two kept samples (the head itself is kept apart, in headX / headY).
const PATH_SAMPLE_SPACING_PX = VOLLEY_TRAIL_LENGTH_PX / VOLLEY_TRAIL_PATH_SAMPLES
const PATH_RING_SIZE = VOLLEY_TRAIL_PATH_SAMPLES + 1

interface ArrowEntry {
  readonly glow: Phaser.GameObjects.Image
  readonly trail: Phaser.GameObjects.Image
  // The followed arrow while the entry plays; null when free. A reference, never a copy.
  projectile: Projectile | null
  // The arrow's fire generation at the attach: a change means the pooled arrow was fired again.
  fireCount: number
  // Where the arrow is now (its body centre at the last update; where it was fired until then).
  headX: number
  headY: number
  // The recorded path (Revision 3): the ring of samples, how many were recorded since the attach
  // (sample 0 is the fire point, so the trail never reaches behind it) and the path flown so far.
  readonly pathXs: Float64Array
  readonly pathYs: Float64Array
  samplesRecorded: number
  pathLength: number
  // The drawn streak's length: the chord to the path a trail length back, capped at that length.
  trailLength: number
  // Game time since the last sparkle.
  sparkleClockMs: number
}

/** A point on a recorded path and the path's unit direction there. */
interface PathPoint {
  x: number
  y: number
  dirX: number
  dirY: number
}

interface SparkleEntry {
  readonly image: Phaser.GameObjects.Image
  elapsedMs: number
}

const ensureVolleyTextures = (scene: Phaser.Scene): void => {
  if (!scene.textures.exists(VOLLEY_GLOW_TEXTURE_KEY)) drawGlowTexture(scene)
  if (!scene.textures.exists(VOLLEY_TRAIL_TEXTURE_KEY)) drawTrailTexture(scene)
  if (!scene.textures.exists(VOLLEY_SPARKLE_TEXTURE_KEY)) drawSparkleTexture(scene)
}

/**
 * A gold ellipse whose alpha falls off linearly from 1 in the middle to 0 at the rim. Drawn as
 * stacked ellipses from the rim in; each one's alpha is chosen so the stack reaches the target
 * alpha in the middle of its band (the void shadow's method).
 */
const drawGlowTexture = (scene: Phaser.Scene): void => {
  const graphics = scene.make.graphics({ x: 0, y: 0 }, false)
  const centreX = VOLLEY_GLOW_WIDTH_PX / 2
  const centreY = VOLLEY_GLOW_HEIGHT_PX / 2
  // The alpha the ellipses drawn so far give a point inside all of them
  let stackedAlpha = 0
  for (let ring = 0; ring < GLOW_RINGS; ring++) {
    const sizeShare = 1 - ring / GLOW_RINGS
    const bandMiddleDistance = 1 - (ring + 0.5) / GLOW_RINGS
    const targetAlpha = 1 - bandMiddleDistance
    const ringAlpha = 1 - (1 - targetAlpha) / (1 - stackedAlpha)
    graphics.fillStyle(VOLLEY_GLOW_COLOR, ringAlpha)
    graphics.fillEllipse(
      centreX,
      centreY,
      VOLLEY_GLOW_WIDTH_PX * sizeShare,
      VOLLEY_GLOW_HEIGHT_PX * sizeShare
    )
    stackedAlpha = targetAlpha
  }
  graphics.generateTexture(VOLLEY_GLOW_TEXTURE_KEY, VOLLEY_GLOW_WIDTH_PX, VOLLEY_GLOW_HEIGHT_PX)
  graphics.destroy()
}

/**
 * The trail at full length, one 1 px column at a time from the tail (x = 0) to the head: the colour
 * goes from orange to gold, the alpha from 0 to 1 (the image's alpha scales it) and the width from
 * the tail width to the head width, centred on the strip's middle.
 */
const drawTrailTexture = (scene: Phaser.Scene): void => {
  const graphics = scene.make.graphics({ x: 0, y: 0 }, false)
  const middleY = VOLLEY_TRAIL_HEAD_WIDTH_PX / 2
  const widthSpan = VOLLEY_TRAIL_HEAD_WIDTH_PX - VOLLEY_TRAIL_TAIL_WIDTH_PX
  for (let column = 0; column < VOLLEY_TRAIL_LENGTH_PX; column++) {
    // 0 at the tail, 1 at the head, taken in the middle of the column
    const headShare = (column + 0.5) / VOLLEY_TRAIL_LENGTH_PX
    const width = VOLLEY_TRAIL_TAIL_WIDTH_PX + widthSpan * headShare
    const color = mixColor(VOLLEY_TRAIL_TAIL_COLOR, VOLLEY_TRAIL_HEAD_COLOR, headShare)
    graphics.fillStyle(color, headShare)
    graphics.fillRect(column, middleY - width / 2, 1, width)
  }
  graphics.generateTexture(
    VOLLEY_TRAIL_TEXTURE_KEY,
    VOLLEY_TRAIL_LENGTH_PX,
    VOLLEY_TRAIL_HEAD_WIDTH_PX
  )
  graphics.destroy()
}

/** Four thin points from the centre to the edge, in the sparkle colour, and a white centre. */
const drawSparkleTexture = (scene: Phaser.Scene): void => {
  const radius = VOLLEY_SPARKLE_TEXTURE_RADIUS_PX
  const pointHalfWidth = radius * STAR_POINT_HALF_WIDTH
  const graphics = scene.make.graphics({ x: 0, y: 0 }, false)
  graphics.fillStyle(VOLLEY_SPARKLE_COLOR, 1)
  for (const [directionX, directionY] of STAR_POINT_DIRECTIONS) {
    // The point's base crosses the centre at right angles to its direction
    const baseX = -directionY * pointHalfWidth
    const baseY = directionX * pointHalfWidth
    graphics.fillTriangle(
      radius + baseX,
      radius + baseY,
      radius - baseX,
      radius - baseY,
      radius + directionX * radius,
      radius + directionY * radius
    )
  }
  graphics.fillStyle(0xffffff, 1)
  graphics.fillCircle(radius, radius, radius * STAR_CORE_RATIO)
  graphics.generateTexture(VOLLEY_SPARKLE_TEXTURE_KEY, radius * 2, radius * 2)
  graphics.destroy()
}

const createHiddenImage = (
  scene: Phaser.Scene,
  textureKey: string,
  depth: number
): Phaser.GameObjects.Image => {
  const image = scene.add.image(0, 0, textureKey)
  image.setDepth(depth)
  image.setActive(false)
  image.setVisible(false)
  return image
}

export class VolleyTrailSystem implements VolleyTrailEffects {
  // Each array holds every entry of its pool: slots [0, count) are playing, the rest are free.
  // Releasing swaps the entry with the last playing one (no extra lists, no allocation).
  private readonly arrows: ArrowEntry[]
  private readonly sparkles: SparkleEntry[]
  private arrowCount = 0
  private sparkleCount = 0
  // Scratch for a point on a recorded path (Revision 3), rewritten by writePathPoint.
  private readonly pathPoint: PathPoint = { x: 0, y: 0, dirX: 1, dirY: 0 }

  constructor(scene: Phaser.Scene) {
    ensureVolleyTextures(scene)

    // Every trail before every glow: at the same depth, each glow draws over the trails
    const trails = new Array<Phaser.GameObjects.Image>(VOLLEY_ARROW_POOL_SIZE)
    for (let index = 0; index < VOLLEY_ARROW_POOL_SIZE; index++) {
      const trail = createHiddenImage(scene, VOLLEY_TRAIL_TEXTURE_KEY, VOLLEY_TRAIL_DEPTH)
      // The head (right edge) sits on the arrow, so the strip stretches out behind it
      trail.setOrigin(1, 0.5)
      trails[index] = trail
    }
    this.arrows = new Array<ArrowEntry>(VOLLEY_ARROW_POOL_SIZE)
    for (let index = 0; index < VOLLEY_ARROW_POOL_SIZE; index++) {
      this.arrows[index] = {
        glow: createHiddenImage(scene, VOLLEY_GLOW_TEXTURE_KEY, VOLLEY_GLOW_DEPTH),
        trail: trails[index],
        projectile: null,
        fireCount: 0,
        headX: 0,
        headY: 0,
        pathXs: new Float64Array(PATH_RING_SIZE),
        pathYs: new Float64Array(PATH_RING_SIZE),
        samplesRecorded: 0,
        pathLength: 0,
        trailLength: 0,
        sparkleClockMs: 0,
      }
    }

    this.sparkles = new Array<SparkleEntry>(VOLLEY_SPARKLE_POOL_SIZE)
    for (let index = 0; index < VOLLEY_SPARKLE_POOL_SIZE; index++) {
      const image = createHiddenImage(scene, VOLLEY_SPARKLE_TEXTURE_KEY, VOLLEY_SPARKLE_DEPTH)
      this.sparkles[index] = { image, elapsedMs: 0 }
    }
  }

  /**
   * Follows a volley arrow that was just fired: its glow and trail start where it was fired (its
   * body takes that position only at the next physics step), and its path is recorded from there
   * (nothing of an earlier flight is kept). False when every glow and trail is in use; only the
   * visual is skipped.
   */
  attach(projectile: Projectile): boolean {
    if (this.arrowCount >= this.arrows.length) return false

    const entry = this.arrows[this.arrowCount]
    this.arrowCount++
    const sprite = projectile.sprite
    entry.projectile = projectile
    entry.fireCount = projectile.fireCount
    entry.headX = sprite.x
    entry.headY = sprite.y
    entry.pathXs[0] = sprite.x
    entry.pathYs[0] = sprite.y
    entry.samplesRecorded = 1
    entry.pathLength = 0
    entry.trailLength = 0
    entry.sparkleClockMs = 0

    const glow = entry.glow
    glow.setPosition(sprite.x, sprite.y)
    glow.setRotation(sprite.rotation)
    glow.setAlpha(VOLLEY_GLOW_ALPHA)
    glow.setActive(true)
    glow.setVisible(true)

    const trail = entry.trail
    trail.setPosition(sprite.x, sprite.y)
    trail.setRotation(sprite.rotation)
    trail.setScale(0, 1)
    trail.setAlpha(VOLLEY_TRAIL_ALPHA)
    trail.setActive(true)
    trail.setVisible(true)
    return true
  }

  /**
   * Advances by `deltaMs` of game time: fades the sparkles, moves every glow and trail to its arrow,
   * drops the sparkles that are due and lets go of arrows that are no longer alive or were fired
   * again. A zero delta changes nothing.
   */
  update(deltaMs: number): void {
    if (deltaMs <= 0) return

    // The sparkles first, so one dropped below starts its fade on the next update.
    // Backwards, so a swap-remove only moves an entry that was already updated this frame.
    for (let index = this.sparkleCount - 1; index >= 0; index--) {
      const sparkle = this.sparkles[index]
      sparkle.elapsedMs += deltaMs
      if (sparkle.elapsedMs >= VOLLEY_SPARKLE_FADE_MS) {
        this.releaseSparkle(index)
        continue
      }
      sparkle.image.setAlpha(1 - sparkle.elapsedMs / VOLLEY_SPARKLE_FADE_MS)
    }

    for (let index = this.arrowCount - 1; index >= 0; index--) {
      const entry = this.arrows[index]
      const projectile = entry.projectile
      if (!projectile || !projectile.alive || projectile.fireCount !== entry.fireCount) {
        this.releaseArrow(index)
        continue
      }
      this.follow(entry, projectile)
      entry.sparkleClockMs += deltaMs
      while (entry.sparkleClockMs >= VOLLEY_SPARKLE_INTERVAL_MS) {
        entry.sparkleClockMs -= VOLLEY_SPARKLE_INTERVAL_MS
        this.dropSparkle(entry, projectile)
      }
    }
  }

  /** Hides every glow, trail and sparkle (run end, scene shutdown). */
  clear(): void {
    for (let index = this.arrowCount - 1; index >= 0; index--) this.releaseArrow(index)
    for (let index = this.sparkleCount - 1; index >= 0; index--) this.releaseSparkle(index)
  }

  // Puts the glow on the arrow, turned with it, and lays the trail from the arrow back along its
  // recorded path: from the head to the path point a trail length behind it, so the trail grows
  // with the path flown, up to its full length, and bends with a curving arrow (Revision 3). The
  // arrow's position is its body's centre, never sprite.x/y: Arcade moved the body in this frame's
  // physics step and copies the movement to the sprite only after the scene's update (as RunScene's
  // arrow hit test reads it).
  private follow(entry: ArrowEntry, projectile: Projectile): void {
    const sprite = projectile.sprite
    const center = (sprite.body as Phaser.Physics.Arcade.Body).center
    this.recordPath(entry, center.x, center.y)
    const headX = entry.headX
    const headY = entry.headY
    entry.glow.setPosition(headX, headY)
    entry.glow.setRotation(sprite.rotation)

    const tailDistance = Math.max(0, entry.pathLength - VOLLEY_TRAIL_LENGTH_PX)
    const tail = this.pathPoint
    this.writePathPoint(entry, tailDistance, projectile.dirX, projectile.dirY, tail)
    const chordX = headX - tail.x
    const chordY = headY - tail.y
    const chordLength = Math.sqrt(chordX * chordX + chordY * chordY)
    entry.trailLength = Math.min(chordLength, VOLLEY_TRAIL_LENGTH_PX)
    entry.trail.setPosition(headX, headY)
    // Before the arrow has moved there is no chord: the empty trail keeps the arrow's angle
    entry.trail.setRotation(chordLength > 0 ? Math.atan2(chordY, chordX) : sprite.rotation)
    entry.trail.setScale(entry.trailLength / VOLLEY_TRAIL_LENGTH_PX, 1)
  }

  // Moves the head to (x, y) and records the samples the step passed. Within one frame only the
  // straight step is known, so the samples are put on it, each at its exact distance along the
  // path; a step longer than the ring writes only the samples the ring keeps.
  private recordPath(entry: ArrowEntry, x: number, y: number): void {
    const stepX = x - entry.headX
    const stepY = y - entry.headY
    const stepLength = Math.sqrt(stepX * stepX + stepY * stepY)
    if (stepLength > 0) {
      const fromLength = entry.pathLength
      const toLength = fromLength + stepLength
      const lastSample = Math.floor(toLength / PATH_SAMPLE_SPACING_PX)
      const firstSample = Math.max(entry.samplesRecorded, lastSample - PATH_RING_SIZE + 1)
      for (let sample = firstSample; sample <= lastSample; sample++) {
        const share = (sample * PATH_SAMPLE_SPACING_PX - fromLength) / stepLength
        const slot = sample % PATH_RING_SIZE
        entry.pathXs[slot] = entry.headX + stepX * share
        entry.pathYs[slot] = entry.headY + stepY * share
      }
      if (lastSample >= entry.samplesRecorded) entry.samplesRecorded = lastSample + 1
      entry.pathLength = toLength
    }
    entry.headX = x
    entry.headY = y
  }

  // Writes into `out` the point `distance` px along the recorded path from the fire point (kept to
  // the part the ring still holds, up to the head) and the path's direction there. A point on a
  // stretch of no length (the arrow has not moved) takes the fallback direction.
  private writePathPoint(
    entry: ArrowEntry,
    distance: number,
    fallbackDirX: number,
    fallbackDirY: number,
    out: PathPoint
  ): void {
    const newestSample = entry.samplesRecorded - 1
    // At or past the newest sample the point lies between it and the head
    const onHeadStretch = distance >= newestSample * PATH_SAMPLE_SPACING_PX
    const oldestSample = Math.max(0, entry.samplesRecorded - PATH_RING_SIZE)
    const sample = onHeadStretch
      ? newestSample
      : Math.min(
          newestSample - 1,
          Math.max(oldestSample, Math.floor(distance / PATH_SAMPLE_SPACING_PX))
        )
    const fromSlot = sample % PATH_RING_SIZE
    const toSlot = (sample + 1) % PATH_RING_SIZE
    const fromX = entry.pathXs[fromSlot]
    const fromY = entry.pathYs[fromSlot]
    const toX = onHeadStretch ? entry.headX : entry.pathXs[toSlot]
    const toY = onHeadStretch ? entry.headY : entry.pathYs[toSlot]
    const stretchStart = sample * PATH_SAMPLE_SPACING_PX
    const stretchLength = onHeadStretch ? entry.pathLength - stretchStart : PATH_SAMPLE_SPACING_PX
    const share =
      stretchLength > 0 ? Math.min(1, Math.max(0, (distance - stretchStart) / stretchLength)) : 0
    out.x = fromX + (toX - fromX) * share
    out.y = fromY + (toY - fromY) * share
    const stretchX = toX - fromX
    const stretchY = toY - fromY
    const stretchSize = Math.sqrt(stretchX * stretchX + stretchY * stretchY)
    if (stretchSize > 0) {
      out.dirX = stretchX / stretchSize
      out.dirY = stretchY / stretchSize
    } else {
      out.dirX = fallbackDirX
      out.dirY = fallbackDirY
    }
  }

  // One sparkle at a random point along the recorded path behind the arrow (up to a trail length
  // back), a little to one side of the path, of a random size. Only the look is random, so the rolls
  // are visual-only, never from the run's seeded streams. A full pool skips it.
  private dropSparkle(entry: ArrowEntry, projectile: Projectile): void {
    if (this.sparkleCount >= this.sparkles.length) return

    const sparkle = this.sparkles[this.sparkleCount]
    this.sparkleCount++
    sparkle.elapsedMs = 0
    const alongRoll = Math.random() // visual-only random
    const sideRoll = Math.random() // visual-only random
    const sizeRoll = Math.random() // visual-only random
    const along = alongRoll * Math.min(entry.pathLength, VOLLEY_TRAIL_LENGTH_PX)
    const side = (sideRoll * 2 - 1) * SPARKLE_SIDE_SPREAD_PX
    const radius = VOLLEY_SPARKLE_MIN_RADIUS_PX + sizeRoll * SPARKLE_RADIUS_SPAN_PX
    const point = this.pathPoint
    this.writePathPoint(entry, entry.pathLength - along, projectile.dirX, projectile.dirY, point)
    // On the path, then sideways along the path's normal (-dirY, dirX) there
    const image = sparkle.image
    image.setPosition(point.x - point.dirY * side, point.y + point.dirX * side)
    image.setScale(radius / VOLLEY_SPARKLE_TEXTURE_RADIUS_PX)
    image.setAlpha(1)
    image.setActive(true)
    image.setVisible(true)
  }

  private releaseArrow(index: number): void {
    const entry = this.arrows[index]
    entry.projectile = null
    entry.glow.setActive(false)
    entry.glow.setVisible(false)
    entry.trail.setActive(false)
    entry.trail.setVisible(false)
    const lastPlaying = this.arrowCount - 1
    this.arrows[index] = this.arrows[lastPlaying]
    this.arrows[lastPlaying] = entry
    this.arrowCount--
  }

  private releaseSparkle(index: number): void {
    const sparkle = this.sparkles[index]
    sparkle.image.setActive(false)
    sparkle.image.setVisible(false)
    const lastPlaying = this.sparkleCount - 1
    this.sparkles[index] = this.sparkles[lastPlaying]
    this.sparkles[lastPlaying] = sparkle
    this.sparkleCount--
  }
}
