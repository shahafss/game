import * as Phaser from "phaser"
import type { ActiveSkill, ActiveSkillContext } from "@/game/systems/ActiveSkillSystem"
import type { Enemy } from "@/game/entities/Enemy"
import type { Boss } from "@/game/entities/Boss"
import { HALO_ORB_FRAMES, SKILLS_ATLAS_KEY } from "@/game/effects/skillAssets"
import {
  BOSS_BODY_RADIUS_PX,
  GOLDEN_WARD_LEVELS,
  HALO_BAND_HALF_PX,
  HALO_BAND_MULTIPLIER,
  HALO_BAND_SLOT,
  HALO_ORB_COUNT,
  HALO_ORB_SPIN_RAD_PER_S,
  WARD_MAX_SPARKS,
  WARD_REHIT_MS,
  WARD_SPARK_HIT_RADIUS_PX,
  WARD_SPARK_TRAIL_DOTS,
  WARD_SPARK_TRAIL_STEP_RAD,
} from "@/data/activeSkills.config"
import {
  isInWardBand,
  isRehitReady,
  sparkTouchesTarget,
  wardSparkAngle,
  wardSparkRehitMs,
  wardTouchHalfAngle,
} from "@/data/activeSkills.rules"
import { skillHitDamage } from "@/data/specialSkills.rules"
import {
  HALO_ORB_FPS,
  HALO_ORB_SIZE_PX,
  HALO_SHADE_ALPHA,
  HALO_SHADE_COLOR,
  HALO_SHADE_DEPTH,
  HALO_SHADE_TEXTURE_KEY,
  HALO_SHADE_WIDTH_PX,
  WARD_DEPTH,
  WARD_SPARK_COLOR,
  WARD_SPARK_DEPTH,
  WARD_SPARK_GLOW_ALPHA,
  WARD_SPARK_GLOW_RADIUS_PX,
  WARD_SPARK_HEAD_RADIUS_PX,
  WARD_SPARK_TEXTURE_KEY,
  WARD_SPARK_TEXTURE_PX,
  WARD_SPARK_TRAIL_ALPHA_PEAK,
  WARD_SPARK_TRAIL_RADIUS_MIN_PX,
  WARD_SPARK_TRAIL_RADIUS_START_PX,
  WARD_SPARK_TRAIL_RADIUS_STEP_PX,
} from "@/data/skillArt.config"

const MS_PER_SECOND = 1_000
const MAX_LEVEL = GOLDEN_WARD_LEVELS.length
const LOOP_MS = (HALO_ORB_FRAMES.length * MS_PER_SECOND) / HALO_ORB_FPS
/** Sprites per spark: the head, its glow and the trail dots. */
const SPARK_SPRITE_COUNT = 2 + WARD_SPARK_TRAIL_DOTS
const SPARK_GLOW_OFFSET = 1
const SPARK_FIRST_TRAIL_OFFSET = 2

/** Generates the ring of the Divine Halo's shade band (a stroked circle), once per scene. */
const ensureShadeTexture = (scene: Phaser.Scene, ringRadius: number): void => {
  if (scene.textures.exists(HALO_SHADE_TEXTURE_KEY)) return
  const size = Math.ceil((ringRadius + HALO_SHADE_WIDTH_PX / 2) * 2)
  const graphics = scene.make.graphics({ x: 0, y: 0 }, false)
  graphics.lineStyle(HALO_SHADE_WIDTH_PX, HALO_SHADE_COLOR, 1)
  graphics.strokeCircle(size / 2, size / 2, ringRadius)
  graphics.generateTexture(HALO_SHADE_TEXTURE_KEY, size, size)
  graphics.destroy()
}

/**
 * Golden Ward -> Divine Halo (feature 028, data-model section 5 Revision 4): magenta sparks circle
 * the hero's drawn middle and hit what their 7.2 px circle touches, no pushback. Levels 1-4 show
 * 2 to 5 sparks; each spark hits a target once per 0.9 turn (`wardHitMs` slots 0 to 4 on the target
 * hold when). Divine Halo (level 5): a ring of black-purple orbs over a shade band whose whole band
 * hits every target it overlaps, each at most once per WARD_REHIT_MS (slot HALO_BAND_SLOT), and its
 * 3 faster sparks hit on top of the band. Bosses are hit like enemies. One pass over the enemies
 * and bosses per frame: the cheap distance band tests first, the spark-angle test only for targets
 * in reach. Two clocks, both divided by the cooldown factor: `sparkSpinRad` (the row's spin, every
 * level) and `haloOrbSpinRad` (the halo orbs, look only). Sprites are fixed pools: 5 sparks built
 * with the skill; HALO_ORB_COUNT halo orbs and one shade band built on the first setLevel(5).
 */
