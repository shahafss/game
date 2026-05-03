import * as Phaser from "phaser"
import { Player } from "@/game/entities/Player"
import { InputAdapter } from "@/game/input/InputAdapter"
import { phaserBridge } from "@/game/PhaserBridge"
import { useGameState, createItem } from "@/composables/useGameState"
import type { EquipSlot, Item } from "@/types/item"
import type { ItemId, StageId } from "@/types/ids"
import type { Difficulty } from "@/types/stages"
import type { MidRunSnapshot, LootSnapshot } from "@/types/save"
import { EnemyPool } from "@/game/pools/EnemyPool"
import { ProjectilePool } from "@/game/pools/ProjectilePool"
import { CombatSystem } from "@/game/systems/CombatSystem"
import { SpawnDirector, ELITE_TINT, ELITE_SCALE } from "@/game/systems/SpawnDirector"
import { XpSystem } from "@/game/systems/XpSystem"
import { LevelUpDirector } from "@/game/systems/LevelUpDirector"
import { BossDirector } from "@/game/systems/BossDirector"
import { GearDropSystem } from "@/game/systems/GearDropSystem"
import { SpecialSkillSystem } from "@/game/systems/SpecialSkillSystem"
import { goldForKill } from "@/game/systems/LootSystem"
import { scaleEnemyStats, isBossWaveNumber } from "@/data/waves.config"
import type { EnemyArchetype } from "@/data/waves.config"
import { Enemy } from "@/game/entities/Enemy"
import { Boss } from "@/game/entities/Boss"
import { Chest } from "@/game/entities/Chest"
import { GearDrop } from "@/game/entities/GearDrop"
import { Projectile } from "@/game/entities/Projectile"

interface RunSceneData {
  stageId?: StageId
  difficulty?: Difficulty
  waveCount?: number
  resumeSnapshot?: MidRunSnapshot
}

const HEARTBEAT_INTERVAL_MS = 3_000

const WORLD_HALF = 1500
const WORLD_MIN = -WORLD_HALF
const WORLD_MAX = WORLD_HALF
const WORLD_SIZE = WORLD_HALF * 2

const TILE_SIZE = 64
const TILE_TEXTURE_KEY = "tile_stone"
const PARTICLE_TEXTURE_KEY = "fx_particle"
const GLOW_TEXTURE_KEY = "glow_mask"
const GLOW_TEXTURE_SIZE = 64

const HP_EMIT_INTERVAL_MS = 100
const COMBAT_STATS_EMIT_INTERVAL_MS = 500
const PLAYER_HURT_COOLDOWN_MS = 600
const BOSS_HURT_COOLDOWN_MS = 400

const COLOR_BORDER = 0x6b5e4b
const COLOR_BORDER_RIM = 0xe0b45a
const BORDER_THICKNESS = 32

const ENEMY_POOL_CAPACITY = 500
const PROJECTILE_POOL_CAPACITY = 1024
const GEM_POOL_CAPACITY = 1_000

/**
 * Module-level carrier for stage data across a scene.restart() boundary.
 * `scene.restart(data)` in Phaser 4 passes the payload straight into
 * `init(data)` — but we also stash it here as a safety net in case a
 * cmd:start-run fires while the scene is mid-teardown and its own
 * bridge listeners are temporarily unsubscribed.
 */
let pendingRunData: RunSceneData | null = null

/**
 * RunScene — M8 with waiting-for-start state and fresh-boot restart.
 *
 * The scene is always loaded when Phaser boots (so the canvas and camera
 * are ready) but all gameplay systems are frozen until cmd:start-run
 * arrives. This prevents enemies spawning while the user is in the lobby.
 *
 * Control flow:
 *   lobby:   waitingForStart = true  → update() no-ops
 *   start:   cmd:start-run → PhaserBridge.startRun() → scene.stop + scene.start → init → create → beginRun
 *   in-run:  normal update loop
 *   pause:   cmd:pause → scene.pause() + run:paused
 *   resume:  cmd:resume → scene.resume() + run:resumed
 *   end:     player dies / cmd:end-run → endRun(false) → run:ended
 *   victory: last wave cleared → endRun(true) → run:ended (victory=true)
 *   restart: cmd:restart-run → scene.restart(currentData) → fresh boot
 *
 * Every `cmd:start-run` triggers a full `scene.stop() + scene.start()` so
 * pools, directors and the player entity are created from scratch.
 */
export class RunScene extends Phaser.Scene {
  private player!: Player
  private input$!: InputAdapter
  private ground!: Phaser.GameObjects.TileSprite
  private worldBorder!: Phaser.GameObjects.Graphics

  private enemies!: EnemyPool
  private projectiles!: ProjectilePool
  private combat!: CombatSystem
  private spawner!: SpawnDirector
  private xpSystem!: XpSystem
  private levelUpDir!: LevelUpDirector
  private bossDir!: BossDirector
  private gearDrops!: GearDropSystem
  private specialSkills!: SpecialSkillSystem
  private deathEmitter!: Phaser.GameObjects.Particles.ParticleEmitter

