import type * as Phaser from "phaser"
import { ObjectPool } from "@/game/pools/ObjectPool"
import { Boss } from "@/game/entities/Boss"
import type { HitListener } from "@/game/entities/HitListener"
import { Chest } from "@/game/entities/Chest"
import { chestPieceContent } from "@/game/util/chestPieceContent"
import type { ChestPieceContent } from "@/game/util/chestPieceContent"
import { chestPieces, rollChestByIdentity } from "@/data/loot.rules"
import { bossStats } from "@/data/enemies.config"
import { resolveDropPoint } from "@/data/obstacleCollision.rules"
import type { ObstacleField } from "@/data/obstacleCollision.rules"
import type { Player } from "@/game/entities/Player"
import type { RunClaim } from "@/types/api"
import type { Difficulty } from "@/types/stages"
import type {
  ChestIdentity,
  ChestKind,
  GearDropIdentity,
  LootCollectedCallback,
  LootReport,
} from "@/types/save"

export interface BossDirectorOptions {
  /**
   * Called only for a chest piece the full drop pool refused (feature 037, FR-012): that piece is
   * credited at once with its claim and content, flagged `direct`. An opening reports nothing
   * else. BossDirector is the only owner of this report (the pool only says it refused).
   */
  onLootCollected: LootCollectedCallback
  /**
   * Spawns one chest piece as a ground drop that flies out of the chest at (x, y) (feature 037);
   * false when the drop pool is full. Picking it up claims that piece.
   */
  spawnChestPiece: (
    x: number,
    y: number,
    content: ChestPieceContent,
    identity: GearDropIdentity
  ) => boolean
  /** The run's seed: the k-th chest is rolled from it and k (research R3). */
  runSeed: string
  /** The run's stage number (1-based); a chest scroll's rank odds depend on it (feature 012). */
  stageNumber: number
  /** The run's difficulty (feature 013): the bosses' count and chests follow it. */
  difficulty: Difficulty
  /**
   * The run's material factor (1 down to 0.1), from the wiring. A chest rolls with it (feature
   * 026): the factor only cuts a chest's materials, never its gear.
   */
  materialFactor: number
  /** Where the chest counter continues on a resumed run. Omitted: it starts at 0. */
  initialChestIndex?: number
  /** Where the mini-boss chest counter continues on a resumed run (feature 015). Omitted: 0. */
  initialMiniChestIndex?: number
}

const BOSS_POOL_CAPACITY = 5
const CHEST_POOL_CAPACITY = 20
const FX_PARTICLE_KEY = "fx_particle"

