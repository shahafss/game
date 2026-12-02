import type * as Phaser from "phaser"
import type { Poolable } from "@/game/pools/ObjectPool"
import { ARROW_FRAME, EFFECTS_ATLAS_KEY } from "@/game/effects/effectAssets"
import {
  DAGGER_FRAME,
  DAGGER_MEGA_FRAME,
  FIREBALL_FRAMES,
  SHURIKEN_FRAME,
  SHURIKEN_MEGA_FRAME,
  SKILLS_ATLAS_KEY,
  WIND_FRAMES,
} from "@/game/effects/skillAssets"
import type { ActiveSkill } from "@/game/systems/ActiveSkillSystem"
import {
  ARROW_LENGTH_PX,
  TINT_MODE_FILL,
  VOLLEY_ARROW_FILL,
  VOLLEY_ARROW_SCALE,
} from "@/data/effectArt.config"
import { BOOMERANG_RETURN_SPEED_FACTOR, MAX_FLIGHT_MS } from "@/data/activeSkills.config"
import { boomerangStep } from "@/data/activeSkills.rules"
import type { BoomerangVelocity } from "@/data/activeSkills.rules"
import { steerArrow } from "@/data/basicAttackTargeting.rules"
import type { LockableTarget } from "@/game/util/math"
import {
  DAGGER_ART_ANGLE_DEG,
  DAGGER_BODY_RADIUS_PX,
  DAGGER_MEGA_BODY_RADIUS_PX,
  FIREBALL_ART_ANGLE_DEG,
  FIREBALL_BODY_RADIUS_PX,
  FIREBALL_FPS,
  SHURIKEN_BODY_RADIUS_PX,
  WIND_BODY_RADIUS_PX,
  WIND_FPS,
} from "@/data/skillArt.config"

export const PROJECTILE_TEXTURE_KEY = "proj_bolt"
const PROJECTILE_SIZE = 10
const PROJECTILE_RADIUS = PROJECTILE_SIZE / 2

/**
 * Build a soft glowing bolt texture once per scene. We keep this cheap
 * because projectiles exist in large numbers — a small solid core with a
 * rim highlight reads clearly at gameplay scale without shaders.
 */
export const ensureProjectileTexture = (scene: Phaser.Scene): void => {
  if (scene.textures.exists(PROJECTILE_TEXTURE_KEY)) return
  const g = scene.make.graphics({ x: 0, y: 0 }, false)
  g.fillStyle(0xfff1a8, 1)
  g.fillCircle(PROJECTILE_RADIUS, PROJECTILE_RADIUS, PROJECTILE_RADIUS)
  g.fillStyle(0xffffff, 1)
  g.fillCircle(PROJECTILE_RADIUS, PROJECTILE_RADIUS, PROJECTILE_RADIUS * 0.5)
  g.lineStyle(1, 0xc78b24, 0.9)
  g.strokeCircle(PROJECTILE_RADIUS, PROJECTILE_RADIUS, PROJECTILE_RADIUS - 0.5)
  g.generateTexture(PROJECTILE_TEXTURE_KEY, PROJECTILE_SIZE, PROJECTILE_SIZE)
  g.destroy()
}

/** The looks cut from the skills atlas (feature 028). */
export type SkillProjectileLook =
  | "dagger"
  | "daggerMega"
  | "shuriken"
  | "shurikenMega"
  | "fireball"
  | "wind"

/**
 * How a projectile is drawn: the golden bolt, the bow's arrow (feature 019) or a skill look
 * (feature 028).
 */
export type ProjectileLook = "dot" | "arrow" | SkillProjectileLook

/** How a projectile behaves on a hit (feature 028; basic attacks always use "pierce"). */
export type ProjectileMode = "pierce" | "ricochet" | "explode" | "boomerang"

/** A skill look: its atlas frames (one = static), animation rate, body radius and art tilt. */
interface SkillLookSpec {
  readonly frames: readonly string[]
  readonly fps: number
  readonly bodyRadiusPx: number
  /** The tilt of the picture itself, radians; the sprite is turned by the flight angle minus it. */
  readonly artAngleRad: number
}

