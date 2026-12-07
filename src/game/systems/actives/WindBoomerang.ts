import type * as Phaser from "phaser"
import type { ActiveSkill, ActiveSkillContext } from "@/game/systems/ActiveSkillSystem"
import type { Enemy } from "@/game/entities/Enemy"
import type { Boss } from "@/game/entities/Boss"
import type { Projectile, ProjectileFireOptions } from "@/game/entities/Projectile"
import { SkillHits } from "@/game/systems/skills/skillHits"
import type { AreaHit } from "@/game/systems/skills/skillHits"
import { SKILLS_ATLAS_KEY, TYPHOON_FRAMES } from "@/game/effects/skillAssets"
import {
  MAX_FLIGHT_MS,
  TYPHOON,
  TYPHOON_POOL_SIZE,
  WIND_BOOMERANG_LEVELS,
} from "@/data/activeSkills.config"
import type { WindBoomerangLevel } from "@/data/activeSkills.config"
import { typhoonPointAt, typhoonTicksDue } from "@/data/activeSkills.rules"
import type { Point2 } from "@/data/activeSkills.rules"
import { MAX_SKILL_LEVEL } from "@/data/skills.catalog"
import {
  TYPHOON_DEPTH,
  TYPHOON_FADE_IN_MS,
  TYPHOON_FADE_OUT_MS,
  TYPHOON_FPS,
  TYPHOON_VISIBLE_WIDTH_PER_RADIUS,
} from "@/data/skillArt.config"
import {
  ActiveCooldown,
  dealProjectileDamage,
  findAimTarget,
  fireVolley,
} from "@/game/systems/actives/activeHelpers"

const MS_PER_SECOND = 1_000
const TWO_PI = Math.PI * 2

/** One pooled typhoon: its sprite, its start point, its direction and its clock. */
interface TyphoonSlot {
  readonly sprite: Phaser.GameObjects.Sprite
  active: boolean
  ageMs: number
  startX: number
  startY: number
  dirX: number
  dirY: number
  frameIndex: number
}

/**
 * Wind Boomerang -> Typhoon (feature 028, research R5; revision 2): crescents thrown at the
 * nearest target in "boomerang" mode. A crescent flies out for `outMs` (slowing down), turns,
 * homes back to the hero's live position and is released within the catch radius of him (or after
 * MAX_FLIGHT_MS); both are the projectile's own work. `Projectile` clears the hit set at the turn,
 * so each enemy is hit once going out and once coming back. A crescent passes through everything.
 *
 * Typhoon (level 5): no crescents. Every TYPHOON.intervalMs (times the cooldown factor) one
 * pooled typhoon leaves the hero's body point in a random direction, with or without an enemy in
 * range, and travels in a straight line for TYPHOON.lifeMs. At each tick of its schedule
 * (`typhoonTicksDue`, the spawn frame included) it is one `SkillHits.hitArea` (circle, bosses
 * included, no knockback). A full pool skips the send; the sprites are built on the first
 * `setLevel(5)`.
 */
export class WindBoomerang implements ActiveSkill {
  readonly id = "wind_boomerang"
  private readonly context: ActiveSkillContext
  private readonly cooldown = new ActiveCooldown()
  private config: WindBoomerangLevel = WIND_BOOMERANG_LEVELS[0]
  private level = 1
  private readonly fireOptions: ProjectileFireOptions
  private readonly hits: SkillHits
  /** One reused options object for every tick of every typhoon. */
  private readonly area: AreaHit = {
    centreX: 0,
    centreY: 0,
    radius: TYPHOON.radiusPx,
    multiplier: TYPHOON.multiplier,
    yScale: 1,
    knockback: 0,
  }

  /** Built the first time the skill reaches level 5. */
  private typhoons: TyphoonSlot[] | null = null
  /** The scale that draws the widest visible frame TYPHOON_VISIBLE_WIDTH_PER_RADIUS x radius wide. */
  private typhoonScale = 1
  /** Per frame: the visible centre as an offset from the frame centre (texture px). */
  private readonly typhoonOffsetXs = new Float64Array(TYPHOON_FRAMES.length)
  private readonly typhoonOffsetYs = new Float64Array(TYPHOON_FRAMES.length)
  private readonly typhoonOffset: Point2 = { x: 0, y: 0 }

