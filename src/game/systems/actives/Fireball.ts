import type * as Phaser from "phaser"
import type { ActiveSkill, ActiveSkillContext } from "@/game/systems/ActiveSkillSystem"
import type { Enemy } from "@/game/entities/Enemy"
import type { Boss } from "@/game/entities/Boss"
import type { Projectile, ProjectileFireOptions } from "@/game/entities/Projectile"
import { SkillHits } from "@/game/systems/skills/skillHits"
import type { AreaHit } from "@/game/systems/skills/skillHits"
import {
  FIRE_EXPLOSION_FRAMES,
  FIREBALL_BURST_FRAMES,
  METEOR_FRAMES,
  SKILLS_ATLAS_KEY,
} from "@/game/effects/skillAssets"
import {
  BOSS_CELL_WEIGHT,
  EXPLOSION_POOL_SIZE,
  FIREBALL_LEVELS,
  METEOR_CELL_PX,
  METEOR_FALL_MS,
  METEOR_FALL_OFFSET_X,
  METEOR_FALL_OFFSET_Y,
  METEOR_GRID_HALF_PX,
  METEOR_POOL_SIZE,
  METEOR_REPEAT_OFFSET_PX,
  METEOR_STAGGER_MS,
  METEOR_STRIKE,
} from "@/data/activeSkills.config"
import { densestCells, fanAngle, meteorFallPoint, meteorShadowAt } from "@/data/activeSkills.rules"
import type { MeteorShadow, Point2 } from "@/data/activeSkills.rules"
import {
  EXPLOSION_DEPTH,
  FIRE_EXPLOSION_FPS,
  FIRE_EXPLOSION_VISIBLE_WIDTH_PER_RADIUS,
  FIREBALL_BODY_RADIUS_PX,
  FIREBALL_BURST_FPS,
  FIREBALL_BURST_WIDTH_PER_RADIUS,
  FIREBALL_SIZE_PX,
  METEOR_ART_ANGLE_DEG,
  METEOR_DEPTH,
  METEOR_FPS,
  METEOR_HEAD_OFFSET_SHARE,
  METEOR_LENGTH_PX,
  METEOR_SHADOW_DEPTH,
  METEOR_SHADOW_HEIGHT_PX,
  METEOR_SHADOW_TEXTURE_KEY,
  METEOR_SHADOW_WIDTH_PX,
} from "@/data/skillArt.config"
import { ActiveCooldown, findAimTarget, fireVolley } from "@/game/systems/actives/activeHelpers"

const MS_PER_SECOND = 1_000
const FULL_CIRCLE_DEG = 360
const DEG_TO_RAD = Math.PI / 180
const METEOR_GRID_CELLS = Math.ceil((METEOR_GRID_HALF_PX * 2) / METEOR_CELL_PX)
const METEOR_ARRIVAL_ANGLE = Math.atan2(-METEOR_FALL_OFFSET_Y, -METEOR_FALL_OFFSET_X)
const FALL_OFFSET: Point2 = { x: METEOR_FALL_OFFSET_X, y: METEOR_FALL_OFFSET_Y }
// The meteor sprite is turned head first, and its centre sits this far behind the fall point
const METEOR_SPRITE_ANGLE = METEOR_ARRIVAL_ANGLE - METEOR_ART_ANGLE_DEG * DEG_TO_RAD
const METEOR_CENTRE_BEHIND_X =
  Math.cos(METEOR_ARRIVAL_ANGLE) * METEOR_HEAD_OFFSET_SHARE * METEOR_LENGTH_PX
const METEOR_CENTRE_BEHIND_Y =
  Math.sin(METEOR_ARRIVAL_ANGLE) * METEOR_HEAD_OFFSET_SHARE * METEOR_LENGTH_PX

/** One pooled explosion sprite and its play clock; the frames and rate are set on every start. */
interface ExplosionSlot {
  readonly sprite: Phaser.GameObjects.Sprite
  active: boolean
  frames: readonly string[]
  fps: number
  clockMs: number
  frameIndex: number
}

