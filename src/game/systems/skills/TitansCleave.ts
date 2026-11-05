import type * as Phaser from "phaser"
import type { Player } from "@/game/entities/Player"
import type { SkillRunner } from "@/game/systems/skills/SkillRunner"
import type { AreaHit, SkillHits } from "@/game/systems/skills/skillHits"
import {
  CLEAVE_DAMAGE_MULT,
  CLEAVE_JUMP_MS,
  CLEAVE_KNOCKBACK,
  CLEAVE_RADIUS,
  CLEAVE_SHADOW_ALPHA,
  CLEAVE_SHADOW_DEPTH,
  CLEAVE_SHADOW_HEIGHT_PX,
  CLEAVE_SHADOW_OFFSET_Y,
  CLEAVE_SHADOW_WIDTH_PX,
  CLEAVE_SHAKE_INTENSITY,
  CLEAVE_SHAKE_MS,
  CRACK_DEPTH,
  CRACK_WIDTH_PX,
  DUST_RING_ALPHA,
  DUST_RING_DISC_ALPHA,
  DUST_RING_DEPTH,
  DUST_RING_MS,
  DUST_RING_START_SCALE,
  DUST_RING_STROKE_PX,
  DUST_RING_TINT,
  SPIKE_DEPTH,
  SPIKE_INNER_COUNT,
  SPIKE_OUTER_COUNT,
  SPIKE_ORIGIN_Y,
  SPIKE_OUTER_DELAY_MS,
  SPIKE_WIDTH_PX,
} from "@/data/specialSkills.config"
import {
  cleaveImpactEndMs,
  cleaveJumpHeight,
  cleaveShadowScale,
  crackAlpha,
  crackFrame,
  spikeFrame,
  spikeRingPoint,
} from "@/data/specialSkills.rules"
import type { SkillPointOut } from "@/data/specialSkills.rules"
import {
  EARTH_SPIKE_FRAMES,
  EFFECTS_ATLAS_KEY,
  GROUND_HIT_FRAMES,
} from "@/game/effects/effectAssets"

/** Texture keys of the two drawn textures, generated once per game. */
const SHADOW_TEXTURE_KEY = "cleave_shadow"
const DUST_RING_TEXTURE_KEY = "cleave_dust_ring"
const SPIKE_COUNT = SPIKE_INNER_COUNT + SPIKE_OUTER_COUNT
/** The impact art is over once the crack, the ring and the last spike are all done. */
const IMPACT_END_MS = cleaveImpactEndMs(GROUND_HIT_FRAMES.length, EARTH_SPIKE_FRAMES.length)

/** One pooled spike: its place on the landing point, its start delay and the frame it shows. */
interface SpikeSlot {
  readonly sprite: Phaser.GameObjects.Sprite
  readonly ring: "inner" | "outer"
  readonly index: number
  readonly delayMs: number
  frameIndex: number
}

/**
 * Warrior: Titan's Cleave.
 *
 * A jump (CLEAVE_JUMP_MS, Jump Start then Jump Loop, a lift of at most CLEAVE_JUMP_HEIGHT_PX with a
 * shrinking shadow) and a landing. Nothing is dealt at the tap (SC-006). At the landing: the lift
 * ends, the impact art starts (camera shake, ground cracks, dust ring, two rings of earth spikes),
 * then the 360° area hit lands as the last step (through `SkillHits`): every enemy and boss within
 * CLEAVE_RADIUS takes CLEAVE_DAMAGE_MULT × atk with its own crit roll. Enemies are knocked away at
 * CLEAVE_KNOCKBACK; bosses are not pushed. Kills go through the RunScene callbacks, and a final
 * boss kill may call `clear()` synchronously, which is why the art starts first.
 *
 * Everything is built once and pooled; a cast only places, scales and steps it (FR-027).
 */
export class TitansCleave implements SkillRunner {
  private readonly scene: Phaser.Scene
  private readonly player: Player
  private readonly hits: SkillHits
  /** Refilled per cast (no allocation). */
  private readonly hit: AreaHit = {
    centreX: 0,
    centreY: 0,
    radius: CLEAVE_RADIUS,
    multiplier: CLEAVE_DAMAGE_MULT,
    knockback: CLEAVE_KNOCKBACK,
  }

  private readonly shadow: Phaser.GameObjects.Image
  private readonly crack: Phaser.GameObjects.Sprite
  private readonly dustRing: Phaser.GameObjects.Image
  private readonly spikes: SpikeSlot[] = []
  private readonly spikePoint: SkillPointOut = { x: 0, y: 0 }