const DEG_TO_RAD = Math.PI / 180
const MS_PER_SECOND = 1_000

const SKILL_LOOKS: Readonly<Record<SkillProjectileLook, SkillLookSpec>> = {
  dagger: {
    frames: [DAGGER_FRAME],
    fps: 0,
    bodyRadiusPx: DAGGER_BODY_RADIUS_PX,
    artAngleRad: DAGGER_ART_ANGLE_DEG * DEG_TO_RAD,
  },
  daggerMega: {
    frames: [DAGGER_MEGA_FRAME],
    fps: 0,
    bodyRadiusPx: DAGGER_MEGA_BODY_RADIUS_PX,
    artAngleRad: DAGGER_ART_ANGLE_DEG * DEG_TO_RAD,
  },
  shuriken: {
    frames: [SHURIKEN_FRAME],
    fps: 0,
    bodyRadiusPx: SHURIKEN_BODY_RADIUS_PX,
    artAngleRad: 0,
  },
  // Revision 2: the red fire star of Storm Star (level 5 throws and splits); same body and spin
  shurikenMega: {
    frames: [SHURIKEN_MEGA_FRAME],
    fps: 0,
    bodyRadiusPx: SHURIKEN_BODY_RADIUS_PX,
    artAngleRad: 0,
  },
  fireball: {
    frames: FIREBALL_FRAMES,
    fps: FIREBALL_FPS,
    bodyRadiusPx: FIREBALL_BODY_RADIUS_PX,
    artAngleRad: FIREBALL_ART_ANGLE_DEG * DEG_TO_RAD,
  },
  wind: { frames: WIND_FRAMES, fps: WIND_FPS, bodyRadiusPx: WIND_BODY_RADIUS_PX, artAngleRad: 0 },
}

const isSkillLook = (look: ProjectileLook | undefined): look is SkillProjectileLook =>
  look !== undefined && look !== "dot" && look !== "arrow"

/** Where a boomerang flies back to: the hero's container (read live every update). */
export interface ReturnPoint {
  readonly x: number
  readonly y: number
}

/** Source size of a skill look's first frame, texture px. */
interface SkillFrameSize {
  width: number
  height: number
}

/**
 * The source sizes of the skill looks' frames, read from the skills atlas the first time a look is
 * used (a run without active skills never needs the atlas here). One instance is shared by every
 * projectile of a pool.
 */
export class SkillFrameSizes {
  private readonly scene: Phaser.Scene
  private readonly sizes: Partial<Record<SkillProjectileLook, SkillFrameSize>> = {}

  constructor(scene: Phaser.Scene) {
    this.scene = scene
  }

  sizeOf(look: SkillProjectileLook): SkillFrameSize {
    const known = this.sizes[look]
    if (known) return known
    const frame = this.scene.textures.getFrame(SKILLS_ATLAS_KEY, SKILL_LOOKS[look].frames[0])
    const size: SkillFrameSize = { width: frame.realWidth, height: frame.realHeight }
    this.sizes[look] = size
    return size
  }
}

/** Scratch for the boomerang step; shared, so Projectile.update allocates nothing. */
const boomerangVelocity: BoomerangVelocity = { vx: 0, vy: 0, returning: false, caught: false }

/** Scratch for a locked arrow's new direction (feature 040 Revision 3); shared, like the above. */
const steeredDirection = { x: 0, y: 0 }

/**
 * Sizes of the arrow's atlas frame, in texture px (read once from the atlas by ProjectilePool).
 * The opaque size is the trimmed frame; the hit rectangle of an arrow is that part of the picture.
 */
export interface ArrowFrameSize {
  sourceWidth: number
  sourceHeight: number
  opaqueWidth: number
  opaqueHeight: number
}