/** One pooled meteor with its shadow. `ageMs` starts negative: the stagger before it appears. */
interface MeteorSlot {
  readonly sprite: Phaser.GameObjects.Sprite
  readonly shadow: Phaser.GameObjects.Sprite
  active: boolean
  ageMs: number
  targetX: number
  targetY: number
  frameIndex: number
}

/** Generates the soft dark ellipse under a falling meteor, once per scene. */
const ensureShadowTexture = (scene: Phaser.Scene): void => {
  if (scene.textures.exists(METEOR_SHADOW_TEXTURE_KEY)) return
  const graphics = scene.make.graphics({ x: 0, y: 0 }, false)
  graphics.fillStyle(0x000000, 1)
  graphics.fillEllipse(
    METEOR_SHADOW_WIDTH_PX / 2,
    METEOR_SHADOW_HEIGHT_PX / 2,
    METEOR_SHADOW_WIDTH_PX,
    METEOR_SHADOW_HEIGHT_PX
  )
  graphics.generateTexture(
    METEOR_SHADOW_TEXTURE_KEY,
    METEOR_SHADOW_WIDTH_PX,
    METEOR_SHADOW_HEIGHT_PX
  )
  graphics.destroy()
}

/**
 * Fireball -> Meteor Strike (feature 028, research R5 and R6).
 *
 * Levels 1-4: fireballs at the nearest target in "explode" mode. A hit, a shield block or the end of
 * the range explodes the fireball: one `hitArea` of the level's radius (bosses included) and one
 * pooled flame burst (revision 3). A struck target is the centre of the blast (so it is always inside it,
 * whatever the ball's body size), a shield block explodes at the contact point on the shield (ball
 * centre + flight direction x body radius), the end of the range at the ball. The radius travels
 * on the projectile (`skillTag`).
 *
 * Level 5 (Meteor Strike): no projectile. Every cooldown 4 meteors fall on the densest crowd
 * cells, one every METEOR_STAGGER_MS; each lands after METEOR_FALL_MS with one `hitArea` and an
 * explosion. A full explosion pool skips only the picture; a full meteor pool skips the meteor
 * and so its damage.
 */
export class Fireball implements ActiveSkill {
  readonly id = "fireball"
  private readonly context: ActiveSkillContext
  private readonly hits: SkillHits
  private readonly cooldown = new ActiveCooldown()
  private level = 1
  private readonly area: AreaHit = {
    centreX: 0,
    centreY: 0,
    radius: 0,
    multiplier: 0,
    knockback: 0,
  }
  private readonly fireOptions: ProjectileFireOptions = {
    x: 0,
    y: 0,
    dirX: 0,
    dirY: 0,
    speed: 0,
    damage: 0,
    rangeMs: 0,
    look: "fireball",
    mode: "explode",
    activeSkill: this,
    damageMultiplier: 0,
    piercesRemaining: 0,
    sizePx: FIREBALL_SIZE_PX,
    skillTag: 0,
  }

  private readonly explosions: ExplosionSlot[] = []
  /**
   * The widest visible frame (px) of the meteor's Fire Explosion and of the fireball's burst,
   * measured once: each fixes the one scale of its animation. The Fire Explosion's first frame's
   * visible centre, as an offset from its frame centre (px), is where that animation is anchored.
   * The burst needs no offset: Phaser anchors a trimmed frame on its source canvas.
   */
  private readonly explosionWidestCutWidth: number
  private readonly burstWidestCutWidth: number
  private readonly explosionCentreOffsetX: number
  private readonly explosionCentreOffsetY: number
  /** Built the first time the skill reaches level 5. */
  private meteors: MeteorSlot[] | null = null
  private meteorLongestSide = 1

