import type { MidRunSnapshot, EnemySnapshot, LootSnapshot, RunLootSnapshot } from "@/types/save"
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
    forEachAliveDrop(cb: (item: Item, x: number, y: number) => void): void
  }

  bossDir: {
    forEachAliveChest(cb: (x: number, y: number) => void): void
    forEachAliveBoss(cb: (x: number, y: number, hp: number) => void): void
  }

  ledger: {
    toSnapshot(): RunLootSnapshot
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
  ctx.gearDrops.forEachAliveDrop((item, x, y) => {
    loot.push({ type: "gear", item, x, y })
  })
  ctx.bossDir.forEachAliveChest((x, y) => {
    loot.push({ type: "chest", x, y })
  })

  const playerPos = ctx.player.getWorldPosition()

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
    enemies,
    loot,
    pendingLevelUpChoices: ctx.levelUpDir.getPendingChoiceKeys(),
    equippedWeapon: ctx.currentWeaponInfo ?? undefined,
    collectedLoot: ctx.ledger.toSnapshot(),
  }
}