  private readonly vectorScratch = { x: 0, y: 0 }
  private lastHpEmit = 0
  private lastCombatEmit = 0
  private playerHurtCooldownMs = 0
  private bossHurtCooldownMs = 0
  private runGold = 0
  private runElapsedMs = 0
  private heartbeatTimer: Phaser.Time.TimerEvent | null = null
  private runEnded = false
  private waitingForStart = true
  /**
   * Set to true in create(), false at the top of shutdown().
   * Guards any post-teardown callbacks (update loop, stale bridge closures)
   * from accessing already-released state.
   */
  private isActive = false
  private readonly unsubs: Array<() => void> = []

  // Active stage parameters, set via init(data) on scene.restart().
  private currentStageId: StageId | null = null
  private currentDifficulty: Difficulty = "normal"
  private currentWaveCount: number | undefined = undefined
  private shouldAutoStart = false
  private resumeSnapshot: MidRunSnapshot | null = null
  private needsHudSync = false

  constructor() {
    super({ key: "RunScene" })
  }

  /**
   * Phaser lifecycle hook — receives the data payload passed to
   * `scene.restart(data)` / `scene.start("RunScene", data)`. This is the
   * first method called on each (re)boot, before create().
   */
  init(data: RunSceneData = {}): void {
    console.log("PHASER: RunScene Init", data)
    const incoming: RunSceneData = {
      stageId: data.stageId ?? pendingRunData?.stageId,
      difficulty: data.difficulty ?? pendingRunData?.difficulty,
      waveCount: data.waveCount ?? pendingRunData?.waveCount,
      resumeSnapshot: data.resumeSnapshot ?? pendingRunData?.resumeSnapshot,
    }
    pendingRunData = null

    if (incoming.stageId && incoming.difficulty && incoming.waveCount) {
      this.currentStageId = incoming.stageId
      this.currentDifficulty = incoming.difficulty
      this.currentWaveCount = incoming.waveCount
      this.resumeSnapshot = incoming.resumeSnapshot ?? null
      this.shouldAutoStart = true
    } else {
      // Cold boot (initial Phaser start) — sit idle in the lobby.
      this.resumeSnapshot = null
      this.shouldAutoStart = false
    }
  }

  create(): void {
    // Explicitly unfreeze the world in case the previous run left it paused.
    // Phaser's SceneManager does not automatically resume the physics world or
    // clock when restarting a scene — these must be set manually.
    this.physics.world.resume()
    this.time.paused = false
    this.isActive = true

    this.runEnded = false
    // Seed gold/elapsed from snapshot immediately so the first heartbeat is accurate.
    this.runGold = this.resumeSnapshot?.collectedGold ?? 0
    this.runElapsedMs = this.resumeSnapshot?.elapsedTime ?? 0
    this.heartbeatTimer = null
    this.lastHpEmit = 0
    this.lastCombatEmit = 0
    this.playerHurtCooldownMs = 0
    this.bossHurtCooldownMs = 0

    this.buildTileTexture()
    this.buildParticleTexture()
    this.buildGlowMaskTexture()
    this.buildBackground()
    this.buildWorldBorder()

    const snap = useGameState().snapshot()
    this.player = new Player(this, 0, 0, snap.stats, snap.selectedHeroId)
    this.player.updateAppearance(this.readEquippedSnapshot())

    const cam = this.cameras.main
    cam.setBounds(WORLD_MIN, WORLD_MIN, WORLD_SIZE, WORLD_SIZE)
    // startFollow must be called after the player container exists.
    cam.startFollow(this.player.container, true, 0.15, 0.15)
    cam.centerOn(0, 0)
    // Hard-reset the camera's render pipeline state from any previous run.
    // setBackgroundColor ensures the canvas clears to black before objects
    // render; fadeIn creates a smooth black→scene transition and confirms
    // the camera is active (black screen = camera broken, fade = it works).
    cam.setBackgroundColor(0x000000)
    cam.fadeIn(250, 0, 0, 0)

    this.input$ = new InputAdapter(this)

    this.enemies = new EnemyPool(this, ENEMY_POOL_CAPACITY)
    this.projectiles = new ProjectilePool(this, PROJECTILE_POOL_CAPACITY)

    this.buildDeathEmitter()

    this.bossDir = new BossDirector(this, this.player)
    this.gearDrops = new GearDropSystem(this)

    this.combat = new CombatSystem({
      player: this.player,
      enemies: this.enemies,
      projectiles: this.projectiles,
      bosses: this.bossDir,
    })

    const gameState = useGameState()

    // Subscribe BEFORE LevelUpDirector so the immediate callback applies
    // base stats first; LevelUpDirector then stacks run bonuses on top.
    // Without this ordering, the immediate subscribe call would overwrite
    // run bonuses that LevelUpDirector had just applied from the snapshot.
    const unsubState = gameState.subscribe((snapshot) => {
      if (this.waitingForStart) {
        this.player.applyStats(snapshot.stats)
      }
      this.player.updateAppearance({
        inventory: snapshot.inventory,
        equipped: snapshot.equipped,
      })
    })
    this.unsubs.push(unsubState)

    const unsubLoot = phaserBridge.on("meta:loot-granted", (event) => {
      gameState.grantLoot(event.items, event.gold, event.diamonds)
    })
    this.unsubs.push(unsubLoot)

    this.levelUpDir = new LevelUpDirector(
      this,
      this.player,
      this.combat,
      () => {
        this.resetAllInputs()
        // Milestone save: capture state right after each level-up card is applied.
        this.emitHeartbeat()
      },
      this.resumeSnapshot
        ? {
            level: this.resumeSnapshot.currentLevel,
            xp: this.resumeSnapshot.currentXp,
            upgrades: this.resumeSnapshot.activeUpgrades,
            pendingChoiceKeys: this.resumeSnapshot.pendingLevelUpChoices,
          }
        : undefined,
      // Milestone save when a level-up fires: persists the pending card keys
      // so a refresh during the modal restores the same offer, not a re-roll.
      () => this.emitHeartbeat()
    )
    this.xpSystem = new XpSystem(this, this.player, this.levelUpDir, GEM_POOL_CAPACITY)

    this.spawner = new SpawnDirector(this, this.enemies, this.player, {
      worldMin: WORLD_MIN,
      worldMax: WORLD_MAX,
      bossDir: this.bossDir,
      maxWave: this.currentWaveCount,
      onVictory: () => this.endRun(true),
      initialWave: this.resumeSnapshot?.currentWave,
      // When resuming, enemies come from the snapshot — skip the auto-spawn.
      skipInitialSpawn: this.resumeSnapshot !== null,
      // Milestone save: capture state at each wave clear.
      onWaveCleared: () => this.emitHeartbeat(),
    })

    this.specialSkills = new SpecialSkillSystem(
      this,
      this.player,
      this.enemies,
      this.projectiles,
      { onEnemyKilled: (enemy) => this.onEnemyKilled(enemy) }
    )

    this.wireOverlaps()
    this.wireCommands()
    this.wireEscKey()

    // Use .once() with explicit `this` binding — both SHUTDOWN (fires on
    // scene.start/scene.stop) and DESTROY (fires on game.destroy) trigger
    // cleanup. The idempotent guard inside shutdown() makes double-calls safe.
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.shutdown, this)
    this.events.once(Phaser.Scenes.Events.DESTROY, this.shutdown, this)