  // Scratch for the crowd search; the point buffers grow only when the enemy pool is larger.
  private pointXs = new Float64Array(0)
  private pointYs = new Float64Array(0)
  private pointWeights = new Int32Array(0)
  private readonly cellCounts = new Int32Array(METEOR_GRID_CELLS * METEOR_GRID_CELLS)
  private readonly cells = new Float64Array(METEOR_STRIKE.count * 2)
  private readonly fallTarget: Point2 = { x: 0, y: 0 }
  private readonly fallPoint: Point2 = { x: 0, y: 0 }
  private readonly shadowRamp: MeteorShadow = { scale: 0, alpha: 0 }

  constructor(context: ActiveSkillContext) {
    this.context = context
    this.hits = new SkillHits(
      context.player,
      context.enemies,
      context.bosses,
      context.callbacks,
      context.random
    )
    const scene = context.scene
    let widest = 0
    for (let i = 0; i < FIRE_EXPLOSION_FRAMES.length; i++) {
      const frame = scene.textures.getFrame(SKILLS_ATLAS_KEY, FIRE_EXPLOSION_FRAMES[i])
      widest = Math.max(widest, frame.cutWidth)
    }
    this.explosionWidestCutWidth = widest
    let widestBurst = 0
    for (let i = 0; i < FIREBALL_BURST_FRAMES.length; i++) {
      const frame = scene.textures.getFrame(SKILLS_ATLAS_KEY, FIREBALL_BURST_FRAMES[i])
      widestBurst = Math.max(widestBurst, frame.cutWidth)
    }
    this.burstWidestCutWidth = widestBurst
    const firstExplosionFrame = scene.textures.getFrame(SKILLS_ATLAS_KEY, FIRE_EXPLOSION_FRAMES[0])
    this.explosionCentreOffsetX =
      firstExplosionFrame.x + firstExplosionFrame.cutWidth / 2 - firstExplosionFrame.realWidth / 2
    this.explosionCentreOffsetY =
      firstExplosionFrame.y + firstExplosionFrame.cutHeight / 2 - firstExplosionFrame.realHeight / 2
    for (let i = 0; i < EXPLOSION_POOL_SIZE; i++) {
      const sprite = this.makeSprite(FIRE_EXPLOSION_FRAMES[0], EXPLOSION_DEPTH)
      this.explosions.push({
        sprite,
        active: false,
        frames: FIRE_EXPLOSION_FRAMES,
        fps: FIRE_EXPLOSION_FPS,
        clockMs: 0,
        frameIndex: 0,
      })
    }
  }

  setLevel(level: number): void {
    this.level = Math.min(5, Math.max(1, level))
    if (this.level >= 5) {
      this.buildMeteors()
      return
    }
    const config = FIREBALL_LEVELS[this.level - 1]
    const options = this.fireOptions
    options.speed = config.speed
    options.rangeMs = config.rangeMs
    options.damageMultiplier = config.multiplier
    options.skillTag = config.explosionRadius
  }

  update(deltaMs: number, cooldownFactor: number): void {
    this.advanceMeteors(deltaMs)
    this.advanceExplosions(deltaMs)
    const isMeteorStrike = this.level >= 5
    const baseCooldownMs = isMeteorStrike
      ? METEOR_STRIKE.cooldownMs
      : FIREBALL_LEVELS[this.level - 1].cooldownMs
    const periodMs = baseCooldownMs * cooldownFactor
    if (!this.cooldown.advance(deltaMs, periodMs)) return
    const cast = isMeteorStrike ? this.castMeteors() : this.castFireballs()
    if (cast) this.cooldown.spend(periodMs)
    else this.cooldown.keepReady(periodMs)
  }

  /**
   * A fireball hit explodes it centred on the struck target; a shield block explodes it at the
   * contact point (ball centre + flight direction x body radius). Area damage ignores shields.
   */
  resolveHit(
    projectile: Projectile,
    target: Enemy | Boss,
    _isBoss: boolean,
    blocked: boolean
  ): boolean {
    const sprite = projectile.sprite
    if (blocked) {
      this.explodeFireball(
        sprite.x + projectile.dirX * FIREBALL_BODY_RADIUS_PX,
        sprite.y + projectile.dirY * FIREBALL_BODY_RADIUS_PX,
        projectile
      )
    } else {
      this.explodeFireball(target.sprite.x, target.sprite.y, projectile)
    }
    return true
  }