/**
 * BossDirector — owns Boss and Chest pools for the current run.
 *
 * Responsibilities:
 *   - Spawn the boss of a boss phase on command from RunScene (feature 015: one boss per phase)
 *   - Track boss movement toward the player each frame
 *   - On boss death: fire a death burst, drop a chest
 *   - Each frame, open chests whose position is within the hero's pickup radius: play the open
 *     animation in place, roll the chest and spill every piece (feature 037: nothing is granted at
 *     the opening; each piece is claimed when picked up)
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
  private stageTimeMs = 0
  private readonly options: BossDirectorOptions
  private particlesEnabled = true
  private nextChestIndex: number
  private nextMiniChestIndex: number
  private hitListener: HitListener | null = null
  private goldBonus = 0
  // Feature 021 (FR-014): the stage's obstacle field; null = chests land where they are asked to.
  private obstacles: ObstacleField | null = null
  // Scratch output of resolveDropPoint: no allocation per chest.
  private readonly dropPoint = { x: 0, y: 0 }

  constructor(scene: Phaser.Scene, player: Player, options: BossDirectorOptions) {
    this.options = options
    this.nextChestIndex = options.initialChestIndex ?? 0
    this.nextMiniChestIndex = options.initialMiniChestIndex ?? 0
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

  /**
   * The counter of the mini-boss chests rolled so far; saved in the snapshot so a resume continues
   * it.
   */
  getNextMiniChestIndex(): number {
    return this.nextMiniChestIndex
  }

  /**
   * Drops the small chest of a killed mini-boss at (x, y): the next mini index, the current stage
   * time (set with `setStageTime` before the call). It pops in at 0.6 of a boss chest.
   */
  dropMiniChest(x: number, y: number): void {
    const chest = this.chestPool.acquire()
    if (!chest) return
    const point = this.resolvePoint(x, y)
    chest.spawn(point.x, point.y, {
      chestIndex: this.nextMiniChestIndex++,
      stageTimeMs: this.stageTimeMs,
      chestKind: "mini",
    })
    this.popIn(chest)
  }

  /** Sets the hit listener of every pooled boss, current and future (lifesteal only). */
  setHitListener(listener: HitListener | null): void {
    this.hitListener = listener
    const all = this.bossPool.all
    for (let i = 0; i < all.length; i++) all[i].setHitListener(listener)
  }

  /**
   * The hero's more-gold bonus. A chest's gold pile gets it after the roll (research R4), so the
   * roll itself is unchanged; the server applies the same bonus when it grants the gold piece.
   */
  setGoldBonus(goldBonus: number): void {
    this.goldBonus = goldBonus
  }

  /**
   * The run's current stage time. A boss chest and a debug chest take it as their identity, so
   * the claim names the time the boss died at, not the time it is opened at.
   */
  setStageTime(stageTimeMs: number): void {
    this.stageTimeMs = stageTimeMs
  }

  /**
   * Acquire the boss `bossIndex` (1..3) from the pool and place it at (x, y). Its stats come from
   * `bossStats`: scaled to its boss time, and on hard one boss with double HP.
   */
  spawnBoss(bossIndex: 1 | 2 | 3, x: number, y: number): void {
    const boss = this.bossPool.acquire()
    if (!boss) return
    const stats = bossStats(bossIndex, this.options.stageNumber, this.options.difficulty)
    boss.spawn({ x, y, ...stats })
  }

  /**
   * Resume path: recreates a saved boss at (x, y). Stats come from `bossStats` (as in spawnBoss);
   * only hp is overridden with the saved value, clamped to the boss's maxHp. A non-finite or
   * non-positive hp is ignored (corrupt save entry). Returns whether a boss was restored.
   */
  restoreBoss(bossIndex: 1 | 2 | 3, x: number, y: number, hp: number): boolean {
    if (!Number.isFinite(hp) || hp <= 0) return false
    const boss = this.bossPool.acquire()
    if (!boss) return false
    const stats = bossStats(bossIndex, this.options.stageNumber, this.options.difficulty)
    boss.spawn({ x, y, ...stats })
    boss.hp = Math.min(hp, boss.maxHp)
    return true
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

  /** Expose live boss list so the active skills can include them in target search. */
  get allBosses(): readonly Boss[] {
    return this.bossPool.all
  }

  /**
   * Allocation-free iterator over chests on the ground, including one whose open animation is
   * playing. Used by
   * RunScene's heartbeat serializer to avoid per-chest result objects every 7 s.
   */
  forEachAliveChest(
    cb: (
      x: number,
      y: number,
      chestIndex: number,
      stageTimeMs: number,
      chestKind: ChestKind
    ) => void
  ): void {
    const all = this.chestPool.all
    for (let i = 0; i < all.length; i++) {
      const chest = all[i]
      // alive = rewards not granted yet; an opening chest is restored closed (research R5).
      if (!chest.alive) continue
      cb(chest.sprite.x, chest.sprite.y, chest.chestIndex, chest.stageTimeMs, chest.chestKind)
    }
  }

  /**
   * Feature 043: appends the [x, y] of every chest on the ground to `out` from index `count` on, stops when `out` is full and
   * returns the new count. Read-only and allocation-free; the heal placement keeps clear of them.
   */
  writeChestPoints(out: Float32Array, count: number): number {
    const all = this.chestPool.all
    let written = count
    for (let i = 0; i < all.length && written * 2 + 1 < out.length; i++) {
      const chest = all[i]
      if (!chest.alive) continue
      out[written * 2] = chest.sprite.x
      out[written * 2 + 1] = chest.sprite.y
      written++
    }
    return written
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
   * has that animation cancelled; either way its pieces spill exactly once, now.
   */
  completeOpeningNow(): void {
    const chests = this.chestPool.all
    for (let i = 0; i < chests.length; i++) {
      const chest = chests[i]
      if (!chest.alive) continue
      this.scene.tweens.killTweensOf(chest.sprite)
      chest.isOpen = true
      this.spillChest(chest)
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
   * identity (the counter stays as restored); without one the chest is the next boss chest of
   * the run, at the current stage time (dev hook).
   */
  spawnChest(x: number, y: number, identity?: ChestIdentity): void {
    const chest = this.chestPool.acquire()
    if (!chest) return
    const point = this.resolvePoint(x, y)
    chest.spawn(
      point.x,
      point.y,
      identity ?? {
        chestIndex: this.nextChestIndex++,
        stageTimeMs: this.stageTimeMs,
        chestKind: "boss",
      }
    )
  }

  /** Takes the stage's obstacle field (RunScene; null for looks without obstacles). */
  setObstacles(field: ObstacleField | null): void {
    this.obstacles = field
  }

  /**
   * Moves every unopened chest out of the active obstacles (an arena that gives its obstacles
   * back). A chest that is opening stays where it is.
   */
  resolveObstacles(): void {
    const field = this.obstacles
    if (field === null) return
    const chests = this.chestPool.all
    const point = this.dropPoint
    for (let i = 0; i < chests.length; i++) {
      const chest = chests[i]
      if (!chest.alive || chest.isOpen) continue
      if (resolveDropPoint(field, chest.sprite.x, chest.sprite.y, point)) {
        chest.sprite.setPosition(point.x, point.y)
      }
    }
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

  /** The chest point after the obstacle push-out (the scratch point; the input with no field). */
  private resolvePoint(x: number, y: number): { x: number; y: number } {
    const point = this.dropPoint
    point.x = x
    point.y = y
    if (this.obstacles !== null) resolveDropPoint(this.obstacles, x, y, point)
    return point
  }

  /** Starts the open animation of a closed chest; the pieces spill when it ends. */
  private openChest(chest: Chest): void {
    if (chest.isOpen) return
    // A chest from a boss death may still be playing its pop-in tween.
    this.scene.tweens.killTweensOf(chest.sprite)
    chest.open(() => this.spillChest(chest))
  }

  /**
   * Rolls the chest, releases it and spills every piece (feature 037, FR-001, FR-002): the pieces of
   * `chestPieces` in order, each its own ground drop named by the chest and its position. Nothing
   * is reported at the opening; a piece the full drop pool refuses is credited at once in its own
   * report (FR-012). Runs at most once per chest: a chest that was already spilled is no longer
   * alive.
   */
  private spillChest(chest: Chest): void {
    if (!chest.alive) return
    // The chest keeps the index and stage time it got when its boss died (research R3). Chest
    // index k is boss k + 1's chest; a dev chest beyond the bosses reached is rolled like any
    // chest of its index (feature 026, FR-015), the same rule the server applies.
    const { chestIndex, stageTimeMs, chestKind } = chest
    const claimKind = chestKind === "mini" ? "miniChest" : "chest"
    const pieces = chestPieces(
      rollChestByIdentity(
        this.options.runSeed,
        claimKind,
        chestIndex,
        stageTimeMs,
        this.options.materialFactor,
        this.options.stageNumber
      )
    )
    const chestX = chest.sprite.x
    const chestY = chest.sprite.y

    // Release first: a refused piece's report snapshots the pools, which must not hold this chest.
    this.chestPool.release(chest)

    for (let piece = 0; piece < pieces.length; piece++) {
      const content = chestPieceContent(pieces[piece], this.goldBonus)
      const identity: GearDropIdentity = {
        dropKind: "chestPiece",
        dropIndex: chestIndex,
        chestKind,
        piece,
        stageTimeMs,
      }
      if (this.options.spawnChestPiece(chestX, chestY, content, identity)) continue
      // No room on the ground: the piece is credited now, with its own claim (FR-012).
      this.options.onLootCollected(
        refusedPieceReport({ kind: claimKind, index: chestIndex, piece, stageTimeMs }, content)
      )
    }
  }

  private dropChest(x: number, y: number): void {
    const chest = this.chestPool.acquire()
    if (!chest) return
    const point = this.resolvePoint(x, y)
    chest.spawn(point.x, point.y, {
      chestIndex: this.nextChestIndex++,
      stageTimeMs: this.stageTimeMs,
      chestKind: "boss",
    })

    this.popIn(chest)
  }

  /** Chest pop-in: grows from a speck to its resting scale. */
  private popIn(chest: Chest): void {
    chest.sprite.setScale(0.15)
    this.scene.tweens.add({
      targets: chest.sprite,
      scaleX: chest.baseScale,
      scaleY: chest.baseScale,
      duration: 340,
      ease: "Back.Out",
    })
  }
}

/**
 * The report of a chest piece credited without a ground pickup: its claim, its one content and the
 * `direct` flag, so Vue names it with a pickup line (feature 037, FR-015).
 */
const refusedPieceReport = (claim: RunClaim, content: ChestPieceContent): LootReport => ({
  claims: [claim],
  items: content.kind === "gear" ? [content.item] : [],
  gold: content.kind === "gold" ? content.amount : 0,
  diamonds: content.kind === "diamonds" ? content.amount : 0,
  ...(content.kind === "material" ? { materials: { [content.material]: 1 } } : {}),
  direct: true,
})