  /** Time since the tap while jumping; -1 = not jumping. */
  private jumpMs = -1
  /** Time since the landing while the impact art plays; -1 = not playing. */
  private impactMs = -1
  private crackFrameIndex = -1

  constructor(scene: Phaser.Scene, player: Player, hits: SkillHits) {
    this.scene = scene
    this.player = player
    this.hits = hits

    this.ensureTextures()

    this.shadow = scene.add.image(0, 0, SHADOW_TEXTURE_KEY)
    this.shadow.setDepth(CLEAVE_SHADOW_DEPTH)
    this.shadow.setVisible(false)

    this.crack = scene.add.sprite(0, 0, EFFECTS_ATLAS_KEY, GROUND_HIT_FRAMES[0])
    this.crack.setDepth(CRACK_DEPTH)
    const crackSourceWidth = scene.textures.getFrame(
      EFFECTS_ATLAS_KEY,
      GROUND_HIT_FRAMES[0]
    ).realWidth
    this.crack.setScale(CRACK_WIDTH_PX / crackSourceWidth)
    this.crack.setVisible(false)

    this.dustRing = scene.add.image(0, 0, DUST_RING_TEXTURE_KEY)
    this.dustRing.setDepth(DUST_RING_DEPTH)
    this.dustRing.setTint(DUST_RING_TINT)
    this.dustRing.setVisible(false)

    const spikeSourceWidth = scene.textures.getFrame(
      EFFECTS_ATLAS_KEY,
      EARTH_SPIKE_FRAMES[0]
    ).realWidth
    for (let slot = 0; slot < SPIKE_COUNT; slot++) {
      const isInner = slot < SPIKE_INNER_COUNT
      const sprite = scene.add.sprite(0, 0, EFFECTS_ATLAS_KEY, EARTH_SPIKE_FRAMES[0])
      sprite.setOrigin(0.5, SPIKE_ORIGIN_Y)
      sprite.setDepth(SPIKE_DEPTH)
      sprite.setScale(SPIKE_WIDTH_PX / spikeSourceWidth)
      sprite.setVisible(false)
      const index = isInner ? slot : slot - SPIKE_INNER_COUNT
      // Every other spike of a ring is mirrored for variety.
      sprite.setFlipX(index % 2 === 1)
      this.spikes.push({
        sprite,
        ring: isInner ? "inner" : "outer",
        index,
        delayMs: isInner ? 0 : SPIKE_OUTER_DELAY_MS,
        frameIndex: -1,
      })
    }
  }

  start(): void {
    this.jumpMs = 0
    this.hideImpact()
    this.player.playSkillClip("JumpStart", "JumpLoop")
    this.applyJump()
    this.shadow.setVisible(true)
  }

  /** Steps the jump, the landing and the impact art by the game-speed delta. */
  update(deltaMs: number): void {
    if (this.jumpMs >= 0) {
      this.jumpMs += deltaMs
      if (this.jumpMs >= CLEAVE_JUMP_MS) {
        this.land()
      } else {
        this.applyJump()
      }
      return
    }
    if (this.impactMs < 0) return
    this.impactMs += deltaMs
    if (this.impactMs >= IMPACT_END_MS) {
      this.hideImpact()
      return
    }
    this.stepImpact()
  }

  /** Back to idle: no damage, lift, shadow or impact art after it (FR-026). */
  clear(): void {
    if (this.jumpMs >= 0) {
      this.jumpMs = -1
      this.player.setLift(0)
      this.player.endSkillClip()
    }
    this.shadow.setVisible(false)
    this.hideImpact()
  }

  destroy(): void {
    this.clear()
    this.shadow.destroy()
    this.crack.destroy()
    this.dustRing.destroy()
    for (const slot of this.spikes) slot.sprite.destroy()
  }

  private applyJump(): void {
    const height = cleaveJumpHeight(this.jumpMs)
    this.player.setLift(height)
    this.shadow.setPosition(
      this.player.container.x,
      this.player.container.y + CLEAVE_SHADOW_OFFSET_Y
    )
    this.shadow.setScale(cleaveShadowScale(height))
  }

