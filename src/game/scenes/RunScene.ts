import * as Phaser from "phaser"
import { Player } from "@/game/entities/Player"
import { InputAdapter } from "@/game/input/InputAdapter"
import { phaserBridge } from "@/game/PhaserBridge"
import type { StageId } from "@/types/ids"
import type { Difficulty } from "@/types/stages"
import { EnemyPool } from "@/game/pools/EnemyPool"
import { ProjectilePool } from "@/game/pools/ProjectilePool"
import { CombatSystem } from "@/game/systems/CombatSystem"
import { SpawnDirector } from "@/game/systems/SpawnDirector"
import { XpSystem } from "@/game/systems/XpSystem"
import { LevelUpDirector } from "@/game/systems/LevelUpDirector"
import { PauseReasons } from "@/game/systems/PauseReasons"
import { BossDirector } from "@/game/systems/BossDirector"
import { HitEffects } from "@/game/systems/HitEffects"
import { GearDropSystem } from "@/game/systems/GearDropSystem"
import { RunLootLedger } from "@/game/systems/RunLootLedger"
import { SpecialSkillSystem } from "@/game/systems/SpecialSkillSystem"
import { BasicAttackSystem } from "@/game/systems/BasicAttackSystem"
import { DamageNumberSystem } from "@/game/systems/DamageNumberSystem"
import { goldForKill } from "@/data/loot.rules"
import { stageNumberOf, waveCountForStage } from "@/data/stages.config"
import type { EquippedWeaponInfo, HeroLoadout } from "@/types/events"
import type {
  MidRunSnapshot,
  EnemySnapshot,
  LootCollectedCallback,
} from "@/types/save"
import { buildHeartbeatSnapshot } from "@/game/util/buildHeartbeatSnapshot"
import { buildRunRandomWiring } from "@/game/util/buildRunRandomWiring"
import type { RunRandom } from "@/data/runRandom"
import { buildRunRewards } from "@/game/util/buildRunRewards"
import { spawnDebugGearDrop } from "@/game/util/spawnDebugGearDrop"
import { createLootCollectedHandler } from "@/game/util/createLootCollectedHandler"
import { VictoryCollector } from "@/game/systems/VictoryCollector"
import { hydrateRunLoot } from "@/game/util/hydrateRunLoot"
import { resolveResumePosition } from "@/game/util/resolveResumePosition"
import { isBossWaveNumber, scaleEnemyStats } from "@/data/waves.config"
import { DEFAULT_HERO_ID, heroXpForRun } from "@/data/heroes.config"
import { BASE_CHARACTER_STATS, NO_RUN_EFFECTS } from "@/types/character"
import type { RunEffects } from "@/types/character"
import type { Enemy } from "@/game/entities/Enemy"
import { ORC_TEXTURES } from "@/game/entities/Enemy"
import type { Boss } from "@/game/entities/Boss"
import type { Projectile } from "@/game/entities/Projectile"

// ─── Weapon PNG textures (resolved by Vite at build time) ────────────────────
import wpnSword from "@/assets/items/dex_sword.png"
import wpnBow from "@/assets/items/dex_bow.png"
import wpnStaff from "@/assets/items/dex_staff.png"

// ─── Orc sprite-sheet URLs (resolved by Vite at build time) ──────────────────
import orcWalkFront from "@/assets/enemies/orc/Front - Walking.png"
import orcWalkBack from "@/assets/enemies/orc/Back - Walking.png"
import orcWalkLeft from "@/assets/enemies/orc/Left - Walking.png"
import orcWalkRight from "@/assets/enemies/orc/Right - Walking.png"
import orcAttackFront from "@/assets/enemies/orc/Front - Attacking.png"
import orcAttackBack from "@/assets/enemies/orc/Back - Attacking.png"
import orcAttackLeft from "@/assets/enemies/orc/Left - Attacking.png"
import orcAttackRight from "@/assets/enemies/orc/Right - Attacking.png"
import orcDeath from "@/assets/enemies/orc/Dying.png"
import { createTouchWindowState, tickTouchWindow, tryTouchHit } from "@/game/util/touchDamage"

interface RunSceneData {
  stageId?: StageId
  difficulty?: Difficulty
  waveCount?: number
  equippedWeapon?: EquippedWeaponInfo
  resumeSnapshot?: MidRunSnapshot
  /** The run's seed from cmd:start-run; absent on the idle cold boot. */
  seed?: string
  /** The run's material factor from cmd:start-run (feature 012). Missing: 1. */
  materialFactor?: number
}

/**
 * Stands in for the seed while the scene idles in the lobby after the cold boot. Nothing is
 * played then, and every run restarts the scene with its own seed.
 */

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
const HEAL_EMIT_INTERVAL_MS = 100
const COMBAT_STATS_EMIT_INTERVAL_MS = 500
// Short global cooldown — only prevents the camera-shake from firing on every
// physics frame when several orcs connect simultaneously.  Actual per-hit
// gating is done by Enemy.hasDealtDamageThisCycle so all surrounding orcs
// can still deal damage independently within their own animation cycles.
const PLAYER_HURT_COOLDOWN_MS = 50

const COLOR_BORDER = 0x6b5e4b
const COLOR_BORDER_RIM = 0xe0b45a
const BORDER_THICKNESS = 32

const ENEMY_POOL_CAPACITY = 500
const PROJECTILE_POOL_CAPACITY = 1024
const GEM_POOL_CAPACITY = 1_000