export interface ProjectileFireOptions {
  x: number
  y: number
  dirX: number
  dirY: number
  speed: number
  /**
   * For the bow and Storm arrows: the damage before the crit roll (attack × multiplier, unrounded);
   * the hit rolls the crit and rounds (feature 036). Active projectiles pass 0 (their skill
   * resolves each hit).
   */
  damage: number
  rangeMs: number
  /**
   * "arrow": the effects atlas arrow, sized by ARROW_LENGTH_PX (feature 019); `scale` and `tint`
   * are ignored (`arrowLook` picks its look). "dot" (default): the golden bolt.
   */
  look?: ProjectileLook
  /**
   * The arrow only (feature 040 Revision 1, research R17): "volley" draws the Hunter's Volley
   * arrow, filled gold and VOLLEY_ARROW_SCALE times bigger with the plain arrow's hit size. Omit
   * for the plain arrow; a fire without it undoes an earlier volley fire.
   */
  arrowLook?: "volley"
  /**
   * Visual scale override. Dot: default 1. Skill looks: used when `sizePx` is omitted (default 1).
   * Ignored by the arrow.
   */
  scale?: number
  /** Phaser tint colour (0xRRGGBB, dot only). Omit for the default golden bolt. */
  tint?: number
  /**
   * How many additional enemies this projectile can pierce after the first hit.
   *  0 = no pierce (default — releases on first hit).
   * -1 = unlimited pierce (e.g. Arcane Orb — expires by lifetime only).
   */
  piercesRemaining?: number
  /**
   * Feature 028: the active skill that owns this projectile, or null/omitted for a basic attack
   * (today's path). An active projectile carries no fixed damage: the skill resolves each hit.
   */
  activeSkill?: ActiveSkill | null
  /** Active projectiles: the skill's damage multiplier, read when the hit is resolved. */
  damageMultiplier?: number
  /** Default "pierce". */
  mode?: ProjectileMode
  /** Ricochet: how many more times the projectile may turn to another target. */
  bounces?: number
  /** Skill looks: the drawn size (longest side of the frame), game px. */
  sizePx?: number
  /** Skill looks: rotation speed, rad/s (the shuriken). */
  spinRadPerS?: number
  /** A number the owning skill reads back on a hit (Storm Star: 0 = a throw, 1 = a split). */
  skillTag?: number
  /** Boomerang: how long it flies out before it turns, ms. */
  outMs?: number
  /** Boomerang: a live reference to the hero position, read in `update`. */
  returnTo?: ReturnPoint | null
  /**
   * Feature 040 Revision 3 (spec FR-015c, research R23): the enemy or boss an arrow of a
   * multi-arrow bow shot is locked on; `update` steers the arrow onto it (`steerArrow`). Omitted or
   * null: no lock (a fire without one clears an earlier lock, so a pooled arrow never inherits one).
   */
  lockTarget?: LockableTarget | null
  /** The locked target's `spawnCount` at the attack; the lock breaks when it changes. */
  lockSpawnCount?: number
}

/**
 * A pooled projectile. Phaser arcade body drives motion; the entity
 * tracks its own lifetime and damage so RunScene can resolve overlaps
 * without reaching into physics internals.
 *
 * Piercing projectiles track which sprites they have already hit so
 * the physics overlap (which fires every frame while overlapping) cannot
 * deal damage repeatedly to the same target.
 */
export class Projectile implements Poolable {
  readonly sprite: Phaser.Physics.Arcade.Sprite
  alive = false
  /**
   * For the bow and Storm arrows: the damage before the crit roll (attack × multiplier, unrounded);
   * the hit rolls the crit and rounds (feature 036).
   */
  damage = 0
  /**
   * Remaining pierce budget.
   *  0  = standard (releases on first hit)
   * -1  = infinite (Arcane Orb; never released by hits, only by lifetime)
   *  N  = bounces N more times after first contact
   */
  piercesRemaining = 0
  /**
   * Set of sprites already hit this flight. Prevents re-hitting the same
   * physics body while overlapping (Phaser fires overlap every frame).
   * Cleared on reset().
   */
  readonly hitSprites = new Set<Phaser.Physics.Arcade.Sprite>()
  /** The current look; the texture and body are switched only when a fire asks for another. */
  look: ProjectileLook = "dot"
  /** Unit flight direction of the last fire (the arrow's hit rule and its hit spark read it). */
  dirX = 0
  dirY = 0
  /** The arrow's hit rectangle in world px (0 for the dot). */
  hitHalfLength = 0
  hitHalfWidth = 0
  /**
   * How many times this projectile was fired (feature 040 Revision 1): `fire` adds 1, `reset`
   * keeps it. A follower that stored it (the Hunter's Volley trail) can tell that the pooled
   * projectile was fired again.
   */
  fireCount = 0