  /**
   * The landing: lift and clip end, the shadow goes, the impact art starts, and the area hit is
   * the last step so a `clear()` from a final boss kill finds every sprite already started.
   */
  private land(): void {
    this.jumpMs = -1
    this.player.setLift(0)
    this.player.endSkillClip()
    this.shadow.setVisible(false)

    const x = this.player.container.x
    const y = this.player.container.y
    this.startImpact(x, y)

    this.hit.centreX = x
    this.hit.centreY = y
    this.hits.hitArea(this.hit)
  }

  private startImpact(x: number, y: number): void {
    this.scene.cameras.main.shake(CLEAVE_SHAKE_MS, CLEAVE_SHAKE_INTENSITY)

    this.crackFrameIndex = -1
    this.crack.setPosition(x, y)
    this.dustRing.setPosition(x, y)
    for (const slot of this.spikes) {
      spikeRingPoint(slot.ring, slot.index, this.spikePoint)
      slot.sprite.setPosition(x + this.spikePoint.x, y + this.spikePoint.y)
      slot.frameIndex = -1
    }

    this.impactMs = 0
    this.stepImpact()
  }

  /** Places the crack, the ring and the spikes for `impactMs`. */
  private stepImpact(): void {
    const crackCount = GROUND_HIT_FRAMES.length
    const crackIndex = crackFrame(this.impactMs, crackCount)
    if (crackIndex < 0) {
      this.crack.setVisible(false)
    } else {
      if (crackIndex !== this.crackFrameIndex) {
        this.crackFrameIndex = crackIndex
        this.crack.setFrame(GROUND_HIT_FRAMES[crackIndex])
      }
      this.crack.setAlpha(crackAlpha(this.impactMs, crackCount))
      this.crack.setVisible(true)
    }

    const ringShare = this.impactMs / DUST_RING_MS
    if (ringShare >= 1) {
      this.dustRing.setVisible(false)
    } else {
      this.dustRing.setScale(DUST_RING_START_SCALE + (1 - DUST_RING_START_SCALE) * ringShare)
      this.dustRing.setAlpha(DUST_RING_ALPHA * (1 - ringShare))
      this.dustRing.setVisible(true)
    }

    const spikeCount = EARTH_SPIKE_FRAMES.length
    for (const slot of this.spikes) {
      const frameIndex = spikeFrame(this.impactMs - slot.delayMs, spikeCount)
      if (frameIndex < 0) {
        slot.sprite.setVisible(false)
        continue
      }
      if (frameIndex !== slot.frameIndex) {
        slot.frameIndex = frameIndex
        slot.sprite.setFrame(EARTH_SPIKE_FRAMES[frameIndex])
      }
      slot.sprite.setVisible(true)
    }
  }

  private hideImpact(): void {
    this.impactMs = -1
    this.crack.setVisible(false)
    this.dustRing.setVisible(false)
    for (const slot of this.spikes) slot.sprite.setVisible(false)
  }

  /** The shadow ellipse and the dust ring are drawn once per game, under fixed keys. */
  private ensureTextures(): void {
    if (!this.scene.textures.exists(SHADOW_TEXTURE_KEY)) {
      const graphics = this.scene.make.graphics({ x: 0, y: 0 }, false)
      graphics.fillStyle(0x000000, CLEAVE_SHADOW_ALPHA)
      graphics.fillEllipse(
        CLEAVE_SHADOW_WIDTH_PX / 2,
        CLEAVE_SHADOW_HEIGHT_PX / 2,
        CLEAVE_SHADOW_WIDTH_PX,
        CLEAVE_SHADOW_HEIGHT_PX
      )
      graphics.generateTexture(SHADOW_TEXTURE_KEY, CLEAVE_SHADOW_WIDTH_PX, CLEAVE_SHADOW_HEIGHT_PX)
      graphics.destroy()
    }
    if (!this.scene.textures.exists(DUST_RING_TEXTURE_KEY)) {
      const size = 2 * CLEAVE_RADIUS
      const graphics = this.scene.make.graphics({ x: 0, y: 0 }, false)
      graphics.fillStyle(0xffffff, DUST_RING_DISC_ALPHA)
      graphics.fillCircle(CLEAVE_RADIUS, CLEAVE_RADIUS, CLEAVE_RADIUS)
      graphics.lineStyle(DUST_RING_STROKE_PX, 0xffffff, 1)
      graphics.strokeCircle(CLEAVE_RADIUS, CLEAVE_RADIUS, CLEAVE_RADIUS - DUST_RING_STROKE_PX / 2)
      graphics.generateTexture(DUST_RING_TEXTURE_KEY, size, size)
      graphics.destroy()
    }
  }
}