/**
 * RunScene — M8 with waiting-for-start state and fresh-boot restart.
 *
 * The scene is always loaded when Phaser boots (so the canvas and camera
 * are ready) but all gameplay systems are frozen until cmd:start-run
 * arrives. This prevents enemies spawning while the user is in the lobby.
 *
 * Control flow:
 *   lobby:   waitingForStart = true  → update() no-ops
 *   start:   cmd:start-run → scene.restart(data) → init → create → beginRun
 *   in-run:  normal update loop
 *   pause:   cmd:pause → pause reason "player" + run:paused
 *   resume:  cmd:resume → clears "player" + run:resumed (ignored while the connection is lost)
 *   end:     player dies / cmd:end-run → endRun(false) → run:ended
 *   victory: last wave cleared → victory collect (chests open, loot pulled) → endRun(true) → run:ended (victory=true)
 *   restart: Vue abandons the server run and starts a new one (cmd:start-run with a new seed)
 *
 * Every `cmd:start-run` triggers a full `scene.restart()` so pools,
 * directors and the player entity are created from scratch. This is the
 * fix for the "frozen scene on new run" bug that happened when starting
 * a second run reused the paused, already-ended scene.
 *
 * The scene owns ephemeral run state only. It reports loot (`run:loot-collected`), heartbeat
 * snapshots (`run:heartbeat`) and the outcome (`run:ended`) over the bridge; the Vue gameplay
 * sync (`useGameplaySync`) applies every persistent write.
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
  /** Why the scene is paused: player, level-up offer, lost connection (research R9). */
  private pauseReasons!: PauseReasons
  private bossDir!: BossDirector
  private hitEffects!: HitEffects
  // The loadout's more-gold bonus for kill gold (feature 011 T013).
  private goldBonus = 0
  private gearDrops!: GearDropSystem
  private specialSkills!: SpecialSkillSystem
  private victoryCollector!: VictoryCollector
  private basicAttack: BasicAttackSystem | null = null
  private damageNumbers!: DamageNumberSystem
  private deathEmitter!: Phaser.GameObjects.Particles.ParticleEmitter

  private readonly vectorScratch = { x: 0, y: 0 }
  private lastHpEmit = 0
  private lastCombatEmit = 0
  private playerHurtCooldownMs = 0
  private readonly touchWindow = createTouchWindowState()
  /** Dev-only (cmd:debug-invulnerable): the hero takes no damage while true. */
  private debugInvulnerable = false
  // Lifesteal heals: the HP event goes out at most every HEAL_EMIT_INTERVAL_MS.
  private healEmitPending = false
  private healEmitCooldownMs = 0
  private runGold = 0
  /** Whole-run record of granted loot; seeded from the resume snapshot in create(). */
  private readonly ledger = new RunLootLedger()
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
  /** The stage's 1-based number; 1 when no stage is set (tests that boot the scene bare). */
  private get stageNumber(): number {
    return this.currentStageId ? stageNumberOf(this.currentStageId) : 1
  }
  private currentWeaponInfo: EquippedWeaponInfo | null = null
  private currentResumeSnapshot: MidRunSnapshot | null = null
  private currentSeed: string | null = null
  /** Share of the material drops this run keeps (feature 012, research R17). */
  private currentMaterialFactor = 1
  private runRandom!: RunRandom
  private shouldAutoStart = false

  // Heartbeat persistence
  private heartbeatTimer: Phaser.Time.TimerEvent | null = null
  private runElapsedMs = 0

  constructor() {
    super({ key: "RunScene" })
  }

  /**
   * Phaser lifecycle hook — runs before create(). Loads orc sprite-sheets via
   * Vite-resolved URLs so assets are hash-fingerprinted in production builds.
   * Phaser's loader skips keys that are already in the texture cache, so
   * repeated scene restarts do not re-download assets.
   */
  preload(): void {
    // Weapon PNG textures — keyed to match WEAPON_TYPE_TEXTURE in Player.ts.
    // Phaser skips keys already in the texture cache, so restarts are free.
    if (!this.textures.exists("wpn_sword")) this.load.image("wpn_sword", wpnSword)
    if (!this.textures.exists("wpn_bow")) this.load.image("wpn_bow", wpnBow)
    if (!this.textures.exists("wpn_staff")) this.load.image("wpn_staff", wpnStaff)

    const SHEET = { frameWidth: 480, frameHeight: 480 }
    this.load.spritesheet(ORC_TEXTURES.walkFront, orcWalkFront, SHEET)
    this.load.spritesheet(ORC_TEXTURES.walkBack, orcWalkBack, SHEET)
    this.load.spritesheet(ORC_TEXTURES.walkLeft, orcWalkLeft, SHEET)
    this.load.spritesheet(ORC_TEXTURES.walkRight, orcWalkRight, SHEET)
    this.load.spritesheet(ORC_TEXTURES.attackFront, orcAttackFront, SHEET)
    this.load.spritesheet(ORC_TEXTURES.attackBack, orcAttackBack, SHEET)
    this.load.spritesheet(ORC_TEXTURES.attackLeft, orcAttackLeft, SHEET)
    this.load.spritesheet(ORC_TEXTURES.attackRight, orcAttackRight, SHEET)
    this.load.spritesheet(ORC_TEXTURES.death, orcDeath, SHEET)
  }

  /**
   * Phaser lifecycle hook — receives the data payload passed to
   * `scene.restart(data)` / `scene.start("RunScene", data)`. This is the
   * first method called on each (re)boot, before create().
   */
  init(data: RunSceneData = {}): void {
    console.log("PHASER: RunScene Init", data)
    console.log("[Persistence] Resuming Wave:", data.resumeSnapshot?.currentWave ?? "(fresh run)")
    const incoming: RunSceneData = {
      stageId: data.stageId,
      difficulty: data.difficulty,
      waveCount: data.waveCount,
      equippedWeapon: data.equippedWeapon,
      resumeSnapshot: data.resumeSnapshot,
      seed: data.seed,
      materialFactor: data.materialFactor,
    }

    if (incoming.stageId && incoming.difficulty && incoming.waveCount) {
      this.currentStageId = incoming.stageId
      this.currentDifficulty = incoming.difficulty
      this.currentWaveCount = incoming.waveCount
      this.currentWeaponInfo = incoming.equippedWeapon ?? null
      this.currentResumeSnapshot = incoming.resumeSnapshot ?? null
      this.currentSeed = incoming.seed ?? null
      this.currentMaterialFactor = incoming.materialFactor ?? 1
      this.shouldAutoStart = true
    } else {
      // Cold boot (initial Phaser start) — sit idle in the lobby.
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

    // Diagnostic guard: the procedural orc texture must never exist in this build.
    // If this throws, old ensureOrcTexture() code is still running somewhere.
    if (this.textures.exists("enemy_orc_green")) {
      throw new Error("OLD ORC TEXTURE STILL EXISTS — ensureOrcTexture() is still being called!")
    }

    this.runEnded = false
    this.runGold = 0
    this.lastHpEmit = 0
    this.lastCombatEmit = 0
    this.playerHurtCooldownMs = 0
    this.touchWindow.windowMs = 0
    this.debugInvulnerable = false

    this.buildTileTexture()
    this.buildParticleTexture()
    this.buildGlowMaskTexture()
    this.registerOrcAnimations()
    this.buildBackground()
    this.buildWorldBorder()

    const loadout = this.readLoadout()
    this.player = new Player(this, 0, 0, loadout.stats, loadout.heroId)
    this.player.updateAppearance({ inventory: loadout.inventory, equipped: loadout.equipped })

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
    this.damageNumbers = new DamageNumberSystem(this)

    this.buildDeathEmitter()

    // One RunRandom per run; a resumed run restores its stream states and drop counters.
    const wiring = buildRunRandomWiring({
      seed: this.currentSeed,
      resumeSnapshot: this.currentResumeSnapshot,
      autoStart: this.shouldAutoStart,
      stageId: this.currentStageId,
      difficulty: this.currentDifficulty,
      materialFactor: this.currentMaterialFactor,
    })
    if (wiring.missingSeed) {
      console.error("PHASER: run requested without a seed; staying idle")
      this.shouldAutoStart = false
      this.currentResumeSnapshot = null
    }
    this.ledger.seed(this.currentResumeSnapshot?.collectedLoot)
    const { runSeed } = wiring
    this.runRandom = wiring.runRandom
    const streams = this.runRandom.streams
    const onLootCollected: LootCollectedCallback = createLootCollectedHandler({
      ledger: this.ledger,
      isRunLive: () =>
        this.isActive && !this.waitingForStart && !this.runEnded && this.currentStageId !== null,
      buildSnapshot: () => this.buildSnapshot(),
      emit: (payload) => phaserBridge.emit("run:loot-collected", payload),
    })
    this.gearDrops = new GearDropSystem(this, {
      player: this.player,
      worldMin: WORLD_MIN,
      worldMax: WORLD_MAX,
      onLootCollected,
      runSeed,
      dropChance: streams.dropChance,
      stoneDrops: streams.stoneDrops,
      scrollDrops: streams.scrollDrops,
      materialDropScales: wiring.materialDropScales,
      stageNumber: this.stageNumber,
      difficulty: this.currentDifficulty,
      initialDropIndices: wiring.dropIndices,
    })
    this.bossDir = new BossDirector(this, this.player, {
      onLootCollected,
      runSeed,
      stageNumber: this.stageNumber,
      difficulty: this.currentDifficulty,
      devRun: import.meta.env.DEV,
      materialDropScales: wiring.materialDropScales,
      initialChestIndex: wiring.chestIndex,
      spawnSpilled: (x, y, item, identity) => this.gearDrops.spawnSpilled(x, y, item, identity),
    })

    // Lifesteal and freeze. The enemy pool was built before the streams existed, so it gets its
    // listener now (research R4); the construction order of the scene stays as it was.
    this.hitEffects = new HitEffects({
      player: this.player,
      random: streams.effects,
      onHealed: () => {
        this.healEmitPending = true
      },
    })
    this.healEmitPending = false
    this.healEmitCooldownMs = 0
    this.enemies.setHitListener(this.hitEffects.listener)
    this.bossDir.setHitListener(this.hitEffects.listener)

    this.combat = new CombatSystem({
      player: this.player,
      enemies: this.enemies,
      projectiles: this.projectiles,
      bosses: this.bossDir,
      random: streams.combat,
    })

    // When resuming, seed the LevelUpDirector with the saved skill progression
    // and pending offer so the HUD and any in-flight level-up modal are correct
    // from frame 1 without a second restoreState() call in beginRun().
    const resumeInitState = this.currentResumeSnapshot
      ? {
          level: this.currentResumeSnapshot.currentLevel,
          xp: this.currentResumeSnapshot.currentXp,
          upgrades: this.currentResumeSnapshot.activeUpgrades,
          pendingChoiceKeys: this.currentResumeSnapshot.pendingLevelUpChoices,
        }
      : undefined

    this.pauseReasons = new PauseReasons(this, { onTransition: () => this.resetAllInputs() })
    this.levelUpDir = new LevelUpDirector(
      this,
      this.player,
      this.combat,
      streams.levelup,
      // Nothing to do before resuming: PauseReasons.onTransition already resets the inputs.
      () => undefined,
      resumeInitState,
      // Snapshot immediately whenever a level-up triggers so the pending offer
      // is persisted before the scene pauses for the card selection UI.
      () => {
        this.saveHeartbeatSnapshot()
      },
      this.pauseReasons
    )
    this.xpSystem = new XpSystem(this, this.player, this.levelUpDir, GEM_POOL_CAPACITY)

    this.spawner = new SpawnDirector(this, this.enemies, this.player, {
      worldMin: WORLD_MIN,
      worldMax: WORLD_MAX,
      random: streams.spawn,
      difficulty: this.currentDifficulty,
      stageNumber: this.stageNumber,
      bossDir: this.bossDir,
      maxWave: this.currentWaveCount,
      onVictory: () => this.handleVictory(),
      initialWave: this.currentResumeSnapshot?.currentWave,
      restoreMode: !!this.currentResumeSnapshot,
      spawnedThisWave: this.currentResumeSnapshot?.spawnedThisWave,
    })

    this.specialSkills = new SpecialSkillSystem(this, this.player, this.enemies, this.projectiles, {
      onEnemyKilled: (enemy) => this.onEnemyKilled(enemy),
    }, streams.skills)

    this.applyRunEffects(loadout.effects)

    this.victoryCollector = new VictoryCollector({
      xpSystem: this.xpSystem,
      bossDir: this.bossDir,
      gearDrops: this.gearDrops,
      onDone: () => this.endRun(true),
    })

    this.wireOverlaps()
    this.wireCommands()
    this.wireEscKey()

    // Apply the loadout's stats ONLY while waiting for start. Gear cannot change during a run,
    // but Vue re-sends the loadout after every mid-run save and loot grant, and re-applying the
    // stats then would reset the run bonuses (addRunBonus/addRunMultiplier are cumulative).
    const unsubLoadout = phaserBridge.on("cmd:sync-loadout", (updatedLoadout) => {
      if (this.waitingForStart && !this.currentResumeSnapshot) {
        this.player.applyStats(updatedLoadout.stats)
      }
      // The effects follow the stats: fixed once the run has started.
      if (this.waitingForStart) this.applyRunEffects(updatedLoadout.effects)
      this.player.updateAppearance({
        inventory: updatedLoadout.inventory,
        equipped: updatedLoadout.equipped,
      })
    })
    this.unsubs.push(unsubLoadout)

    // Use .once() with explicit `this` binding — both SHUTDOWN (fires on
    // scene.start/scene.stop) and DESTROY (fires on game.destroy) trigger
    // cleanup. The idempotent guard inside shutdown() makes double-calls safe.
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.shutdown, this)
    this.events.once(Phaser.Scenes.Events.DESTROY, this.shutdown, this)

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
    this.input$.setCapture(true)
    this.runElapsedMs = 0

    const resume = this.currentResumeSnapshot
    if (resume) {
      this.runElapsedMs = resume.elapsedTime
      this.runGold = resume.collectedGold

      // Restore saved weapon — overrides what was resolved at scene start.
      if (resume.equippedWeapon) {
        this.currentWeaponInfo = resume.equippedWeapon
      }

      // Clamp saved HP to maxHp in case gear was changed between sessions.
      this.player.hp = Math.min(resume.currentHp, this.player.maxHp)

      // Put the hero back where the run was saved, before loot is hydrated and before the first
      // heartbeat. The body follows the container on the next physics step.
      const resumePosition = resolveResumePosition(resume.heroPosition, WORLD_MIN, WORLD_MAX)
      this.player.container.setPosition(resumePosition.x, resumePosition.y)
      // Start the camera on the restored hero too, so it does not lerp in from the map centre and
      // SpawnDirector places off-screen spawns relative to the right view.
      this.cameras.main.centerOn(resumePosition.x, resumePosition.y)

      // Re-populate the enemy pool from the saved enemy array.
      // Pools are fresh (create() just built them), so no releaseAll() needed.
      this.hydrateEnemies(resume.enemies, resume.currentWave)

      // Re-place XP gems, uncollected gear drops and unopened chests from the saved loot array.
      hydrateRunLoot(resume.loot, {
        xpSystem: this.xpSystem,
        gearDrops: this.gearDrops,
        bossDir: this.bossDir,
      })
    }

    // Seed the modular basic attack from the equipped weapon resolved by Vue.
    // Falls back to weaponType "none" (fist cleave) when the player starts
    // bare-handed so the hero always attacks something.
    const weaponInfo: EquippedWeaponInfo = this.currentWeaponInfo ?? {
      weaponType: "none",
      damage: 0,
      cooldown: 1000,
      range: 260,
    }
    this.basicAttack = new BasicAttackSystem(weaponInfo, {
      scene: this,
      player: this.player,
      enemies: this.enemies,
      projectiles: this.projectiles,
      bosses: this.bossDir,
      onEnemyKilled: (enemy) => this.onEnemyKilled(enemy),
      onBossKilled: (boss) => this.onBossKilled(boss),
      random: this.runRandom.streams.combat,
      onDamageDealt: (x, y, amount, isCrit) => this.damageNumbers.spawn(x, y, amount, isCrit),
    })

    // Re-sync paper-doll glows after lobby → run; ensures latest equipped levels from state.
    const loadout = this.readLoadout()
    this.applyRunEffects(loadout.effects)
    this.player.updateAppearance({ inventory: loadout.inventory, equipped: loadout.equipped })
    this.emitHpNow()
    this.emitStatsNow()

    // Start the 3-second persistence heartbeat so the run can be resumed after a reload.
    this.saveHeartbeatSnapshot()
    this.heartbeatTimer = this.time.addEvent({
      delay: 3000,
      loop: true,
      callback: this.saveHeartbeatSnapshot,
      callbackScope: this,
    })

    // Signal Vue that the run is live.  `isResume: true` tells HUD consumers to
    // skip their default-value resets so values already set by the LevelUpDirector
    // constructor (XP, weapons) and the SpawnDirector restoreMode (wave) are
    // preserved without a 0→N visual jump.
    phaserBridge.emit("run:started", { isResume: !!resume })
    // A new, restarted or resumed run always starts with the special skill ready (FR-013).
    this.specialSkills.emitCooldownNow()

    if (resume) {
      // Re-broadcast correct state AFTER run:started so any consumer that does
      // reset unconditionally (e.g. isRunActive flag toggles) gets the right
      // values as its very next update.
      this.levelUpDir.forceEmitCurrentState()
      phaserBridge.emit("run:wave-changed", {
        wave: this.spawner.currentWave,
        isBossWave: isBossWaveNumber(this.spawner.currentWave, waveCountForStage(this.stageNumber)),
      })
      this.emitHpNow()
      this.emitStatsNow()

      // Populate the PauseOverlay skill list with every skill picked this run.
      phaserBridge.emit("run:skills-restored", {
        cardKeys: resume.activeUpgrades,
      })

      // Re-show any level-up offer that was pending when the run was saved.
      // Deferred so Vue finishes processing run:started before the scene pauses.
      if (resume.pendingLevelUpChoices && resume.pendingLevelUpChoices.length > 0) {
        this.time.delayedCall(150, () => {
          if (this.isActive) this.levelUpDir.restoreOffer()
        })
      }

      this.currentResumeSnapshot = null
    }
  }

  /**
   * Recreates enemies from a saved snapshot array.
   * Each entry carries the archetype so we can recover the wave-scaled stats
   * (damage, moveSpeed, xpValue, goldValue) and then override HP with the
   * exact saved value so damaged enemies are not fully healed on resume.
   * "boss" entries are routed to BossDirector, which owns the boss pool. The director's wave
   * is already set: SpawnDirector's restoreMode constructor (run in create()) calls setWave.
   */
  private hydrateEnemies(saved: ReadonlyArray<EnemySnapshot>, wave: number): void {
    for (const snap of saved) {
      if (snap.archetypeId === "boss") {
        this.bossDir.restoreBoss(snap.x, snap.y, snap.hp)
        continue
      }

      const enemy = this.enemies.acquire()
      if (!enemy) continue

      const stats = scaleEnemyStats(snap.archetypeId, wave, this.stageNumber)
      enemy.spawn({ archetypeId: snap.archetypeId, x: snap.x, y: snap.y, ...stats })

      // Override HP with the actual saved value — the enemy may have been
      // damaged before the snapshot was taken.
      enemy.hp = Math.min(snap.hp, enemy.maxHp)

      // Re-apply elite visuals (tint + scale) if the snapshot flagged this enemy.
      if (snap.isElite) {
        enemy.isElite = true
        enemy.sprite.setTint(0xff8030)
        enemy.sprite.setScale(enemy.sprite.scaleX * 1.5)
      }
    }
  }

  /**
   * Builds a complete MidRunSnapshot and emits it as `run:heartbeat`; the Vue gameplay sync
   * stores it in the active-run slot. Called immediately on run start and then every 3 seconds
   * by the heartbeat timer, ensuring a page reload is transparent to the player.
   *
   * Serialization coverage:
   *   - Player: hp, level, xp, gold, position, equipped weapon
   *   - Skills: full LevelUpDirector state (picked keys + pending offer)
   *   - Enemies: all alive pool entries (bosses included) with archetype, elite flag, current hp, position
   *   - XP gems: every alive gem with position and value
   *   - Gear drops: every uncollected drop with position and full Item
   *   - Chests: every alive chest with position
   *   - Collected loot: the run ledger (items, gold, diamonds granted so far)
   *   - Wave: current wave number (used to scale enemy stats on restore)
   *   - Timer: elapsed run time in ms
   */
  private saveHeartbeatSnapshot(): void {
    if (!this.isActive || this.waitingForStart || this.runEnded) return
    if (!this.currentStageId) return

    const snapshot = this.buildSnapshot()

    console.log(
      "[Persistence] Saving heartbeat snapshot at:",
      Date.now(),
      `| wave=${snapshot.currentWave} enemies=${snapshot.enemies.length} loot=${snapshot.loot.length}`
    )
    phaserBridge.emit("run:heartbeat", { snapshot })
  }

  /** Builds the snapshot shared by heartbeats and `run:loot-collected`. Needs a current stage. */
  private buildSnapshot(): MidRunSnapshot {
    if (!this.currentStageId) throw new Error("RunScene.buildSnapshot called without a stage")
    return buildHeartbeatSnapshot({
      stageId: this.currentStageId,
      difficulty: this.currentDifficulty,
      elapsedTime: this.runElapsedMs,
      runGold: this.runGold,
      currentWeaponInfo: this.currentWeaponInfo,
      player: this.player,
      levelUpDir: this.levelUpDir,
      spawner: this.spawner,
      enemies: this.enemies,
      xpSystem: this.xpSystem,
      gearDrops: this.gearDrops,
      bossDir: this.bossDir,
      ledger: this.ledger,
      runRandom: this.runRandom,
    })
  }

  /** Wire all Vue→Phaser command bridge listeners. */
  private wireCommands(): void {
    // NOTE: cmd:start-run is intentionally NOT wired here. The persistent listener lives in
    // PhaserBridge.bootEngine(), where it survives scene shutdown/restart cycles and drives
    // the SceneManager directly (game.scene.stop + game.scene.start).

    this.unsubs.push(this.specialSkills.wireCommand())

    const unsubEnd = phaserBridge.on("cmd:end-run", () => {
      if (this.victoryCollector.isCollecting) return
      if (!this.waitingForStart && !this.runEnded) {
        this.endRun(false)
      }
    })
    this.unsubs.push(unsubEnd)

    this.unsubs.push(
      this.pauseReasons.wireCommands({
        canPause: () =>
          !this.waitingForStart && !this.runEnded && !this.victoryCollector.isCollecting,
      })
    )

    // Dev-only test hooks. Vite removes this block from production builds.
    if (import.meta.env.DEV) {
      const unsubDebugGrantXp = phaserBridge.on("cmd:debug-grant-xp", (event) => {
        if (this.waitingForStart || this.runEnded || this.scene.isPaused()) return
        if (this.victoryCollector.isCollecting) return
        this.levelUpDir.grantXp(event.amount)
      })
      this.unsubs.push(unsubDebugGrantXp)

      const unsubDebugSpawnLoot = phaserBridge.on("cmd:debug-spawn-loot", (event) => {
        if (this.waitingForStart || this.runEnded || this.scene.isPaused()) return
        const heroPosition = this.player.getWorldPosition()
        const spawnX = heroPosition.x + event.dx
        const spawnY = heroPosition.y + event.dy
        if (event.kind === "chest") {
          this.bossDir.spawnChest(spawnX, spawnY)
          return
        }
        const wave = this.spawner.currentWave
        spawnDebugGearDrop(this.gearDrops, spawnX, spawnY, wave, event.item, event.kind)
      })
      this.unsubs.push(unsubDebugSpawnLoot)

      const unsubDebugTriggerVictory = phaserBridge.on("cmd:debug-trigger-victory", () => {
        if (this.waitingForStart || this.runEnded || this.scene.isPaused()) return
        const allEnemies = this.enemies.all
        for (let i = 0; i < allEnemies.length; i++) {
          const enemy = allEnemies[i]
          if (enemy.alive || enemy.isDying) this.enemies.release(enemy)
        }
        this.bossDir.releaseBosses()
        this.handleVictory()
      })
      this.unsubs.push(unsubDebugTriggerVictory)

      const unsubDebugInvulnerable = phaserBridge.on("cmd:debug-invulnerable", () => {
        this.debugInvulnerable = true
      })
      this.unsubs.push(unsubDebugInvulnerable)

      // Reports the cooldown state on request, also while paused (the update loop is not running).
      const unsubDebugEmitCooldown = phaserBridge.on("cmd:debug-emit-cooldown", () => {
        if (this.waitingForStart) return
        this.specialSkills.emitCooldownNow()
      })
      this.unsubs.push(unsubDebugEmitCooldown)
    }
  }

  /** ESC key emits cmd:pause (desktop convenience). */
  private wireEscKey(): void {
    const esc = this.input.keyboard?.addKey(Phaser.Input.Keyboard.KeyCodes.ESC)
    esc?.on("down", () => {
      if (this.waitingForStart || this.runEnded || this.victoryCollector.isCollecting) return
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
   *   6. Tick gear drop magnet + collect.
   *   7. Tick BossDirector (boss tracking, chest proximity opening).
   *   8. Tick wave spawner.
   *   9. Emit throttled UI events.
   *  10. Check player death → end run.
   */
  update(_time: number, delta: number): void {
    if (!this.isActive || this.waitingForStart || this.runEnded) return

    this.runElapsedMs += delta

    if (this.victoryCollector.isCollecting) {
      this.updateVictoryCollect(delta)
      return
    }

    const effectiveDelta = delta * this.specialSkills.timeScale

    const vector = this.input$.readVector(this.vectorScratch)
    this.player.move(vector, effectiveDelta, WORLD_MIN, WORLD_MAX)

    const playerPos = this.player.getWorldPosition()
    this.enemies.update(effectiveDelta, playerPos.x, playerPos.y)
    this.projectiles.update(effectiveDelta)
    this.specialSkills.update(delta)
    this.basicAttack?.update(effectiveDelta)
    this.combat.update(effectiveDelta)
    this.xpSystem.update(effectiveDelta)
    this.gearDrops.update(effectiveDelta)
    this.bossDir.update(effectiveDelta)
    this.spawner.update(effectiveDelta)

    if (this.playerHurtCooldownMs > 0) this.playerHurtCooldownMs -= delta
    tickTouchWindow(this.touchWindow, delta)

    this.healEmitCooldownMs -= delta
    if (this.healEmitPending && this.healEmitCooldownMs <= 0) {
      this.healEmitPending = false
      this.healEmitCooldownMs = HEAL_EMIT_INTERVAL_MS
      this.emitHpNow()
    }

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

  /**
   * Victory collect frame: nothing is left to fight, so only the hero, the loot systems and the
   * collector run, on the unscaled `delta` (the time cap must not depend on a slow-motion blink).
   */
  private updateVictoryCollect(delta: number): void {
    const vector = this.input$.readVector(this.vectorScratch)
    this.player.move(vector, delta, WORLD_MIN, WORLD_MAX)

    this.gearDrops.update(delta)
    this.bossDir.update(delta)
    this.victoryCollector.update(delta)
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
        this.damageNumbers.spawn(enemy.sprite.x, enemy.sprite.y, projectile.damage, projectile.crit)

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
        this.damageNumbers.spawn(boss.sprite.x, boss.sprite.y, projectile.damage, projectile.crit)

        if (projectile.piercesRemaining === 0) {
          this.projectiles.release(projectile)
        } else if (projectile.piercesRemaining > 0) {
          projectile.piercesRemaining--
        }

        if (lethal) this.onBossKilled(boss)
      }
    )

    // Player → Enemy damage. Two sources (feature 013, FR-023):
    //  1. Touch: a body overlap hurts the hero, one 400 ms window shared with bosses. It sets
    //     neither the 50 ms cooldown nor the per-swing flag.
    //  2. Axe swing: only during the axe frames AND with the player's torso inside the axe hit
    //     circle, once per swing. Both can land in the same frame.
    this.physics.add.overlap(
      this.player.container,
      this.enemies.group,
      (_playerObj, enemySprite) => {
        const enemy = (enemySprite as Phaser.Physics.Arcade.Sprite).getData("entity") as
          | Enemy
          | undefined
        if (!enemy || !enemy.alive) return
        if (this.victoryCollector.isCollecting) return
        if (this.debugInvulnerable) return

        const touchDamage = tryTouchHit(
          this.touchWindow,
          enemy.damage,
          enemy.alive,
          enemy.isFrozen,
          this.victoryCollector.isCollecting
        )
        if (touchDamage > 0) {
          this.player.takeDamage(touchDamage)
          this.emitHpNow()
        }

        if (this.playerHurtCooldownMs > 0) return

        const playerPos = this.player.getWorldPosition()
        if (enemy.isFrozen) return
        if (!enemy.isPlayerInAxeRange(playerPos.x, playerPos.y)) return
        if (enemy.hasDealtDamageThisCycle) return

        enemy.hasDealtDamageThisCycle = true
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
        if (this.debugInvulnerable) return
        const touchDamage = tryTouchHit(
          this.touchWindow,
          boss.damage,
          boss.alive,
          false,
          this.victoryCollector.isCollecting
        )
        if (touchDamage <= 0) return

        this.player.takeDamage(touchDamage)
        this.emitHpNow()
      }
    )
  }

  // ─── Kill / end-run logic ──────────────────────────────────────────────────

  private onEnemyKilled(enemy: Enemy): void {
    const x = enemy.sprite.x
    const y = enemy.sprite.y
    const xp = enemy.xpValue
    this.deathEmitter.explode(6, x, y)
    this.runGold += goldForKill(enemy.goldValue, this.spawner.currentWave, this.goldBonus)
    this.xpSystem.spawnGem(x, y, xp)
    // Gear drop chance: 1% regular, 5% elite; plus the two stone draws (feature 011) and the scroll draw (012)
    this.gearDrops.tryDropFromEnemy(x, y, enemy.archetypeId, this.spawner.currentWave)
    phaserBridge.emit("run:enemy-killed", { x, y, xp })
    // Physics body is disabled immediately inside die(); pool release is deferred
    // until the death animation completes so the sprite finishes playing.
    enemy.die(() => {
      if (this.isActive) this.enemies.release(enemy)
    })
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
    this.runGold += goldForKill(goldValue, this.spawner.currentWave, this.goldBonus)
    phaserBridge.emit("run:enemy-killed", { x, y, xp })
  }

  /**
   * Last wave cleared: stop the combat side and hand over to the victory collector, which calls
   * `endRun(true)` once every chest is open and every drop is credited.
   */
  private handleVictory(): void {
    if (this.runEnded || this.victoryCollector.isCollecting) return
    this.spawner.stop()
    this.specialSkills.disable()
    // Arrow Storm's delayed volleys would otherwise freeze on screen.
    this.projectiles.releaseAll()
    // Tears down an active blink so timeScale returns to 1 (safe to call again in shutdown()).
    this.specialSkills.destroy()
    this.victoryCollector.begin()
  }

  private endRun(victory: boolean): void {
    if (this.runEnded) return
    this.runEnded = true
    this.input$.setCapture(false)
    // Prevent any stale callbacks from accessing systems after this point.
    this.isActive = false

    // Stop the heartbeat BEFORE emitting run:ended. The bridge is synchronous, so this ordering
    // is what keeps a late heartbeat from re-saving the run the Vue sync clears on run:ended
    // (research R7).
    if (this.heartbeatTimer) {
      this.heartbeatTimer.destroy()
      this.heartbeatTimer = null
    }

    // Halt spawning and pause physics immediately — no more game-state changes
    // should happen between now and scene teardown.
    this.spawner?.stop()
    this.physics.world.pause()

    const wave = this.spawner.currentWave

    // Hero XP for the run (XP per wave scaled by wave length, doubled on a win; the server applies
    // the replay factor). Only reported here:
    // the Vue gameplay sync applies it, together with the kill gold, on run:ended.
    const heroXp = heroXpForRun(this.stageNumber, wave, victory)

    phaserBridge.emit("run:ended", {
      survivedWaves: wave,
      victory,
      stageId: this.currentStageId,
      killGold: this.runGold,
      rewards: buildRunRewards(this.ledger, this.runGold, heroXp),
    })

    // Commands that arrive before the queued pause takes effect must be rejected.
    this.specialSkills.disable()

    // Queue a scene pause for the next frame. No delayedCall — the queued
    // pause fires before any restart can process (they're also queued), so
    // there is no race with the restart path.
    this.scene.pause()
  }

  // ─── Enemy animation registration ────────────────────────────────────────

  /**
   * Registers all orc animations in the global AnimationManager. Guarded by a
   * key-existence check so repeated scene restarts are a no-op. Frame counts
   * are derived from the actual sprite-sheet dimensions:
   *   Walk      (1920 × 2400) → 4 cols × 5 rows = 20 frames
   *   Attack    (2400 × 960)  → 5 cols × 2 rows = 10 frames
   *   Death     (2400 × 960)  → 5 cols × 2 rows = 10 frames
   */
  private registerOrcAnimations(): void {
    if (this.anims.exists(ORC_TEXTURES.walkFront)) return

    const WALK_FRAMES = 20
    const ACTION_FRAMES = 10
    const FRAME_RATE = 10
    // Feature 013 FR-023: the swing is 2x faster (0.5 s per cycle); walk and death stay at 10.
    const ATTACK_FRAME_RATE = 20

    const walkDirs: [string, string][] = [
      [ORC_TEXTURES.walkFront, ORC_TEXTURES.walkFront],
      [ORC_TEXTURES.walkBack, ORC_TEXTURES.walkBack],
      [ORC_TEXTURES.walkLeft, ORC_TEXTURES.walkLeft],
      [ORC_TEXTURES.walkRight, ORC_TEXTURES.walkRight],
    ]
    for (const [key, tex] of walkDirs) {
      this.anims.create({
        key,
        frames: this.anims.generateFrameNumbers(tex, { start: 0, end: WALK_FRAMES - 1 }),
        frameRate: FRAME_RATE,
        repeat: -1,
      })
    }

    const attackDirs: [string, string][] = [
      [ORC_TEXTURES.attackFront, ORC_TEXTURES.attackFront],
      [ORC_TEXTURES.attackBack, ORC_TEXTURES.attackBack],
      [ORC_TEXTURES.attackLeft, ORC_TEXTURES.attackLeft],
      [ORC_TEXTURES.attackRight, ORC_TEXTURES.attackRight],
    ]
    for (const [key, tex] of attackDirs) {
      this.anims.create({
        key,
        frames: this.anims.generateFrameNumbers(tex, { start: 0, end: ACTION_FRAMES - 1 }),
        frameRate: ATTACK_FRAME_RATE,
        repeat: -1,
      })
    }

    this.anims.create({
      key: ORC_TEXTURES.death,
      frames: this.anims.generateFrameNumbers(ORC_TEXTURES.death, {
        start: 0,
        end: ACTION_FRAMES - 1,
      }),
      frameRate: FRAME_RATE,
      repeat: 0,
    })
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
   * Pre-bakes the soft radial gradient used by the MU-style upgrade glow.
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

  /**
   * Hands the loadout's effects to every system that acts on them: lifesteal and freeze, kill and
   * chest gold, the special skill's cooldown. Called before the run starts and, while waiting for
   * start, whenever Vue re-sends the loadout.
   */
  private applyRunEffects(effects: RunEffects): void {
    this.hitEffects.setEffects(effects)
    this.goldBonus = effects.goldBonus
    this.bossDir.setGoldBonus(effects.goldBonus)
    this.specialSkills.setCooldownReduction(effects.skillCooldownReduction)
  }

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

  /**
   * The hero data Vue pushed over the bridge. The fallback is only reachable when the engine
   * boots without the Vue gameplay sync (some tests); the app installs the sync first.
   */
  private readLoadout(): HeroLoadout {
    const loadout = phaserBridge.getLoadout()
    if (loadout) return loadout
    console.warn("RunScene: no hero loadout received; using defaults")
    return {
      heroId: DEFAULT_HERO_ID,
      stats: BASE_CHARACTER_STATS,
      inventory: [],
      equipped: {},
      effects: NO_RUN_EFFECTS,
    }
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
      const x = Phaser.Math.Between(0, TILE_SIZE - 2) // visual-only random
      const y = Phaser.Math.Between(0, TILE_SIZE - 2) // visual-only random
      g.fillRect(x, y, 2, 2)
    }
    g.fillStyle(0x6e7a3a, 1)
    for (let i = 0; i < 8; i++) {
      const x = Phaser.Math.Between(0, TILE_SIZE - 1) // visual-only random
      const y = Phaser.Math.Between(0, TILE_SIZE - 1) // visual-only random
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

    // Stop the heartbeat timer explicitly before the Clock shuts down.
    if (this.heartbeatTimer) {
      this.heartbeatTimer.destroy()
      this.heartbeatTimer = null
    }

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
    this.damageNumbers?.destroy()
  }
}
