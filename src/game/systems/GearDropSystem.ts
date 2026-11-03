import type * as Phaser from "phaser"
import { nanoid } from "nanoid"
import { ObjectPool } from "@/game/pools/ObjectPool"
import { GearDrop } from "@/game/entities/GearDrop"
import { createItem } from "@/data/itemFactory"
import { createRng, deriveSeed } from "@/data/rng"
import type { Rng } from "@/data/rng"
import { gearDropChance, rollGearDrop } from "@/data/loot.rules"
import { materialDropChance, rollScrollRank } from "@/data/materialDrops.rules"
import { gearChanceShare } from "@/data/enemyBehaviour.rules"
import type { EnemyArchetype } from "@/data/enemies.config"
import { resolveDropPoint } from "@/data/obstacleCollision.rules"
import type { ObstacleField } from "@/data/obstacleCollision.rules"
import type { Item } from "@/types/item"
import type { Difficulty } from "@/types/stages"
import type { MaterialCounts, MaterialDropScales, MaterialId } from "@/types/material"
import { toItemId } from "@/types/ids"
import type { DevClaimDebugItemRequest, RunClaim } from "@/types/api"
import type {
  GearDropIdentity,
  GearDropKind,
  LootCollectedCallback,
  StoneDropKind,
  StoneMaterial,
} from "@/types/save"
import {
  CHEST_SPILL_DURATION_MS,
  CHEST_SPILL_MAX_DISTANCE,
  CHEST_SPILL_MIN_DISTANCE,
  LOOT_COLLECT_RADIUS,
  LOOT_MAGNET_SPEED,
  VICTORY_PULL_TARGET_MS,
} from "@/data/loot.config"

const GEAR_DROP_POOL_CAPACITY = 60

/** What the magnet needs to know about the hero; `Player` satisfies it. */
export interface LootMagnetTarget {
  readonly container: { readonly x: number; readonly y: number }
  readonly pickupRadius: number
}

export interface GearDropSystemOptions {
  player: LootMagnetTarget
  /** World bounds; a spilled drop lands inside them. */
  worldMin: number
  worldMax: number
  /** Called when a drop reaches the hero (before the pickup flash); reports the one item. */
  onLootCollected: LootCollectedCallback
  /** The run's seed: the k-th drop of a kind is rolled from it and k (research R3). */
  runSeed: string
  /** The run's drop-chance stream: decides only whether a kill drops gear. */
  dropChance: Rng
  /**
   * The run's stone stream (feature 011): every non-boss kill draws twice from it, the Enhancement
   * Stone first and then the Purity Stone, whatever the outcome (research R6).
   */
  stoneDrops: Rng
  /**
   * The run's scroll stream (feature 012): every non-boss kill draws once from it, after the gear
   * draw and the two stone draws, whatever the outcome (research R13).
   */
  scrollDrops: Rng
  /** The run's drop chance scales (stage, difficulty and material factor), built once per run. */
  materialDropScales: MaterialDropScales
  /** The run's stage number (1-based); the scroll rank odds and the gear rarity bands depend on it. */
  stageNumber: number
  /** The run's difficulty (feature 013): hard has its own per-kill gear chance (FR-011). */
  difficulty: Difficulty
  /** Where the drop counters continue on a resumed run. Omitted: all start at 0. */
  initialDropIndices?: {
    nextGearDropIndex: number
    nextStoneDropIndex?: number
    nextPurityDropIndex?: number
    nextScrollDropIndex?: number
  }
}

/** The counters of the drops rolled so far, one per kind. */
export interface DropIndices {
  nextGearDropIndex: number
  nextStoneDropIndex: number
  nextPurityDropIndex: number
  nextScrollDropIndex: number
}

