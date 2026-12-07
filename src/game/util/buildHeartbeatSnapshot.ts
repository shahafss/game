import type {
  ChestKind,
  MidRunSnapshot,
  EnemySnapshot,
  GearDropKind,
  LootSnapshot,
  StoneDropKind,
  StoneMaterial,
  RunLootSnapshot,
  HealLootSnapshot,
  SkillChestLootSnapshot,
} from "@/types/save"
import type { EnemyArchetype } from "@/data/enemies.config"
import { SNAPSHOT_MAX_GEMS, SNAPSHOT_MAX_REGULAR_ENEMIES } from "@/data/crowd.config"
import type { StageId } from "@/types/ids"
import type { Difficulty, StagePhase } from "@/types/stages"
import type { EquippedWeaponInfo } from "@/types/events"
import type { Item } from "@/types/item"
import type { MaterialId } from "@/types/material"
import type { ActiveSkillId } from "@/types/skills"

/**
 * Context object passed to buildHeartbeatSnapshot.
 * Each field uses the minimal structural type the builder actually reads
 * so real objects and test stubs both satisfy the interface.
 */
export interface HeartbeatSnapshotContext {
  stageId: StageId
  difficulty: Difficulty
  elapsedTime: number
  runGold: number
  /** Gold of the kill coin piles on the ground or flying (feature 037 Revision 2, FR-026). */
  coinGold: number
  /** Gold of the gold-giving kills since the last pile (feature 037 Revision 2, FR-026). */
  purseGold: number
  currentWeaponInfo: EquippedWeaponInfo | null

  player: {
    hp: number
    getWorldPosition(): { x: number; y: number }
  }

  levelUpDir: {
    getCurrentXp(): number
    getCurrentLevel(): number
    getActiveUpgradesSnapshot(): string[]
    getPendingChoiceKeys(): string[] | null
  }

  /** The stage clock and the regular stream position (feature 015). */
  stageDir: {
    stageTimeMs: number
    phase: StagePhase
    bossIndex: number
    bossesKilled: number
    spawnedRegular: number
    /** Featured entries already forced into the stream (feature 016, research R4). */
    forcedEntryCount: number
  }

  /** Where the arena is; saved with a boss fight so a resume can close it again. */
  arena: {
    centreX: number
    centreY: number
  }

  /** Kills of the run (display only) and the timeline events fired so far. */
  kills: number
  firedEventCount: number

  enemies: {
    all: ReadonlyArray<{
      alive: boolean
      archetypeId: string
      isElite: boolean
      sprite: { x: number; y: number }
      hp: number
      /** Spawn-time strength, saved for every enemy so a resume restores it (feature 038, FR-010). */
      maxHp: number
      damage: number
      moveSpeed: number
      /** Written for a splitter copy only (feature 016). */
      xpValue?: number
      goldValue?: number
    }>
  }

  xpSystem: {
    forEachAliveGem(cb: (x: number, y: number, value: number) => void): void
  }

  gearDrops: {
    getDropIndices(): {
      nextGearDropIndex: number
      nextStoneDropIndex: number
      nextPurityDropIndex: number
      nextScrollDropIndex: number
    }
    forEachAliveDrop(
      cb: (
        item: Item,
        x: number,
        y: number,
        dropKind: GearDropKind,
        dropIndex: number,
        stageTimeMs: number
      ) => void
    ): void
    forEachAliveStoneDrop(
      cb: (
        material: StoneMaterial,
        x: number,
        y: number,
        dropKind: StoneDropKind,
        dropIndex: number,
        stageTimeMs: number
      ) => void
    ): void
    forEachAliveScrollDrop(
      cb: (x: number, y: number, dropIndex: number, stageTimeMs: number) => void
    ): void
    forEachAliveSpilledMaterial(
      cb: (
        material: MaterialId,
        chestIndex: number,
        stageTimeMs: number,
        x: number,
        y: number
      ) => void
    ): void
    /** Unpicked chest pieces, saved by identity only (feature 037). */
    forEachAliveChestPiece(
      cb: (
        chestKind: ChestKind,
        chestIndex: number,
        piece: number,
        stageTimeMs: number,
        x: number,
        y: number
      ) => void
    ): void
  }