  /** The range ended: the fireball explodes where it stopped. */
  onExpired(projectile: Projectile): void {
    this.explodeFireball(projectile.sprite.x, projectile.sprite.y, projectile)
  }

  /** The play time gathered toward the next cast (saved by a run save, feature 038). */
  get cooldownProgressMs(): number {
    return this.cooldown.progressMs
  }

  restoreCooldownProgress(progressMs: number): void {
    this.cooldown.restore(progressMs)
  }

  clear(): void {
    this.cooldown.reset()
    for (let i = 0; i < this.explosions.length; i++) {
      this.explosions[i].active = false
      this.hide(this.explosions[i].sprite)
    }
    const meteors = this.meteors
    if (meteors === null) return
    for (let i = 0; i < meteors.length; i++) {
      meteors[i].active = false
      this.hide(meteors[i].sprite)
      this.hide(meteors[i].shadow)
    }
  }

  // ─── Levels 1-4 ──────────────────────────────────────────────────────────────

  private castFireballs(): boolean {
    const target = findAimTarget(this.context)
    if (!target) return false
    const config = FIREBALL_LEVELS[this.level - 1]
    const origin = this.context.player.container
    const baseAngle = Math.atan2(target.sprite.y - origin.y, target.sprite.x - origin.x)
    fireVolley(
      this.context,
      this.fireOptions,
      origin.x,
      origin.y,
      baseAngle,
      config.count,
      config.spreadDeg
    )
    return true
  }

  private explodeFireball(x: number, y: number, projectile: Projectile): void {
    this.explodeArea(x, y, projectile.skillTag, projectile.damageMultiplier, true)
  }

  private explodeArea(
    x: number,
    y: number,
    radius: number,
    multiplier: number,
    isFireballBurst: boolean
  ): void {
    const area = this.area
    area.centreX = x
    area.centreY = y
    area.radius = radius
    area.multiplier = multiplier
    this.hits.hitArea(area)
    this.playExplosion(x, y, radius, isFireballBurst)
  }

  // ─── Level 5: meteors ────────────────────────────────────────────────────────

  private buildMeteors(): void {
    if (this.meteors !== null) return
    const scene = this.context.scene
    ensureShadowTexture(scene)
    const meteorFrame = scene.textures.getFrame(SKILLS_ATLAS_KEY, METEOR_FRAMES[0])
    this.meteorLongestSide = Math.max(meteorFrame.realWidth, meteorFrame.realHeight)
    const meteors: MeteorSlot[] = []
    for (let i = 0; i < METEOR_POOL_SIZE; i++) {
      const sprite = this.makeSprite(METEOR_FRAMES[0], METEOR_DEPTH)
      sprite.setScale(METEOR_LENGTH_PX / this.meteorLongestSide)
      sprite.setRotation(METEOR_SPRITE_ANGLE)
      const shadow = scene.add.sprite(0, 0, METEOR_SHADOW_TEXTURE_KEY)
      shadow.setDepth(METEOR_SHADOW_DEPTH)
      this.hide(shadow)
      meteors.push({
        sprite,
        shadow,
        active: false,
        ageMs: 0,
        targetX: 0,
        targetY: 0,
        frameIndex: 0,
      })
    }
    this.meteors = meteors
  }

