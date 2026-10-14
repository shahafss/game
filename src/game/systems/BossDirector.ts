import type * as Phaser from "phaser"
import { ObjectPool } from "@/game/pools/ObjectPool"
import { Boss } from "@/game/entities/Boss"
import { Chest } from "@/game/entities/Chest"
import { rollChestLoot } from "@/game/systems/LootSystem"
import { scaleEnemyStats } from "@/data/waves.config"
import type { Player } from "@/game/entities/Player"
import type { Item } from "@/types/item"
import type { LootCollectedCallback } from "@/types/save"

export interface BossDirectorOptions {
  /** Called after a chest finished opening and was released; reports gold, diamonds and any item that was not spilled. */
  onLootCollected: LootCollectedCallback
  /** Spawns a chest item as a ground drop at (x, y); false when the drop pool is full. */
  spawnSpilled: (x: number, y: number, item: Item) => boolean
}

const BOSS_POOL_CAPACITY = 5
const CHEST_POOL_CAPACITY = 10
const FX_PARTICLE_KEY = "fx_particle"

/**
 * BossDirector — owns Boss and Chest pools for the current run.
 *
 * Responsibilities:
 *   - Spawn bosses on command from SpawnDirector (wave % 10)
 *   - Track boss movement toward the player each frame
 *   - On boss death: fire a death burst, drop a chest
 *   - Each frame, open chests whose position is within the hero's pickup radius: play the open
 *     animation in place, roll loot, spill the items, report the rest via onLootCollected
 *
 * RunScene wires:
 *   projectiles.group  ↔  bossGroup   (damage boss)
 *   player.container   ↔  bossGroup   (boss hurts player)
 */
export class BossDirector {
  readonly bossGroup: Phaser.Physics.Arcade.Group

  private readonly bossPool: ObjectPool<Boss>
  private readonly chestPool: ObjectPool<Chest>
  private readonly deathEmitter: Phaser.GameObjects.Particles.ParticleEmitter

  private readonly scene: Phaser.Scene
  private readonly player: Player
  private currentWave = 1
  private readonly options: BossDirectorOptions
  private particlesEnabled = true

  constructor(scene: Phaser.Scene, player: Player, options: BossDirectorOptions) {
    this.options = options
    this.scene = scene
    this.player = player
    this.bossGroup = scene.physics.add.group()

    this.bossPool = new ObjectPool<Boss>(
      () => {
        const boss = new Boss(scene)
        this.bossGroup.add(boss.sprite)
        return boss
      },
      BOSS_POOL_CAPACITY,
      "BossPool"
    )

    this.chestPool = new ObjectPool<Chest>(
      () => new Chest(scene),
      CHEST_POOL_CAPACITY,
      "ChestPool"
    )

    // Boss death particle burst — reddish-orange to contrast enemy green bursts
    this.deathEmitter = scene.add.particles(0, 0, FX_PARTICLE_KEY, {
      lifespan: 700,
      speed: { min: 90, max: 320 },
      angle: { min: 0, max: 360 },
      scale: { start: 2.5, end: 0 },
      alpha: { start: 1, end: 0 },
      tint: [0xff2020, 0xff7030, 0xffd040, 0xffaa10],
      quantity: 0,
      emitting: false,
    })
    this.deathEmitter.setDepth(9)
  }

  // ─── Public API (called by RunScene / SpawnDirector) ─────────────────────

  setWave(wave: number): void {
    this.currentWave = wave
  }

  /** Acquire a boss from the pool and place it at (x, y) using wave stats. */
  spawnBoss(x: number, y: number): void {
    const boss = this.bossPool.acquire()
    if (!boss) return
    const stats = scaleEnemyStats("boss", this.currentWave)
    boss.spawn({ x, y, ...stats })
  }

  /**
   * Resume path: recreates a saved boss at (x, y). Stats come from the current wave (as in
   * spawnBoss); only hp is overridden with the saved value, clamped to the wave's maxHp.
   * A non-finite or non-positive hp is ignored (corrupt save entry).
   */
  restoreBoss(x: number, y: number, hp: number): void {
    if (!Number.isFinite(hp) || hp <= 0) return
    const boss = this.bossPool.acquire()
    if (!boss) return
    const stats = scaleEnemyStats("boss", this.currentWave)
    boss.spawn({ x, y, ...stats })
    boss.hp = Math.min(hp, boss.maxHp)
  }

  /**
   * Called by RunScene when a projectile kills a boss. Releases boss,
   * fires the death burst, and drops a chest at the boss position.
   */
  /**
   * Called by RunScene after capturing x/y/xp/gold from the boss.
   * RunScene handles XP gem spawning and the run:enemy-killed bridge event
   * so the boss's values are read before this method resets the entity.
   */
  onBossKilled(boss: Boss, x: number, y: number): void {
    if (this.particlesEnabled) this.deathEmitter.explode(32, x, y)
    this.bossPool.release(boss)
    this.dropChest(x, y)
  }

  /** Toggled by RunScene's low-FPS guard to silence the boss death burst. */
  setParticlesEnabled(enabled: boolean): void {
    this.particlesEnabled = enabled
    this.deathEmitter.setVisible(enabled)
  }

