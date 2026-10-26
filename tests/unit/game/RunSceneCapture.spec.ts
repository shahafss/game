import { describe, it, expect, vi } from "vitest"
import { RunScene } from "@/game/scenes/RunScene"
import { goldForKill } from "@/data/loot.rules"

// RunScene needs a real Phaser game to run, so these tests call its private methods on a bare
// instance. Both methods call `input$.setCapture` before anything else, so the later code,
// which needs the full scene, may throw and the call is still observable.
type SceneProbe = {
  input$: { setCapture: ReturnType<typeof vi.fn> }
  beginRun: () => void
  endRun: (victory: boolean) => void
}

const callAndIgnoreLaterFailure = (action: () => void): void => {
  try {
    action()
  } catch {
    // the rest of the method needs a booted scene
  }
}

const createProbe = () => {
  const scene = Object.create(RunScene.prototype) as SceneProbe
  scene.input$ = { setCapture: vi.fn() }
  return scene
}

describe("RunScene keyboard capture", () => {
  it("enables capture when a run begins", () => {
    const scene = createProbe()

    callAndIgnoreLaterFailure(() => scene.beginRun())

    expect(scene.input$.setCapture).toHaveBeenCalledWith(true)
  })

  it("releases capture when a run ends", () => {
    const scene = createProbe()

    callAndIgnoreLaterFailure(() => scene.endRun(false))

    expect(scene.input$.setCapture).toHaveBeenCalledWith(false)
  })
})

// Feature 011 T013 (research R4): kill gold carries the loadout's more-gold bonus.
type KillProbe = {
  goldBonus: number
  runGold: number
  spawner: { currentWave: number }
  deathEmitter: { explode: ReturnType<typeof vi.fn> }
  xpSystem: { spawnGem: ReturnType<typeof vi.fn> }
  gearDrops: { tryDropFromEnemy: ReturnType<typeof vi.fn> }
  bossDir: { onBossKilled: ReturnType<typeof vi.fn> }
  onEnemyKilled: (enemy: unknown) => void
  onBossKilled: (boss: unknown) => void
}

const createKillProbe = (goldBonus: number): KillProbe => {
  const scene = Object.create(RunScene.prototype) as KillProbe
  scene.goldBonus = goldBonus
  scene.runGold = 0
  scene.spawner = { currentWave: 10 }
  scene.deathEmitter = { explode: vi.fn() }
  scene.xpSystem = { spawnGem: vi.fn() }
  scene.gearDrops = { tryDropFromEnemy: vi.fn() }
  scene.bossDir = { onBossKilled: vi.fn() }
  return scene
}

describe("RunScene kill gold", () => {
  const ENEMY_GOLD = 4
  const enemy = {
    sprite: { x: 0, y: 0 },
    xpValue: 1,
    goldValue: ENEMY_GOLD,
    isElite: false,
    die: vi.fn(),
  }
  const boss = { sprite: { x: 0, y: 0 }, xpValue: 1, goldValue: ENEMY_GOLD }

  it("adds the bonus to an enemy kill", () => {
    const scene = createKillProbe(0.4)

    scene.onEnemyKilled(enemy)

    expect(scene.runGold).toBe(goldForKill(ENEMY_GOLD, 10, 0.4))
  })

  it("hands the gear drop system the enemy's archetype, position and the current wave", () => {
    const scene = createKillProbe(0)

    scene.onEnemyKilled({ ...enemy, sprite: { x: 12, y: 34 }, archetypeId: "brute" })

    expect(scene.gearDrops.tryDropFromEnemy).toHaveBeenCalledWith(12, 34, "brute", 10)
  })

  it("adds the bonus to a boss kill", () => {
    const scene = createKillProbe(0.4)

    scene.onBossKilled(boss)

    expect(scene.runGold).toBe(goldForKill(ENEMY_GOLD, 10, 0.4))
  })

  it("gives today's gold without a bonus", () => {
    const scene = createKillProbe(0)

    scene.onEnemyKilled(enemy)

    expect(scene.runGold).toBe(goldForKill(ENEMY_GOLD, 10))
  })
})

// Feature 011 T012 review follow-up (guarding): a frozen enemy never hurts the hero, even in the
// frames where its axe attack is active and the hero is in range. The guard is the
// `if (enemy.isFrozen) return` in the player-to-enemy overlap of `wireOverlaps`.
type OverlapProbe = {
  physics: { add: { overlap: ReturnType<typeof vi.fn> } }
  player: { container: object; getWorldPosition: () => { x: number; y: number }; takeDamage: ReturnType<typeof vi.fn> }
  enemies: { group: object }
  projectiles: { group: object }
  bossDir: { bossGroup: object }
  victoryCollector: { isCollecting: boolean }
  playerHurtCooldownMs: number
  touchWindow: { windowMs: number }
  debugInvulnerable?: boolean
  emitHpNow: ReturnType<typeof vi.fn>
  wireOverlaps: () => void
}