/**
 * GearDropSystem — manages pooled ground-loot gems dropped by enemies.
 *
 * Drop chances (`gearDropChance`, computed once per run):
 *   Regular enemies → 1 % chance (hard: times the stage's factor)
 *   The rarity of a drop follows the stage's bands (`gearRarityOdds`, feature 013).
 *   Every regular kill also draws twice from the `stoneDrops` stream (feature 011): an
 *   Enhancement Stone, then a Purity Stone, and once from the `scrollDrops` stream (feature 012):
 *   an upgrade scroll. The chances are `materialDropChance(scales, kind, archetype, t, s)` on the
 *   run's stage-based scales.
 *   Feature 015 (FR-022): a mini-boss (`elite`) kill rolls nothing here; its small chest does.
 *   A stone or scroll drop carries no item; a scroll's rank is derived on pickup from the run
 *   seed and the drop's index.
 *
 * Pickup flow: `update()` pulls every grounded drop within `player.pickupRadius` toward the
 * hero (radius read each frame, so stat changes apply at once). A pulled drop that reaches
 * `LOOT_COLLECT_RADIUS` is marked collected, reported through `onLootCollected` (RunScene records
 * it in the run ledger and emits `run:loot-collected`, which useGameplaySync applies to the
 * persistent state on the Vue side), then plays a short flash and is released.
 *
 * Identity (research R3, R6): every drop stores its kind, index within the kind and stage time
 * when it is created. Picking up a `gear`, `stone`, `purity` or `scroll` drop reports one claim of
 * that identity; a `chestSpill` is visual only (its chest claim already granted it), so it reports no claim and
 * is pulled to the hero as soon as it lands, without waiting for the pickup radius.
 *
 * Victory: `startVictoryPull()` pulls everything regardless of radius; `collectAllNow()` is the
 * time-cap fallback.
 *
 * Cleanup: `releaseAll()` is called in RunScene.teardown() to reset every
 * drop (kills tweens, hides sprites, returns instances to the pool).
 */
export class GearDropSystem {
  private readonly pool: ObjectPool<GearDrop>

  private readonly player: LootMagnetTarget
  private readonly worldMin: number
  private readonly worldMax: number
  private readonly onLootCollected: LootCollectedCallback
  private readonly runSeed: string
  private readonly dropChance: Rng
  private readonly stoneDrops: Rng
  private readonly scrollDrops: Rng
  private readonly scales: MaterialDropScales
  private readonly stageNumber: number
  private readonly regularDropChance: number
  private nextGearDropIndex: number
  private nextStoneDropIndex: number
  private nextPurityDropIndex: number
  private nextScrollDropIndex: number
  /** Set by startVictoryPull(): every grounded drop (also one that lands later) is pulled. */
  private victoryPullActive = false
  // Feature 021 (FR-014): the stage's obstacle field; null = drops land where they are asked to.
  private obstacles: ObstacleField | null = null
  // Scratch output of resolveDropPoint: no allocation per drop.
  private readonly dropPoint = { x: 0, y: 0 }

  constructor(scene: Phaser.Scene, options: GearDropSystemOptions) {
    this.player = options.player
    this.worldMin = options.worldMin
    this.worldMax = options.worldMax
    this.onLootCollected = options.onLootCollected
    this.runSeed = options.runSeed
    this.dropChance = options.dropChance
    this.nextGearDropIndex = options.initialDropIndices?.nextGearDropIndex ?? 0
    this.stoneDrops = options.stoneDrops
    this.scrollDrops = options.scrollDrops
    this.scales = options.materialDropScales
    this.stageNumber = options.stageNumber
    this.regularDropChance = gearDropChance(false, options.difficulty, options.stageNumber)
    // A snapshot saved before feature 011 has no stone counters.
    this.nextStoneDropIndex = options.initialDropIndices?.nextStoneDropIndex ?? 0
    this.nextPurityDropIndex = options.initialDropIndices?.nextPurityDropIndex ?? 0
    // A snapshot saved before feature 012 has no scroll counter.
    this.nextScrollDropIndex = options.initialDropIndices?.nextScrollDropIndex ?? 0
    this.pool = new ObjectPool<GearDrop>(
      () => new GearDrop(scene),
      GEAR_DROP_POOL_CAPACITY,
      "GearDropPool"
    )
  }