  // ─── Feature 028: active skill projectiles (all reset by `fire` and `reset`) ───
  /** The owning active skill; null for a basic attack. */
  activeSkill: ActiveSkill | null = null
  damageMultiplier = 0
  mode: ProjectileMode = "pierce"
  /** Ricochet: turns still left. */
  bouncesLeft = 0
  spinRadPerS = 0
  /** A number only the owning skill reads; 0 by default. */
  skillTag = 0
  /** Boomerang: "out" until the turn, then "back". */
  phase: "out" | "back" = "out"

  private remainingMs = 0
  private readonly arrowFrame: ArrowFrameSize
  private readonly skillFrames: SkillFrameSizes
  /** Atlas frames of the animated look in use (null: nothing to animate). */
  private animFrames: readonly string[] | null = null
  private animFps = 0
  private animClockMs = 0
  private animIndex = 0
  /**
   * Flight time since the fire, ms: advanced by the boomerang's steering, or (never both) while an
   * arrow is locked on a target (feature 040 Revision 3). Reset by `fire` and `reset`.
   */
  private flightMs = 0
  private outMs = 0
  private flightSpeed = 0
  private returnSpeed = 0
  private returnTo: ReturnPoint | null = null
  /** Feature 040 Revision 3: the target this arrow steers onto, and its spawnCount at the attack. */
  private lockedOn: LockableTarget | null = null
  private lockSpawnCount = 0

  constructor(
    scene: Phaser.Scene,
    arrowFrame: ArrowFrameSize,
    skillFrames: SkillFrameSizes = new SkillFrameSizes(scene)
  ) {
    this.arrowFrame = arrowFrame
    this.skillFrames = skillFrames
    ensureProjectileTexture(scene)
    const sprite = scene.physics.add.sprite(0, 0, PROJECTILE_TEXTURE_KEY)
    sprite.setDepth(8)
    sprite.setActive(false)
    sprite.setVisible(false)
    const body = sprite.body as Phaser.Physics.Arcade.Body
    body.setCircle(PROJECTILE_RADIUS)
    body.setAllowGravity(false)
    body.enable = false
    sprite.setDataEnabled()
    sprite.setData("entity", this)
    this.sprite = sprite
  }

  /**
   * The target this arrow is locked on (feature 040 Revision 3), or null: none was given at the
   * fire, or the lock ended (`clearLock`, the target dead or spawned again, `reset`).
   */
  get lockTarget(): LockableTarget | null {
    return this.lockedOn
  }

  /**
   * Ends the lock (feature 040 Revision 3, spec FR-015d): the arrow flies straight on in its
   * current direction. RunScene calls it on the hit that touches the locked target.
   */
  clearLock(): void {
    this.lockedOn = null
    this.lockSpawnCount = 0
  }

