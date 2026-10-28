import type * as Phaser from "phaser"
import { nanoid } from "nanoid"
import { ObjectPool } from "@/game/pools/ObjectPool"
import { Boss } from "@/game/entities/Boss"
import type { HitListener } from "@/game/entities/HitListener"
import { Chest } from "@/game/entities/Chest"
import { createItem } from "@/data/itemFactory"
import { chestMaterials, rollChestLoot } from "@/data/loot.rules"
import { applyGoldBonus } from "@/data/itemOptions.rules"
import { createRng, deriveSeed } from "@/data/rng"
import { effectiveWaveDefinition, scaleEnemyStats } from "@/data/waves.config"
import type { Player } from "@/game/entities/Player"
import { toItemId } from "@/types/ids"
import type { Item } from "@/types/item"
import type { MaterialDropScales } from "@/types/material"
import type { Difficulty } from "@/types/stages"
import type { ChestIdentity, GearDropIdentity, LootCollectedCallback } from "@/types/save"

export interface BossDirectorOptions {
  /**
   * Called after a chest finished opening and was released; reports the chest's one claim, its
   * gold, diamonds and any item that was not spilled.
   */
  onLootCollected: LootCollectedCallback
  /** Spawns a chest item as a ground drop at (x, y); false when the drop pool is full. */
  spawnSpilled: (x: number, y: number, item: Item, identity: GearDropIdentity) => boolean
  /** The run's seed: the k-th chest is rolled from it and k (research R3). */
  runSeed: string
  /** The run's stage number (1-based); a chest scroll's rank odds depend on it (feature 012). */
  stageNumber: number
  /** The run's difficulty (feature 013): the bosses' count and chests follow it. */
  difficulty: Difficulty
  /**
   * True in a run started from a development build (`import.meta.env.DEV`, feature 013, research
   * R13): the test-only chest switch fills a chest that is on a wave without a boss. Omitted: false.
   */
  devRun?: boolean
  /** The run's material chance scales (feature 012), built once per run by the wiring. */
  materialDropScales: MaterialDropScales
  /** Where the chest counter continues on a resumed run. Omitted: it starts at 0. */
  initialChestIndex?: number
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
  private nextChestIndex: number
  private hitListener: HitListener | null = null
  private goldBonus = 0

  constructor(scene: Phaser.Scene, player: Player, options: BossDirectorOptions) {
    this.options = options
    this.nextChestIndex = options.initialChestIndex ?? 0
    this.scene = scene
    this.player = player
    this.bossGroup = scene.physics.add.group()

    this.bossPool = new ObjectPool<Boss>(
      () => {
        const boss = new Boss(scene)
        boss.setHitListener(this.hitListener)
        this.bossGroup.add(boss.sprite)
        return boss
      },
      BOSS_POOL_CAPACITY,
      "BossPool"
    )

    this.chestPool = new ObjectPool<Chest>(() => new Chest(scene), CHEST_POOL_CAPACITY, "ChestPool")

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

  /** The counter of the chests rolled so far; saved in the snapshot so a resume continues it. */
  getNextChestIndex(): number {
    return this.nextChestIndex
  }

  /** Sets the hit listener of every pooled boss, current and future (lifesteal only). */
  setHitListener(listener: HitListener | null): void {
    this.hitListener = listener
    const all = this.bossPool.all
    for (let i = 0; i < all.length; i++) all[i].setHitListener(listener)
  }

  /**
   * The hero's more-gold bonus. Chest gold shown in the run gets it after the roll (research R4),
   * so the roll itself is unchanged; the server applies the same bonus when it grants the claim.
   */
  setGoldBonus(goldBonus: number): void {
    this.goldBonus = goldBonus
  }

  setWave(wave: number): void {
    this.currentWave = wave
  }

  /** Acquire a boss from the pool and place it at (x, y) using wave stats. */
  spawnBoss(x: number, y: number): void {
    const boss = this.bossPool.acquire()
    if (!boss) return
    const stats = scaleEnemyStats("boss", this.currentWave, this.options.stageNumber)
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
    const stats = scaleEnemyStats("boss", this.currentWave, this.options.stageNumber)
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
  forEachAliveChest(cb: (x: number, y: number, chestIndex: number, wave: number) => void): void {
    const all = this.chestPool.all
    for (let i = 0; i < all.length; i++) {
      const chest = all[i]
      // alive = rewards not granted yet; an opening chest is restored closed (research R5).
      if (!chest.alive) continue
      cb(chest.sprite.x, chest.sprite.y, chest.chestIndex, chest.wave)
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

  /**
   * Places a closed chest at (x, y) without the boss-death pop-in tween. A resume passes the saved
   * identity (the counter stays as restored); without one the chest is the next of the run, in
   * the current wave (dev hook).
   */
  spawnChest(x: number, y: number, identity?: ChestIdentity): void {
    const chest = this.chestPool.acquire()
    if (!chest) return
    chest.spawn(x, y, identity ?? { chestIndex: this.nextChestIndex++, wave: this.currentWave })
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
    // The chest keeps the index and wave it got when its boss died (research R3).
    const { chestIndex, wave } = chest
    const chestRng = createRng(deriveSeed(this.options.runSeed, "chest:" + chestIndex))
    const bossCount = effectiveWaveDefinition(
      this.options.stageNumber,
      wave,
      this.options.difficulty
    ).bossCount
    const rewards = rollChestLoot(
      wave,
      chestRng.next,
      this.options.materialDropScales,
      this.options.stageNumber,
      bossCount,
      this.options.devRun === true && bossCount === 0
    )
    const chestX = chest.sprite.x
    const chestY = chest.sprite.y

    // Release first: the report snapshots the pools, which must no longer hold this chest.
    this.chestPool.release(chest)

    const refusedItems: Item[] = []
    for (const roll of rewards.items) {
      const item = createItem({
        id: toItemId(nanoid(10)),
        baseId: roll.baseId,
        rarity: roll.rarity,
        dropOptions: roll.dropOptions,
      })
      const spillIdentity: GearDropIdentity = {
        dropKind: "chestSpill",
        dropIndex: chestIndex,
        wave,
      }
      if (!this.options.spawnSpilled(chestX, chestY, item, spillIdentity)) refusedItems.push(item)
    }
    // The chest's materials (feature 012): its scroll as scroll_<rank> and its stones. The server
    // grants them with the chest claim; the report lists them for the run ledger and the bridge.
    const materials = chestMaterials(rewards)
    this.options.onLootCollected({
      claims: [{ kind: "chest", index: chestIndex, wave }],
      items: refusedItems,
      gold: applyGoldBonus(rewards.gold, this.goldBonus),
      diamonds: rewards.diamonds,
      ...(Object.keys(materials).length > 0 ? { materials } : {}),
    })
  }

  private dropChest(x: number, y: number): void {
    const chest = this.chestPool.acquire()
    if (!chest) return
    chest.spawn(x, y, { chestIndex: this.nextChestIndex++, wave: this.currentWave })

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