  /**
   * Per-frame update, allocation-free. Grounded drops inside the pickup radius start homing;
   * pulled drops move toward the hero and are collected on arrival. Spilling drops are skipped.
   */
  update(deltaMs: number): void {
    const deltaSeconds = deltaMs / 1000
    const heroX = this.player.container.x
    const heroY = this.player.container.y
    const pickupRadius = this.player.pickupRadius
    const pickupRadiusSq = pickupRadius * pickupRadius
    const collectRadiusSq = LOOT_COLLECT_RADIUS * LOOT_COLLECT_RADIUS

    const all = this.pool.all
    for (let i = 0; i < all.length; i++) {
      const drop = all[i]
      if (!drop.alive) continue
      if (drop.state === "spilling" || drop.state === "collected") continue

      const dx = heroX - drop.sprite.x
      const dy = heroY - drop.sprite.y
      const distanceSq = dx * dx + dy * dy

      if (drop.state === "grounded") {
        if (this.victoryPullActive) this.enterVictoryPull(drop, Math.sqrt(distanceSq))
        else if (drop.dropKind === "chestSpill" || distanceSq <= pickupRadiusSq) drop.startPull()
        else continue
      }

      if (distanceSq <= collectRadiusSq) {
        this.collectDrop(drop)
        continue
      }

      // Steer directly toward the hero — no allocation, no tween overhead. The step never
      // exceeds the remaining distance, so a fast drop snaps onto the hero instead of
      // overshooting and oscillating around it.
      const distance = Math.sqrt(distanceSq)
      const step = drop.pullSpeed * deltaSeconds
      if (step >= distance) {
        drop.sprite.x = heroX
        drop.sprite.y = heroY
        this.collectDrop(drop)
        continue
      }
      const stepOverDistance = step / distance
      drop.sprite.x += dx * stepOverDistance
      drop.sprite.y += dy * stepOverDistance
    }
  }

  /** The counters of the drops rolled so far; saved in the snapshot so a resume continues them. */
  getDropIndices(): DropIndices {
    return {
      nextGearDropIndex: this.nextGearDropIndex,
      nextStoneDropIndex: this.nextStoneDropIndex,
      nextPurityDropIndex: this.nextPurityDropIndex,
      nextScrollDropIndex: this.nextScrollDropIndex,
    }
  }

  /**
   * Roll the drops of one regular kill and spawn them. Called by RunScene inside `onEnemyKilled()`
   * with the enemy's world position, archetype and the stage time of the kill. Draw order: one
   * number from `dropChance` (gear), then two from `stoneDrops` (the stone, then the Purity
   * Stone), then one from `scrollDrops`. All four are always drawn, so each stream's position
   * depends only on the number of regular kills. Bosses never come here (their chest rolls the
   * materials, BossDirector), and neither does a mini-boss (`elite`): its small chest does
   * (feature 015, FR-022), so none of the streams moves for it. A splitter rolls nothing either:
   * its three copies carry the family's drops, each with 1/3 of the gear chance and the copy
   * weight of the materials (feature 016, FR-017, research R10).
   */
  tryDropFromEnemy(x: number, y: number, archetype: EnemyArchetype, stageTimeMs: number): void {
    if (archetype === "elite" || archetype === "splitter") return
    if (this.dropChance() < this.regularDropChance * gearChanceShare(archetype)) {
      // The contents depend only on the seed and the index.
      const dropIndex = this.nextGearDropIndex++
      this.spawnDrop(x, y, this.rollDropItem(dropIndex), { dropKind: "gear", dropIndex, stageTimeMs })
    }

    const stage = this.stageNumber
    const stoneHit =
      this.stoneDrops() < materialDropChance(this.scales, "stone", archetype, stageTimeMs, stage)
    const purityHit =
      this.stoneDrops() < materialDropChance(this.scales, "purity", archetype, stageTimeMs, stage)
    const scrollHit =
      this.scrollDrops() < materialDropChance(this.scales, "scroll", archetype, stageTimeMs, stage)
    if (stoneHit) {
      this.spawnDrop(x, y, null, {
        dropKind: "stone",
        dropIndex: this.nextStoneDropIndex++,
        stageTimeMs,
      })
    }
    if (purityHit) {
      this.spawnDrop(x, y, null, {
        dropKind: "purity",
        dropIndex: this.nextPurityDropIndex++,
        stageTimeMs,
      })
    }
    if (scrollHit) {
      this.spawnDrop(x, y, null, {
        dropKind: "scroll",
        dropIndex: this.nextScrollDropIndex++,
        stageTimeMs,
      })
    }
  }

  /**
   * Allocation-free iterator over uncollected drops on the ground. Used by
   * RunScene's heartbeat serializer to avoid per-drop result objects every 7 s.
   */
  forEachAliveDrop(
    cb: (
      item: Item,
      x: number,
      y: number,
      dropKind: GearDropKind,
      dropIndex: number,
      stageTimeMs: number
    ) => void
  ): void {
    const all = this.pool.all
    for (let i = 0; i < all.length; i++) {
      const drop = all[i]
      if (!drop.alive || drop.isCollected || drop.item === null) continue
      // A spilling drop is saved where it will land.
      if (drop.state === "spilling") {
        cb(drop.item, drop.landingX, drop.landingY, drop.dropKind, drop.dropIndex, drop.stageTimeMs)
      } else {
        cb(drop.item, drop.sprite.x, drop.sprite.y, drop.dropKind, drop.dropIndex, drop.stageTimeMs)
      }
    }
  }

