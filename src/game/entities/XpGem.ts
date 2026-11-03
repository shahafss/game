import type * as Phaser from "phaser"
import type { Poolable } from "@/game/pools/ObjectPool"
import { gemTier, type GemTier } from "@/data/xpGems.rules"

const GEM_SIZE = 10
const GOLD_GEM_SIZE = 12

interface GemLook {
  readonly key: string
  readonly size: number
  readonly glow: number
  readonly core: number
  readonly highlight: number
}

/** Texture keys and colours per tier (research R11). Green keeps the old cyan design. */
const GEM_LOOKS: Readonly<Record<GemTier, GemLook>> = {
  green: {
    key: "xp_gem_green",
    size: GEM_SIZE,
    glow: 0x20c850,
    core: 0x30e060,
    highlight: 0xa0ffb8,
  },
  blue: { key: "xp_gem_blue", size: GEM_SIZE, glow: 0x00c8e8, core: 0x00e5ff, highlight: 0x80f8ff },
  gold: {
    key: "xp_gem_gold",
    size: GOLD_GEM_SIZE,
    glow: 0xe8a800,
    core: 0xffc820,
    highlight: 0xfff0a0,
  },
}

const GEM_TIERS: readonly GemTier[] = ["green", "blue", "gold"]

const bakeGemTexture = (scene: Phaser.Scene, look: GemLook): void => {
  if (scene.textures.exists(look.key)) return
  const g = scene.make.graphics({ x: 0, y: 0 }, false)
  const cx = look.size / 2
  const cy = look.size / 2
  const r = look.size / 2 - 0.5

  g.fillStyle(look.glow, 0.3)
  g.fillCircle(cx, cy, r)

  g.fillStyle(look.core, 1)
  g.fillCircle(cx, cy, r - 1.5)

  g.fillStyle(look.highlight, 0.85)
  g.fillCircle(cx - 1, cy - 1, r - 3.5)

  g.fillStyle(0xffffff, 1)
  g.fillRect(cx - 0.5, cy - 0.5, 1.5, 1.5)

  g.generateTexture(look.key, look.size, look.size)
  g.destroy()
}

/** Procedural gem textures for the three tiers — baked once per scene, shared by all pool instances. */
export const ensureGemTextures = (scene: Phaser.Scene): void => {
  for (const tier of GEM_TIERS) bakeGemTexture(scene, GEM_LOOKS[tier])
}

/**
 * A pooled XP gem. Uses a plain Sprite (no arcade physics body) to keep
 * physics world overhead near-zero for up to 1 000 simultaneous gems.
 * Position is updated manually by XpSystem each frame.
 *
 * XP collection is global — every gem immediately flies toward the player
 * the moment it spawns, regardless of distance. No pickup radius applies.
 */
export class XpGem implements Poolable {
  readonly sprite: Phaser.GameObjects.Sprite
  alive = false
  value = 0

  constructor(scene: Phaser.Scene) {
    ensureGemTextures(scene)
    this.sprite = scene.add.sprite(0, 0, GEM_LOOKS.green.key)
    this.sprite.setDepth(4)
    this.sprite.setActive(false)
    this.sprite.setVisible(false)
  }

  spawn(x: number, y: number, value: number): void {
    this.alive = true
    this.value = value
    this.sprite.setTexture(GEM_LOOKS[gemTier(value)].key)
    this.sprite.setPosition(x, y)
    this.sprite.setActive(true)
    this.sprite.setVisible(true)
  }

  reset(): void {
    this.alive = false
    this.value = 0
    this.sprite.setActive(false)
    this.sprite.setVisible(false)
  }
}
