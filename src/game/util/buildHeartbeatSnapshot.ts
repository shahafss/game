import type {
  MidRunSnapshot,
  EnemySnapshot,
  GearDropKind,
  LootSnapshot,
  StoneDropKind,
  StoneMaterial,
  RunLootSnapshot,
} from "@/types/save"
import type { EnemyArchetype } from "@/data/waves.config"
import type { StageId } from "@/types/ids"
import type { Difficulty } from "@/types/stages"
import type { EquippedWeaponInfo } from "@/types/events"
import type { Item } from "@/types/item"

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

  spawner: {
    currentWave: number
    spawnedInWave: number
  }

  enemies: {
    all: ReadonlyArray<{
      alive: boolean
      archetypeId: string
      isElite: boolean
      sprite: { x: number; y: number }
      hp: number
    }>
  }

  xpSystem: {
    forEachAliveGem(cb: (x: number, y: number, value: number) => void): void
  }

  gearDrops: {
    getDropIndices(): {
      nextGearDropIndex: number
      nextEliteDropIndex: number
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
        wave: number
      ) => void
    ): void
    forEachAliveStoneDrop(
      cb: (
        material: StoneMaterial,
        x: number,
        y: number,
        dropKind: StoneDropKind,
        dropIndex: number,
        wave: number
      ) => void
    ): void
    forEachAliveScrollDrop(
      cb: (x: number, y: number, dropIndex: number, wave: number) => void
    ): void
  }

  bossDir: {
    getNextChestIndex(): number
    forEachAliveChest(
      cb: (x: number, y: number, chestIndex: number, wave: number) => void
    ): void
    forEachAliveBoss(cb: (x: number, y: number, hp: number) => void): void
  }

  ledger: {
    toSnapshot(): RunLootSnapshot
  }

  runRandom: {
    snapshot(): MidRunSnapshot["rngState"]
  }
}

/**
 * Pure function that builds a MidRunSnapshot from a snapshot context.
 * Extracted from RunScene.saveHeartbeatSnapshot so it can be unit-tested
 * in isolation without booting a real Phaser scene.
 * Bosses live in BossDirector's own pool, so they are appended to `enemies` (archetype "boss")
 * after the regular enemies.
 */
export const buildHeartbeatSnapshot = (ctx: HeartbeatSnapshotContext): MidRunSnapshot => {
  const enemies: EnemySnapshot[] = []
  const allEnemies = ctx.enemies.all
  for (let i = 0; i < allEnemies.length; i++) {
    const enemy = allEnemies[i]
    if (!enemy.alive) continue
    enemies.push({
      archetypeId: enemy.archetypeId as EnemyArchetype,
      isElite: enemy.isElite,
      x: enemy.sprite.x,
      y: enemy.sprite.y,
      hp: enemy.hp,
    })
  }

  ctx.bossDir.forEachAliveBoss((x, y, hp) => {
    enemies.push({ archetypeId: "boss", isElite: false, x, y, hp })
  })

  const loot: LootSnapshot[] = []
  ctx.xpSystem.forEachAliveGem((x, y, value) => {
    loot.push({ type: "xp", value, x, y })
  })
  ctx.gearDrops.forEachAliveDrop((item, x, y, dropKind, dropIndex, wave) => {
    loot.push({ type: "gear", item, x, y, dropKind, dropIndex, wave })
  })
  ctx.gearDrops.forEachAliveStoneDrop((material, x, y, _dropKind, dropIndex, wave) => {
    loot.push({ type: "stone", material, x, y, dropIndex, wave })
  })
  ctx.gearDrops.forEachAliveScrollDrop((x, y, dropIndex, wave) => {
    loot.push({ type: "scroll", dropIndex, wave, x, y })
  })
  ctx.bossDir.forEachAliveChest((x, y, chestIndex, wave) => {
    loot.push({ type: "chest", x, y, chestIndex, wave })
  })

  const playerPos = ctx.player.getWorldPosition()
  const dropIndices = ctx.gearDrops.getDropIndices()

  return {
    stageId: ctx.stageId,
    difficulty: ctx.difficulty,
    elapsedTime: ctx.elapsedTime,
    heroPosition: { x: playerPos.x, y: playerPos.y },
    currentHp: ctx.player.hp,
    currentXp: ctx.levelUpDir.getCurrentXp(),
    currentLevel: ctx.levelUpDir.getCurrentLevel(),
    collectedGold: ctx.runGold,
    activeUpgrades: ctx.levelUpDir.getActiveUpgradesSnapshot(),
    currentWave: ctx.spawner.currentWave,
    spawnedThisWave: ctx.spawner.spawnedInWave,
    enemies,
    loot,
    pendingLevelUpChoices: ctx.levelUpDir.getPendingChoiceKeys(),
    equippedWeapon: ctx.currentWeaponInfo ?? undefined,
    collectedLoot: ctx.ledger.toSnapshot(),
    rngState: ctx.runRandom.snapshot(),
    nextGearDropIndex: dropIndices.nextGearDropIndex,
    nextEliteDropIndex: dropIndices.nextEliteDropIndex,
    nextChestIndex: ctx.bossDir.getNextChestIndex(),
    nextStoneDropIndex: dropIndices.nextStoneDropIndex,
    nextPurityDropIndex: dropIndices.nextPurityDropIndex,
    nextScrollDropIndex: dropIndices.nextScrollDropIndex,
  }
}