  /**
   * Allocation-free iterator over uncollected stone and Purity Stone drops (feature 011), for the
   * heartbeat snapshot. They have no item, so `forEachAliveDrop` skips them.
   */
  forEachAliveStoneDrop(
    cb: (
      material: StoneMaterial,
      x: number,
      y: number,
      dropKind: StoneDropKind,
      dropIndex: number,
      stageTimeMs: number
    ) => void
  ): void {
    const all = this.pool.all
    for (let i = 0; i < all.length; i++) {
      const drop = all[i]
      if (!drop.alive || drop.isCollected || !drop.isStone) continue
      const dropKind = drop.dropKind as StoneDropKind
      cb(
        dropKind === "purity" ? "purityStone" : "enhancementStone",
        drop.sprite.x,
        drop.sprite.y,
        dropKind,
        drop.dropIndex,
        drop.stageTimeMs
      )
    }
  }

  /**
   * Allocation-free iterator over uncollected scroll drops (feature 012), for the heartbeat
   * snapshot. They have no item, so `forEachAliveDrop` skips them.
   */
  forEachAliveScrollDrop(
    cb: (x: number, y: number, dropIndex: number, stageTimeMs: number) => void
  ): void {
    const all = this.pool.all
    for (let i = 0; i < all.length; i++) {
      const drop = all[i]
      if (!drop.alive || drop.isCollected || drop.dropKind !== "scroll") continue
      cb(drop.sprite.x, drop.sprite.y, drop.dropIndex, drop.stageTimeMs)
    }
  }

  countAlive(): number {
    let n = 0
    const all = this.pool.all
    for (let i = 0; i < all.length; i++) {
      const drop = all[i]
      if (drop.alive && !drop.isCollected) n++
    }
    return n
  }

  /**
   * Victory collect: pulls every drop to the hero regardless of radius, at
   * `max(LOOT_MAGNET_SPEED, distance / VICTORY_PULL_TARGET_MS)` so far drops still arrive in time.
   * Drops that are still spilling (or spawn later) join when they land.
   */
  startVictoryPull(): void {
    this.victoryPullActive = true
    const heroX = this.player.container.x
    const heroY = this.player.container.y
    const all = this.pool.all
    for (let i = 0; i < all.length; i++) {
      const drop = all[i]
      if (!drop.alive) continue
      if (drop.state !== "grounded" && drop.state !== "pulled") continue
      this.enterVictoryPull(drop, Math.hypot(heroX - drop.sprite.x, heroY - drop.sprite.y))
    }
  }

  /**
   * Victory cap: releases every remaining drop at once (spilling ones included) and reports all
   * their items in one `onLootCollected` call, after the pool no longer holds them.
   */
  collectAllNow(): void {
    const remaining: Item[] = []
    const claims: RunClaim[] = []
    const debugItems: DevClaimDebugItemRequest[] = []
    const materials: MaterialCounts = {}
    const all = this.pool.all
    for (let i = 0; i < all.length; i++) {
      const drop = all[i]
      if (!drop.alive || drop.isCollected) continue
      if (drop.item !== null) {
        remaining.push(drop.item)
        if (drop.dropKind === "debug") debugItems.push(toDebugItem(drop.item))
      } else {
        const material = this.materialOf(drop)
        if (material === null) continue
        materials[material] = (materials[material] ?? 0) + 1
      }
      const claim = toClaim(drop)
      if (claim !== null) claims.push(claim)
      this.pool.release(drop)
    }
    const hasMaterials = Object.keys(materials).length > 0
    if (remaining.length === 0 && !hasMaterials) return
    this.onLootCollected({
      claims,
      items: remaining,
      gold: 0,
      diamonds: 0,
      ...(hasMaterials ? { materials } : {}),
      ...(debugItems.length > 0 ? { debugItems } : {}),
    })
  }

  /** Reconstructs a saved drop directly without re-rolling drop chance, keeping its identity. */
  spawnDropFromSave(x: number, y: number, item: Item, identity: GearDropIdentity): void {
    this.spawnDrop(x, y, item, identity)
  }