  constructor(context: ActiveSkillContext) {
    this.context = context
    this.hits = new SkillHits(
      context.player,
      context.enemies,
      context.bosses,
      context.callbacks,
      context.random
    )
    this.fireOptions = {
      x: 0,
      y: 0,
      dirX: 0,
      dirY: 0,
      speed: 0,
      damage: 0,
      rangeMs: MAX_FLIGHT_MS,
      look: "wind",
      mode: "boomerang",
      activeSkill: this,
      damageMultiplier: 0,
      sizePx: 0,
      outMs: 0,
      // The hero's container is a live reference: the crescent homes to where he is now.
      returnTo: context.player.container,
    }
  }

  setLevel(level: number): void {
    this.level = Math.min(MAX_SKILL_LEVEL, Math.max(1, level))
    if (this.level >= MAX_SKILL_LEVEL) {
      this.buildTyphoons()
      return
    }
    const config = WIND_BOOMERANG_LEVELS[this.level - 1]
    this.config = config
    const options = this.fireOptions
    options.speed = config.speed
    options.damageMultiplier = config.multiplier
    options.sizePx = config.sizePx
    options.outMs = config.outMs
  }

  update(deltaMs: number, cooldownFactor: number): void {
    if (this.level >= MAX_SKILL_LEVEL) {
      this.updateTyphoons(deltaMs, cooldownFactor)
      return
    }
    const periodMs = this.config.cooldownMs * cooldownFactor
    if (!this.cooldown.advance(deltaMs, periodMs)) return
    const target = findAimTarget(this.context)
    if (!target) {
      this.cooldown.keepReady(periodMs)
      return
    }
    const origin = this.context.player.container
    const baseAngle = Math.atan2(target.sprite.y - origin.y, target.sprite.x - origin.x)
    fireVolley(
      this.context,
      this.fireOptions,
      origin.x,
      origin.y,
      baseAngle,
      this.config.count,
      this.config.spreadDeg
    )
    this.cooldown.spend(periodMs)
  }

  /**
   * Damages the target and keeps flying (false); a shield block ends the throw. The scene has
   * already added the target to `hitSprites`, which stops a second hit until the turn.
   */
  resolveHit(
    projectile: Projectile,
    target: Enemy | Boss,
    isBoss: boolean,
    blocked: boolean
  ): boolean {
    if (blocked) return true
    dealProjectileDamage(this.context, projectile.damageMultiplier, target, isBoss)
    return false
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
    const typhoons = this.typhoons
    if (typhoons === null) return
    for (let i = 0; i < typhoons.length; i++) {
      typhoons[i].active = false
      typhoons[i].sprite.setVisible(false)
    }
  }

  // ─── Level 5: typhoons ───────────────────────────────────────────────────────

  private buildTyphoons(): void {
    if (this.typhoons !== null) return
    const scene = this.context.scene
    let widest = 0
    for (let index = 0; index < TYPHOON_FRAMES.length; index++) {
      const frame = scene.textures.getFrame(SKILLS_ATLAS_KEY, TYPHOON_FRAMES[index])
      widest = Math.max(widest, frame.cutWidth)
      this.typhoonOffsetXs[index] = frame.x + frame.cutWidth / 2 - frame.realWidth / 2
      this.typhoonOffsetYs[index] = frame.y + frame.cutHeight / 2 - frame.realHeight / 2
    }
    this.typhoonScale = (TYPHOON.radiusPx * TYPHOON_VISIBLE_WIDTH_PER_RADIUS) / widest
    const typhoons: TyphoonSlot[] = []
    for (let i = 0; i < TYPHOON_POOL_SIZE; i++) {
      const sprite = scene.add.sprite(0, 0, SKILLS_ATLAS_KEY, TYPHOON_FRAMES[0])
      sprite.setDepth(TYPHOON_DEPTH)
      sprite.setScale(this.typhoonScale)
      sprite.setVisible(false)
      typhoons.push({
        sprite,
        active: false,
        ageMs: 0,
        startX: 0,
        startY: 0,
        dirX: 0,
        dirY: 0,
        frameIndex: 0,
      })
    }
    this.typhoons = typhoons
  }