  /**
   * Activate and configure this projectile for firing. Owns the complete
   * initialization contract — callers can trust the entity is fully alive.
   * `fire` itself sets every field a hit or `update` reads: damage, the range, pierces,
   * `hitSprites` (cleared), the 028 fields (activeSkill, damageMultiplier, mode, bouncesLeft,
   * spinRadPerS, skillTag, phase, the boomerang timing and return point, the animation clock and frames), the
   * look, scale, tint, rotation and body, and the lock (feature 040 Revision 3: the given one, or
   * none). `reset()` only does the release part: alive, the sprite inactive and hidden, the body
   * off and still, and the same fields back to basic. Every fire adds 1 to `fireCount` (feature
   * 040 Revision 1), which `reset()` keeps.
   */
  fire(opts: ProjectileFireOptions): void {
    this.fireCount++
    this.alive = true
    this.damage = opts.damage
    this.remainingMs = opts.rangeMs
    this.piercesRemaining = opts.piercesRemaining ?? 0
    this.hitSprites.clear()
    this.activeSkill = opts.activeSkill ?? null
    this.damageMultiplier = opts.damageMultiplier ?? 0
    this.mode = opts.mode ?? "pierce"
    this.bouncesLeft = opts.bounces ?? 0
    this.spinRadPerS = opts.spinRadPerS ?? 0
    this.skillTag = opts.skillTag ?? 0
    this.phase = "out"
    this.flightMs = 0
    this.animClockMs = 0
    this.animFrames = null
    this.animFps = 0
    this.outMs = opts.outMs ?? 0
    this.flightSpeed = opts.speed
    this.returnSpeed = opts.speed * BOOMERANG_RETURN_SPEED_FACTOR
    this.returnTo = opts.returnTo ?? null
    this.lockedOn = opts.lockTarget ?? null
    this.lockSpawnCount = opts.lockSpawnCount ?? 0
    if (this.mode === "boomerang") this.remainingMs = MAX_FLIGHT_MS

    const sprite = this.sprite
    sprite.setPosition(opts.x, opts.y)
    sprite.setActive(true)
    sprite.setVisible(true)
    sprite.setRotation(Math.atan2(opts.dirY, opts.dirX))
    this.dirX = opts.dirX
    this.dirY = opts.dirY

    const body = sprite.body as Phaser.Physics.Arcade.Body
    if (opts.look === "arrow") {
      this.applyArrowLook(sprite, body, opts)
    } else if (isSkillLook(opts.look)) {
      this.applySkillLook(sprite, body, opts.look, opts)
    } else {
      this.applyDotLook(sprite, body, opts)
    }

    body.enable = true
    body.setVelocity(opts.dirX * opts.speed, opts.dirY * opts.speed)
  }

  /**
   * Arrow: the atlas frame, centred, untinted, one size for every plain arrow. Arcade bodies
   * cannot rotate, so the body is a circle that encloses the drawn arrow at every angle (broad
   * phase) and RunScene tests the exact rectangle (arrowTouchesCircle) before a hit counts. Arcade
   * scales a body by the sprite scale, so the radius is given in texture px, centred on the frame.
   * The world radius is rounded up to whole px: Arcade floors half the body width and would
   * otherwise shift the centre by about 1 px.
   *
   * Feature 040 Revision 1 (research R17): the Hunter's Volley arrow is filled gold and drawn
   * VOLLEY_ARROW_SCALE times bigger; its hit rectangle and world body radius are the plain arrow's
   * (the look does not change the hits), so its texture-px radius is divided by the bigger scale.
   * A plain arrow clears the fill (Phaser 4's clearTint also sets the multiply mode back).
   */
  private applyArrowLook(
    sprite: Phaser.Physics.Arcade.Sprite,
    body: Phaser.Physics.Arcade.Body,
    opts: ProjectileFireOptions
  ): void {
    if (this.look !== "arrow") {
      sprite.setTexture(EFFECTS_ATLAS_KEY, ARROW_FRAME)
      sprite.setOrigin(0.5, 0.5)
      this.look = "arrow"
    }
    const { sourceWidth, sourceHeight, opaqueWidth, opaqueHeight } = this.arrowFrame
    const scale = ARROW_LENGTH_PX / sourceWidth
    const isVolley = opts.arrowLook === "volley"
    const drawScale = isVolley ? scale * VOLLEY_ARROW_SCALE : scale
    sprite.setScale(drawScale)
    if (isVolley) {
      sprite.setTint(VOLLEY_ARROW_FILL)
      sprite.setTintMode(TINT_MODE_FILL)
    } else {
      sprite.clearTint()
    }
    this.hitHalfLength = (opaqueWidth * scale) / 2
    this.hitHalfWidth = (opaqueHeight * scale) / 2
    const bodyRadius =
      Math.ceil(
        Math.sqrt(this.hitHalfLength * this.hitHalfLength + this.hitHalfWidth * this.hitHalfWidth)
      ) / drawScale
    body.setCircle(bodyRadius, sourceWidth / 2 - bodyRadius, sourceHeight / 2 - bodyRadius)
  }