  /**
   * Spawns the next regular `gear` drop of the run exactly at (x, y), without the chance roll and
   * with no random scatter: the counter advances and the item is rolled from the seed, so the
   * server's claim grants the same item. Dev hook.
   */
  spawnNextRegularDropAt(x: number, y: number, stageTimeMs: number): void {
    const dropIndex = this.nextGearDropIndex++
    const drop = this.pool.acquire()
    if (!drop) return
    const point = this.resolvePoint(x, y)
    drop.spawn(point.x, point.y, this.rollDropItem(dropIndex), {
      dropKind: "gear",
      dropIndex,
      stageTimeMs,
    })
  }

  /** Reconstructs a saved stone or Purity drop, keeping its identity (feature 011). */
  spawnStoneDropFromSave(x: number, y: number, identity: GearDropIdentity): void {
    this.spawnDrop(x, y, null, identity)
  }

  /**
   * Spawns the run's next stone or Purity drop of `kind` exactly at (x, y), without the chance
   * draw and with no random scatter: the counter advances, so the pickup sends a real claim.
   * Dev hook.
   */
  spawnNextStoneDropAt(x: number, y: number, kind: StoneDropKind, stageTimeMs: number): void {
    const drop = this.pool.acquire()
    if (!drop) return
    const dropIndex = kind === "stone" ? this.nextStoneDropIndex++ : this.nextPurityDropIndex++
    const point = this.resolvePoint(x, y)
    drop.spawn(point.x, point.y, null, { dropKind: kind, dropIndex, stageTimeMs })
  }

  /** Reconstructs a saved scroll drop, keeping its identity (feature 012). */
  spawnScrollDropFromSave(x: number, y: number, identity: GearDropIdentity): void {
    this.spawnDrop(x, y, null, identity)
  }

  /**
   * Spawns the run's next scroll drop exactly at (x, y), without the chance draw and with no random
   * scatter: the counter advances, so the pickup sends a real claim. Dev hook.
   */
  spawnNextScrollDropAt(x: number, y: number, stageTimeMs: number): void {
    const drop = this.pool.acquire()
    if (!drop) return
    const point = this.resolvePoint(x, y)
    drop.spawn(point.x, point.y, null, {
      dropKind: "scroll",
      dropIndex: this.nextScrollDropIndex++,
      stageTimeMs,
    })
  }

  /**
   * Spawns a DEV-only drop with an explicit item exactly at (x, y). It has the `debug` kind: no
   * claim and the regular counter is untouched; picking it up reports the item in `debugItems`.
   */
  spawnDebugItemAt(x: number, y: number, item: Item, stageTimeMs = 0): void {
    const drop = this.pool.acquire()
    if (!drop) return
    const point = this.resolvePoint(x, y)
    drop.spawn(point.x, point.y, item, { dropKind: "debug", dropIndex: 0, stageTimeMs })
  }

  /**
   * Spawns a chest item that flies from (x, y) to a random point `CHEST_SPILL_MIN_DISTANCE`..
   * `CHEST_SPILL_MAX_DISTANCE` away, clamped to the world. `identity` is the chest's (kind
   * `chestSpill`, the chest's index and stageTimeMs). Returns false (spawning nothing) when the drop
   * pool is full.
   */
  spawnSpilled(x: number, y: number, item: Item, identity: GearDropIdentity): boolean {
    const drop = this.pool.acquire()
    if (!drop) return false
    const angle = Math.random() * Math.PI * 2 // visual-only random
    const distance =
      CHEST_SPILL_MIN_DISTANCE +
      Math.random() * (CHEST_SPILL_MAX_DISTANCE - CHEST_SPILL_MIN_DISTANCE) // visual-only random
    const landingX = Math.min(
      this.worldMax,
      Math.max(this.worldMin, x + Math.cos(angle) * distance)
    )
    const landingY = Math.min(
      this.worldMax,
      Math.max(this.worldMin, y + Math.sin(angle) * distance)
    )
    // The landing point is resolved before the flight starts: a chest next to a rock never spills
    // an item into it (feature 021, FR-014).
    const landing = this.resolvePoint(landingX, landingY)
    drop.spawn(x, y, item, identity)
    drop.startSpill(x, y, landing.x, landing.y, CHEST_SPILL_DURATION_MS)
    return true
  }

  /** Takes the stage's obstacle field (RunScene; null for looks without obstacles). */
  setObstacles(field: ObstacleField | null): void {
    this.obstacles = field
  }

