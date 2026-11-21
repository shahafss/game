import type * as Phaser from "phaser"
import type { ActiveSkill, ActiveSkillContext } from "@/game/systems/ActiveSkillSystem"
import type { Enemy } from "@/game/entities/Enemy"
import { SkillHits } from "@/game/systems/skills/skillHits"
import type { AreaHit } from "@/game/systems/skills/skillHits"
import { SKILLS_ATLAS_KEY, TOXIC_FRAME, TOXIC_MEGA_FRAME } from "@/game/effects/skillAssets"
import {
  ACTIVE_TARGET_RANGE_PX,
  BLOOM_MIN_INTERVAL_MS,
  BLOOM_QUEUE_SIZE,
  POISON_MEMORY_MS,
  POOL_FALLBACK_DISTANCE_PX,
  POOL_STACK_OFFSET_PX,
  TOXIC_POOL_LEVELS,
  TOXIC_POOL_SIZE,
  VENOM_BLOOM,
} from "@/data/activeSkills.config"
import type { ToxicPoolLevel } from "@/data/activeSkills.config"
import { fanAngle, ticksDue } from "@/data/activeSkills.rules"
import type { Point2 } from "@/data/activeSkills.rules"
import {
  TOXIC_ALPHA,
  TOXIC_DEPTH,
  TOXIC_FADE_MS,
  TOXIC_MEGA_BODY_WIDTH_SHARE,
  TOXIC_PULSE_AMPLITUDE,
  TOXIC_PULSE_MS,
  TOXIC_WIDTH_PER_RADIUS,
  TOXIC_Y_SCALE,
} from "@/data/skillArt.config"
import { ActiveCooldown } from "@/game/systems/actives/activeHelpers"

const FULL_CIRCLE_DEG = 360
const MAX_LEVEL = TOXIC_POOL_LEVELS.length
const RANGE_SQ = ACTIVE_TARGET_RANGE_PX * ACTIVE_TARGET_RANGE_PX
/** A cast never places more pools than this (scratch size of the chosen targets). */
const MAX_POOLS_PER_CAST = 4
const TWO_PI = Math.PI * 2

/** One pooled pool: its sprite, its place and its clock. */
interface PoolSlot {
  readonly sprite: Phaser.GameObjects.Sprite
  active: boolean
  ageMs: number
  durationMs: number
  tickMs: number
  radius: number
  multiplier: number
  x: number
  y: number
  /** The scale that draws the puddle `radius * 2` wide, before the pulse. */
  baseScale: number
}

/**
 * Toxic Pool -> Venom Bloom (feature 028, research R5). Every cooldown the k-th pool of a cast
 * lands on the k-th nearest enemy or boss in range; with fewer targets than pools the extra
 * pools sit on the nearest one, shifted on a fixed ring; with none, on a seeded point around the
 * hero. A pool ticks `hitArea` (no knockback) every `tickMs` for `durationMs`; every enemy a tick
 * hit is poisoned for POISON_MEMORY_MS.
 *
 * Venom Bloom (level 5): the death of a poisoned enemy QUEUES a small pool at that point (at
 * most one per BLOOM_MIN_INTERVAL_MS, fixed queue); the queue becomes pools at the start of the
 * next `update`, so a bloom never starts inside another area hit's kill loop.
 */
export class ToxicPool implements ActiveSkill {
  readonly id = "toxic_pool"
  private readonly context: ActiveSkillContext
  private readonly hits: SkillHits
  private readonly cooldown = new ActiveCooldown()
  private level = 1
  private elapsedMs = 0
  private readonly pools: PoolSlot[] = []
  /** The visible width of the purple puddle frame (levels 1-4), px. */
  private readonly frameWidth: number
  /** The width the Mega puddle's body is measured against: its trimmed frame x the body share. */
  private readonly megaBodyWidth: number
  private readonly area: AreaHit
  /** The enemies one tick hit; cleared before and after every tick. */
  private readonly hitEnemies = new Set<Enemy>()
  private readonly markPoisoned = (enemy: Enemy): void => {
    enemy.poisonedUntilMs = this.elapsedMs + POISON_MEMORY_MS
  }

  // Bloom queue (fixed)
  private readonly bloomXs = new Float64Array(BLOOM_QUEUE_SIZE)
  private readonly bloomYs = new Float64Array(BLOOM_QUEUE_SIZE)
  private queuedBlooms = 0
  private lastBloomMs = Number.NEGATIVE_INFINITY

  // Scratch of a cast: the targets chosen so far (null past the last one)
  private readonly chosenSprites: (Point2 | null)[] = [null, null, null, null]