export class GoldenWard implements ActiveSkill {
  readonly id = "golden_ward"
  private readonly context: ActiveSkillContext
  private readonly sparkSprites: Phaser.GameObjects.Sprite[] = []
  private readonly haloSprites: Phaser.GameObjects.Sprite[] = []
  private shadeSprite: Phaser.GameObjects.Sprite | null = null
  private isHaloBuilt = false
  private level = 1
  /** How far the sparks have turned, radians. */
  private sparkSpinRad = 0
  /** How far the halo orbs have turned, radians (look only). */
  private haloOrbSpinRad = 0
  private clockMs = 0
  private frameIndex = 0
  // The frame being processed (set by `update`, read by `touchTarget`)
  private nowMs = 0
  private sparkWindowMs = 0
  private bandWindowMs = 0
  private readonly killedEnemies: Enemy[] = []
  private readonly killedBosses: Boss[] = []

  constructor(context: ActiveSkillContext) {
    this.context = context
    for (let spark = 0; spark < WARD_MAX_SPARKS; spark++) {
      this.sparkSprites.push(
        this.makeSparkSprite(WARD_SPARK_HEAD_RADIUS_PX, 1),
        this.makeSparkSprite(WARD_SPARK_GLOW_RADIUS_PX, WARD_SPARK_GLOW_ALPHA)
      )
      for (let dot = 1; dot <= WARD_SPARK_TRAIL_DOTS; dot++) {
        const radius = Math.max(
          WARD_SPARK_TRAIL_RADIUS_MIN_PX,
          WARD_SPARK_TRAIL_RADIUS_START_PX - WARD_SPARK_TRAIL_RADIUS_STEP_PX * dot
        )
        const alpha = WARD_SPARK_TRAIL_ALPHA_PEAK * (1 - dot / (WARD_SPARK_TRAIL_DOTS + 1))
        this.sparkSprites.push(this.makeSparkSprite(radius, alpha))
      }
    }
  }

  setLevel(level: number): void {
    this.level = Math.min(MAX_LEVEL, Math.max(1, level))
    const config = GOLDEN_WARD_LEVELS[this.level - 1]
    const isHalo = this.level === MAX_LEVEL
    if (isHalo) this.buildHalo()
    this.showSparks(config.sparkCount)
    this.setHaloVisible(isHalo)
  }

  update(deltaMs: number, cooldownFactor: number, elapsedMs: number): void {
    const config = GOLDEN_WARD_LEVELS[this.level - 1]
    const isHalo = this.level === MAX_LEVEL
    this.sparkSpinRad += ((config.spinRadPerS / cooldownFactor) * deltaMs) / MS_PER_SECOND
    // The orbit is centred on the hero's drawn middle, not on his feet (his body point)
    const player = this.context.player
    const centreX = player.container.x
    const centreY = player.container.y + player.visualCentreOffsetY
    this.placeSparks(centreX, centreY, config.orbitRadiusPx, config.sparkCount)
    if (isHalo) {
      this.haloOrbSpinRad += ((HALO_ORB_SPIN_RAD_PER_S / cooldownFactor) * deltaMs) / MS_PER_SECOND
      this.animateHaloOrbs(deltaMs)
      this.placeHaloOrbs(centreX, centreY, config.orbitRadiusPx)
      this.shadeSprite?.setPosition(centreX, centreY)
    }

    this.nowMs = elapsedMs
    this.sparkWindowMs = wardSparkRehitMs(config.spinRadPerS, cooldownFactor)
    this.bandWindowMs = WARD_REHIT_MS * cooldownFactor
    this.hitPass(
      centreX,
      centreY,
      config.orbitRadiusPx,
      config.sparkCount,
      config.multiplier,
      isHalo
    )
    this.handOverKills()
  }

  clear(): void {
    this.sparkSpinRad = 0
    this.haloOrbSpinRad = 0
    this.clockMs = 0
    this.frameIndex = 0
    this.showSparks(0)
    this.setHaloVisible(false)
    this.killedEnemies.length = 0
    this.killedBosses.length = 0
  }