  /**
   * Moves every alive drop out of the active obstacles (an arena that gives its obstacles back).
   * A spilling drop is skipped: its tween would overwrite the move, and its landing point is
   * already resolved.
   */
  resolveObstacles(): void {
    const field = this.obstacles
    if (field === null) return
    const all = this.pool.all
    const point = this.dropPoint
    for (let i = 0; i < all.length; i++) {
      const drop = all[i]
      if (!drop.alive || drop.state === "spilling" || drop.state === "collected") continue
      if (resolveDropPoint(field, drop.sprite.x, drop.sprite.y, point)) {
        drop.moveTo(point.x, point.y)
      }
    }
  }

  /** Release all active drops (kills tweens, hides sprites). Called on teardown. */
  releaseAll(): void {
    this.pool.releaseAll()
  }

  // ─── Private ─────────────────────────────────────────────────────────────

  private enterVictoryPull(drop: GearDrop, distance: number): void {
    const requiredSpeed = (distance / VICTORY_PULL_TARGET_MS) * 1000
    drop.startVictoryPull(Math.max(LOOT_MAGNET_SPEED, requiredSpeed))
  }

  /** Marks the drop collected, reports its item, then plays the flash and releases it. */
  private collectDrop(drop: GearDrop): void {
    const item = drop.item
    if (drop.isCollected) return
    // Collected before the report: the report snapshots the pools, which must not hold this drop.
    drop.state = "collected"
    const claim = toClaim(drop)
    if (item === null) {
      // A stone, a Purity Stone or a scroll: no item, one material of its kind (and rank).
      const material = this.materialOf(drop)
      this.onLootCollected({
        claims: claim === null ? [] : [claim],
        items: [],
        gold: 0,
        diamonds: 0,
        ...(material !== null ? { materials: { [material]: 1 } } : {}),
      })
    } else {
      this.onLootCollected({
        claims: claim === null ? [] : [claim],
        items: [item],
        gold: 0,
        diamonds: 0,
        ...(drop.dropKind === "debug" ? { debugItems: [toDebugItem(item)] } : {}),
      })
    }
    drop.collect(() => this.pool.release(drop))
  }

  /**
   * The material a picked-up drop without an item holds, or null for any other drop. A scroll's
   * rank is drawn here, once per pickup, from the run seed and the drop's index (research R9): the
   * server derives the same rank when it grants the claim.
   */
  private materialOf(drop: GearDrop): MaterialId | null {
    if (drop.dropKind === "stone") return "enhancement_stone"
    if (drop.dropKind === "purity") return "purity_stone"
    if (drop.dropKind === "scroll") {
      const rank = rollScrollRank(
        createRng(deriveSeed(this.runSeed, "scroll:" + drop.dropIndex)).next,
        this.stageNumber
      )
      return `scroll_${rank}`
    }
    return null
  }

  /** The item of the k-th `gear` drop: it depends only on the seed and the index. */
  private rollDropItem(dropIndex: number): Item {
    const { baseId, rarity } = rollGearDrop(
      createRng(deriveSeed(this.runSeed, "gear:" + dropIndex)).next,
      this.stageNumber
    )
    return createItem({ id: toItemId(nanoid(10)), baseId, rarity })
  }

  private spawnDrop(x: number, y: number, item: Item | null, identity: GearDropIdentity): void {
    const drop = this.pool.acquire()
    if (!drop) return
    // Slight random scatter so stacked drops are distinguishable
    const offsetX = (Math.random() - 0.5) * 24 // visual-only random
    const offsetY = (Math.random() - 0.5) * 24 // visual-only random
    const point = this.resolvePoint(x + offsetX, y + offsetY)
    drop.spawn(point.x, point.y, item, identity)
  }

  /** The drop point after the obstacle push-out (the scratch point; the input with no field). */
  private resolvePoint(x: number, y: number): { x: number; y: number } {
    const point = this.dropPoint
    point.x = x
    point.y = y
    if (this.obstacles !== null) resolveDropPoint(this.obstacles, x, y, point)
    return point
  }
}

const toDebugItem = (item: Item): DevClaimDebugItemRequest => ({
  baseId: item.baseId,
  rarity: item.rarity,
})

/** The claim for a picked-up drop; a chest spill and a debug drop have none. */
const toClaim = (drop: GearDrop): RunClaim | null =>
  drop.dropKind === "chestSpill" || drop.dropKind === "debug"
    ? null
    : { kind: drop.dropKind, index: drop.dropIndex, stageTimeMs: drop.stageTimeMs }
