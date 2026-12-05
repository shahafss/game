import type * as Phaser from "phaser"
import { nanoid } from "nanoid"
import { ObjectPool } from "@/game/pools/ObjectPool"
import { GearDrop } from "@/game/entities/GearDrop"
import type { ChestPieceContent } from "@/game/util/chestPieceContent"
import { createItem } from "@/data/itemFactory"
import { createRng, deriveSeed } from "@/data/rng"
import type { Rng } from "@/data/rng"
import { gearDropChance, rollGearDrop } from "@/data/loot.rules"
import { materialDropChance, scrollRankOfDrop } from "@/data/materialDrops.rules"
import { gearChanceShare } from "@/data/enemyBehaviour.rules"
import type { EnemyArchetype } from "@/data/enemies.config"
import { LOOT_CULL_MARGIN_PX } from "@/data/groundLoot.config"
import { resolveDropPoint } from "@/data/obstacleCollision.rules"
import type { ObstacleField } from "@/data/obstacleCollision.rules"
import type { Item } from "@/types/item"
import type { DropCurrency } from "@/types/itemArt"
import type { Difficulty } from "@/types/stages"
import type { MaterialCounts, MaterialDropScales, MaterialId } from "@/types/material"
import { toItemId } from "@/types/ids"
import type { DevClaimDebugItemRequest, RunClaim } from "@/types/api"
import type {
  ChestKind,
  GearDropIdentity,
  GearDropKind,
  LootCollectedCallback,
  LootReport,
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
  /** The camera view (`cameras.main`); a grounded drop far outside it is hidden (research R7). */
  view: {
    readonly worldView: {
      readonly x: number
      readonly y: number
      readonly width: number
      readonly height: number
    }
  }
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

/**
 * The identity of a drop a kill (or a DEV next-drop hook) rolls; it is claimed with its own kind
 * (feature 037: credited directly with it when the ground is full).
 */
interface KillDropIdentity extends GearDropIdentity {
  dropKind: "gear" | StoneDropKind | "scroll"
}

/** The counters of the drops rolled so far, one per kind. */
export interface DropIndices {
  nextGearDropIndex: number
  nextStoneDropIndex: number
  nextPurityDropIndex: number
  nextScrollDropIndex: number
}

/**
 * GearDropSystem — manages pooled ground loot dropped by enemies (items, stones, scrolls) and the
 * pieces chests spill (feature 037: also gold piles and diamonds).
 *
 * Drop chances (`gearDropChance`, computed once per run):
 *   Regular enemies → 1 % chance (hard: times the stage's factor)
 *   The rarity of a drop follows the stage's unlock bands (`gearRarityOdds`, feature 026) and its
 *   level is rolled with it (`rollDropLevel`).
 *   Every regular kill also draws twice from the `stoneDrops` stream (feature 011): an
 *   Enhancement Stone, then a Purity Stone, and once from the `scrollDrops` stream (feature 012):
 *   an upgrade scroll. The chances are `materialDropChance(scales, kind, archetype, t, s)` on the
 *   run's stage-based scales.
 *   Feature 015 (FR-022): a mini-boss (`elite`) kill rolls nothing here; its small chest does.
 *   A stone or scroll drop carries no item; a scroll's rank is derived at spawn from the run
 *   seed and the drop's index (`scrollRankOfDrop`), so the picture shows the rank it reports.
 *
 * Pickup flow: `update()` pulls every grounded drop within `player.pickupRadius` toward the
 * hero (radius read each frame, so stat changes apply at once). A pulled drop that reaches
 * `LOOT_COLLECT_RADIUS` is marked collected, reported through `onLootCollected` (RunScene records
 * it in the run ledger and emits `run:loot-collected`, which useGameplaySync applies to the
 * persistent state on the Vue side), then plays a short flash and is released.
 *
 * Identity (research R3, R6): every drop stores its kind, index within the kind and stage time
 * when it is created. Picking up a `gear`, `stone`, `purity` or `scroll` drop reports one claim of
 * that identity. A `chestPiece` (feature 037) is one piece of an opened chest: an item, a material
 * unit, or the gold pile or diamond; picking it up reports one chest claim with its piece and its
 * content. It lands and rests on the ground (feature 025 play-test) until the hero is within the
 * pickup radius. A `display` drop (DEV showcase) and a `debug` drop report no claim.
 *
 * Full ground (feature 037, FR-011): the pool holds at most 60 drops. A kill's drop (or a DEV
 * next-drop hook's) that finds no room is credited at once: one `onLootCollected` report with its
 * claim (the index it already took, so the draw order is unchanged), its content and `direct: true`.
 * A chest piece without room is credited by BossDirector (`spawnChestPiece` only returns false).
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
  private readonly view: GearDropSystemOptions["view"]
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
    this.view = options.view
    this.onLootCollected = options.onLootCollected
    this.runSeed = options.runSeed
    this.dropChance = options.dropChance
    this.nextGearDropIndex = options.initialDropIndices?.nextGearDropIndex ?? 0
    this.stoneDrops = options.stoneDrops
    this.scrollDrops = options.scrollDrops
    this.scales = options.materialDropScales
    this.stageNumber = options.stageNumber
    this.regularDropChance = gearDropChance(options.difficulty, options.stageNumber)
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

  /** The pool's drops (check `alive`); read by the ground tooltip. */
  get drops(): readonly GearDrop[] {
    return this.pool.all
  }

  /**
   * Feature 043: appends the [x, y] of every drop on the ground to `out` from index `count` on, stops
   * when `out` is full and returns the new count. Read-only and allocation-free.
   */
  writeDropPoints(out: Float32Array, count: number): number {
    const all = this.pool.all
    let written = count
    for (let i = 0; i < all.length && written * 2 + 1 < out.length; i++) {
      const drop = all[i]
      if (!drop.alive) continue
      out[written * 2] = drop.sprite.x
      out[written * 2 + 1] = drop.sprite.y
      written++
    }
    return written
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
    // The view bounds plus the culling margin (scalars only: no allocation per frame).
    const worldView = this.view.worldView
    const cullLeft = worldView.x - LOOT_CULL_MARGIN_PX
    const cullRight = worldView.x + worldView.width + LOOT_CULL_MARGIN_PX
    const cullTop = worldView.y - LOOT_CULL_MARGIN_PX
    const cullBottom = worldView.y + worldView.height + LOOT_CULL_MARGIN_PX

    const all = this.pool.all
    for (let i = 0; i < all.length; i++) {
      const drop = all[i]
      if (!drop.alive) continue
      if (drop.state === "spilling" || drop.state === "collected") continue

      const dx = heroX - drop.sprite.x
      const dy = heroY - drop.sprite.y
      const distanceSq = dx * dx + dy * dy

      if (drop.state === "grounded") {
        // A landed chest piece rests first (feature 025 T031); the end-of-round pull skips the rest.
        const isResting = drop.restRemainingMs > 0
        if (isResting) drop.restRemainingMs -= deltaMs
        if (this.victoryPullActive) this.enterVictoryPull(drop, Math.sqrt(distanceSq))
        else if (!isResting && distanceSq <= pickupRadiusSq) drop.startPull()
        else {
          // Still on the ground: far outside the view its glow filter must not run (R7).
          const dropX = drop.sprite.x
          const dropY = drop.sprite.y
          const isOffScreen =
            dropX < cullLeft || dropX > cullRight || dropY < cullTop || dropY > cullBottom
          if (drop.sprite.visible === isOffScreen) drop.sprite.setVisible(!isOffScreen)
          continue
        }
      }
      // A pulled drop is never hidden: a culled one is seen flying in.
      if (!drop.sprite.visible) drop.sprite.setVisible(true)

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
    // Feature 026: a boss never rolls here either; its chest rolls per slot. After this return the
    // archetype is a KillMaterialArchetype (the splitter copy included).
    if (archetype === "elite" || archetype === "boss" || archetype === "splitter") return
    const stage = this.stageNumber
    const gearHit = this.dropChance() < this.regularDropChance * gearChanceShare(archetype)
    const stoneHit =
      this.stoneDrops() < materialDropChance(this.scales, "stone", archetype, stageTimeMs, stage)
    const purityHit =
      this.stoneDrops() < materialDropChance(this.scales, "purity", archetype, stageTimeMs, stage)
    const scrollHit =
      this.scrollDrops() < materialDropChance(this.scales, "scroll", archetype, stageTimeMs, stage)
    // Every draw is made and every index taken before a drop is placed: a drop credited directly
    // on a full ground reports at once, and its report's snapshot must already hold the whole kill
    // (feature 037). -1 = no drop of that kind.
    const gearIndex = gearHit ? this.nextGearDropIndex++ : -1
    const stoneIndex = stoneHit ? this.nextStoneDropIndex++ : -1
    const purityIndex = purityHit ? this.nextPurityDropIndex++ : -1
    const scrollIndex = scrollHit ? this.nextScrollDropIndex++ : -1
    if (gearIndex >= 0) {
      // The contents depend only on the seed and the index.
      this.dropOrCredit(x, y, this.rollDropItem(gearIndex), {
        dropKind: "gear",
        dropIndex: gearIndex,
        stageTimeMs,
      })
    }
    if (stoneIndex >= 0) {
      this.dropOrCredit(x, y, null, { dropKind: "stone", dropIndex: stoneIndex, stageTimeMs })
    }
    if (purityIndex >= 0) {
      this.dropOrCredit(x, y, null, { dropKind: "purity", dropIndex: purityIndex, stageTimeMs })
    }
    if (scrollIndex >= 0) {
      this.dropOrCredit(x, y, null, { dropKind: "scroll", dropIndex: scrollIndex, stageTimeMs })
    }
  }

  /**
   * Allocation-free iterator over uncollected item drops on the ground (`gear` and `debug`). Used
   * by RunScene's heartbeat serializer to avoid per-drop result objects every 7 s. A chest's gear
   * piece is skipped: it is saved by its identity only (`forEachAliveChestPiece`, feature 037).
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
      if (drop.dropKind === "chestPiece") continue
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
   * their content in one `onLootCollected` call, after the pool no longer holds them: the items,
   * the materials, and the gold and diamonds of the remaining chest piles (feature 037, FR-005).
   */
  collectAllNow(): void {
    const remaining: Item[] = []
    const claims: RunClaim[] = []
    const debugItems: DevClaimDebugItemRequest[] = []
    const materials: MaterialCounts = {}
    let gold = 0
    let diamonds = 0
    const all = this.pool.all
    for (let i = 0; i < all.length; i++) {
      const drop = all[i]
      if (!drop.alive || drop.isCollected) continue
      if (drop.dropKind === "display") {
        // A DEV showcase drop counts for nothing; it is only released so the collector sees 0.
        this.pool.release(drop)
        continue
      }
      if (drop.item !== null) {
        remaining.push(drop.item)
        if (drop.dropKind === "debug") debugItems.push(toDebugItem(drop.item))
      } else if (drop.material !== null) {
        materials[drop.material] = (materials[drop.material] ?? 0) + 1
      } else if (drop.currency === "gold") {
        gold += drop.amount
      } else if (drop.currency === "diamonds") {
        diamonds += drop.amount
      } else {
        continue
      }
      const claim = toClaim(drop)
      if (claim !== null) claims.push(claim)
      this.pool.release(drop)
    }
    const hasMaterials = Object.keys(materials).length > 0
    // Nothing at all to report: no item, no material, no gold and no diamonds.
    if (remaining.length === 0 && !hasMaterials && gold === 0 && diamonds === 0) return
    this.onLootCollected({
      claims,
      items: remaining,
      gold,
      diamonds,
      ...(hasMaterials ? { materials } : {}),
      ...(debugItems.length > 0 ? { debugItems } : {}),
    })
  }

  /** Reconstructs a saved drop directly without re-rolling drop chance, keeping its identity. */
  spawnDropFromSave(x: number, y: number, item: Item, identity: GearDropIdentity): void {
    this.spawnDrop(x, y, item, identity, undefined, null, 0, false)
  }

  /**
   * Spawns the next regular `gear` drop of the run exactly at (x, y), without the chance roll and
   * with no random scatter: the counter advances and the item is rolled from the seed, so the
   * server's claim grants the same item. On a full ground it is credited directly, like a kill's
   * drop (feature 037). Dev hook.
   */
  spawnNextRegularDropAt(x: number, y: number, stageTimeMs: number): void {
    const dropIndex = this.nextGearDropIndex++
    this.placeOrCredit(x, y, this.rollDropItem(dropIndex), {
      dropKind: "gear",
      dropIndex,
      stageTimeMs,
    })
  }

  /** Reconstructs a saved stone or Purity drop, keeping its identity (feature 011). */
  spawnStoneDropFromSave(x: number, y: number, identity: GearDropIdentity): void {
    this.spawnDrop(x, y, null, identity, undefined, null, 0, false)
  }

  /**
   * Spawns the run's next stone or Purity drop of `kind` exactly at (x, y), without the chance
   * draw and with no random scatter: the counter advances first, so the pickup sends a real claim,
   * and on a full ground the drop is credited directly with that index (feature 037). Dev hook.
   */
  spawnNextStoneDropAt(x: number, y: number, kind: StoneDropKind, stageTimeMs: number): void {
    const dropIndex = kind === "stone" ? this.nextStoneDropIndex++ : this.nextPurityDropIndex++
    this.placeOrCredit(x, y, null, { dropKind: kind, dropIndex, stageTimeMs })
  }

  /** Reconstructs a saved scroll drop, keeping its identity (feature 012). */
  spawnScrollDropFromSave(x: number, y: number, identity: GearDropIdentity): void {
    this.spawnDrop(x, y, null, identity, undefined, null, 0, false)
  }

  /**
   * Spawns the run's next scroll drop exactly at (x, y), without the chance draw and with no random
   * scatter: the counter advances first, so the pickup sends a real claim, and on a full ground the
   * drop is credited directly with that index (feature 037). Dev hook.
   */
  spawnNextScrollDropAt(x: number, y: number, stageTimeMs: number): void {
    const dropIndex = this.nextScrollDropIndex++
    this.placeOrCredit(x, y, null, { dropKind: "scroll", dropIndex, stageTimeMs })
  }

  /**
   * Spawns a display-only drop of `material` exactly at (x, y), with no random scatter: a grounded
   * `display` drop, so picking it up plays the flash and reports nothing, and no drop counter
   * moves. Dev hook of the loot showcase (feature 025 T029). Such a drop rides the snapshot's
   * `spilledMaterial` list (feature 037: only display drops do).
   */
  spawnDisplayMaterialAt(x: number, y: number, material: MaterialId, stageTimeMs: number): void {
    const drop = this.pool.acquire()
    if (!drop) return
    const point = this.resolvePoint(x, y)
    drop.spawn(point.x, point.y, null, { dropKind: "display", dropIndex: 0, stageTimeMs }, material)
  }

  /**
   * Spawns a DEV-only drop with an explicit item exactly at (x, y). It has the `debug` kind: no
   * claim and the regular counter is untouched; picking it up reports the item in `debugItems`.
   */
  spawnDebugItemAt(x: number, y: number, item: Item, stageTimeMs = 0): void {
    const drop = this.pool.acquire()
    if (!drop) return
    const point = this.resolvePoint(x, y)
    drop.spawn(point.x, point.y, item, { dropKind: "debug", dropIndex: 0, stageTimeMs }, null)
  }

  /**
   * Spawns one chest piece (feature 037, research R4) that flies from (x, y) to a random point
   * `CHEST_SPILL_MIN_DISTANCE`..`CHEST_SPILL_MAX_DISTANCE` away, clamped to the world, and rests
   * `CHEST_SPILL_REST_MS` after it lands. `content` is what it holds (a gold pile's amount already
   * has the gold bonus); `identity` is the piece's (kind `chestPiece`, the chest's index, chest kind
   * and stage time, and the piece). Picking it up claims that piece. Returns false (spawning
   * nothing, reporting nothing) when the drop pool is full: BossDirector credits that piece.
   */
  spawnChestPiece(
    x: number,
    y: number,
    content: ChestPieceContent,
    identity: GearDropIdentity
  ): boolean {
    if (content.kind === "gear") return this.spill(x, y, content.item, identity, null, null, 0)
    if (content.kind === "material") {
      return this.spill(x, y, null, identity, content.material, null, 0)
    }
    return this.spill(x, y, null, identity, null, content.kind, content.amount)
  }

  /**
   * Reconstructs a saved chest piece (feature 037, research R7): grounded, without the rest, with
   * the content the resume rebuilt from the chest's identity. Picking it up claims that piece.
   */
  spawnChestPieceFromSave(
    x: number,
    y: number,
    content: ChestPieceContent,
    identity: GearDropIdentity
  ): void {
    if (content.kind === "gear") {
      this.spawnDrop(x, y, content.item, identity, undefined, null, 0, false)
    } else if (content.kind === "material") {
      this.spawnDrop(x, y, null, identity, content.material, null, 0, false)
    } else {
      this.spawnDrop(x, y, null, identity, undefined, content.kind, content.amount, false)
    }
  }

  /**
   * Allocation-free iterator over uncollected chest pieces (feature 037), for the heartbeat
   * snapshot: only the identity of each piece is saved. A flying one is reported at its landing
   * point.
   */
  forEachAliveChestPiece(
    cb: (
      chestKind: ChestKind,
      chestIndex: number,
      piece: number,
      stageTimeMs: number,
      x: number,
      y: number
    ) => void
  ): void {
    const all = this.pool.all
    for (let i = 0; i < all.length; i++) {
      const drop = all[i]
      if (!drop.alive || drop.isCollected || drop.dropKind !== "chestPiece") continue
      if (drop.state === "spilling") {
        cb(
          drop.chestKind,
          drop.dropIndex,
          drop.piece,
          drop.stageTimeMs,
          drop.landingX,
          drop.landingY
        )
      } else {
        cb(
          drop.chestKind,
          drop.dropIndex,
          drop.piece,
          drop.stageTimeMs,
          drop.sprite.x,
          drop.sprite.y
        )
      }
    }
  }

  /** Reconstructs a saved DEV showcase material: a grounded `display` drop. */
  spawnSpilledMaterialFromSave(
    x: number,
    y: number,
    material: MaterialId,
    identity: GearDropIdentity
  ): void {
    this.spawnDrop(x, y, null, identity, material, null, 0, false)
  }

  /**
   * Allocation-free iterator over uncollected DEV showcase (`display`) materials, for the heartbeat
   * snapshot's `spilledMaterial` entries. A flying one is reported at its landing point.
   */
  forEachAliveSpilledMaterial(
    cb: (
      material: MaterialId,
      chestIndex: number,
      stageTimeMs: number,
      x: number,
      y: number
    ) => void
  ): void {
    const all = this.pool.all
    for (let i = 0; i < all.length; i++) {
      const drop = all[i]
      if (!drop.alive || drop.isCollected || drop.dropKind !== "display") continue
      if (drop.material === null) continue
      if (drop.state === "spilling") {
        cb(drop.material, drop.dropIndex, drop.stageTimeMs, drop.landingX, drop.landingY)
      } else {
        cb(drop.material, drop.dropIndex, drop.stageTimeMs, drop.sprite.x, drop.sprite.y)
      }
    }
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

  /** Flies a new drop from (x, y) to a random point around it (one content: item, material or currency). */
  private spill(
    x: number,
    y: number,
    item: Item | null,
    identity: GearDropIdentity,
    material: MaterialId | null,
    currency: DropCurrency | null,
    amount: number
  ): boolean {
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
    drop.spawn(x, y, item, identity, material, currency, amount)
    drop.startSpill(x, y, landing.x, landing.y, CHEST_SPILL_DURATION_MS)
    return true
  }

  private enterVictoryPull(drop: GearDrop, distance: number): void {
    const requiredSpeed = (distance / VICTORY_PULL_TARGET_MS) * 1000
    drop.startVictoryPull(Math.max(LOOT_MAGNET_SPEED, requiredSpeed))
  }

  /** Marks the drop collected, reports its content, then plays the flash and releases it. */
  private collectDrop(drop: GearDrop): void {
    if (drop.isCollected) return
    // Collected before the report: the report snapshots the pools, which must not hold this drop.
    drop.state = "collected"
    // A DEV showcase drop is only shown: flash, no report.
    if (drop.dropKind !== "display") this.onLootCollected(pickupReport(drop))
    drop.collect(() => this.pool.release(drop))
  }

  /** The item of the k-th `gear` drop: it depends only on the seed and the index. */
  private rollDropItem(dropIndex: number): Item {
    const { baseId, rarity, level } = rollGearDrop(
      createRng(deriveSeed(this.runSeed, "gear:" + dropIndex)).next,
      this.stageNumber
    )
    return createItem({ id: toItemId(nanoid(10)), baseId, rarity, level })
  }

  /**
   * A kill's drop (feature 037, FR-011): placed on the ground with the scatter, or, when the pool
   * is full, credited at once with the index it already took.
   */
  private dropOrCredit(x: number, y: number, item: Item | null, identity: KillDropIdentity): void {
    if (!this.spawnDrop(x, y, item, identity)) this.creditDirectly(item, identity)
  }

  /**
   * A DEV hook's next drop: placed exactly at (x, y) (no scatter), or, when the pool is full,
   * credited at once with the index it already took, like a kill's drop.
   */
  private placeOrCredit(x: number, y: number, item: Item | null, identity: KillDropIdentity): void {
    const drop = this.pool.acquire()
    if (!drop) {
      this.creditDirectly(item, identity)
      return
    }
    const point = this.resolvePoint(x, y)
    drop.spawn(
      point.x,
      point.y,
      item,
      identity,
      item === null ? this.materialAtSpawn(identity.dropKind, identity.dropIndex) : null
    )
  }

  /**
   * Credits a drop that found no room on the ground (feature 037, FR-011, FR-013): one report with
   * its claim and the content it would have shown (the item, or one unit of its material), flagged
   * `direct`. Runs only on a full pool, so its allocations never reach a normal frame.
   */
  private creditDirectly(item: Item | null, identity: KillDropIdentity): void {
    const material =
      item === null ? this.materialAtSpawn(identity.dropKind, identity.dropIndex) : null
    this.onLootCollected({
      claims: [
        { kind: identity.dropKind, index: identity.dropIndex, stageTimeMs: identity.stageTimeMs },
      ],
      items: item === null ? [] : [item],
      gold: 0,
      diamonds: 0,
      ...(material !== null ? { materials: { [material]: 1 } } : {}),
      direct: true,
    })
  }

  /**
   * Places a drop, with a slight scatter unless `scatter` is false (a restored drop lies exactly
   * where it was saved); false (nothing placed) when the pool is full.
   */
  private spawnDrop(
    x: number,
    y: number,
    item: Item | null,
    identity: GearDropIdentity,
    material?: MaterialId,
    currency: DropCurrency | null = null,
    amount = 0,
    scatter = true
  ): boolean {
    const drop = this.pool.acquire()
    if (!drop) return false
    // Slight random scatter so stacked drops are distinguishable
    const offsetX = scatter ? (Math.random() - 0.5) * 24 : 0 // visual-only random
    const offsetY = scatter ? (Math.random() - 0.5) * 24 : 0 // visual-only random
    const point = this.resolvePoint(x + offsetX, y + offsetY)
    drop.spawn(
      point.x,
      point.y,
      item,
      identity,
      item === null
        ? (material ?? this.materialAtSpawn(identity.dropKind, identity.dropIndex))
        : null,
      currency,
      amount
    )
    return true
  }

  /**
   * The material an item-less drop of `dropKind` holds from the moment it spawns; a scroll's rank
   * is rolled from the run seed, the index and the stage, as the server does for the claim.
   */
  private materialAtSpawn(dropKind: GearDropKind, dropIndex: number): MaterialId | null {
    if (dropKind === "stone") return "enhancement_stone"
    if (dropKind === "purity") return "purity_stone"
    if (dropKind === "scroll") {
      return `scroll_${scrollRankOfDrop(this.runSeed, dropIndex, this.stageNumber)}`
    }
    return null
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

/**
 * The claim for a picked-up drop; a display and a debug drop have none. A chest piece names its
 * chest (`chest` or `miniChest`), the chest's index and the piece (feature 037).
 */
const toClaim = (drop: GearDrop): RunClaim | null => {
  const dropKind = drop.dropKind
  if (dropKind === "display" || dropKind === "debug") return null
  if (dropKind === "chestPiece") {
    return {
      kind: drop.chestKind === "boss" ? "chest" : "miniChest",
      index: drop.dropIndex,
      piece: drop.piece,
      stageTimeMs: drop.stageTimeMs,
    }
  }
  return { kind: dropKind, index: drop.dropIndex, stageTimeMs: drop.stageTimeMs }
}

/**
 * What picking up one drop reports: its claim and its one content (the item, one unit of the
 * material, or the gold or diamonds of a chest pile). The material and the currency were fixed at
 * spawn (a scroll's rank included, research R8), so what the player saw is what is reported.
 */
const pickupReport = (drop: GearDrop): LootReport => {
  const claim = toClaim(drop)
  const claims = claim === null ? [] : [claim]
  const item = drop.item
  if (item !== null) {
    return {
      claims,
      items: [item],
      gold: 0,
      diamonds: 0,
      ...(drop.dropKind === "debug" ? { debugItems: [toDebugItem(item)] } : {}),
    }
  }
  const material = drop.material
  return {
    claims,
    items: [],
    gold: drop.currency === "gold" ? drop.amount : 0,
    diamonds: drop.currency === "diamonds" ? drop.amount : 0,
    ...(material !== null ? { materials: { [material]: 1 } } : {}),
  }
}
