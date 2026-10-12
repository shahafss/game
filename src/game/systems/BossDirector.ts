import type * as Phaser from "phaser"
import { ObjectPool } from "@/game/pools/ObjectPool"
import { Boss } from "@/game/entities/Boss"
import { Chest } from "@/game/entities/Chest"
import { rollChestLoot } from "@/game/systems/LootSystem"
import { phaserBridge } from "@/game/PhaserBridge"
import { scaleEnemyStats } from "@/data/waves.config"
import type { Player } from "@/game/entities/Player"
import type { ChestRewards } from "@/game/systems/LootSystem"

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
 *   - On player touching a chest: play open animation, roll and emit loot
 *   - Accumulate total run loot for the end-of-run summary
 *
 * RunScene wires:
 *   projectiles.group  ↔  bossGroup   (damage boss)
 *   player.container   ↔  bossGroup   (boss hurts player)
 *   player.container   ↔  chestGroup  (open chest)
 */
export class BossDirector {
  readonly bossGroup: Phaser.Physics.Arcade.Group
  readonly chestGroup: Phaser.Physics.Arcade.Group

  private readonly bossPool: ObjectPool<Boss>
  private readonly chestPool: ObjectPool<Chest>
  private readonly deathEmitter: Phaser.GameObjects.Particles.ParticleEmitter

  private readonly scene: Phaser.Scene
  private readonly player: Player
  private currentWave = 1
  private readonly runLoot: ChestRewards = { items: [], gold: 0, diamonds: 0 }
  private particlesEnabled = true

  constructor(scene: Phaser.Scene, player: Player) {
    this.scene = scene
    this.player = player
    this.bossGroup = scene.physics.add.group()
    this.chestGroup = scene.physics.add.group()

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
      () => {
        const chest = new Chest(scene)
        this.chestGroup.add(chest.sprite)
        return chest
      },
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

  /**
   * Called by RunScene when the player overlaps a chest.
   * Triggers the open animation, rolls loot, emits `meta:loot-granted`,
   * and accumulates loot in the run total.
   */
  openChest(chest: Chest): void {
    if (chest.isOpen) return
    const wave = this.currentWave
    chest.open(() => {
      const rewards = rollChestLoot(wave, true)

      // Accumulate for post-run summary
      this.runLoot.items.push(...rewards.items)
      this.runLoot.gold += rewards.gold
      this.runLoot.diamonds += rewards.diamonds

      // Immediately hand the loot to the Vue side via the bridge (applied by useGameplaySync)
      phaserBridge.emit("meta:loot-granted", {
        items: rewards.items,
        gold: rewards.gold,
        diamonds: rewards.diamonds,
      })

      this.chestPool.release(chest)
    })
  }

  /** Per-frame: move all live bosses toward the player. */
  update(deltaMs: number): void {
    const all = this.bossPool.all
    const pos = this.player.getWorldPosition()
    for (let i = 0; i < all.length; i++) {
      const boss = all[i]
      if (!boss.alive) continue
      boss.trackTarget(pos.x, pos.y)
      boss.update(deltaMs)
    }
  }

  countAlive(): number {
    return this.bossPool.countAlive()
  }

  /** Expose live boss list so CombatSystem can include them in target search. */
  get allBosses(): readonly Boss[] {
    return this.bossPool.all
  }

  get totalRunLoot(): Readonly<ChestRewards> {
    return this.runLoot
  }

  /**
   * Allocation-free iterator over closed chests on the ground. Used by
   * RunScene's heartbeat serializer to avoid per-chest result objects every 7 s.
   */
  forEachAliveChest(cb: (x: number, y: number) => void): void {
    const all = this.chestPool.all
    for (let i = 0; i < all.length; i++) {
      const chest = all[i]
      if (!chest.alive || chest.isOpen) continue
      cb(chest.sprite.x, chest.sprite.y)
    }
  }

  countAliveChests(): number {
    let n = 0
    const all = this.chestPool.all
    for (let i = 0; i < all.length; i++) {
      const chest = all[i]
      if (chest.alive && !chest.isOpen) n++
    }
    return n
  }

  /** Reconstructs a saved chest at the given position (skips the boss-death pop-in tween). */
  spawnChest(x: number, y: number): void {
    const chest = this.chestPool.acquire()
    if (!chest) return
    chest.spawn(x, y)
  }

  releaseAll(): void {
    this.bossPool.releaseAll()
    this.chestPool.releaseAll()
  }

  // ─── Private ─────────────────────────────────────────────────────────────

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