  private updateTyphoons(deltaMs: number, cooldownFactor: number): void {
    this.advanceTyphoons(deltaMs)
    const periodMs = TYPHOON.intervalMs * cooldownFactor
    if (!this.cooldown.advance(deltaMs, periodMs)) return
    this.sendTyphoon()
    // A full pool skips the send, but the timer is still spent
    this.cooldown.spend(periodMs)
  }

  /** Starts a typhoon at the hero in a random direction. A full pool skips it. */
  private sendTyphoon(): void {
    const typhoons = this.typhoons
    if (typhoons === null) return
    for (let i = 0; i < typhoons.length; i++) {
      const slot = typhoons[i]
      if (slot.active) continue
      const hero = this.context.player.container
      const angle = this.context.random() * TWO_PI
      slot.active = true
      slot.ageMs = 0
      slot.startX = hero.x
      slot.startY = hero.y
      slot.dirX = Math.cos(angle)
      slot.dirY = Math.sin(angle)
      slot.frameIndex = 0
      slot.sprite.setFrame(TYPHOON_FRAMES[0])
      slot.sprite.setVisible(true)
      // The spawn frame: (-1, 0] holds the tick at 0 ms
      this.tickTyphoon(slot, typhoonTicksDue(-1, 0))
      this.placeTyphoon(slot)
      return
    }
  }

  private advanceTyphoons(deltaMs: number): void {
    const typhoons = this.typhoons
    if (typhoons === null) return
    for (let i = 0; i < typhoons.length; i++) {
      const slot = typhoons[i]
      if (!slot.active) continue
      const previousMs = slot.ageMs
      slot.ageMs += deltaMs
      // A tick is hit where the typhoon is at the end of the frame (a frame is about 16 ms)
      this.tickTyphoon(slot, typhoonTicksDue(previousMs, slot.ageMs))
      if (slot.ageMs >= TYPHOON.lifeMs) {
        slot.active = false
        slot.sprite.setVisible(false)
        continue
      }
      this.placeTyphoon(slot)
    }
  }

  /** `ticks` area hits on the typhoon's circle. */
  private tickTyphoon(slot: TyphoonSlot, ticks: number): void {
    if (ticks <= 0) return
    const offset = this.typhoonOffset
    typhoonPointAt(Math.min(slot.ageMs, TYPHOON.lifeMs), slot.dirX, slot.dirY, offset)
    const area = this.area
    area.centreX = slot.startX + offset.x
    area.centreY = slot.startY + offset.y
    for (let tick = 0; tick < ticks; tick++) this.hits.hitArea(area)
  }

  /** Frame, place and alpha of the sprite: centred on the typhoon point from the trim offsets. */
  private placeTyphoon(slot: TyphoonSlot): void {
    const sprite = slot.sprite
    const offset = this.typhoonOffset
    typhoonPointAt(slot.ageMs, slot.dirX, slot.dirY, offset)
    const frameIndex =
      Math.floor((slot.ageMs * TYPHOON_FPS) / MS_PER_SECOND) % TYPHOON_FRAMES.length
    if (frameIndex !== slot.frameIndex) {
      slot.frameIndex = frameIndex
      sprite.setFrame(TYPHOON_FRAMES[frameIndex])
    }
    sprite.setPosition(
      slot.startX + offset.x - this.typhoonOffsetXs[frameIndex] * this.typhoonScale,
      slot.startY + offset.y - this.typhoonOffsetYs[frameIndex] * this.typhoonScale
    )
    const fadeIn = slot.ageMs / TYPHOON_FADE_IN_MS
    const fadeOut = (TYPHOON.lifeMs - slot.ageMs) / TYPHOON_FADE_OUT_MS
    sprite.setAlpha(Math.max(0, Math.min(1, fadeIn, fadeOut)))
  }
}