  constructor(context: ActiveSkillContext) {
    this.context = context
    this.hits = new SkillHits(
      context.player,
      context.enemies,
      context.bosses,
      context.callbacks,
      context.random
    )
    this.area = {
      centreX: 0,
      centreY: 0,
      radius: 0,
      multiplier: 0,
      yScale: TOXIC_Y_SCALE,
      knockback: 0,
      hitEnemies: this.hitEnemies,
    }
    const scene = context.scene
    const frame = scene.textures.getFrame(SKILLS_ATLAS_KEY, TOXIC_FRAME)
    // The visible width: the trimmed art is what the hit ellipse measures
    this.frameWidth = frame.cutWidth
    const megaFrame = scene.textures.getFrame(SKILLS_ATLAS_KEY, TOXIC_MEGA_FRAME)
    this.megaBodyWidth = megaFrame.cutWidth * TOXIC_MEGA_BODY_WIDTH_SHARE
    for (let i = 0; i < TOXIC_POOL_SIZE; i++) {
      const sprite = scene.add.sprite(0, 0, SKILLS_ATLAS_KEY, TOXIC_FRAME)
      sprite.setDepth(TOXIC_DEPTH)
      sprite.setVisible(false)
      this.pools.push({
        sprite,
        active: false,
        ageMs: 0,
        durationMs: 0,
        tickMs: 1,
        radius: 0,
        multiplier: 0,
        x: 0,
        y: 0,
        baseScale: 1,
      })
    }
  }

  setLevel(level: number): void {
    this.level = Math.min(MAX_LEVEL, Math.max(1, level))
  }

  update(deltaMs: number, cooldownFactor: number, elapsedMs: number): void {
    this.elapsedMs = elapsedMs
    this.startQueuedBlooms()
    this.advancePools(deltaMs)
    const config = TOXIC_POOL_LEVELS[this.level - 1]
    const periodMs = config.cooldownMs * cooldownFactor
    if (!this.cooldown.advance(deltaMs, periodMs)) return
    this.castPools(config)
    this.cooldown.spend(periodMs)
  }

  /** Venom Bloom: a poisoned enemy died; queue a bloom at its place (started on the next update). */
  onEnemyKilled(enemy: Enemy): void {
    if (this.level < MAX_LEVEL) return
    if (enemy.poisonedUntilMs <= this.elapsedMs) return
    if (this.elapsedMs - this.lastBloomMs < BLOOM_MIN_INTERVAL_MS) return
    if (this.queuedBlooms >= BLOOM_QUEUE_SIZE) return
    this.bloomXs[this.queuedBlooms] = enemy.sprite.x
    this.bloomYs[this.queuedBlooms] = enemy.sprite.y
    this.queuedBlooms += 1
    this.lastBloomMs = this.elapsedMs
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
    this.queuedBlooms = 0
    this.lastBloomMs = Number.NEGATIVE_INFINITY
    this.hitEnemies.clear()
    for (let i = 0; i < this.pools.length; i++) {
      this.pools[i].active = false
      this.pools[i].sprite.setVisible(false)
    }
  }

  // ─── Casting ─────────────────────────────────────────────────────────────────

  private castPools(config: ToxicPoolLevel): void {
    const count = Math.min(MAX_POOLS_PER_CAST, config.poolsPerCast)
    let found = 0
    while (found < count) {
      const next = this.nearestNotChosen(found)
      if (next === null) break
      this.chosenSprites[found] = next
      found += 1
    }
    const hero = this.context.player.container
    for (let index = 0; index < count; index++) {
      let x: number
      let y: number
      const nearest = this.chosenSprites[0]
      const own = this.chosenSprites[index]
      if (own !== null) {
        x = own.x
        y = own.y
      } else if (nearest !== null) {
        // Fewer targets than pools: the extra ones sit on the nearest, on a fixed ring.
        const ringAngle = fanAngle(index, count, FULL_CIRCLE_DEG, 0)
        x = nearest.x + Math.cos(ringAngle) * POOL_STACK_OFFSET_PX
        y = nearest.y + Math.sin(ringAngle) * POOL_STACK_OFFSET_PX
      } else {
        const angle = this.context.random() * Math.PI * 2
        x = hero.x + Math.cos(angle) * POOL_FALLBACK_DISTANCE_PX
        y = hero.y + Math.sin(angle) * POOL_FALLBACK_DISTANCE_PX
      }
      this.startPool(x, y, config.radius, config.durationMs, config.tickMs, config.tickMultiplier)
    }
    for (let index = 0; index < found; index++) this.chosenSprites[index] = null
  }