  bossDir: {
    getNextChestIndex(): number
    getNextMiniChestIndex(): number
    forEachAliveChest(
      cb: (
        x: number,
        y: number,
        chestIndex: number,
        stageTimeMs: number,
        chestKind: ChestKind
      ) => void
    ): void
    forEachAliveBoss(cb: (x: number, y: number, hp: number) => void): void
  }

  /** Skill chests on the ground (feature 028); the one being opened is already gone. */
  skillChests: {
    snapshot(): ReadonlyArray<SkillChestLootSnapshot>
  }

  /** Healing pickups on the ground (feature 043). */
  healPickups: {
    snapshot(): ReadonlyArray<HealLootSnapshot>
  }

  ledger: {
    toSnapshot(): RunLootSnapshot
  }

  runRandom: {
    snapshot(): MidRunSnapshot["rngState"]
  }

  /** The special skill's remaining cooldown, the full one while held (feature 038, FR-008). */
  specialSkills: {
    readonly savedCooldownMs: number
  }

  /** Each active skill's progress toward its next cast (feature 038, FR-009). */
  activeSkills: {
    forEachCooldown(callback: (skillId: ActiveSkillId, progressMs: number) => void): void
  }
}

/**
 * Reusable buffers of the nearest-enemy selection (feature 015 T030, research R12), so a heartbeat
 * allocates no index or distance array. `distances` is indexed like `enemies.all`; `order` lists
 * the candidate indices. Both grow only when the pool is larger than the capacity given.
 */
export interface SnapshotScratch {
  distances: Float64Array
  order: Int32Array
}

export const createSnapshotScratch = (capacity: number): SnapshotScratch => ({
  distances: new Float64Array(capacity),
  order: new Int32Array(capacity),
})

/** What a snapshot keeps. Tests pass small values; the game uses the crowd.config constants. */
export interface SnapshotLimits {
  maxRegularEnemies: number
  maxGems: number
  scratch?: SnapshotScratch
}

const sharedScratch = createSnapshotScratch(0)

const DEFAULT_LIMITS: SnapshotLimits = {
  maxRegularEnemies: SNAPSHOT_MAX_REGULAR_ENEMIES,
  maxGems: SNAPSHOT_MAX_GEMS,
}

/**
 * Quickselect: reorders `order[0, count)` so the first `keep` entries have the smallest
 * `distances[...]`. In place, no allocation.
 */
const selectNearest = (
  order: Int32Array,
  distances: Float64Array,
  count: number,
  keep: number
): void => {
  const target = keep - 1
  let low = 0
  let high = count - 1
  while (low < high) {
    const pivot = distances[order[(low + high) >> 1]]
    let left = low
    let right = high
    while (left <= right) {
      while (distances[order[left]] < pivot) left++
      while (distances[order[right]] > pivot) right--
      if (left <= right) {
        const swapped = order[left]
        order[left] = order[right]
        order[right] = swapped
        left++
        right--
      }
    }
    if (target <= right) high = right
    else if (target >= left) low = left
    else return
  }
}

/**
 * Pure function that builds a MidRunSnapshot from a snapshot context.
 * Extracted from RunScene.saveHeartbeatSnapshot so it can be unit-tested
 * in isolation without booting a real Phaser scene.
 * Bosses live in BossDirector's own pool, so they are appended to `enemies` (archetype "boss")
 * after the regular enemies.
 *
 * Size caps (FR-040): at most `maxRegularEnemies` regular enemies are saved, nearest to the hero
 * first (selection runs only when more are alive); every mini-boss and boss is always saved. At
 * most `maxGems` gems are saved; the XP of the rest is summed into the last saved gem.
 */