  /**
   * A skill look (feature 028): the skills-atlas frame, centred, untinted, turned along the flight
   * (minus the picture's own tilt), drawn `sizePx` long. The body is a circle of the look's radius
   * in game px, centred on the frame (given in texture px, as for the arrow). An animated look
   * starts again from its first frame.
   */
  private applySkillLook(
    sprite: Phaser.Physics.Arcade.Sprite,
    body: Phaser.Physics.Arcade.Body,
    look: SkillProjectileLook,
    opts: ProjectileFireOptions
  ): void {
    const spec = SKILL_LOOKS[look]
    if (this.look !== look) {
      sprite.setTexture(SKILLS_ATLAS_KEY, spec.frames[0])
      sprite.setOrigin(0.5, 0.5)
      this.look = look
      this.animIndex = 0
    } else if (this.animIndex !== 0) {
      sprite.setFrame(spec.frames[0])
      this.animIndex = 0
    }
    const frameSize = this.skillFrames.sizeOf(look)
    const longestSide = Math.max(frameSize.width, frameSize.height)
    const scale = opts.sizePx !== undefined ? opts.sizePx / longestSide : (opts.scale ?? 1)
    sprite.setScale(scale)
    sprite.clearTint()
    sprite.setRotation(Math.atan2(opts.dirY, opts.dirX) - spec.artAngleRad)
    this.hitHalfLength = 0
    this.hitHalfWidth = 0
    const bodyRadius = spec.bodyRadiusPx / scale
    body.setCircle(bodyRadius, frameSize.width / 2 - bodyRadius, frameSize.height / 2 - bodyRadius)
    if (spec.frames.length > 1) {
      this.animFrames = spec.frames
      this.animFps = spec.fps
    }
  }

  /** Dot: today's golden bolt, scale and tint as the caller asks. */
  private applyDotLook(
    sprite: Phaser.Physics.Arcade.Sprite,
    body: Phaser.Physics.Arcade.Body,
    opts: ProjectileFireOptions
  ): void {
    if (this.look !== "dot") {
      sprite.setTexture(PROJECTILE_TEXTURE_KEY)
      body.setCircle(PROJECTILE_RADIUS, 0, 0)
      this.look = "dot"
    }
    this.hitHalfLength = 0
    this.hitHalfWidth = 0
    sprite.setScale(opts.scale ?? 1)
    if (opts.tint !== undefined) {
      // setTint keeps the old tint mode: clearTint first, so a pooled volley arrow's fill mode
      // does not make this dot a solid fill (feature 040 Revision 1)
      sprite.clearTint()
      sprite.setTint(opts.tint)
    } else {
      sprite.clearTint()
    }
  }

  /**
   * Called by ProjectilePool every frame. Returns false when the lifetime
   * has expired — the pool then calls reset().
   */
  update(deltaMs: number): boolean {
    if (!this.alive) return false
    this.remainingMs -= deltaMs
    if (this.remainingMs <= 0) return false
    if (this.animFrames !== null) this.advanceFrames(deltaMs)
    if (this.spinRadPerS !== 0) {
      this.sprite.setRotation(this.sprite.rotation + (this.spinRadPerS * deltaMs) / MS_PER_SECOND)
    }
    if (this.mode === "boomerang" && this.returnTo !== null) return this.steerBoomerang(deltaMs)
    if (this.lockedOn !== null) this.steerLocked(deltaMs)
    return true
  }