  /** The nearest alive enemy or boss in range that is not among the first `chosenCount` picks. */
  private nearestNotChosen(chosenCount: number): Point2 | null {
    const hero = this.context.player.container
    const enemies = this.context.enemies.all
    const bosses = this.context.bosses.allBosses
    let best: Point2 | null = null
    let bestDistSq = RANGE_SQ
    for (let i = 0; i < enemies.length; i++) {
      const enemy = enemies[i]
      if (!enemy.alive) continue
      const dx = enemy.sprite.x - hero.x
      const dy = enemy.sprite.y - hero.y
      const distSq = dx * dx + dy * dy
      if (distSq > bestDistSq || this.isChosen(enemy.sprite, chosenCount)) continue
      best = enemy.sprite
      bestDistSq = distSq
    }
    for (let i = 0; i < bosses.length; i++) {
      const boss = bosses[i]
      if (!boss.alive) continue
      const dx = boss.sprite.x - hero.x
      const dy = boss.sprite.y - hero.y
      const distSq = dx * dx + dy * dy
      if (distSq > bestDistSq || this.isChosen(boss.sprite, chosenCount)) continue
      best = boss.sprite
      bestDistSq = distSq
    }
    return best
  }

  private isChosen(sprite: Point2, chosenCount: number): boolean {
    for (let index = 0; index < chosenCount; index++) {
      if (this.chosenSprites[index] === sprite) return true
    }
    return false
  }

  private startQueuedBlooms(): void {
    const queued = this.queuedBlooms
    if (queued === 0) return
    this.queuedBlooms = 0
    for (let index = 0; index < queued; index++) {
      this.startPool(
        this.bloomXs[index],
        this.bloomYs[index],
        VENOM_BLOOM.radius,
        VENOM_BLOOM.durationMs,
        VENOM_BLOOM.tickMs,
        VENOM_BLOOM.multiplier
      )
    }
  }

  // ─── Pools ───────────────────────────────────────────────────────────────────

  /** Starts a pool in a free slot; a full pool skips it. */
  private startPool(
    x: number,
    y: number,
    radius: number,
    durationMs: number,
    tickMs: number,
    multiplier: number
  ): void {
    for (let i = 0; i < this.pools.length; i++) {
      const slot = this.pools[i]
      if (slot.active) continue
      slot.active = true
      slot.ageMs = 0
      slot.durationMs = durationMs
      slot.tickMs = tickMs
      slot.radius = radius
      slot.multiplier = multiplier
      slot.x = x
      slot.y = y
      // Level 5 (casts and blooms) draws the black-purple Mega puddle; the pool is shared, so the
      // frame and the scale are set on every start
      const isMega = this.level >= MAX_LEVEL
      slot.baseScale =
        (radius * TOXIC_WIDTH_PER_RADIUS) / (isMega ? this.megaBodyWidth : this.frameWidth)
      const sprite = slot.sprite
      sprite.setFrame(isMega ? TOXIC_MEGA_FRAME : TOXIC_FRAME)
      sprite.setPosition(x, y)
      sprite.setScale(slot.baseScale)
      sprite.setAlpha(TOXIC_ALPHA)
      sprite.setVisible(true)
      return
    }
  }

  private advancePools(deltaMs: number): void {
    for (let i = 0; i < this.pools.length; i++) {
      const slot = this.pools[i]
      if (!slot.active) continue
      const previousMs = Math.min(slot.ageMs, slot.durationMs)
      slot.ageMs += deltaMs
      const currentMs = Math.min(slot.ageMs, slot.durationMs)
      const ticks = ticksDue(currentMs, currentMs - previousMs, slot.tickMs)
      for (let tick = 0; tick < ticks; tick++) this.tick(slot)
      if (slot.ageMs >= slot.durationMs) {
        slot.active = false
        slot.sprite.setVisible(false)
        continue
      }
      this.animate(slot)
    }
  }

  /** One tick: an area hit without knockback, then the poison mark on every enemy it hit. */
  private tick(slot: PoolSlot): void {
    const area = this.area
    area.centreX = slot.x
    area.centreY = slot.y
    area.radius = slot.radius
    area.multiplier = slot.multiplier
    this.hitEnemies.clear()
    this.hits.hitArea(area)
    this.hitEnemies.forEach(this.markPoisoned)
    this.hitEnemies.clear()
  }

  /** A gentle scale pulse; the last TOXIC_FADE_MS fade out. */
  private animate(slot: PoolSlot): void {
    const sprite = slot.sprite
    const pulse = 1 + TOXIC_PULSE_AMPLITUDE * Math.sin((TWO_PI * slot.ageMs) / TOXIC_PULSE_MS)
    sprite.setScale(slot.baseScale * pulse)
    const remainingMs = slot.durationMs - slot.ageMs
    if (remainingMs < TOXIC_FADE_MS) sprite.setAlpha((TOXIC_ALPHA * remainingMs) / TOXIC_FADE_MS)
  }
}