export const buildHeartbeatSnapshot = (
  ctx: HeartbeatSnapshotContext,
  limits: SnapshotLimits = DEFAULT_LIMITS
): MidRunSnapshot => {
  const enemies: EnemySnapshot[] = []
  const allEnemies = ctx.enemies.all
  const heroPosition = ctx.player.getWorldPosition()

  let aliveRegularCount = 0
  for (let i = 0; i < allEnemies.length; i++) {
    const enemy = allEnemies[i]
    if (enemy.alive && !enemy.isElite) aliveRegularCount++
  }
  const mustSelect = aliveRegularCount > limits.maxRegularEnemies

  const scratch = limits.scratch ?? sharedScratch
  let candidateCount = 0
  if (mustSelect) {
    if (scratch.order.length < allEnemies.length) {
      scratch.order = new Int32Array(allEnemies.length)
      scratch.distances = new Float64Array(allEnemies.length)
    }
    for (let i = 0; i < allEnemies.length; i++) {
      const enemy = allEnemies[i]
      if (!enemy.alive || enemy.isElite) continue
      const offsetX = enemy.sprite.x - heroPosition.x
      const offsetY = enemy.sprite.y - heroPosition.y
      scratch.distances[i] = offsetX * offsetX + offsetY * offsetY
      scratch.order[candidateCount++] = i
    }
    selectNearest(scratch.order, scratch.distances, candidateCount, limits.maxRegularEnemies)
  }

  const pushEnemy = (enemy: (typeof allEnemies)[number]): void => {
    const archetypeId = enemy.archetypeId as EnemyArchetype
    const entry: EnemySnapshot = {
      archetypeId,
      isElite: enemy.isElite,
      x: enemy.sprite.x,
      y: enemy.sprite.y,
      hp: enemy.hp,
      // The strength it spawned with: a resume restores it instead of re-scaling to the save time
      // (feature 038, FR-010). Bosses are written below without it: theirs follows their index.
      maxHp: enemy.maxHp,
      damage: enemy.damage,
      moveSpeed: enemy.moveSpeed,
    }
    // A copy carries its share of the parent's rewards (feature 016); no other type does.
    if (archetypeId === "splitterCopy") {
      entry.xpValue = enemy.xpValue
      entry.goldValue = enemy.goldValue
    }
    enemies.push(entry)
  }
  for (let i = 0; i < allEnemies.length; i++) {
    const enemy = allEnemies[i]
    if (!enemy.alive) continue
    // Mini-bosses always; regular enemies here only when no selection is needed.
    if (enemy.isElite || !mustSelect) pushEnemy(enemy)
  }
  if (mustSelect) {
    for (let i = 0; i < limits.maxRegularEnemies; i++) pushEnemy(allEnemies[scratch.order[i]])
  }

  ctx.bossDir.forEachAliveBoss((x, y, hp) => {
    enemies.push({ archetypeId: "boss", isElite: false, x, y, hp })
  })

  const loot: LootSnapshot[] = []
  let savedGemCount = 0
  const lastSavedGem: { entry: { value: number } | null } = { entry: null }
  ctx.xpSystem.forEachAliveGem((x, y, value) => {
    if (savedGemCount >= limits.maxGems) {
      // Over the cap: the XP is not lost, it joins the last saved gem (R12).
      if (lastSavedGem.entry) lastSavedGem.entry.value += value
      return
    }
    const gem = { type: "xp" as const, value, x, y }
    loot.push(gem)
    lastSavedGem.entry = gem
    savedGemCount++
  })
  ctx.gearDrops.forEachAliveDrop((item, x, y, dropKind, dropIndex, stageTimeMs) => {
    loot.push({ type: "gear", item, x, y, dropKind, dropIndex, stageTimeMs })
  })
  ctx.gearDrops.forEachAliveStoneDrop((material, x, y, _dropKind, dropIndex, stageTimeMs) => {
    loot.push({ type: "stone", material, x, y, dropIndex, stageTimeMs })
  })
  ctx.gearDrops.forEachAliveScrollDrop((x, y, dropIndex, stageTimeMs) => {
    loot.push({ type: "scroll", dropIndex, stageTimeMs, x, y })
  })
  ctx.gearDrops.forEachAliveSpilledMaterial((material, chestIndex, stageTimeMs, x, y) => {
    loot.push({ type: "spilledMaterial", material, chestIndex, stageTimeMs, x, y })
  })
  ctx.gearDrops.forEachAliveChestPiece((chestKind, chestIndex, piece, stageTimeMs, x, y) => {
    loot.push({ type: "chestPiece", chestKind, chestIndex, piece, stageTimeMs, x, y })
  })
  ctx.bossDir.forEachAliveChest((x, y, chestIndex, stageTimeMs, chestKind) => {
    loot.push({ type: "chest", x, y, chestIndex, stageTimeMs, chestKind })
  })

  for (const chest of ctx.skillChests.snapshot()) loot.push(chest)
  for (const pickup of ctx.healPickups.snapshot()) loot.push(pickup)

  const dropIndices = ctx.gearDrops.getDropIndices()

  // Only skills that cast on a cooldown have an entry; Golden Ward has none (research R7).
  const activeCooldowns: Partial<Record<ActiveSkillId, number>> = {}
  ctx.activeSkills.forEachCooldown((skillId, progressMs) => {
    activeCooldowns[skillId] = progressMs
  })

  return {
    stageId: ctx.stageId,
    difficulty: ctx.difficulty,
    elapsedTime: ctx.elapsedTime,
    heroPosition: { x: heroPosition.x, y: heroPosition.y },
    currentHp: ctx.player.hp,
    currentXp: ctx.levelUpDir.getCurrentXp(),
    currentLevel: ctx.levelUpDir.getCurrentLevel(),
    // A reload never loses kill gold: piles not yet arrived and the purse count as collected (R14).
    collectedGold: ctx.runGold + ctx.coinGold + ctx.purseGold,
    activeUpgrades: ctx.levelUpDir.getActiveUpgradesSnapshot(),
    stageTimeMs: ctx.stageDir.stageTimeMs,
    phase:
      ctx.stageDir.phase === "bossFight"
        ? {
            kind: "bossFight",
            bossIndex: ctx.stageDir.bossIndex as 1 | 2 | 3,
            arenaX: ctx.arena.centreX,
            arenaY: ctx.arena.centreY,
          }
        : { kind: "playing" },
    bossIndex: ctx.stageDir.bossIndex,
    bossesKilled: ctx.stageDir.bossesKilled,
    kills: ctx.kills,
    firedEventCount: ctx.firedEventCount,
    spawnedRegular: ctx.stageDir.spawnedRegular,
    forcedEntryCount: ctx.stageDir.forcedEntryCount,
    enemies,
    loot,
    pendingLevelUpChoices: ctx.levelUpDir.getPendingChoiceKeys(),
    specialCooldownMs: ctx.specialSkills.savedCooldownMs,
    activeCooldowns,
    equippedWeapon: ctx.currentWeaponInfo ?? undefined,
    collectedLoot: ctx.ledger.toSnapshot(),
    rngState: ctx.runRandom.snapshot(),
    nextGearDropIndex: dropIndices.nextGearDropIndex,
    nextMiniChestIndex: ctx.bossDir.getNextMiniChestIndex(),
    nextChestIndex: ctx.bossDir.getNextChestIndex(),
    nextStoneDropIndex: dropIndices.nextStoneDropIndex,
    nextPurityDropIndex: dropIndices.nextPurityDropIndex,
    nextScrollDropIndex: dropIndices.nextScrollDropIndex,
  }
}