  /** Starts a cast of meteors. Returns false when there is nothing to aim at. */
  private castMeteors(): boolean {
    const meteors = this.meteors
    if (meteors === null) return false
    const found = this.findCrowdCells()
    if (found === 0) return false
    const cells = this.cells
    const count = METEOR_STRIKE.count
    for (let index = 0; index < count; index++) {
      const slot = this.freeMeteor(meteors)
      if (slot === null) break
      if (index < found) {
        slot.targetX = cells[index * 2]
        slot.targetY = cells[index * 2 + 1]
      } else {
        // Fewer cells than meteors: the extra ones repeat the fullest cell on a fixed ring.
        const ringAngle = fanAngle(index, count, FULL_CIRCLE_DEG, 0)
        slot.targetX = cells[0] + Math.cos(ringAngle) * METEOR_REPEAT_OFFSET_PX
        slot.targetY = cells[1] + Math.sin(ringAngle) * METEOR_REPEAT_OFFSET_PX
      }
      slot.active = true
      slot.ageMs = -index * METEOR_STAGGER_MS
      slot.frameIndex = 0
    }
    return true
  }

  private freeMeteor(meteors: MeteorSlot[]): MeteorSlot | null {
    for (let i = 0; i < meteors.length; i++) {
      if (!meteors[i].active) return meteors[i]
    }
    return null
  }

  /**
   * Fills the point buffers with the alive enemies and bosses and writes the fullest cells into
   * `cells` (only points inside the visible view count, feature 043). With no crowd in the grid it
   * falls back to the nearest target in range and in view (one cell).
   */
  private findCrowdCells(): number {
    const enemies = this.context.enemies.all
    const bosses = this.context.bosses.allBosses
    const needed = enemies.length + bosses.length
    if (this.pointXs.length < needed) {
      this.pointXs = new Float64Array(needed)
      this.pointYs = new Float64Array(needed)
      this.pointWeights = new Int32Array(needed)
    }
    let pointCount = 0
    for (let i = 0; i < enemies.length; i++) {
      const enemy = enemies[i]
      if (!enemy.alive) continue
      this.pointXs[pointCount] = enemy.sprite.x
      this.pointYs[pointCount] = enemy.sprite.y
      this.pointWeights[pointCount] = 1
      pointCount += 1
    }
    for (let i = 0; i < bosses.length; i++) {
      const boss = bosses[i]
      if (!boss.alive) continue
      this.pointXs[pointCount] = boss.sprite.x
      this.pointYs[pointCount] = boss.sprite.y
      this.pointWeights[pointCount] = BOSS_CELL_WEIGHT
      pointCount += 1
    }
    const hero = this.context.player.container
    // Feature 043 (FR-019, research R7): only enemies inside the camera's visible view count
    const found = densestCells(
      this.pointXs,
      this.pointYs,
      this.pointWeights,
      pointCount,
      hero.x,
      hero.y,
      METEOR_GRID_HALF_PX,
      METEOR_CELL_PX,
      this.cellCounts,
      this.cells,
      METEOR_STRIKE.count,
      this.context.scene.cameras.main.worldView
    )
    if (found > 0) return found
    const target = findAimTarget(this.context)
    if (!target) return 0
    this.cells[0] = target.sprite.x
    this.cells[1] = target.sprite.y
    return 1
  }

  private advanceMeteors(deltaMs: number): void {
    const meteors = this.meteors
    if (meteors === null) return
    for (let i = 0; i < meteors.length; i++) {
      const slot = meteors[i]
      if (!slot.active) continue
      slot.ageMs += deltaMs
      if (slot.ageMs < 0) continue
      const progress = slot.ageMs / METEOR_FALL_MS
      if (progress >= 1) {
        this.landMeteor(slot)
        continue
      }
      this.fallTarget.x = slot.targetX
      this.fallTarget.y = slot.targetY
      meteorFallPoint(progress, this.fallTarget, FALL_OFFSET, this.fallPoint)
      const sprite = slot.sprite
      sprite.setPosition(
        this.fallPoint.x - METEOR_CENTRE_BEHIND_X,
        this.fallPoint.y - METEOR_CENTRE_BEHIND_Y
      )
      sprite.setVisible(true)
      const frameIndex =
        Math.floor((slot.ageMs * METEOR_FPS) / MS_PER_SECOND) % METEOR_FRAMES.length
      if (frameIndex !== slot.frameIndex) {
        slot.frameIndex = frameIndex
        sprite.setFrame(METEOR_FRAMES[frameIndex])
      }
      meteorShadowAt(progress, this.shadowRamp)
      const shadow = slot.shadow
      shadow.setPosition(slot.targetX, slot.targetY)
      shadow.setScale(this.shadowRamp.scale)
      shadow.setAlpha(this.shadowRamp.alpha)
      shadow.setVisible(true)
    }
  }