  private makeHaloOrbSprite(scale: number): Phaser.GameObjects.Sprite {
    const sprite = this.context.scene.add.sprite(0, 0, SKILLS_ATLAS_KEY, HALO_ORB_FRAMES[0])
    sprite.setDepth(WARD_DEPTH)
    sprite.setScale(scale)
    sprite.setVisible(false)
    return sprite
  }

  /** Builds the Divine Halo's pools on the first level 5: halo orbs and the shade band. */
  private buildHalo(): void {
    if (this.isHaloBuilt) return
    this.isHaloBuilt = true
    const scene = this.context.scene
    const haloFrame = scene.textures.getFrame(SKILLS_ATLAS_KEY, HALO_ORB_FRAMES[0])
    const haloScale = HALO_ORB_SIZE_PX / haloFrame.cutWidth
    for (let index = 0; index < HALO_ORB_COUNT; index++) {
      this.haloSprites.push(this.makeHaloOrbSprite(haloScale))
    }
    ensureShadeTexture(scene, GOLDEN_WARD_LEVELS[MAX_LEVEL - 1].orbitRadiusPx)
    const shade = scene.add.sprite(0, 0, HALO_SHADE_TEXTURE_KEY)
    shade.setDepth(HALO_SHADE_DEPTH)
    shade.setAlpha(HALO_SHADE_ALPHA)
    shade.setVisible(false)
    this.shadeSprite = shade
  }

  /** A pink additive dot of the given radius, drawn from the soft white glow texture. */
  private makeSparkSprite(radiusPx: number, alpha: number): Phaser.GameObjects.Sprite {
    const sprite = this.context.scene.add.sprite(0, 0, WARD_SPARK_TEXTURE_KEY)
    sprite.setDepth(WARD_SPARK_DEPTH)
    sprite.setScale((radiusPx * 2) / WARD_SPARK_TEXTURE_PX)
    sprite.setTint(WARD_SPARK_COLOR)
    sprite.setAlpha(alpha)
    sprite.setBlendMode(Phaser.BlendModes.ADD)
    sprite.setVisible(false)
    return sprite
  }

  /** Shows the first `sparkCount` sparks (all their sprites) and hides the others. */
  private showSparks(sparkCount: number): void {
    for (let index = 0; index < this.sparkSprites.length; index++) {
      this.sparkSprites[index].setVisible(Math.floor(index / SPARK_SPRITE_COUNT) < sparkCount)
    }
  }

  private setHaloVisible(isVisible: boolean): void {
    for (let index = 0; index < this.haloSprites.length; index++) {
      this.haloSprites[index].setVisible(isVisible)
    }
    this.shadeSprite?.setVisible(isVisible)
  }

  /** Each spark's head rides the orbit; its glow sits on it and its dots ride the ring behind. */
  private placeSparks(
    centreX: number,
    centreY: number,
    orbitRadius: number,
    sparkCount: number
  ): void {
    for (let spark = 0; spark < sparkCount; spark++) {
      const base = spark * SPARK_SPRITE_COUNT
      const headAngle = wardSparkAngle(spark, sparkCount, this.sparkSpinRad)
      const headX = centreX + Math.cos(headAngle) * orbitRadius
      const headY = centreY + Math.sin(headAngle) * orbitRadius
      this.sparkSprites[base].setPosition(headX, headY)
      this.sparkSprites[base + SPARK_GLOW_OFFSET].setPosition(headX, headY)
      for (let dot = 1; dot <= WARD_SPARK_TRAIL_DOTS; dot++) {
        const dotAngle = headAngle - dot * WARD_SPARK_TRAIL_STEP_RAD
        this.sparkSprites[base + SPARK_FIRST_TRAIL_OFFSET + dot - 1].setPosition(
          centreX + Math.cos(dotAngle) * orbitRadius,
          centreY + Math.sin(dotAngle) * orbitRadius
        )
      }
    }
  }

  private animateHaloOrbs(deltaMs: number): void {
    this.clockMs = (this.clockMs + deltaMs) % LOOP_MS
    const frameIndex =
      Math.floor((this.clockMs * HALO_ORB_FPS) / MS_PER_SECOND) % HALO_ORB_FRAMES.length
    if (frameIndex === this.frameIndex) return
    this.frameIndex = frameIndex
    for (let index = 0; index < this.haloSprites.length; index++) {
      this.haloSprites[index].setFrame(HALO_ORB_FRAMES[frameIndex])
    }
  }