describe("RunScene enemy overlap", () => {
  const ENEMY_DAMAGE = 7

  const wire = () => {
    const scene = Object.create(RunScene.prototype) as OverlapProbe
    scene.physics = { add: { overlap: vi.fn() } }
    scene.player = {
      container: { name: "player container" },
      getWorldPosition: () => ({ x: 0, y: 0 }),
      takeDamage: vi.fn(),
    }
    scene.enemies = { group: { name: "enemy group" } }
    scene.projectiles = { group: { name: "projectile group" } }
    scene.bossDir = { bossGroup: { name: "boss group" } }
    scene.victoryCollector = { isCollecting: false }
    scene.playerHurtCooldownMs = 0
    scene.touchWindow = { windowMs: 0 }
    scene.emitHpNow = vi.fn()
    scene.wireOverlaps()
    const call = scene.physics.add.overlap.mock.calls.find(
      ([first, second]) => first === scene.player.container && second === scene.enemies.group
    )
    if (!call) throw new Error("the player-to-enemy overlap was not registered")
    return { scene, overlap: call[2] as (playerObject: object, enemySprite: object) => void }
  }

  const buildAttackingEnemy = (isFrozen: boolean) => {
    const enemy = {
      alive: true,
      isFrozen,
      attackDamageActive: true,
      hasDealtDamageThisCycle: false,
      damage: ENEMY_DAMAGE,
      isPlayerInAxeRange: vi.fn(() => true),
    }
    return { enemy, sprite: { getData: () => enemy } }
  }

  // Feature 013 FR-023: touch damage lands before the axe checks and consumes neither the
  // 50 ms cooldown nor the per-swing flag; the swing hit lands in the same frame.
  it("applies a touch hit even when the enemy's axe is out of range", () => {
    const { scene, overlap } = wire()
    const { enemy, sprite } = buildAttackingEnemy(false)
    enemy.isPlayerInAxeRange.mockReturnValue(false)

    overlap(scene.player.container, sprite)

    expect(scene.player.takeDamage).toHaveBeenCalledTimes(1)
    expect(scene.player.takeDamage).toHaveBeenCalledWith(ENEMY_DAMAGE)
    expect(enemy.hasDealtDamageThisCycle).toBe(false)
    expect(scene.playerHurtCooldownMs).toBe(0)
    expect(scene.touchWindow.windowMs).toBe(400)
    expect(scene.emitHpNow).toHaveBeenCalled()
  })

  it("applies both the touch hit and the swing hit in the same frame", () => {
    const { scene, overlap } = wire()
    const { enemy, sprite } = buildAttackingEnemy(false)

    overlap(scene.player.container, sprite)

    expect(scene.player.takeDamage).toHaveBeenCalledTimes(2)
    expect(enemy.hasDealtDamageThisCycle).toBe(true)
  })

  it("deals no damage at all while the dev invulnerable flag is set (touch and swing)", () => {
    const { scene, overlap } = wire()
    scene.debugInvulnerable = true
    const { sprite } = buildAttackingEnemy(false)

    overlap(scene.player.container, sprite)

    expect(scene.player.takeDamage).not.toHaveBeenCalled()
  })

  it("deals no touch damage inside the window", () => {
    const { scene, overlap } = wire()
    scene.touchWindow.windowMs = 200
    const { enemy, sprite } = buildAttackingEnemy(false)
    enemy.isPlayerInAxeRange.mockReturnValue(false)

    overlap(scene.player.container, sprite)

    expect(scene.player.takeDamage).not.toHaveBeenCalled()
  })

  it("does not hurt the hero when the attacking enemy is frozen", () => {
    const { scene, overlap } = wire()
    const { enemy, sprite } = buildAttackingEnemy(true)

    overlap(scene.player.container, sprite)

    expect(scene.player.takeDamage).not.toHaveBeenCalled()
    expect(enemy.hasDealtDamageThisCycle).toBe(false)
  })

  it("hurts the hero when the same enemy is not frozen (the test's control)", () => {
    const { scene, overlap } = wire()
    const { sprite } = buildAttackingEnemy(false)

    overlap(scene.player.container, sprite)

    expect(scene.player.takeDamage).toHaveBeenCalledWith(ENEMY_DAMAGE)
  })
})