  private landMeteor(slot: MeteorSlot): void {
    slot.active = false
    this.hide(slot.sprite)
    this.hide(slot.shadow)
    this.explodeArea(
      slot.targetX,
      slot.targetY,
      METEOR_STRIKE.explosionRadius,
      METEOR_STRIKE.multiplier,
      false
    )
  }

  // ─── Explosion sprites ───────────────────────────────────────────────────────

  /**
   * Plays one pooled explosion; a full pool skips the picture (the damage was already dealt). The
   * frames, rate, scale and position are set on every start, because a slot is shared by the
   * fireball's burst and the meteor's Fire Explosion. One scale for the whole animation.
   * Burst (levels 1-4): the widest frame is FIREBALL_BURST_WIDTH_PER_RADIUS x radius across, and
   * the sprite sits on the hit point (origin 0.5, no offset). Fire Explosion (meteor): the widest
   * visible frame is FIRE_EXPLOSION_VISIBLE_WIDTH_PER_RADIUS x radius across, with a fixed position
   * that puts the first frame's visible centre on the hit point.
   */
  private playExplosion(x: number, y: number, radius: number, isFireballBurst: boolean): void {
    for (let i = 0; i < this.explosions.length; i++) {
      const slot = this.explosions[i]
      if (slot.active) continue
      slot.active = true
      slot.clockMs = 0
      slot.frameIndex = 0
      slot.frames = isFireballBurst ? FIREBALL_BURST_FRAMES : FIRE_EXPLOSION_FRAMES
      slot.fps = isFireballBurst ? FIREBALL_BURST_FPS : FIRE_EXPLOSION_FPS
      const sprite = slot.sprite
      sprite.setFrame(slot.frames[0])
      if (isFireballBurst) {
        sprite.setScale((radius * FIREBALL_BURST_WIDTH_PER_RADIUS) / this.burstWidestCutWidth)
        sprite.setPosition(x, y)
      } else {
        const scale =
          (radius * FIRE_EXPLOSION_VISIBLE_WIDTH_PER_RADIUS) / this.explosionWidestCutWidth
        sprite.setScale(scale)
        sprite.setPosition(
          x - this.explosionCentreOffsetX * scale,
          y - this.explosionCentreOffsetY * scale
        )
      }
      sprite.setVisible(true)
      return
    }
  }

  private advanceExplosions(deltaMs: number): void {
    for (let i = 0; i < this.explosions.length; i++) {
      const slot = this.explosions[i]
      if (!slot.active) continue
      slot.clockMs += deltaMs
      const frameIndex = Math.floor((slot.clockMs * slot.fps) / MS_PER_SECOND)
      if (frameIndex >= slot.frames.length) {
        slot.active = false
        this.hide(slot.sprite)
        continue
      }
      if (frameIndex !== slot.frameIndex) {
        slot.frameIndex = frameIndex
        slot.sprite.setFrame(slot.frames[frameIndex])
      }
    }
  }

  private makeSprite(frame: string, depth: number): Phaser.GameObjects.Sprite {
    const sprite = this.context.scene.add.sprite(0, 0, SKILLS_ATLAS_KEY, frame)
    sprite.setDepth(depth)
    this.hide(sprite)
    return sprite
  }

  private hide(sprite: Phaser.GameObjects.Sprite): void {
    sprite.setVisible(false)
  }
}