    // Reconstruct persisted entities before gameplay begins so enemy/loot
    // pools are populated from the snapshot instead of starting empty.
    if (this.resumeSnapshot) {
      this.reconstructEntities(this.resumeSnapshot)
    }

    // If this (re)boot carried stage data, begin the run immediately.
    // Otherwise we're on the initial cold boot and sit idle in the lobby.
    if (this.shouldAutoStart) {
      this.shouldAutoStart = false
      this.beginRun()
    } else {
      this.waitingForStart = true
    }

    console.log("PHASER: RunScene Create Finished", {
      shouldAutoStart: this.shouldAutoStart,
      waitingForStart: this.waitingForStart,
      stageId: this.currentStageId,
      difficulty: this.currentDifficulty,
      waveCount: this.currentWaveCount,
    })
  }

  /** Transitions from lobby-idle to active gameplay. */
  private beginRun(): void {
    this.waitingForStart = false

    // Hero position and HP are the only things left to apply at this point.
    // Gold, elapsed time, level/XP and upgrades are all seeded earlier in create().
    if (this.resumeSnapshot) {
      this.player.container.setPosition(
        this.resumeSnapshot.heroPosition.x,
        this.resumeSnapshot.heroPosition.y
      )
      this.player.hp = Math.min(this.resumeSnapshot.currentHp, this.player.maxHp)
      this.resumeSnapshot = null
    }

    // Re-sync paper-doll glows after lobby → run; ensures latest equipped levels from state.
    this.player.updateAppearance(this.readEquippedSnapshot())
    this.emitHpNow()
    this.emitStatsNow()

    this.heartbeatTimer = this.time.addEvent({
      delay: HEARTBEAT_INTERVAL_MS,
      loop: true,
      callback: this.emitHeartbeat,
      callbackScope: this,
    })

    phaserBridge.emit("run:started", {})
    // Defer HUD state sync to the first update() tick so Vue components have
    // had time to mount their bridge listeners before the events fire.
    this.needsHudSync = true
  }

  /**
   * Re-broadcasts all HUD-relevant state on the first update() tick after
   * beginRun(). This ensures Vue components have finished mounting their
   * bridge listeners before they receive wave/XP/weapon/HP events.
   * Without this, a resumed run would show stale values until the next
   * periodic emit.
   */
  private syncHudState(): void {
    const wave = this.spawner.currentWave
    phaserBridge.emit("run:wave-changed", { wave, isBossWave: isBossWaveNumber(wave) })
    this.levelUpDir.forceEmitCurrentState()
    this.emitHpNow()
    this.emitStatsNow()
    // Replay each picked upgrade so PauseOverlay skill chips appear.
    for (const cardKey of this.levelUpDir.getActiveUpgradesSnapshot()) {
      phaserBridge.emit("run:levelup-applied", { cardKey })
    }
    // If the snapshot had a level-up modal open, re-show it with the same
    // fixed card set so the player cannot re-roll by refreshing.
    this.levelUpDir.restoreOffer()
  }

  /** Compiles and persists the current run state as a MidRunSnapshot. */
  private emitHeartbeat(): void {
    if (!this.isActive || this.waitingForStart || this.runEnded) return
    if (!this.currentStageId) return

    const enemies = this.serializeEnemies()
    const loot = this.serializeLoot()

    const snapshot: MidRunSnapshot = {
      stageId: this.currentStageId,
      difficulty: this.currentDifficulty,
      elapsedTime: this.runElapsedMs,
      heroPosition: { x: this.player.container.x, y: this.player.container.y },
      currentHp: this.player.hp,
      currentXp: this.levelUpDir.getCurrentXp(),
      currentLevel: this.levelUpDir.getCurrentLevel(),
      collectedGold: this.runGold,
      activeUpgrades: this.levelUpDir.getActiveUpgradesSnapshot(),
      currentWave: this.spawner.currentWave,
      enemies,
      loot,
      pendingLevelUpChoices: this.levelUpDir.getPendingChoiceKeys(),
    }

    phaserBridge.emit("run:heartbeat", { snapshot })
    useGameState().setActiveRun(snapshot)
  }

  private serializeEnemies(): ReadonlyArray<{ id: string; type: string; x: number; y: number; hp: number }> {
    const result: Array<{ id: string; type: string; x: number; y: number; hp: number }> = []
    let idx = 0
    for (const enemy of this.enemies.all) {
      if (!enemy.alive || enemy.archetypeId === null) continue
      result.push({
        id: String(idx++),
        type: enemy.archetypeId,
        x: Math.round(enemy.sprite.x),
        y: Math.round(enemy.sprite.y),
        hp: enemy.hp,
      })
    }
    return result
  }

  private serializeLoot(): ReadonlyArray<LootSnapshot> {
    const result: LootSnapshot[] = []

    for (const gem of this.xpSystem.getAliveGems()) {
      result.push({ type: "xp", value: gem.value, x: Math.round(gem.x), y: Math.round(gem.y) })
    }

    for (const drop of this.gearDrops.getAliveDrops()) {
      result.push({ type: "gear", baseId: drop.item.baseId, rarity: drop.item.rarity, x: drop.x, y: drop.y })
    }

    for (const chest of this.bossDir.getAliveChests()) {
      result.push({ type: "chest", x: chest.x, y: chest.y })
    }

    return result
  }

  /**
   * Re-populates enemy and loot pools from a persisted snapshot.
   * Called during create(), before beginRun(), so entities are ready from frame 1.
   * SpawnDirector is set to skipInitialSpawn, so these are the only enemies for
   * this wave — no double-spawn occurs.
   */
  private reconstructEntities(snapshot: MidRunSnapshot): void {
    for (const saved of snapshot.enemies) {
      const enemy = this.enemies.acquire()
      if (!enemy) break
      const archetype = saved.type as EnemyArchetype
      const stats = scaleEnemyStats(archetype, snapshot.currentWave)
      // Use wave-scaled stats but restore exact surviving HP from the snapshot.
      enemy.spawn({ x: saved.x, y: saved.y, ...stats, hp: saved.hp })
      enemy.archetypeId = archetype
      if (archetype === "elite") {
        enemy.isElite = true
        enemy.sprite.setTint(ELITE_TINT)
        enemy.sprite.setScale(ELITE_SCALE)
      }
    }

    for (const saved of snapshot.loot) {
      if (saved.type === "xp") {
        this.xpSystem.spawnGem(saved.x, saved.y, saved.value)
      } else if (saved.type === "gear") {
        const item = createItem({ baseId: saved.baseId, rarity: saved.rarity })
        this.gearDrops.spawnDropFromSave(saved.x, saved.y, item)
      } else if (saved.type === "chest") {
        this.bossDir.spawnChest(saved.x, saved.y)
      }
    }
  }

  /**
   * Fresh-boot entry point used by cmd:restart-run (replay current stage).
   * Stashes the payload in the module-level carrier so it survives the window
   * between SHUTDOWN (bridge unsubs cleared) and the next init() call.
   *
   * Explicit stop() before start() ensures the SceneManager fully flushes the
   * old instance — including any paused physics world state — before creating
   * the new one.
   */
  private restartWithData(data: RunSceneData): void {
    pendingRunData = data
    this.scene.stop("RunScene")
    this.scene.start("RunScene", data)
  }

  /** Wire all Vue→Phaser command bridge listeners. */
  private wireCommands(): void {
    // NOTE: cmd:start-run is intentionally NOT wired here. It lives in
    // PhaserBridge.bootEngine() where it survives scene shutdown/restart
    // cycles and drives the SceneManager directly (scene.stop + scene.start).

    this.unsubs.push(this.specialSkills.wireCommand())

    const unsubRestart = phaserBridge.on("cmd:restart-run", () => {
      if (!this.currentStageId || this.currentWaveCount === undefined) return
      this.restartWithData({
        stageId: this.currentStageId,
        difficulty: this.currentDifficulty,
        waveCount: this.currentWaveCount,
      })
    })
    this.unsubs.push(unsubRestart)

    const unsubEnd = phaserBridge.on("cmd:end-run", () => {
      if (!this.waitingForStart && !this.runEnded) {
        this.endRun(false)
      }
    })
    this.unsubs.push(unsubEnd)

    const unsubPause = phaserBridge.on("cmd:pause", () => {
      if (this.waitingForStart || this.runEnded) return
      if (!this.scene.isPaused()) {
        this.resetAllInputs()
        // Save a snapshot before pausing so if the user closes the app
        // while paused, we have the latest state.
        this.emitHeartbeat()
        this.scene.pause()
        phaserBridge.emit("run:paused", {})
      }
    })
    this.unsubs.push(unsubPause)

    const unsubResume = phaserBridge.on("cmd:resume", () => {
      if (this.scene.isPaused()) {
        this.resetAllInputs()
        this.scene.resume()
        phaserBridge.emit("run:resumed", {})
      }
    })
    this.unsubs.push(unsubResume)
  }

  /** ESC key emits cmd:pause (desktop convenience). */
  private wireEscKey(): void {
    const esc = this.input.keyboard?.addKey(Phaser.Input.Keyboard.KeyCodes.ESC)
    esc?.on("down", () => {
      if (this.waitingForStart || this.runEnded) return
      if (this.scene.isPaused()) {
        phaserBridge.emit("cmd:resume", {})
      } else {
        phaserBridge.emit("cmd:pause", {})
      }
    })
  }

  /**
   * Frame loop order:
   *   1. Apply input → player movement.
   *   2. Drive enemy tracking + hit-flash decay.
   *   3. Advance projectile lifetimes.
   *   4. Tick combat (auto-fire nearest).
   *   5. Tick XP gem magnet + collect.
   *   6. Tick LevelUpDirector (XP emit throttle).
   *   7. Tick BossDirector (boss tracking + hit-flash).
   *   8. Tick wave spawner.
   *   9. Emit throttled UI events.
   *  10. Check player death → end run.
   */
  update(_time: number, delta: number): void {
    if (!this.isActive || this.waitingForStart || this.runEnded) return

    if (this.needsHudSync) {
      this.needsHudSync = false
      this.syncHudState()
    }

    this.runElapsedMs += delta

    const effectiveDelta = delta * this.specialSkills.timeScale

    const vector = this.input$.readVector(this.vectorScratch)
    this.player.move(vector, effectiveDelta, WORLD_MIN, WORLD_MAX)

    const playerPos = this.player.getWorldPosition()
    this.enemies.update(effectiveDelta, playerPos.x, playerPos.y)
    this.projectiles.update(effectiveDelta)
    this.specialSkills.update()
    this.combat.update(effectiveDelta)
    this.xpSystem.update(effectiveDelta)
    this.bossDir.update(effectiveDelta)
    this.spawner.update(effectiveDelta)

    if (this.playerHurtCooldownMs > 0) this.playerHurtCooldownMs -= delta
    if (this.bossHurtCooldownMs > 0) this.bossHurtCooldownMs -= delta

    this.lastHpEmit += delta
    if (this.lastHpEmit >= HP_EMIT_INTERVAL_MS) {
      this.lastHpEmit = 0
      this.emitHpNow()
    }

    this.lastCombatEmit += delta
    if (this.lastCombatEmit >= COMBAT_STATS_EMIT_INTERVAL_MS) {
      this.lastCombatEmit = 0
      this.emitCombatStats()
    }

    if (this.player.hp <= 0) {
      this.endRun(false)
    }
  }

  // ─── Collision wiring ─────────────────────────────────────────────────────

  /**
   * One-time collider wiring. Disabled physics bodies are skipped by
   * arcade — we pay zero per-frame cost for dead entities.
   */
  private wireOverlaps(): void {
    // Projectile → Enemy
    this.physics.add.overlap(
      this.projectiles.group,
      this.enemies.group,
      (projSprite, enemySprite) => {
        const arcadeProj = projSprite as Phaser.Physics.Arcade.Sprite
        const arcadeEnemy = enemySprite as Phaser.Physics.Arcade.Sprite
        const projectile = arcadeProj.getData("entity") as Projectile | undefined
        const enemy = arcadeEnemy.getData("entity") as Enemy | undefined
        if (!projectile || !enemy) return
        if (!projectile.alive || !enemy.alive) return
        // Prevent the same enemy from being hit twice by a piercing projectile
        if (projectile.hitSprites.has(arcadeEnemy)) return

        projectile.hitSprites.add(arcadeEnemy)
        const lethal = enemy.applyDamage(projectile.damage)

        if (projectile.piercesRemaining === 0) {
          // Standard — release on first contact
          this.projectiles.release(projectile)
        } else if (projectile.piercesRemaining > 0) {
          // Finite pierce budget — consume one charge
          projectile.piercesRemaining--
        }
        // piercesRemaining === -1: infinite pierce; never released by hits

        if (lethal) this.onEnemyKilled(enemy)
      }
    )

    // Projectile → Boss
    this.physics.add.overlap(
      this.projectiles.group,
      this.bossDir.bossGroup,
      (projSprite, bossSprite) => {
        const arcadeProj = projSprite as Phaser.Physics.Arcade.Sprite
        const arcadeBoss = bossSprite as Phaser.Physics.Arcade.Sprite
        const projectile = arcadeProj.getData("entity") as Projectile | undefined
        const boss = arcadeBoss.getData("entity") as Boss | undefined
        if (!projectile || !boss) return
        if (!projectile.alive || !boss.alive) return
        if (projectile.hitSprites.has(arcadeBoss)) return

        projectile.hitSprites.add(arcadeBoss)
        const lethal = boss.applyDamage(projectile.damage)

        if (projectile.piercesRemaining === 0) {
          this.projectiles.release(projectile)
        } else if (projectile.piercesRemaining > 0) {
          projectile.piercesRemaining--
        }

        if (lethal) this.onBossKilled(boss)
      }
    )

    // Player → Enemy contact damage
    this.physics.add.overlap(
      this.player.container,
      this.enemies.group,
      (_playerObj, enemySprite) => {
        const enemy = (enemySprite as Phaser.Physics.Arcade.Sprite).getData("entity") as
          | Enemy
          | undefined
        if (!enemy || !enemy.alive) return
        if (this.playerHurtCooldownMs > 0) return

        this.player.takeDamage(enemy.damage)
        this.playerHurtCooldownMs = PLAYER_HURT_COOLDOWN_MS
        this.emitHpNow()
      }
    )

    // Player → Boss contact damage
    this.physics.add.overlap(
      this.player.container,
      this.bossDir.bossGroup,
      (_playerObj, bossSprite) => {
        const boss = (bossSprite as Phaser.Physics.Arcade.Sprite).getData("entity") as
          | Boss
          | undefined
        if (!boss || !boss.alive) return
        if (this.bossHurtCooldownMs > 0) return

        this.player.takeDamage(boss.damage)
        this.bossHurtCooldownMs = BOSS_HURT_COOLDOWN_MS
        this.emitHpNow()
      }
    )

    // Player → Chest (open on touch)
    this.physics.add.overlap(
      this.player.container,
      this.bossDir.chestGroup,
      (_playerObj, chestSprite) => {
        const chest = (chestSprite as Phaser.Physics.Arcade.Sprite).getData("entity") as
          | Chest
          | undefined
        if (!chest || !chest.alive || chest.isOpen) return
        this.bossDir.openChest(chest)
      }
    )

    // Player → Ground gear drop (collect on touch)
    this.physics.add.overlap(
      this.player.container,
      this.gearDrops.group,
      (_playerObj, dropSprite) => {
        const drop = (dropSprite as Phaser.Physics.Arcade.Sprite).getData("entity") as
          | GearDrop
          | undefined
        if (!drop || !drop.alive || drop.isCollected) return
        this.gearDrops.collectDrop(drop)
      }
    )
  }

  // ─── Kill / end-run logic ──────────────────────────────────────────────────

  private onEnemyKilled(enemy: Enemy): void {
    const x = enemy.sprite.x
    const y = enemy.sprite.y
    const xp = enemy.xpValue
    const isElite = enemy.isElite
    this.deathEmitter.explode(6, x, y)
    this.runGold += goldForKill(enemy.goldValue, this.spawner.currentWave)
    this.enemies.release(enemy)
    this.xpSystem.spawnGem(x, y, xp)
    // Gear drop chance: 1% regular, 5% elite
    this.gearDrops.tryDropFromEnemy(x, y, isElite)
    phaserBridge.emit("run:enemy-killed", { x, y, xp })
  }

  /**
   * Called when a projectile kills a boss. Captures stats before releasing
   * the entity, then delegates visual/chest logic to BossDirector.
   */
  private onBossKilled(boss: Boss): void {
    const x = boss.sprite.x
    const y = boss.sprite.y
    const xp = boss.xpValue
    const goldValue = boss.goldValue
    // BossDirector fires the death burst and drops a chest
    this.bossDir.onBossKilled(boss, x, y)
    // Spawn XP gems at the boss's death position
    this.xpSystem.spawnGem(x, y, xp)
    this.runGold += goldForKill(goldValue, this.spawner.currentWave)
    phaserBridge.emit("run:enemy-killed", { x, y, xp })
  }

  private endRun(victory: boolean): void {
    if (this.runEnded) return
    this.runEnded = true
    // Prevent any stale callbacks from accessing systems after this point.
    this.isActive = false

    // Stop the heartbeat — the run is over, no more snapshots needed.
    if (this.heartbeatTimer) {
      this.heartbeatTimer.destroy()
      this.heartbeatTimer = null
    }

    // Clear the persisted mid-run snapshot now that the run has ended normally.
    useGameState().clearActiveRun()

    // Halt spawning and pause physics immediately — no more game-state changes
    // should happen between now and scene teardown.
    this.spawner?.stop()
    this.physics.world.pause()

    const wave = this.spawner.currentWave
    const gs = useGameState()

    // Persist enemy kill gold + highest wave to permanent state
    gs.recordHighestWave(wave)
    if (this.runGold > 0) {
      gs.addCurrency({ gold: this.runGold })
    }

    // Award hero XP: 50 per wave survived + 500 bonus for victory
    const heroXp = wave * 50 + (victory ? 500 : 0)
    gs.addHeroXp(gs.state.selectedHeroId, heroXp)

    // Merge loot from all sources: boss chests + ground gear drops
    const chestLoot = this.bossDir.totalRunLoot
    const dropLoot = this.gearDrops.totalRunLoot
    const allItems = [...chestLoot.items, ...dropLoot.items]
    const totalGold = chestLoot.gold + dropLoot.gold + this.runGold
    const totalDiamonds = chestLoot.diamonds + dropLoot.diamonds

    phaserBridge.emit("run:ended", {
      survivedWaves: wave,
      victory,
      stageId: this.currentStageId,
      rewards: {
        currency: { gold: totalGold, diamonds: totalDiamonds },
        items: allItems,
        xp: heroXp,
      },
    })

    // Queue a scene pause for the next frame. No delayedCall — the queued
    // pause fires before any restart can process (they're also queued), so
    // there is no race with the restart path.
    this.scene.pause()
  }

  // ─── Particle / texture builders ──────────────────────────────────────────

  private buildDeathEmitter(): void {
    this.deathEmitter = this.add.particles(0, 0, PARTICLE_TEXTURE_KEY, {
      lifespan: 380,
      speed: { min: 60, max: 180 },
      angle: { min: 0, max: 360 },
      scale: { start: 1, end: 0 },
      alpha: { start: 1, end: 0 },
      tint: [0x4e6b2c, 0x6ea74a, 0x3e5a25],
      quantity: 0,
      emitting: false,
    })
    this.deathEmitter.setDepth(7)
  }

  private buildParticleTexture(): void {
    if (this.textures.exists(PARTICLE_TEXTURE_KEY)) return
    const g = this.make.graphics({ x: 0, y: 0 }, false)
    g.fillStyle(0xffffff, 1)
    g.fillRect(0, 0, 4, 4)
    g.generateTexture(PARTICLE_TEXTURE_KEY, 4, 4)
    g.destroy()
  }

  /**
   * Pre-bakes the soft radial gradient used by the MU-style enhancement glow.
   *
   * Why pre-bake: WebGL filter shaders (`postFX.addGlow`) cost ~1ms per object
   * per frame and tank FPS in heavy combat. A pre-baked texture rendered as an
   * additive sprite is essentially free — the GPU just samples once and blends.
   *
   * Technique: ~32 concentric white circles drawn at low alpha. Alpha
   * accumulates more strongly toward the center (where every circle overlaps),
   * less toward the edges, producing a smooth Gaussian-ish falloff suitable for
   * tinting + additive blending.
   */
  private buildGlowMaskTexture(): void {
    if (this.textures.exists(GLOW_TEXTURE_KEY)) return
    const g = this.make.graphics({ x: 0, y: 0 }, false)

    const center = GLOW_TEXTURE_SIZE / 2
    const maxRadius = center
    const steps = 32
    for (let i = steps; i > 0; i--) {
      const t = i / steps
      g.fillStyle(0xffffff, 0.06)
      g.fillCircle(center, center, maxRadius * t)
    }

    g.generateTexture(GLOW_TEXTURE_KEY, GLOW_TEXTURE_SIZE, GLOW_TEXTURE_SIZE)
    g.destroy()
  }

  // ─── Input reset ──────────────────────────────────────────────────────────

  /**
   * Clears all stuck input state that Phaser misses while the scene is paused.
   * Must be called before every scene.resume() so the first post-pause frame
   * starts from a clean slate.
   *
   * - keyboard.resetKeys()  → un-sticks physical keys released during pause
   * - input$.reset()        → zeroes the internal joystick vector
   * - run:input-reset event → tells JoystickOverlay to cancel any live pointer
   */
  resetAllInputs(): void {
    this.input.keyboard?.resetKeys()
    this.input$.reset()
    phaserBridge.emit("run:input-reset", {})
  }

  // ─── Bridge helpers ───────────────────────────────────────────────────────

  private emitHpNow(): void {
    phaserBridge.emit("run:hp-changed", {
      hp: this.player.hp,
      max: this.player.maxHp,
    })
  }

  emitStatsNow(): void {
    phaserBridge.emit("run:stats-changed", {
      stats: {
        atk: this.player.atk,
        hp: this.player.maxHp,
        def: this.player.def,
        moveSpeed: this.player.moveSpeed,
        attackSpeed: this.player.attackSpeed,
        critChance: this.player.critChance,
        critDmg: this.player.critDmg,
        pickupRadius: this.player.pickupRadius,
      },
    })
  }

  private emitCombatStats(): void {
    phaserBridge.emit("run:combat-stats", {
      fps: Math.round(this.game.loop.actualFps),
      enemyCount: this.enemies.countAlive(),
      projectileCount: this.projectiles.countAlive(),
    })
  }

  // ─── State helpers ────────────────────────────────────────────────────────

  private readEquippedSnapshot(): {
    inventory: readonly Item[]
    equipped: Partial<Record<EquipSlot, ItemId>>
  } {
    const snap = useGameState().snapshot()
    return { inventory: snap.inventory, equipped: snap.equipped }
  }

  // ─── Background / border builders ────────────────────────────────────────

  private buildTileTexture(): void {
    if (this.textures.exists(TILE_TEXTURE_KEY)) return
    const g = this.make.graphics({ x: 0, y: 0 }, false)

    g.fillStyle(0x2a1d10, 1)
    g.fillRect(0, 0, TILE_SIZE, TILE_SIZE)
    g.fillStyle(0x3a2a18, 1)
    g.fillRect(0, 0, TILE_SIZE, TILE_SIZE / 2)

    g.fillStyle(0x4e5b2c, 1)
    for (let i = 0; i < 20; i++) {
      const x = Phaser.Math.Between(0, TILE_SIZE - 2)
      const y = Phaser.Math.Between(0, TILE_SIZE - 2)
      g.fillRect(x, y, 2, 2)
    }
    g.fillStyle(0x6e7a3a, 1)
    for (let i = 0; i < 8; i++) {
      const x = Phaser.Math.Between(0, TILE_SIZE - 1)
      const y = Phaser.Math.Between(0, TILE_SIZE - 1)
      g.fillRect(x, y, 1, 1)
    }

    g.lineStyle(1, 0x0f0a06, 0.75)
    g.strokeRect(0, 0, TILE_SIZE, TILE_SIZE)
    g.lineStyle(1, 0x0f0a06, 0.4)
    g.lineBetween(TILE_SIZE / 2, 0, TILE_SIZE / 2, TILE_SIZE)
    g.lineBetween(0, TILE_SIZE / 2, TILE_SIZE, TILE_SIZE / 2)

    g.generateTexture(TILE_TEXTURE_KEY, TILE_SIZE, TILE_SIZE)
    g.destroy()
  }

  private buildBackground(): void {
    this.ground = this.add.tileSprite(0, 0, WORLD_SIZE, WORLD_SIZE, TILE_TEXTURE_KEY)
    this.ground.setOrigin(0.5, 0.5)
    this.ground.setDepth(-100)
  }

  private buildWorldBorder(): void {
    this.worldBorder = this.add.graphics()
    this.worldBorder.setDepth(-50)

    this.worldBorder.fillStyle(COLOR_BORDER, 1)
    this.worldBorder.fillRect(
      WORLD_MIN - BORDER_THICKNESS,
      WORLD_MIN - BORDER_THICKNESS,
      WORLD_SIZE + BORDER_THICKNESS * 2,
      BORDER_THICKNESS
    )
    this.worldBorder.fillRect(
      WORLD_MIN - BORDER_THICKNESS,
      WORLD_MAX,
      WORLD_SIZE + BORDER_THICKNESS * 2,
      BORDER_THICKNESS
    )
    this.worldBorder.fillRect(WORLD_MIN - BORDER_THICKNESS, WORLD_MIN, BORDER_THICKNESS, WORLD_SIZE)
    this.worldBorder.fillRect(WORLD_MAX, WORLD_MIN, BORDER_THICKNESS, WORLD_SIZE)

    this.worldBorder.lineStyle(4, COLOR_BORDER_RIM, 0.95)
    this.worldBorder.strokeRect(WORLD_MIN, WORLD_MIN, WORLD_SIZE, WORLD_SIZE)
  }

  // ─── Teardown ─────────────────────────────────────────────────────────────

  /**
   * Full scene teardown — called on both SHUTDOWN (scene.start / scene.stop)
   * and DESTROY events. Idempotent: the `isActive` flag prevents double-runs.
   *
   * Execution order matters. Phaser's ArcadePhysics and Time plugins register
   * their own SHUTDOWN listeners during `start()`, which fires BEFORE `create()`
   * (where we register ours). This means when SHUTDOWN emits:
   *   1. ArcadePhysics.shutdown() → bodies cleared, colliders removed
   *   2. Clock.shutdown()         → all time events removed
   *   3. OUR shutdown()           → pools released, bridge unsubs, input destroyed
   *
   * Because physics is already down by the time we run, we skip
   * `physics.world.pause()` here (done eagerly in endRun() instead).
   * `time.removeAllEvents()` is belt-and-suspenders; Clock has already run it.
   */
  private shutdown(): void {
    console.log("PHASER: RunScene Shutdown")
    // Guard against double-run from SHUTDOWN + DESTROY both firing.
    if (!this.isActive && this.unsubs.length === 0) return
    this.isActive = false

    // Unsubscribe all bridge listeners first — nothing should respond to
    // commands while the scene is tearing down.
    for (const unsub of this.unsubs) unsub()
    this.unsubs.length = 0

    // Nullify heartbeat reference — Phaser's Clock.shutdown() will destroy
    // all timer events, but clearing the reference prevents any stale access.
    this.heartbeatTimer = null

    // Belt-and-suspenders: cancel any pending timer callbacks (e.g., a queued
    // scene pause) before Phaser's Clock shutdown removes them anyway.
    this.time?.removeAllEvents()

    // Stop the spawn director so no new enemies queue after teardown.
    this.spawner?.stop()

    // Destroy the input adapter (removes Phaser keyboard/pointer listeners).
    this.input$?.destroy()

    // Release every object pool — returns all active entities to the inactive
    // state so sprites are hidden and physics bodies are disabled.
    this.enemies?.releaseAll()
    this.projectiles?.releaseAll()
    this.xpSystem?.releaseAll()
    this.bossDir?.releaseAll()
    this.gearDrops?.releaseAll()

    // Dispose systems that hold bridge subscriptions of their own.
    this.levelUpDir?.destroy()
    this.specialSkills?.destroy()
  }
}