  /** Per-frame: move all live bosses toward the player, then open chests in pickup range. */
  update(deltaMs: number): void {
    const all = this.bossPool.all
    const pos = this.player.getWorldPosition()
    for (let i = 0; i < all.length; i++) {
      const boss = all[i]
      if (!boss.alive) continue
      boss.trackTarget(pos.x, pos.y)
      boss.update(deltaMs)
    }

    const heroX = this.player.container.x
    const heroY = this.player.container.y
    const pickupRadiusSq = this.player.pickupRadius * this.player.pickupRadius
    const chests = this.chestPool.all
    for (let i = 0; i < chests.length; i++) {
      const chest = chests[i]
      if (!chest.alive || chest.isOpen) continue
      const dx = heroX - chest.sprite.x
      const dy = heroY - chest.sprite.y
      if (dx * dx + dy * dy <= pickupRadiusSq) this.openChest(chest)
    }
  }

  countAlive(): number {
    return this.bossPool.countAlive()
  }

  /** Expose live boss list so CombatSystem can include them in target search. */
  get allBosses(): readonly Boss[] {
    return this.bossPool.all
  }

  /**
   * Allocation-free iterator over chests on the ground, including one whose open animation is
   * playing. Used by
   * RunScene's heartbeat serializer to avoid per-chest result objects every 7 s.
   */
  forEachAliveChest(cb: (x: number, y: number) => void): void {
    const all = this.chestPool.all
    for (let i = 0; i < all.length; i++) {
      const chest = all[i]
      // alive = rewards not granted yet; an opening chest is restored closed (research R5).
      if (!chest.alive) continue
      cb(chest.sprite.x, chest.sprite.y)
    }
  }

  /**
   * Allocation-free iterator over live bosses with their position and current hp. Used by
   * RunScene's heartbeat serializer so a boss survives a reload.
   */
  forEachAliveBoss(cb: (x: number, y: number, hp: number) => void): void {
    const all = this.bossPool.all
    for (let i = 0; i < all.length; i++) {
      const boss = all[i]
      if (!boss.alive) continue
      cb(boss.sprite.x, boss.sprite.y, boss.hp)
    }
  }

  /** Victory collect: starts opening every closed chest, whatever its distance to the hero. */
  openAllChests(): void {
    const chests = this.chestPool.all
    for (let i = 0; i < chests.length; i++) {
      const chest = chests[i]
      if (chest.alive && !chest.isOpen) this.openChest(chest)
    }
  }

  /**
   * Victory cap: finishes every alive chest immediately. A chest whose open animation is playing
   * has that animation cancelled; either way its rewards are granted exactly once, now.
   */
  completeOpeningNow(): void {
    const chests = this.chestPool.all
    for (let i = 0; i < chests.length; i++) {
      const chest = chests[i]
      if (!chest.alive) continue
      this.scene.tweens.killTweensOf(chest.sprite)
      chest.isOpen = true
      this.grantChestRewards(chest)
    }
  }

  countAliveChests(): number {
    let n = 0
    const all = this.chestPool.all
    for (let i = 0; i < all.length; i++) {
      const chest = all[i]
      if (chest.alive) n++
    }
    return n
  }

  /** Reconstructs a saved chest at the given position (skips the boss-death pop-in tween). */
  spawnChest(x: number, y: number): void {
    const chest = this.chestPool.acquire()
    if (!chest) return
    chest.spawn(x, y)
  }

  /** Releases every alive boss (chests stay). Dev hook for cmd:debug-trigger-victory. */
  releaseBosses(): void {
    this.bossPool.releaseAll()
  }

  releaseAll(): void {
    this.bossPool.releaseAll()
    this.chestPool.releaseAll()
  }

  // ─── Private ─────────────────────────────────────────────────────────────

  /** Starts the open animation of a closed chest; the rewards are granted when it ends. */
  private openChest(chest: Chest): void {
    if (chest.isOpen) return
    // A chest from a boss death may still be playing its pop-in tween.
    this.scene.tweens.killTweensOf(chest.sprite)
    chest.open(() => this.grantChestRewards(chest))
  }

  /**
   * Rolls loot, releases the chest, spills each item and reports the loot through
   * `onLootCollected` (items that `spawnSpilled` refused are granted at once). Runs at most once
   * per chest: a chest that was already finished is no longer alive.
   */
  private grantChestRewards(chest: Chest): void {
    if (!chest.alive) return
    const rewards = rollChestLoot(this.currentWave, true)
    const chestX = chest.sprite.x
    const chestY = chest.sprite.y

    // Release first: the report snapshots the pools, which must no longer hold this chest.
    this.chestPool.release(chest)

    const refusedItems: Item[] = []
    for (const item of rewards.items) {
      if (!this.options.spawnSpilled(chestX, chestY, item)) refusedItems.push(item)
    }
    this.options.onLootCollected({
      items: refusedItems,
      gold: rewards.gold,
      diamonds: rewards.diamonds,
    })
  }

  private dropChest(x: number, y: number): void {
    const chest = this.chestPool.acquire()
    if (!chest) return
    chest.spawn(x, y)

    // Chest pop-in
    chest.sprite.setScale(0.15)
    this.scene.tweens.add({
      targets: chest.sprite,
      scaleX: 1,
      scaleY: 1,
      duration: 340,
      ease: "Back.Out",
    })
  }
}
