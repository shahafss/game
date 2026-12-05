import type * as Phaser from "phaser"
import type { Poolable } from "@/game/pools/ObjectPool"
import type { ItemArtKey } from "@/types/itemArt"
import { LOOT_ATLAS_KEY } from "@/game/entities/GearDrop"
import { LOOT_DISPLAY_PX, LOOT_TEXTURE_PX } from "@/data/groundLoot.config"
import { KILL_COIN_SCALE } from "@/data/killCoins.rules"

/** The loot atlas frame of a coin pile: the chest gold pile's picture (feature 037). */
const COIN_FRAME: ItemArtKey = "gold_pile"

/** Draw depth of ground pickups (kill coins and healing pickups): above the floor, under actors. */
export const PICKUP_DEPTH = 4

/** A coin pile on the ground (`resting`) or on its way to the hero (`homing`). */
export type KillCoinState = "resting" | "homing"

/**
 * A pooled kill coin pile (feature 037 Revision 2, research R13). One plain sprite from the loot
 * atlas at 0.7 of a chest gold pile: no physics body, no Glow filter and no bob, so up to 48 of them
 * cost little in a crowded fight. KillCoinSystem moves it and decides when it is collected.
 */
export class KillCoin implements Poolable {
  readonly sprite: Phaser.GameObjects.Sprite
  alive = false
  /** The gold the pile adds to the counter when it reaches the hero. */
  amount = 0
  state: KillCoinState = "resting"
  /** Game time left before a resting pile starts flying, in ms. */
  restMs = 0

  constructor(scene: Phaser.Scene) {
    const sprite = scene.add.sprite(0, 0, LOOT_ATLAS_KEY, COIN_FRAME)
    sprite.setDepth(PICKUP_DEPTH)
    sprite.setScale((LOOT_DISPLAY_PX / LOOT_TEXTURE_PX) * KILL_COIN_SCALE)
    sprite.setActive(false)
    sprite.setVisible(false)
    this.sprite = sprite
  }

  /** Places the pile; with `restMs` 0 it flies to the hero from the next update on. No allocation. */
  spawn(x: number, y: number, amount: number, restMs: number): void {
    this.alive = true
    this.amount = amount
    this.restMs = restMs
    this.state = restMs > 0 ? "resting" : "homing"
    const sprite = this.sprite
    sprite.setPosition(x, y)
    sprite.setActive(true)
    sprite.setVisible(true)
  }

  reset(): void {
    this.alive = false
    this.amount = 0
    this.restMs = 0
    this.state = "resting"
    this.sprite.setActive(false)
    this.sprite.setVisible(false)
  }
}