  /**
   * Ricochet: turns the flying projectile to a new unit direction at `speed` and starts a new range
   * budget. The sprite's rotation is left alone (a ricocheting shuriken spins).
   */
  redirect(dirX: number, dirY: number, speed: number, rangeMs: number): void {
    this.dirX = dirX
    this.dirY = dirY
    this.remainingMs = rangeMs
    const body = this.sprite.body as Phaser.Physics.Arcade.Body
    body.setVelocity(dirX * speed, dirY * speed)
  }

  /** Steps the animated look's frame by its rate; changes the sprite only when the frame changes. */
  private advanceFrames(deltaMs: number): void {
    const frames = this.animFrames
    if (frames === null) return
    this.animClockMs += deltaMs
    const index = Math.floor((this.animClockMs * this.animFps) / MS_PER_SECOND) % frames.length
    if (index === this.animIndex) return
    this.animIndex = index
    this.sprite.setFrame(frames[index])
  }

  /**
   * Boomerang: sets the body velocity from boomerangStep (slowing out, then homing to the hero) and
   * clears `hitSprites` at the turn so each enemy can be hit once out and once back. Returns false
   * when it is caught.
   */
  private steerBoomerang(deltaMs: number): boolean {
    const home = this.returnTo
    if (home === null) return true
    this.flightMs += deltaMs
    const sprite = this.sprite
    boomerangStep(
      this.flightMs,
      this.outMs,
      this.dirX,
      this.dirY,
      this.flightSpeed,
      this.returnSpeed,
      sprite.x,
      sprite.y,
      home.x,
      home.y,
      boomerangVelocity
    )
    if (boomerangVelocity.caught) return false
    if (boomerangVelocity.returning && this.phase === "out") {
      this.phase = "back"
      this.hitSprites.clear()
    }
    const body = sprite.body as Phaser.Physics.Arcade.Body
    body.setVelocity(boomerangVelocity.vx, boomerangVelocity.vy)
    return true
  }

  /**
   * Feature 040 Revision 3 (spec FR-015c, FR-015d, research R23): turns a locked arrow onto its
   * target. The lock breaks when the target is dead or was spawned again (its `spawnCount` changed:
   * a pooled slot that now holds another enemy), and the arrow keeps its current direction. The
   * arrow's position is its own body's centre, because the sprite lags the body until Arcade's
   * post-update; the target's is its sprite position (what the bow aims at). The new direction goes
   * to `dirX`/`dirY` (the arrow's hit rectangle reads them), the rotation and the velocity.
   * Allocates nothing (Principle V).
   */
  private steerLocked(deltaMs: number): void {
    const target = this.lockedOn
    if (target === null) return
    if (!target.alive || target.spawnCount !== this.lockSpawnCount) {
      this.clearLock()
      return
    }
    this.flightMs += deltaMs
    const sprite = this.sprite
    const body = sprite.body as Phaser.Physics.Arcade.Body
    const center = body.center
    steerArrow(
      this.dirX,
      this.dirY,
      center.x,
      center.y,
      target.sprite.x,
      target.sprite.y,
      this.flightMs,
      deltaMs,
      steeredDirection
    )
    if (steeredDirection.x === this.dirX && steeredDirection.y === this.dirY) return
    this.dirX = steeredDirection.x
    this.dirY = steeredDirection.y
    sprite.setRotation(Math.atan2(this.dirY, this.dirX))
    body.setVelocity(this.dirX * this.flightSpeed, this.dirY * this.flightSpeed)
  }

  reset(): void {
    this.alive = false
    this.piercesRemaining = 0
    this.hitSprites.clear()
    const sprite = this.sprite
    sprite.setActive(false)
    sprite.setVisible(false)
    sprite.clearTint()
    const body = sprite.body as Phaser.Physics.Arcade.Body | undefined
    if (body) {
      body.enable = false
      body.setVelocity(0, 0)
    }
    this.remainingMs = 0
    this.damage = 0
    this.activeSkill = null
    this.damageMultiplier = 0
    this.mode = "pierce"
    this.bouncesLeft = 0
    this.spinRadPerS = 0
    this.skillTag = 0
    this.phase = "out"
    this.flightMs = 0
    this.animFrames = null
    this.returnTo = null
    this.clearLock()
  }
}