  private placeHaloOrbs(centreX: number, centreY: number, orbitRadius: number): void {
    for (let index = 0; index < HALO_ORB_COUNT; index++) {
      const angle = wardSparkAngle(index, HALO_ORB_COUNT, this.haloOrbSpinRad)
      this.haloSprites[index].setPosition(
        centreX + Math.cos(angle) * orbitRadius,
        centreY + Math.sin(angle) * orbitRadius
      )
    }
  }

  /** One pass over the enemies and the bosses; kills are collected and handed over after it. */
  private hitPass(
    centreX: number,
    centreY: number,
    orbitRadius: number,
    sparkCount: number,
    multiplier: number,
    isHalo: boolean
  ): void {
    const allEnemies = this.context.enemies.all
    for (let i = 0; i < allEnemies.length; i++) {
      const enemy = allEnemies[i]
      if (!enemy.alive) continue
      this.touchTarget(
        enemy,
        false,
        enemy.bodyRadius,
        centreX,
        centreY,
        orbitRadius,
        sparkCount,
        multiplier,
        isHalo
      )
    }
    const allBosses = this.context.bosses.allBosses
    for (let i = 0; i < allBosses.length; i++) {
      const boss = allBosses[i]
      if (!boss.alive) continue
      this.touchTarget(
        boss,
        true,
        BOSS_BODY_RADIUS_PX,
        centreX,
        centreY,
        orbitRadius,
        sparkCount,
        multiplier,
        isHalo
      )
    }
  }

  /** The band test (halo only), then the spark-angle test and the re-hit rules for one target. */
  private touchTarget(
    target: Enemy | Boss,
    isBoss: boolean,
    bodyRadius: number,
    centreX: number,
    centreY: number,
    orbitRadius: number,
    sparkCount: number,
    multiplier: number,
    isHalo: boolean
  ): void {
    const dx = target.sprite.x - centreX
    const dy = target.sprite.y - centreY
    const distance = Math.sqrt(dx * dx + dy * dy)
    const lastHits = target.wardHitMs

    if (isHalo && isInWardBand(distance, orbitRadius, HALO_BAND_HALF_PX + bodyRadius)) {
      // Divine Halo: the whole band hits, once per window (its own memory slot)
      if (isRehitReady(this.nowMs, lastHits[HALO_BAND_SLOT], this.bandWindowMs)) {
        lastHits[HALO_BAND_SLOT] = this.nowMs
        if (this.strikeTarget(target, isBoss, HALO_BAND_MULTIPLIER)) return
      }
    }

    const reach = WARD_SPARK_HIT_RADIUS_PX + bodyRadius
    if (!isInWardBand(distance, orbitRadius, reach)) return
    const halfAngle = wardTouchHalfAngle(distance, orbitRadius, reach)
    if (halfAngle < 0) return
    const targetAngle = Math.atan2(dy, dx)
    for (let spark = 0; spark < sparkCount; spark++) {
      if (!isRehitReady(this.nowMs, lastHits[spark], this.sparkWindowMs)) continue
      const sparkAngle = wardSparkAngle(spark, sparkCount, this.sparkSpinRad)
      if (!sparkTouchesTarget(sparkAngle, targetAngle, halfAngle)) continue
      lastHits[spark] = this.nowMs
      if (this.strikeTarget(target, isBoss, multiplier)) return
    }
  }

  /** One hit: one crit roll, the damage, one damage number. Returns true when the target died. */
  private strikeTarget(target: Enemy | Boss, isBoss: boolean, multiplier: number): boolean {
    const { player, callbacks, random } = this.context
    const isCrit = random() < player.critRollChance
    const damage = skillHitDamage(player.atk, multiplier, isCrit, player.critDmg)
    const lethal = target.applyDamage(damage)
    callbacks.onDamageDealt(target.sprite.x, target.sprite.y, damage, isCrit)
    if (lethal) {
      if (isBoss) this.killedBosses.push(target as Boss)
      else this.killedEnemies.push(target as Enemy)
    }
    return lethal
  }

  private handOverKills(): void {
    const callbacks = this.context.callbacks
    for (let i = 0; i < this.killedEnemies.length; i++)
      callbacks.onEnemyKilled(this.killedEnemies[i])
    this.killedEnemies.length = 0
    for (let i = 0; i < this.killedBosses.length; i++) callbacks.onBossKilled(this.killedBosses[i])
    this.killedBosses.length = 0
  }
}
