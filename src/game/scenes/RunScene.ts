import * as Phaser from "phaser"
import { Player, PLAYER_BODY_RADIUS } from "@/game/entities/Player"
import { InputAdapter } from "@/game/input/InputAdapter"
import { phaserBridge } from "@/game/PhaserBridge"
import type { RunEndOutcome } from "@/types/api"
import type { StageId } from "@/types/ids"
import type { DebugSpeed, Difficulty } from "@/types/stages"
import { DEBUG_SPEEDS } from "@/data/stageClock.rules"
import { EnemyPool } from "@/game/pools/EnemyPool"
import { CorpsePool } from "@/game/pools/CorpsePool"
import { ShieldArcPool } from "@/game/pools/ShieldArcPool"
import {
  LightningEffectSystem,
  staffLightningPoolSizes,
} from "@/game/systems/LightningEffectSystem"
import { HitSparkSystem } from "@/game/systems/HitSparkSystem"
import { SwordSlashSystem } from "@/game/systems/SwordSlashSystem"
import { VolleyTrailSystem } from "@/game/systems/VolleyTrailSystem"
import { EnemyBoltSystem } from "@/game/systems/EnemyBoltSystem"
import { EnemyAbilitySystem } from "@/game/systems/EnemyAbilitySystem"
import { shieldBlocks } from "@/data/enemyBehaviour.rules"
import { arrowTouchesCircle } from "@/data/arrowHitbox.rules"
import { damageTaken } from "@/data/heroCombat.rules"
import { skillHitDamage } from "@/data/specialSkills.rules"
import type { EnemyAbility } from "@/game/pools/EnemyPool"
import { ProjectilePool } from "@/game/pools/ProjectilePool"
import { ActiveSkillSystem } from "@/game/systems/ActiveSkillSystem"
import { ELITE_SCALE_MULTIPLIER, StageDirector } from "@/game/systems/StageDirector"
import {
  ENEMY_POOL_CAPACITY,
  ENEMY_POOL_INITIAL,
  GEM_POOL_CAPACITY,
  GEM_POOL_INITIAL,
  PROJECTILE_POOL_CAPACITY,
  PROJECTILE_POOL_INITIAL,
  SEPARATION_SPACING,
} from "@/data/crowd.config"
import { ArenaSystem } from "@/game/systems/ArenaSystem"
import { XpSystem } from "@/game/systems/XpSystem"
import { KillCoinSystem } from "@/game/systems/KillCoinSystem"
import { LevelUpDirector } from "@/game/systems/LevelUpDirector"
import { PauseReasons } from "@/game/systems/PauseReasons"
import { BossDirector } from "@/game/systems/BossDirector"
import { SkillChestSystem } from "@/game/systems/SkillChestSystem"
import { HealPickupSystem } from "@/game/systems/HealPickupSystem"
import { HitEffects } from "@/game/systems/HitEffects"
import { GearDropSystem } from "@/game/systems/GearDropSystem"
import { GroundTooltipSystem } from "@/game/systems/GroundTooltipSystem"
import { LOOT_ATLAS_KEY } from "@/game/entities/GearDrop"
import { LOOT_ATLAS_URLS } from "@/assets/items"
import { RunLootLedger } from "@/game/systems/RunLootLedger"
import { SpecialSkillSystem } from "@/game/systems/SpecialSkillSystem"
import { BasicAttackSystem } from "@/game/systems/BasicAttackSystem"
import { DevTimings } from "@/game/systems/DevTimings"
import { DevCombatStats } from "@/game/systems/DevCombatStats"
import type { BridgeEventMap } from "@/types/events"
import { DamageNumberSystem } from "@/game/systems/DamageNumberSystem"
import { StageLookSystem } from "@/game/systems/StageLookSystem"
import { goldForKill } from "@/data/loot.rules"
import { addKillGold, createKillCoinPurse, takePurse } from "@/data/killCoins.rules"
import type { KillCoinPurse } from "@/data/killCoins.rules"
import { FALLBACK_GOLD_BASE } from "@/data/fallbackCards.config"
import { stageXpScale } from "@/data/runLevel.rules"
import { runBasicCardKey, swordSlashPoolSizes } from "@/data/basicAttackCards.config"
import type { Rng } from "@/data/rng"
import { SKILL_CHEST_BOSS_PHASES } from "@/data/skillChest.config"
import { BOSS_COUNT, STAGES, stageNumberOf } from "@/data/stages.config"
import { FALLBACK_LOOK, resolveStageLook } from "@/data/stageLayout.rules"
import { ARENA_RADIUS_PX, bossSpawnPoint } from "@/data/arena.rules"
import { obstacleOverlapsCircle, pushOutOfObstacles } from "@/data/obstacleCollision.rules"
import type { EquippedWeaponInfo, HeroLoadout } from "@/types/events"
import type { MidRunSnapshot, EnemySnapshot, LootCollectedCallback } from "@/types/save"
import { buildHeartbeatSnapshot } from "@/game/util/buildHeartbeatSnapshot"
import { buildRunRandomWiring } from "@/game/util/buildRunRandomWiring"
import type { RunRandom } from "@/data/runRandom"
import { buildRunRewards } from "@/game/util/buildRunRewards"
import { spawnDebugGearDrop } from "@/game/util/spawnDebugGearDrop"
import { createLootCollectedHandler } from "@/game/util/createLootCollectedHandler"
import { VictoryCollector } from "@/game/systems/VictoryCollector"
import { hydrateRunLoot } from "@/game/util/hydrateRunLoot"
import { resolveResumePosition } from "@/game/util/resolveResumePosition"
import { ELITE_TINT, REGULAR_ARCHETYPES, restoredEnemyStats } from "@/data/enemies.config"
import type { RegularArchetype } from "@/data/enemies.config"
import { DEFAULT_HERO_ID, heroXpForRun } from "@/data/heroes.config"
import { BASE_CHARACTER_STATS, NO_RUN_EFFECTS } from "@/types/character"
import type { RunEffects } from "@/types/character"
import { Enemy, ORC_TEXTURES } from "@/game/entities/Enemy"
import type { Boss } from "@/game/entities/Boss"
import type { Projectile } from "@/game/entities/Projectile"

// ─── Hero art (feature 017): the shared URLs, resolved by Vite at build time ──
import {
  HERO_ART_URLS,
  PARTS_JSON_KEY,
  RUN_ATLAS_KEY,
  rigJsonKey,
  weaponTextureKey,
} from "@/heroArt/assets"

// ─── Effects art (feature 018): the atlas URLs, resolved by Vite at build time ──
import { EFFECTS_ATLAS_KEY, EFFECTS_ATLAS_URLS } from "@/game/effects/effectAssets"
import { SKILLS_ATLAS_KEY, SKILLS_ATLAS_URLS } from "@/game/effects/skillAssets"
import {
  STAGE_ART_URLS,
  stageEdgeKey,
  stageGroundKey,
  stagePropsKey,
} from "@/game/stageArt/stageArtAssets"

import { DEATH_SCREEN_DELAY_MS } from "@/data/heroArt.config"
import { capFrameTime, physicsSlices } from "@/data/runClock.rules"
import type { PhysicsSlices } from "@/data/runClock.rules"
import { WORLD_MAX_PX, WORLD_MIN_PX, WORLD_SIZE_PX } from "@/data/world.config"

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
  /** The stage length from cmd:start-run (feature 015); its presence marks a run start. */
  stageLengthMs?: number
  equippedWeapon?: EquippedWeaponInfo
  resumeSnapshot?: MidRunSnapshot
  /** The run's seed from cmd:start-run; absent on the idle cold boot. */
  seed?: string
  /** The run's material factor from cmd:start-run (feature 012). Missing: 1. */
  materialFactor?: number
  /** The loadout the run plays with, from cmd:start-run (feature 038); absent on the cold boot. */
  loadout?: HeroLoadout
}

/**
 * Stands in for the seed while the scene idles in the lobby after the cold boot. Nothing is
 * played then, and every run restarts the scene with its own seed.
 */

/** Feature 043: how far above the hero centre the green heal number starts. */
const HEAL_NUMBER_LIFT_PX = 20
const WORLD_MIN = WORLD_MIN_PX
const WORLD_MAX = WORLD_MAX_PX
const WORLD_SIZE = WORLD_SIZE_PX
/** The input of the dying hero: none (the Died clip plays in place). */
const NO_MOVEMENT = Object.freeze({ x: 0, y: 0 })

/**
 * True when a shieldbearer's front arc faces the projectile's flight (feature 016, FR-007). Only
 * the test: the caller decides what a block does. Reads the body velocity, so it allocates nothing.
 */
const projectileBlockedByShield = (projectile: Projectile, enemy: Enemy): boolean => {
  if (enemy.traits.behaviour !== "shield") return false
  const body = projectile.sprite.body as Phaser.Physics.Arcade.Body
  return shieldBlocks(enemy.shieldFacingRad, body.velocity.x, body.velocity.y)
}

const PARTICLE_TEXTURE_KEY = "fx_particle"
const GLOW_TEXTURE_KEY = "glow_mask"
const GLOW_TEXTURE_SIZE = 64

/** Dev-only (feature 016): the types and counts the DEV panel can spawn (cmd:debug-spawn-type). */
const DEBUG_SPAWN_TYPES: readonly (RegularArchetype | "splitterCopy")[] = [
  ...REGULAR_ARCHETYPES,
  "splitterCopy",
]
const DEBUG_SPAWN_COUNTS: readonly number[] = [1, 10, 50]
/** Dev-only (feature 016): run:dev-combat goes out at most this often, in real time. */
const DEV_COMBAT_EMIT_INTERVAL_MS = 1_000

const HP_EMIT_INTERVAL_MS = 100
const HEAL_EMIT_INTERVAL_MS = 100
/** Kill and gold counters reach the HUD at most this often, and only when a value changed (FR-032). */
const RUN_COUNTERS_EMIT_INTERVAL_MS = 100
const COMBAT_STATS_EMIT_INTERVAL_MS = 500
// Short global cooldown — only prevents the camera-shake from firing on every
// physics frame when several orcs connect simultaneously.  Actual per-hit
// gating is done by Enemy.hasDealtDamageThisCycle so all surrounding orcs
// can still deal damage independently within their own animation cycles.
const PLAYER_HURT_COOLDOWN_MS = 50

/** How far inside the arena wall a boss centre stays (the boss sprite is large). */
const BOSS_ARENA_MARGIN_PX = 60

/** Real time between heartbeat snapshots. */
const HEARTBEAT_INTERVAL_MS = 3000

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
 *   end:     player dies / cmd:end-run → endRun("death" / "surrender") → run:ended
 *   victory: last boss killed → victory collect (chests open, loot pulled) → endRun("victory") → run:ended (outcome "victory")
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
  // The ground, edge and decoration of the stage (feature 020). Always called with `?.`, so the
  // prototype probes of the tests that have no stage look keep working.
  private stageLook: StageLookSystem | null = null

  private enemies!: EnemyPool
  // Feature 034: the view-only corpses that play the killed enemies' death clips. Built in create();
  // shutdown() calls it as `corpses?.` because create() may not have run.
  private corpses!: CorpsePool
  // Feature 016: the shieldbearer arc images (their display objects die with the scene).
  private shieldArcs!: ShieldArcPool
  // Feature 016: shaman bolts, and bomber blasts / splitter copies.
  private bolts!: EnemyBoltSystem
  private abilities!: EnemyAbilitySystem
  private projectiles!: ProjectilePool
  private activeSkills!: ActiveSkillSystem
  private stageDir!: StageDirector
  private arena!: ArenaSystem
  private xpSystem!: XpSystem
  /** Kill gold piles on the ground or flying to the hero (feature 037 Revision 2, research R13). */
  private killCoins!: KillCoinSystem
  /**
   * Gold of the gold-giving kills since the last pile (feature 037 Revision 2, research R12): it
   * drops with the next pile. Emptied at every run start and resume.
   */
  private killPurse: KillCoinPurse = createKillCoinPurse()
  private levelUpDir!: LevelUpDirector
  /** The boss skill chests on the ground (feature 028); built after the director. */
  private skillChests!: SkillChestSystem
  /** The meat and elixir pickups on the ground (feature 043); built after the kill coins. */
  private healPickups!: HealPickupSystem
  /** Why the scene is paused: player, level-up offer, lost connection (research R9). */
  private pauseReasons!: PauseReasons
  private bossDir!: BossDirector
  private hitEffects!: HitEffects
  // The loadout's more-gold bonus for kill gold (feature 011 T013).
  private goldBonus = 0
  private gearDrops!: GearDropSystem
  /**
   * The chest roll's run seed and material factor from the wiring (feature 037): a resumed chest
   * piece is rebuilt from them with its chest's identity, as the opening rolled it.
   */
  private chestRollSeed = ""
  private chestRollMaterialFactor = 1
  /** The mouse-only ground tooltip (feature 025); absent before `create` builds it. */
  private groundTooltip?: GroundTooltipSystem
  private specialSkills!: SpecialSkillSystem
  private victoryCollector!: VictoryCollector
  private basicAttack: BasicAttackSystem | null = null
  // The staff's lightning beams and halos (feature 018); built in create(), always called as `lightning?.`
  private lightning: LightningEffectSystem | null = null
  // The blood splash on an arrow hit (feature 019); built in create(), always called as `hitSparks?.`
  private hitSparks: HitSparkSystem | null = null
  // The sword's fire slash (feature 023); built in create(), always called as `swordSlashes?.`
  private swordSlashes: SwordSlashSystem | null = null
  // The Hunter's Volley glow, trail and sparkles (feature 040 Revision 1); built in create() on a
  // Multishot run only, null otherwise; always called as `volleyTrails?.`
  private volleyTrails: VolleyTrailSystem | null = null
  private damageNumbers!: DamageNumberSystem
  private deathEmitter!: Phaser.GameObjects.Particles.ParticleEmitter

  private readonly vectorScratch = { x: 0, y: 0 }
  /** The physics slices of the current frame (feature 039); scratch, so a step allocates nothing. */
  private readonly physicsSlicesScratch: PhysicsSlices = { count: 0, sliceMs: 0 }
  /** Where the last arrow touched its target (feature 019); scratch, so a hit allocates nothing. */
  private readonly hitContact = { x: 0, y: 0 }
  /** Dev-only (T041): the dev Performance overlay frame timings; stays null in a production build. */
  private devTimings: DevTimings | null = null
  private devTimingsPayload: BridgeEventMap["run:dev-timings"] | null = null
  /** Dev-only (feature 016 T027): the dev Performance overlay combat numbers; stays null in a production build. */
  private devCombat: DevCombatStats | null = null
  private devCombatElapsedMs = 0
  private lastHpEmit = 0
  private lastCombatEmit = 0
  private playerHurtCooldownMs = 0
  private readonly touchWindow = createTouchWindowState()
  /** Dev-only (cmd:debug-invulnerable): the hero takes no damage while true. */
  private debugInvulnerable = false
  /** Dev-only (cmd:debug-set-speed): simulation speed multiplier; 1 on every run start. */
  private debugSpeed: DebugSpeed = 1
  /**
   * The Void Blink's time scale (feature 039, research R4): 0.2 while the Blink aims, 1 otherwise,
   * set by SpecialSkillSystem's `onTimeScaleChange`. It scales the game time (physics and every
   * system), the tweens and the sprite animations; it is never multiplied into a velocity.
   */
  private blinkScale = 1
  // Lifesteal heals: the HP event goes out at most every HEAL_EMIT_INTERVAL_MS.
  private healEmitPending = false
  private healEmitCooldownMs = 0
  private runGold = 0
  /** Kills of the run: regular, mini-boss and boss kills; vanished enemies never count (FR-034). */
  private kills = 0
  private counterEmitElapsedMs = 0
  private lastEmittedKills = 0
  private lastEmittedGold = 0
  private readonly bossPoint = { x: 0, y: 0 }
  /** Whole-run record of granted loot; seeded from the resume snapshot in create(). */
  private readonly ledger = new RunLootLedger()
  private runEnded = false
  /**
   * Feature 017 (research R13, R19.11), feature 039 (FR-013): the time left of the dying phase after a
   * death, `max(Died clip, DEATH_SCREEN_DELAY_MS)`; the scene pauses when it runs out. 0 outside the
   * dying phase (and for a quit, a victory, or a death with no clip).
   */
  private dyingRemainingMs = 0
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
  private currentStageLengthMs: number | undefined = undefined
  /** The stage's 1-based number; 1 when no stage is set (tests that boot the scene bare). */
  private get stageNumber(): number {
    return this.currentStageId ? stageNumberOf(this.currentStageId) : 1
  }
  private currentWeaponInfo: EquippedWeaponInfo | null = null
  private currentResumeSnapshot: MidRunSnapshot | null = null
  private currentSeed: string | null = null
  /** The run's loadout from cmd:start-run (feature 038); null on the idle cold boot. */
  private currentLoadout: HeroLoadout | null = null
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
    // Hero art: the run atlas, the three rig files, parts.json (every character's placements)
    // and the weapon images. Each loads only when it is not cached, so scene restarts are free.
    if (!this.textures.exists(RUN_ATLAS_KEY)) {
      this.load.atlas(RUN_ATLAS_KEY, HERO_ART_URLS.runAtlasImage, HERO_ART_URLS.runAtlasJson)
    }
    for (const heroId of ["warrior", "archer", "mage"] as const) {
      const key = rigJsonKey(heroId)
      if (!this.cache.json.exists(key)) this.load.json(key, HERO_ART_URLS.rigs[heroId])
    }
    if (!this.cache.json.exists(PARTS_JSON_KEY)) {
      this.load.json(PARTS_JSON_KEY, HERO_ART_URLS.parts)
    }

    // Effects art: the staff's lightning frames (feature 018)
    if (!this.textures.exists(EFFECTS_ATLAS_KEY)) {
      this.load.atlas(EFFECTS_ATLAS_KEY, EFFECTS_ATLAS_URLS.image, EFFECTS_ATLAS_URLS.json)
    }

    // Skills art: the in-run skills' projectiles and effects (feature 028)
    if (!this.textures.exists(SKILLS_ATLAS_KEY)) {
      this.load.atlas(SKILLS_ATLAS_KEY, SKILLS_ATLAS_URLS.image, SKILLS_ATLAS_URLS.json)
    }

    // Loot art: the item, stone and scroll pictures of the ground drops (feature 025)
    if (!this.textures.exists(LOOT_ATLAS_KEY)) {
      this.load.atlas(LOOT_ATLAS_KEY, LOOT_ATLAS_URLS.image, LOOT_ATLAS_URLS.json)
    }

    // Stage look art (feature 020): the ground, the edge and the props atlas of the starting
    // stage's look, only when that look has art and the files are not cached. A stage of a look
    // without art and the cold boot (no stage yet) load nothing (SC-004).
    if (this.currentStageId) {
      const look = resolveStageLook(this.stageNumber)
      const urls = look.art ? STAGE_ART_URLS[look.lookId] : undefined
      if (urls) {
        const groundKey = stageGroundKey(look.lookId)
        const edgeKey = stageEdgeKey(look.lookId)
        const propsKey = stagePropsKey(look.lookId)
        if (!this.textures.exists(groundKey)) this.load.image(groundKey, urls.ground)
        if (!this.textures.exists(edgeKey)) this.load.image(edgeKey, urls.edge)
        if (!this.textures.exists(propsKey)) {
          this.load.atlas(propsKey, urls.propsImage, urls.propsJson)
        }
      }
    }

    // The held weapons are the game's item PNGs (research R17)
    for (const weaponId of ["sword", "bow", "staff"] as const) {
      const key = weaponTextureKey(weaponId)
      if (!this.textures.exists(key)) this.load.image(key, HERO_ART_URLS.weapons[weaponId])
    }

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
    console.log(
      "[Persistence] Resuming at stage time:",
      data.resumeSnapshot?.stageTimeMs ?? "(fresh run)"
    )
    const incoming: RunSceneData = {
      stageId: data.stageId,
      difficulty: data.difficulty,
      stageLengthMs: data.stageLengthMs,
      equippedWeapon: data.equippedWeapon,
      resumeSnapshot: data.resumeSnapshot,
      seed: data.seed,
      materialFactor: data.materialFactor,
      loadout: data.loadout,
    }

    if (incoming.stageId && incoming.difficulty && incoming.stageLengthMs) {
      this.currentStageId = incoming.stageId
      this.currentDifficulty = incoming.difficulty
      this.currentStageLengthMs = incoming.stageLengthMs
      this.currentWeaponInfo = incoming.equippedWeapon ?? null
      this.currentResumeSnapshot = incoming.resumeSnapshot ?? null
      this.currentSeed = incoming.seed ?? null
      this.currentMaterialFactor = incoming.materialFactor ?? 1
      this.currentLoadout = incoming.loadout ?? null
      this.shouldAutoStart = true
    } else {
      // Cold boot (initial Phaser start) — sit idle in the lobby.
      this.currentLoadout = null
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
    // A death pauses the enemies' sprite animations (global manager): start the new run with them on.
    this.dyingRemainingMs = 0
    this.anims.resumeAll()

    // Diagnostic guard: the procedural orc texture must never exist in this build.
    // If this throws, old ensureOrcTexture() code is still running somewhere.
    if (this.textures.exists("enemy_orc_green")) {
      throw new Error("OLD ORC TEXTURE STILL EXISTS — ensureOrcTexture() is still being called!")
    }

    this.runEnded = false
    this.runGold = 0
    this.killPurse = createKillCoinPurse()
    this.kills = 0
    this.counterEmitElapsedMs = 0
    this.lastEmittedKills = 0
    this.lastEmittedGold = 0
    this.lastHpEmit = 0
    this.lastCombatEmit = 0
    this.playerHurtCooldownMs = 0
    this.touchWindow.windowMs = 0
    this.debugInvulnerable = false
    // Before the first clock scales: the skill system that changes it is built further down.
    this.blinkScale = 1
    this.applyDebugSpeed(1)

    this.buildParticleTexture()
    this.buildGlowMaskTexture()
    this.registerOrcAnimations()
    this.setupStageLook()

    // Feature 038 (research R1): a run plays only with the loadout it was started with. A run boot
    // without one stays idle, like a run without a seed; the idle scene then shows the lobby's
    // copy, as on the cold boot, and plays nothing.
    const runLoadout = this.runLoadout()
    if (runLoadout === null) {
      console.error("PHASER: run requested without a loadout; staying idle")
      this.shouldAutoStart = false
      this.currentResumeSnapshot = null
    }
    const loadout = runLoadout ?? this.readLoadout()
    this.player = new Player(this, 0, 0, loadout.stats, loadout.heroId)
    this.player.updateAppearance({ inventory: loadout.inventory, equipped: loadout.equipped })

    const cam = this.cameras.main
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

    this.shieldArcs = new ShieldArcPool(this)
    this.lightning = this.createStaffLightning()
    this.hitSparks = new HitSparkSystem(this)
    this.swordSlashes = this.createSwordSlashes()
    this.volleyTrails = this.createVolleyTrails()
    this.enemies = new EnemyPool(
      this,
      ENEMY_POOL_CAPACITY,
      this.cameras.main,
      SEPARATION_SPACING,
      this.shieldArcs,
      ENEMY_POOL_INITIAL
    )
    this.corpses = new CorpsePool(this)
    this.projectiles = new ProjectilePool(this, PROJECTILE_POOL_CAPACITY, PROJECTILE_POOL_INITIAL)
    this.damageNumbers = new DamageNumberSystem(this)
    this.bolts = new EnemyBoltSystem(this, (damage) => this.damageHeroRaw(damage))
    this.abilities = new EnemyAbilitySystem(this, this.enemies, this.player.container, (damage) =>
      this.damageHeroRaw(damage)
    )
    this.enemies.setAbilityListener((enemy, ability) => this.onEnemyAbility(enemy, ability))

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
    this.chestRollSeed = runSeed
    this.chestRollMaterialFactor = wiring.materialFactor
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
      view: this.cameras.main,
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
    this.groundTooltip = new GroundTooltipSystem(this, {
      drops: this.gearDrops.drops,
      view: this.cameras.main,
      isInteractive: () => this.canClickGroundDrop(),
      isAimingBlink: () => this.specialSkills.isAimingBlink,
      getBlinkAimDownTime: () => this.specialSkills.blinkAimDownTime,
    })
    this.bossDir = new BossDirector(this, this.player, {
      onLootCollected,
      runSeed,
      stageNumber: this.stageNumber,
      difficulty: this.currentDifficulty,
      materialFactor: wiring.materialFactor,
      initialChestIndex: wiring.chestIndex,
      initialMiniChestIndex: wiring.miniChestIndex,
      spawnChestPiece: (x, y, content, identity) =>
        this.gearDrops.spawnChestPiece(x, y, content, identity),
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

    this.createSkillProgression(streams)
    this.skillChests = new SkillChestSystem(this, this.player, this.levelUpDir)
    this.xpSystem = new XpSystem(
      this,
      this.player,
      this.levelUpDir,
      GEM_POOL_CAPACITY,
      GEM_POOL_INITIAL
    )
    // Feature 037 Revision 2: a pile's gold reaches runGold (and the HUD counter) on arrival.
    this.killCoins = new KillCoinSystem(this, this.player, (amount) =>
      this.onKillCoinCollected(amount)
    )

    this.healPickups = this.createHealPickups(runSeed)

    this.arena = new ArenaSystem(this, {
      worldMin: WORLD_MIN,
      worldMax: WORLD_MAX,
      heroRadius: PLAYER_BODY_RADIUS,
      bossMargin: BOSS_ARENA_MARGIN_PX,
    })
    const resumeSnapshot = this.currentResumeSnapshot
    this.stageDir = new StageDirector(this, this.enemies, this.player, {
      worldMin: WORLD_MIN,
      worldMax: WORLD_MAX,
      random: streams.spawn,
      difficulty: this.currentDifficulty,
      stageNumber: this.stageNumber,
      onBossStart: (bossIndex) => this.handleBossStart(bossIndex),
      onVictory: () => this.handleVictory(),
      initialState: resumeSnapshot
        ? {
            stageTimeMs: resumeSnapshot.stageTimeMs,
            // A boss fight resumes paused at its boss time; a jumped run keeps its passed bosses.
            phase: resumeSnapshot.phase.kind === "bossFight" ? "bossFight" : "playing",
            bossIndex:
              resumeSnapshot.phase.kind === "bossFight"
                ? resumeSnapshot.phase.bossIndex
                : resumeSnapshot.bossIndex,
            bossesKilled: resumeSnapshot.bossesKilled,
            spawnedRegular: resumeSnapshot.spawnedRegular,
            firedEventCount: resumeSnapshot.firedEventCount,
            forcedEntryCount: resumeSnapshot.forcedEntryCount,
          }
        : undefined,
    })

    this.specialSkills = new SpecialSkillSystem(
      this,
      this.player,
      this.enemies,
      this.bossDir,
      this.projectiles,
      {
        onEnemyKilled: (enemy) => this.onEnemyKilled(enemy),
        onBossKilled: (boss) => this.onBossKilled(boss),
        onDamageDealt: (x, y, amount, isCrit) => this.damageNumbers.spawn(x, y, amount, isCrit),
      },
      streams.skills,
      // The cooldown reduction arrives with the run effects (applyRunEffects, below).
      0,
      // Feature 039: the Blink's time scale reaches the game time, the tweens and the animations.
      (scale) => {
        this.blinkScale = scale
        this.applyClockScales()
      }
    )

    // The only place a run's effects are set (feature 038): kill gold, kill coin piles, chest and
    // restored gold piles all read this gold bonus, the run loadout's (FR-003).
    this.applyRunEffects(loadout.effects)

    this.victoryCollector = new VictoryCollector({
      xpSystem: this.xpSystem,
      bossDir: this.bossDir,
      gearDrops: this.gearDrops,
      // Feature 037 Revision 2 (FR-025): the piles still alive and the purse count at the end.
      killCoins: this.killCoins,
      creditPurse: () => this.onKillCoinCollected(takePurse(this.killPurse)),
      onDone: () => this.endRun("victory"),
    })

    this.wireOverlaps()
    this.wireCommands()
    if (import.meta.env.DEV) {
      this.wireDevTimings()
      this.devCombat = new DevCombatStats()
      this.devCombatElapsedMs = 0
      // The enemy class keeps the last stage time of the previous run; reset it for the first frame.
      Enemy.setStageTimeMs(0)
    }
    this.wireEscKey()
    this.wireSpaceKey()

    // Vue pushes the lobby's loadout only while no run is active (feature 038, FR-005); even so, a
    // push reaches only the idle scene, never a running hero (onLoadoutSync).
    const unsubLoadout = phaserBridge.on("cmd:sync-loadout", (updatedLoadout) =>
      this.onLoadoutSync(updatedLoadout)
    )
    this.unsubs.push(unsubLoadout)

    // Use .once() with explicit `this` binding — both SHUTDOWN (fires on
    // scene.start/scene.stop) and DESTROY (fires on game.destroy) trigger
    // cleanup. The idempotent guard inside shutdown() makes double-calls safe.
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.shutdown, this)
    this.events.once(Phaser.Scenes.Events.DESTROY, this.shutdown, this)

    // Feature 021: the obstacle field reaches every consumer before beginRun() (which may restore
    // a resumed fight).
    this.wireObstacles()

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
      stageLengthMs: this.currentStageLengthMs,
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
      // The saved gold already holds the saved run's coin piles and purse (feature 037 Revision 2,
      // research R14): it is all counted now, with an empty purse and no pile, so none counts twice.
      this.runGold = resume.collectedGold
      this.killPurse = createKillCoinPurse()

      this.restoreSavedHeroState(resume)

      // Put the hero back where the run was saved, before loot is hydrated and before the first
      // heartbeat. The body follows the container on the next physics step.
      const resumePosition = resolveResumePosition(resume.heroPosition, WORLD_MIN, WORLD_MAX)
      // Feature 021: a hero saved inside a rock (a changed layout) starts on its outside.
      const obstacles = this.stageLook?.obstacles ?? null
      if (obstacles !== null) {
        pushOutOfObstacles(
          obstacles,
          resumePosition.x,
          resumePosition.y,
          PLAYER_BODY_RADIUS,
          resumePosition
        )
      }
      this.player.container.setPosition(resumePosition.x, resumePosition.y)
      // Start the camera on the restored hero too, so it does not lerp in from the map centre and
      // SpawnDirector places off-screen spawns relative to the right view.
      this.cameras.main.centerOn(resumePosition.x, resumePosition.y)

      // Re-populate the enemy pool from the saved enemy array.
      // Pools are fresh (create() just built them), so no releaseAll() needed.
      this.kills = resume.kills
      this.restoreEnemies(resume)

      // Re-place XP gems, uncollected gear drops, chest pieces and unopened chests from the saved
      // loot array. The gold bonus was set by applyRunEffects in create(), so a restored gold pile
      // shows the same amount as the one the chest spilled (feature 037, research R7).
      hydrateRunLoot(
        resume.loot,
        {
          xpSystem: this.xpSystem,
          gearDrops: this.gearDrops,
          bossDir: this.bossDir,
          skillChest: this.skillChests,
          healPickups: this.healPickups,
        },
        {
          runSeed: this.chestRollSeed,
          materialFactor: this.chestRollMaterialFactor,
          stageNumber: this.stageNumber,
          goldBonus: this.goldBonus,
        }
      )

      // Feature 043 (research R3): the heal cursor is rebuilt from the saved stage time.
      this.healPickups.setCursorFromStageTime(resume.stageTimeMs)

      // The skills were rebuilt from the saved upgrades in create(); their cooldowns come back now,
      // before the first ring event and the first save (feature 038, FR-008, FR-009).
      this.restoreSkillCooldowns(resume)

      // After the loot is back, so the collector finds the final boss's chest.
      this.resumeIntoVictory(resume)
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
      lightning: this.lightning ?? undefined,
      slashes: this.swordSlashes ?? undefined,
      hitSparks: this.hitSparks ?? undefined,
      volleyTrails: this.volleyTrails ?? undefined,
      isSuppressed: () => this.specialSkills.isWeaponOut,
      // Feature 040 (research R7): read per attack, so the director's creation order is irrelevant.
      cardLevel: () => this.levelUpDir?.basicCardLevel ?? 1,
    })

    this.emitHpNow()
    this.emitStatsNow()

    // Start the 3-second persistence heartbeat so the run can be resumed after a reload.
    this.saveHeartbeatSnapshot()
    this.startHeartbeatTimer()

    // Signal Vue that the run is live.  `isResume: true` tells HUD consumers to
    // skip their default-value resets so values already set by the LevelUpDirector
    // constructor (XP, weapons) and the StageDirector (stage time) are
    // preserved without a 0→N visual jump.
    phaserBridge.emit("run:started", { isResume: !!resume, stageNumber: this.stageNumber })
    // The joystick steers only in a live, unpaused run (feature 033, research R3).
    if (!this.pauseReasons.paused) phaserBridge.emit("run:joystick-enabled", { enabled: true })
    // The clock goes out right after run:started with the restored (or zero) values, so a HUD that
    // resets on run:started gets the right time as its very next update.
    this.stageDir.broadcast()
    this.broadcastRunCounters()
    // A new or restarted run starts with the special skill ready; a resumed run reports the
    // cooldown restored above, so the ring shows the saved time left (feature 038, FR-008).
    this.specialSkills.emitCooldownNow()

    if (resume) {
      // Re-broadcast correct state AFTER run:started so any consumer that does
      // reset unconditionally (e.g. isRunActive flag toggles) gets the right
      // values as its very next update.
      this.levelUpDir.forceEmitCurrentState()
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
   * Puts back the weapon and HP of a saved run. The hero was built from the saved loadout and the
   * run passives were replayed in create(), so the max HP is the saved run's; the clamp is only a
   * guard against a corrupt save (feature 038, FR-006).
   */
  private restoreSavedHeroState(resume: MidRunSnapshot): void {
    // Restore saved weapon — overrides what was resolved at scene start.
    if (resume.equippedWeapon) {
      this.currentWeaponInfo = resume.equippedWeapon
    }
    this.player.hp = Math.min(resume.currentHp, this.player.maxHp)
  }

  /**
   * Puts back the saved special skill cooldown and the active skills' progress toward their next
   * cast (feature 038, FR-008, FR-009). A save without them resumes with the skills ready, as
   * before 038; the systems sanitise what a stored record may hold.
   */
  private restoreSkillCooldowns(resume: MidRunSnapshot): void {
    this.specialSkills.restoreCooldown(resume.specialCooldownMs ?? 0)
    this.activeSkills.restoreCooldowns(resume.activeCooldowns ?? {})
  }

  /**
   * Restores the field of a saved run. Playing: the saved enemies. Boss fight: the arena at its
   * saved centre and the boss at its exact saved hp, with no regular enemy (they vanish when a
   * fight begins). A fight whose boss already died restores nothing; see `resumeIntoVictory`.
   */
  private restoreEnemies(resume: MidRunSnapshot): void {
    const phase = resume.phase
    if (phase.kind !== "bossFight") {
      this.hydrateEnemies(resume.enemies, resume.stageTimeMs)
      return
    }
    if (this.fightBossAlreadyDead(resume)) return

    this.arena.restore(phase.arenaX, phase.arenaY)
    this.bossDir.setStageTime(resume.stageTimeMs)
    const savedBoss = resume.enemies.find((saved) => saved.archetypeId === "boss")
    if (
      savedBoss &&
      this.bossDir.restoreBoss(phase.bossIndex, savedBoss.x, savedBoss.y, savedBoss.hp)
    ) {
      return
    }
    // The boss entry is missing or unusable: start the fight's boss again rather than leave the
    // clock paused with nothing to kill. Feature 043 (FR-024): inside the visible view; before the
    // first render the view has no size and the rule stands in a phone view on the hero.
    const heroPosition = this.player.getWorldPosition()
    bossSpawnPoint(
      heroPosition.x,
      heroPosition.y,
      this.arena.centreX,
      this.arena.centreY,
      ARENA_RADIUS_PX,
      this.cameras.main.worldView,
      this.bossPoint
    )
    this.bossDir.spawnBoss(phase.bossIndex, this.bossPoint.x, this.bossPoint.y)
  }

  /**
   * Whether the boss of a saved boss fight is already dead. Normally `bossesKilled` says so. A run
   * that jumped straight to the final fight has fewer kills counted, but every alive boss is
   * saved, so a missing boss entry at the final fight can only mean the boss died.
   */
  private fightBossAlreadyDead(resume: MidRunSnapshot): boolean {
    const phase = resume.phase
    if (phase.kind !== "bossFight") return false
    if (resume.bossesKilled >= phase.bossIndex) return true
    return (
      phase.bossIndex === BOSS_COUNT &&
      !resume.enemies.some((saved) => saved.archetypeId === "boss")
    )
  }

  /**
   * A snapshot taken after the final boss died (during victory collection) still says "boss
   * fight". The boss is not respawned: the clock is told it died, which ends the stage in victory
   * (or resumes play for an earlier boss). Runs after the loot is hydrated.
   */
  private resumeIntoVictory(resume: MidRunSnapshot): void {
    const phase = resume.phase
    if (phase.kind !== "bossFight" || !this.fightBossAlreadyDead(resume)) return
    this.arena.open()
    this.stageDir.notifyBossKilled()
  }

  /**
   * Recreates enemies from a saved snapshot array. Each one comes back as its saved type with the
   * strength it spawned with: max HP, damage and speed as saved, not re-scaled to the save time
   * (feature 038, FR-010; `restoredEnemyStats`). Only an entry saved without them (before 038)
   * re-scales to `stageTimeMs`. A splitter copy keeps its saved share of the parent's rewards
   * (feature 016). The saved HP then replaces the full HP, so a damaged enemy is not healed.
   * A saved "boss" entry is skipped here: a boss lives in BossDirector and comes back through
   * `restoreEnemies`.
   */
  private hydrateEnemies(saved: ReadonlyArray<EnemySnapshot>, stageTimeMs: number): void {
    for (const snap of saved) {
      if (snap.archetypeId === "boss") continue

      const enemy = this.enemies.acquire()
      if (!enemy) continue

      const stats = restoredEnemyStats(snap, stageTimeMs, this.stageNumber)
      enemy.spawn({ archetypeId: snap.archetypeId, x: snap.x, y: snap.y, ...stats })
      enemy.hp = Math.min(snap.hp, enemy.maxHp)

      // Re-apply elite visuals (tint + scale) if the snapshot flagged this enemy.
      if (snap.isElite) {
        enemy.isElite = true
        enemy.baseTint = ELITE_TINT
        enemy.sprite.setTint(ELITE_TINT)
        enemy.sprite.setScale(enemy.sprite.scaleX * ELITE_SCALE_MULTIPLIER)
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
   *   - Skills: full LevelUpDirector state (picked keys + pending offer), the special skill's
   *     remaining cooldown and the active skills' cast progress (feature 038)
   *   - Enemies: all alive pool entries (bosses included) with archetype, elite flag, current hp, position;
   *     every non-boss entry also its spawn-time max HP, damage and speed (feature 038)
   *   - XP gems: every alive gem with position and value
   *   - Gear drops: every uncollected drop with position and full Item
   *   - Chests: every alive chest with position
   *   - Collected loot: the run ledger (items, gold, diamonds granted so far)
   *   - Stage clock: stage time, boss phase, kills, regular stream position (feature 015)
   *   - Timer: elapsed run time in ms
   */
  private saveHeartbeatSnapshot(): void {
    if (!this.isActive || this.waitingForStart || this.runEnded) return
    if (!this.currentStageId) return

    const snapshot = this.buildSnapshot()

    console.log(
      "[Persistence] Saving heartbeat snapshot at:",
      Date.now(),
      `| stageTime=${snapshot.stageTimeMs} enemies=${snapshot.enemies.length} loot=${snapshot.loot.length}`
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
      coinGold: this.killCoins.aliveTotal(),
      purseGold: this.killPurse.gold,
      currentWeaponInfo: this.currentWeaponInfo,
      player: this.player,
      levelUpDir: this.levelUpDir,
      stageDir: this.stageDir,
      arena: this.arena,
      kills: this.kills,
      firedEventCount: this.stageDir.firedEventCount,
      enemies: this.enemies,
      xpSystem: this.xpSystem,
      gearDrops: this.gearDrops,
      bossDir: this.bossDir,
      skillChests: this.skillChests,
      healPickups: this.healPickups,
      ledger: this.ledger,
      runRandom: this.runRandom,
      specialSkills: this.specialSkills,
      activeSkills: this.activeSkills,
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
        this.endRun("surrender")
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
        const stageTimeMs = this.stageDir.stageTimeMs
        if (event.kind === "chest") {
          this.bossDir.setStageTime(stageTimeMs)
          this.bossDir.spawnChest(spawnX, spawnY)
          return
        }
        spawnDebugGearDrop(
          this.gearDrops,
          spawnX,
          spawnY,
          stageTimeMs,
          event.item,
          event.kind,
          event.material
        )
      })
      this.unsubs.push(unsubDebugSpawnLoot)

      const unsubDebugTriggerVictory = phaserBridge.on("cmd:debug-trigger-victory", () => {
        if (this.waitingForStart || this.runEnded || this.scene.isPaused()) return
        const allEnemies = this.enemies.all
        for (let i = 0; i < allEnemies.length; i++) {
          const enemy = allEnemies[i]
          if (enemy.alive) this.enemies.release(enemy)
        }
        this.corpses.clearAll()
        this.bossDir.releaseBosses()
        this.handleVictory()
      })
      this.unsubs.push(unsubDebugTriggerVictory)

      const unsubDebugSpawnCrowd = phaserBridge.on("cmd:debug-spawn-crowd", (event) => {
        if (this.scene.isPaused()) return
        this.spawnDebugCrowd(event.count)
      })
      this.unsubs.push(unsubDebugSpawnCrowd)

      // Feature 016 (research R13): spawn by type, and force the stream to one type.
      const unsubDebugSpawnType = phaserBridge.on("cmd:debug-spawn-type", (event) => {
        if (this.waitingForStart || this.runEnded || this.scene.isPaused()) return
        if (this.victoryCollector.isCollecting) return
        if (!DEBUG_SPAWN_TYPES.includes(event.archetype)) return
        if (!DEBUG_SPAWN_COUNTS.includes(event.count)) return
        this.stageDir.spawnDebugType(event.archetype, event.count)
      })
      this.unsubs.push(unsubDebugSpawnType)

      const unsubDebugFeatureOverride = phaserBridge.on("cmd:debug-feature-override", (event) => {
        if (this.waitingForStart || this.runEnded || this.scene.isPaused()) return
        if (event.archetype !== null && !REGULAR_ARCHETYPES.includes(event.archetype)) return
        this.stageDir.setOverride(event.archetype)
      })
      this.unsubs.push(unsubDebugFeatureOverride)

      // Moves the stage clock (research R14). Not in a boss fight: the arena and the boss are up.
      const unsubDebugJumpToTime = phaserBridge.on("cmd:debug-jump-to-time", (event) => {
        if (this.waitingForStart || this.runEnded || this.scene.isPaused()) return
        if (this.victoryCollector.isCollecting) return
        if (this.stageDir.phase === "bossFight") return
        if (!Number.isFinite(event.stageTimeMs)) return
        this.stageDir.jumpTo(event.stageTimeMs)
        // The director floors and clamps the target: pass the time it actually jumped to.
        this.healPickups.jumpTo(this.stageDir.stageTimeMs)
      })
      this.unsubs.push(unsubDebugJumpToTime)

      const unsubDebugSetSpeed = phaserBridge.on("cmd:debug-set-speed", (event) => {
        if (!DEBUG_SPEEDS.includes(event.speed)) return
        this.applyDebugSpeed(event.speed)
      })
      this.unsubs.push(unsubDebugSetSpeed)

      const unsubDebugInvulnerable = phaserBridge.on("cmd:debug-invulnerable", () => {
        this.debugInvulnerable = true
      })
      this.unsubs.push(unsubDebugInvulnerable)

      // Feature 017: the next update sees HP 0 and runs the death flow (E2E, dev panel).
      const unsubDebugKillHero = phaserBridge.on("cmd:debug-kill-hero", () => {
        if (this.waitingForStart || this.runEnded || this.victoryCollector.isCollecting) return
        this.player.hp = 0
        this.emitHpNow()
      })
      this.unsubs.push(unsubDebugKillHero)

      // Reports the cooldown state on request, also while paused (the update loop is not running).
      const unsubDebugEmitCooldown = phaserBridge.on("cmd:debug-emit-cooldown", () => {
        if (this.waitingForStart) return
        this.specialSkills.emitCooldownNow()
      })
      this.unsubs.push(unsubDebugEmitCooldown)

      // Feature 021 T019: outlines of the blocking obstacle shapes (tuning by eye).
      const unsubDebugObstacleOutlines = phaserBridge.on("cmd:debug-obstacle-outlines", (event) => {
        this.stageLook?.setShapeOutlines(event.visible)
      })
      this.unsubs.push(unsubDebugObstacleOutlines)
    }
  }

  /** (Re)starts the repeating heartbeat; the delay is real time, so it grows with the dev speed. */
  private startHeartbeatTimer(): void {
    this.heartbeatTimer = this.time.addEvent({
      delay: HEARTBEAT_INTERVAL_MS * this.debugSpeed,
      loop: true,
      callback: this.saveHeartbeatSnapshot,
      callbackScope: this,
    })
  }

  /**
   * Dev only (research R14): runs the simulation at `speed` times normal. Arcade bodies follow
   * through the game time the scene steps them on (`stepPhysics`, feature 039: Arcade's own
   * timeScale is not used); timers, tweens and sprite animations follow through their clocks' time
   * scale (`applyClockScales`). The real-time run clock and the heartbeat interval stay on real time.
   */
  private applyDebugSpeed(speed: DebugSpeed): void {
    this.debugSpeed = speed
    this.applyClockScales()
    // The clock runs faster by `speed`, so the delay grows by the same factor to stay 3 s of real time.
    if (this.heartbeatTimer) {
      this.heartbeatTimer.destroy()
      this.startHeartbeatTimer()
    }
  }

  /**
   * Feature 039 (research R4; contracts/run-clock.md step 7): the clocks Phaser steps on its own.
   * Every scene tween and the sprite animations (the enemies' walk and attack clips, which time the
   * axe window; bosses and corpses) draw the run's world, so they run on dev speed x Blink scale.
   * The scene clock (heartbeat, bow release, hit flash, level-up re-show) keeps the dev speed only.
   * Reads nothing from `specialSkills`: create() calls this before it builds them. Guarded, because
   * the Blink's clear() also calls it during shutdown.
   */
  private applyClockScales(): void {
    const worldScale = this.debugSpeed * this.blinkScale
    if (this.tweens) this.tweens.timeScale = worldScale
    if (this.anims) this.anims.globalTimeScale = worldScale
    if (this.time) this.time.timeScale = this.debugSpeed
  }

  /**
   * Dev only: puts `count` grunts at the edge spawn points, as many as the pool holds (stress test,
   * feature 015 T026). Ignored before the run starts, after it ended and for a bad count.
   */
  private spawnDebugCrowd(count: number): void {
    if (this.waitingForStart || this.runEnded) return
    if (!Number.isInteger(count) || count <= 0) return
    this.stageDir.spawnDebugType("grunt", count)
  }

  /**
   * ESC key emits cmd:pause (desktop convenience). It only pauses: Phaser drops keyboard input
   * while the scene is paused (Systems.canInput), so Escape on the Pause screen is handled by
   * PauseOverlay, which emits cmd:resume and marks the event handled so it never reaches Phaser.
   * A held key's repeats are ignored, so holding Escape does not pause the run it just resumed.
   */
  private wireEscKey(): void {
    const esc = this.input.keyboard?.addKey(Phaser.Input.Keyboard.KeyCodes.ESC)
    if (!esc) return
    const onDown = (_key: Phaser.Input.Keyboard.Key, event: KeyboardEvent): void => {
      if (event.repeat) return
      if (this.waitingForStart || this.runEnded || this.victoryCollector.isCollecting) return
      phaserBridge.emit("cmd:pause", {})
    }
    esc.on("down", onDown)
    this.unsubs.push(() => {
      esc.off("down", onDown)
    })
  }

  /**
   * SPACE key fires the hero's special skill (desktop convenience), like the HUD special button.
   * SpecialSkillSystem rejects the command when disabled, paused, mid-blink or on cooldown.
   * Phaser's key "down" does not repeat while held, so holding the key fires once.
   */
  private wireSpaceKey(): void {
    const space = this.input.keyboard?.addKey(Phaser.Input.Keyboard.KeyCodes.SPACE, false)
    if (!space) return
    const onDown = (): void => {
      if (this.waitingForStart || this.runEnded || this.victoryCollector.isCollecting) return
      phaserBridge.emit("cmd:use-special-skill", {})
    }
    space.on("down", onDown)
    this.unsubs.push(() => {
      space.off("down", onDown)
    })
  }

  /**
   * Frame time (feature 039): `update` takes the raw delta from Phaser (no smoothing), pushes it to the dev
   * `frame` timing, and uses it capped at 100 ms (`capFrameTime`) for everything else.
   *
   * Frame loop order:
   *   1. Step the physics world on the frame's game time (`stepPhysics`; feature 039: the config sets
   *      `customUpdate`, so Arcade no longer steps on its own before this method).
   *   2. Apply input → player movement.
   *   3. Drive enemy tracking + hit-flash decay.
   *   4. Advance projectile lifetimes.
   *   5. Tick the basic attack and the active skills.
   *   6. Tick XP gem magnet + collect.
   *   7. Tick gear drop magnet + collect.
   *   8. Tick the skill chests (proximity opening; main update only).
   *   9. Tick BossDirector (boss tracking, chest proximity opening).
   *  10. Tick the stage director (clock, regular stream, boss phases) and the arena wall.
   *  11. Emit throttled UI events.
   *  12. Check player death → end run.
   * Arcade's own POST_UPDATE (after this method) still copies the body movement to the sprites.
   */
  update(time: number, delta: number): void {
    // The dev overlay shows the real frame time, hitches included; everything else takes the capped one.
    if (import.meta.env.DEV) this.devTimings?.frame.push(delta)
    const frameMs = capFrameTime(delta)
    if (this.dyingRemainingMs > 0) {
      this.updateDying(frameMs)
      return
    }
    if (!this.isActive || this.waitingForStart || this.runEnded) return

    this.runElapsedMs += frameMs

    if (this.victoryCollector.isCollecting) {
      this.updateVictoryCollect(time, frameMs)
      return
    }

    // debugSpeed is 1 outside the dev panel. Timers on play time (skill cooldown, hurt window) use
    // `simDelta`; the Blink's slow motion (`blinkScale`, the one source for it) applies on top for
    // the game time: physics and every system, bosses included.
    const simDelta = frameMs * this.debugSpeed
    const effectiveDelta = simDelta * this.blinkScale

    // Feature 039 (FR-005, FR-007): physics moves on the same game time as the systems, before the
    // hero moves. A victory begun by an overlap inside this step lets the rest of the frame run once
    // more, as a melee kill in the same frame already does (research R2).
    this.stepPhysics(time, effectiveDelta)

    const vector = this.input$.readVector(this.vectorScratch)
    this.player.move(
      vector,
      effectiveDelta,
      WORLD_MIN,
      WORLD_MAX,
      this.stageLook?.obstacles ?? null
    )
    this.arena.constrain(this.player, this.bossDir.allBosses)

    const playerPos = this.player.getWorldPosition()
    this.enemies.update(effectiveDelta, playerPos.x, playerPos.y)
    // Feature 034: the death clips' hit flash ticks where the enemies tick (frozen while the hero dies).
    this.corpses.update(effectiveDelta)
    // The bolts and the ability system take the same frame time (capped at 100 ms, `FRAME_TIME_CAP_MS`) as the other systems;
    // a bolt's hit is checked at the end of each step.
    this.bolts.update(effectiveDelta, playerPos.x, playerPos.y)
    this.abilities.update(effectiveDelta, this.stageDir.stageTimeMs, this.stageNumber)
    this.projectiles.update(effectiveDelta)
    this.specialSkills.update(simDelta)
    // Feature 027: the numbers step on the frame time, not the dev speed or the Blink scale (039: capped).
    this.damageNumbers.update(frameMs)
    // Before the attack, so a beam played this frame is first drawn at frame 0 (feature 018)
    this.lightning?.update(effectiveDelta)
    this.hitSparks?.update(effectiveDelta)
    this.swordSlashes?.update(effectiveDelta)
    // After the projectiles, so an arrow that ran out this frame drops its trail at once
    this.volleyTrails?.update(effectiveDelta)
    this.basicAttack?.update(effectiveDelta)
    this.activeSkills.update(effectiveDelta)
    this.xpSystem.update(effectiveDelta)
    this.killCoins.update(effectiveDelta)
    this.gearDrops.update(effectiveDelta)
    // Main update only: never in the victory-collect or dying loops (a chest opens a screen).
    this.skillChests.update()
    // Feature 043: a pickup is eaten in every frame that runs, boss fights included (this loop does
    // not run while paused, at a level-up offer or in the victory collect).
    this.healPickups.updateTouch(playerPos.x, playerPos.y, this.player)
    // Revision 3 (FR-032): the edge arrows of the pickups outside the view, after the touch step so an
    // eaten pickup has none.
    this.healPickups.updateArrows(
      this.cameras.main.worldView,
      playerPos.x,
      playerPos.y,
      this.cameras.main.width,
      this.cameras.main.height
    )
    this.groundTooltip?.update()
    this.bossDir.update(effectiveDelta)
    this.arena.constrain(this.player, this.bossDir.allBosses)
    this.stageDir.update(effectiveDelta)
    // Feature 043 (research R3): right after the stage director moved the clock and before any
    // heartbeat save, because the resume cursor is rebuilt from the saved stage time. Not in a boss fight.
    if (this.stageDir.phase === "playing") {
      this.healPickups.updateSchedule(this.stageDir.stageTimeMs, playerPos.x, playerPos.y)
    }
    this.stageLook?.update(effectiveDelta)

    if (this.playerHurtCooldownMs > 0) this.playerHurtCooldownMs -= simDelta
    tickTouchWindow(this.touchWindow, simDelta)

    this.healEmitCooldownMs -= frameMs
    if (this.healEmitPending && this.healEmitCooldownMs <= 0) {
      this.healEmitPending = false
      this.healEmitCooldownMs = HEAL_EMIT_INTERVAL_MS
      this.emitHpNow()
    }

    this.lastHpEmit += frameMs
    if (this.lastHpEmit >= HP_EMIT_INTERVAL_MS) {
      this.lastHpEmit = 0
      this.emitHpNow()
    }

    this.tickRunCounters(frameMs)

    this.lastCombatEmit += frameMs
    if (this.lastCombatEmit >= COMBAT_STATS_EMIT_INTERVAL_MS) {
      this.lastCombatEmit = 0
      this.emitCombatStats()
    }
    if (import.meta.env.DEV) {
      this.emitDevTimings(frameMs)
      this.tickDevCombat(frameMs)
    }

    if (this.player.hp <= 0) {
      this.endRun("death", true)
    }
  }

  /**
   * Dying phase (feature 017, research R13; feature 039, research R5): the run is over and the world
   * is stopped: no physics step, no enemy update, the enemies hold their frame. The hero plays the
   * Died clip in place (a zero vector; the rig ignores movement from then on and holds the end pose),
   * while the effects and the stage look's scenery keep moving until the result screen. The frame time
   * (capped at 100 ms) drives it: the dev speed must not stretch it. A Blink that was still targeting
   * at death is torn down by `endRun` (it calls `specialSkills.clear()`, which restores the time scale
   * to 1 and removes the tap handler). The scene pauses once the phase has ended, at
   * DEATH_SCREEN_DELAY_MS.
   */
  private updateDying(delta: number): void {
    this.player.move(NO_MOVEMENT, delta, WORLD_MIN, WORLD_MAX, this.stageLook?.obstacles ?? null)
    // Beams in flight at the hero's death finish instead of freezing (feature 018); so do splashes and the sword's slash.
    // The Hunter's Volley trails are not updated: the arrows freeze here, so their trails freeze with them.
    this.lightning?.update(delta)
    this.hitSparks?.update(delta)
    this.swordSlashes?.update(delta)
    this.damageNumbers.update(delta)
    // 039 FR-013: the scenery moves until the result screen
    this.stageLook?.update(delta)
    this.dyingRemainingMs -= delta
    if (this.dyingRemainingMs > 0) return
    this.dyingRemainingMs = 0
    this.scene.pause()
  }

  /**
   * Victory collect frame: nothing is left to fight, so only the physics, the hero, the loot systems
   * and the collector run, on the unscaled capped frame time (the time cap must not depend on a
   * slow-motion blink).
   */
  private updateVictoryCollect(time: number, delta: number): void {
    this.stepPhysics(time, delta)
    const vector = this.input$.readVector(this.vectorScratch)
    this.player.move(vector, delta, WORLD_MIN, WORLD_MAX, this.stageLook?.obstacles ?? null)

    this.gearDrops.update(delta)
    // Feature 037 Revision 2: the kill coin piles fly in too (XP gems are gone; coins must move).
    this.killCoins.update(delta)
    this.groundTooltip?.update()
    this.bossDir.update(delta)
    this.lightning?.update(delta)
    this.hitSparks?.update(delta)
    this.swordSlashes?.update(delta)
    // The victory released the arrows: their trails go, the sparkles left fade out
    this.volleyTrails?.update(delta)
    this.damageNumbers.update(delta)
    this.stageLook?.update(delta)
    // The final boss's kill still reaches the HUD (FR-032), and every pile's gold on arrival.
    this.tickRunCounters(delta)
    this.victoryCollector.update(delta)
  }

  /**
   * Feature 039 (research R2; contracts/run-clock.md step 4): steps the Arcade world by `gameDeltaMs`
   * of game time, in equal slices of at most PHYSICS_SLICE_MAX_MS. The first slice goes through
   * `world.update` (body pre-update with the sprite sync, integration, colliders and overlaps), the
   * others through `world.step` (integration, colliders and overlaps), as Arcade's fixed loop did
   * for its extra steps. Nothing happens while the world is paused (`world.step` does not check it)
   * or for a zero delta. The sprites take the movement in Arcade's own POST_UPDATE.
   */
  private stepPhysics(time: number, gameDeltaMs: number): void {
    const world = this.physics.world
    if (world.isPaused) return
    const slices = physicsSlices(gameDeltaMs, this.physicsSlicesScratch)
    if (slices.count === 0) return
    // Folded away in a production build: no clock reads outside DEV.
    const timings = import.meta.env.DEV ? this.devTimings : null
    const stepStartMs = timings ? performance.now() : 0
    world.update(time, slices.sliceMs)
    const sliceSeconds = slices.sliceMs / 1000
    for (let slice = 1; slice < slices.count; slice++) world.step(sliceSeconds)
    if (timings) timings.recordPhysics(performance.now() - stepStartMs)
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
        const arcadeEnemy = enemySprite as Phaser.Physics.Arcade.Sprite
        const projectile = (projSprite as Phaser.Physics.Arcade.Sprite).getData("entity") as
          | Projectile
          | undefined
        const enemy = arcadeEnemy.getData("entity") as Enemy | undefined
        if (!projectile || !enemy) return
        this.onProjectileHitEnemy(projectile, enemy, arcadeEnemy)
      }
    )

    // Projectile → Boss
    this.physics.add.overlap(
      this.projectiles.group,
      this.bossDir.bossGroup,
      (projSprite, bossSprite) => {
        const arcadeBoss = bossSprite as Phaser.Physics.Arcade.Sprite
        const projectile = (projSprite as Phaser.Physics.Arcade.Sprite).getData("entity") as
          | Projectile
          | undefined
        const boss = arcadeBoss.getData("entity") as Boss | undefined
        if (!projectile || !boss) return
        this.onProjectileHitBoss(projectile, boss, arcadeBoss)
      }
    )

    // Player → Enemy damage. Two sources (feature 013, FR-023), through one handler:
    //  1. Touch: one 400 ms window shared with bosses. It sets neither the 50 ms cooldown nor
    //     the per-swing flag.
    //  2. Axe swing: only during the axe frames AND with the player's torso inside the axe hit
    //     circle, once per swing. Both can land in the same frame.
    // The handler runs from a body overlap (a hero walking into enemies) and, every frame, for
    // each enemy in the attack state (damage by distance, T038: the keep-out ring holds a crowd
    // outside the bodies' touch distance). Both share the same touch window, hurt cooldown and
    // per-swing flag, so an enemy that is both in range and overlapping never hits twice.
    this.enemies.setAttackerListener((enemy) => this.onEnemyContact(enemy))
    this.physics.add.overlap(
      this.player.container,
      this.enemies.group,
      (_playerObj, enemySprite) => {
        const enemy = (enemySprite as Phaser.Physics.Arcade.Sprite).getData("entity") as
          | Enemy
          | undefined
        if (!enemy) return
        this.onEnemyContact(enemy)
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
        if (!boss) return
        this.onBossContact(boss)
      }
    )
  }

  /**
   * A projectile overlaps an enemy body. A dot hits on the overlap alone; an arrow's body is only
   * the circle that encloses the drawn arrow (broad phase), so it must also touch with its
   * rectangle (feature 019, narrow phase) before a hit counts. A basic projectile (the bow's and
   * the Storm's arrows) carries the damage before the crit: each hit rolls its own crit on the
   * combat stream with the hero's capped crit chance and crit damage of that moment, and rounds
   * (feature 036, FR-022, FR-025). A blocked or skipped hit makes no roll. A hit on the enemy a
   * volley arrow is locked on ends the lock (feature 040 Revision 3, FR-015d); a hit on any other
   * enemy keeps it.
   */
  private onProjectileHitEnemy(
    projectile: Projectile,
    enemy: Enemy,
    enemySprite: Phaser.Physics.Arcade.Sprite
  ): void {
    if (!projectile.alive || !enemy.alive) return
    // Prevent the same enemy from being hit twice by a piercing projectile
    if (projectile.hitSprites.has(enemySprite)) return
    const isArrow = projectile.look === "arrow"
    if (
      isArrow &&
      !this.arrowTouchesBody(projectile, enemySprite.body as Phaser.Physics.Arcade.Body)
    ) {
      return
    }
    // Copied before the hit: a releasing hit may reset the projectile (feature 019, hit sparks).
    const flightX = projectile.dirX
    const flightY = projectile.dirY
    // Feature 028: an active skill's projectile is resolved by its skill (damage, number, kills);
    // the shield test only says whether a shieldbearer's front arc stopped it.
    if (projectile.activeSkill) {
      this.resolveActiveProjectileHit(
        projectile,
        enemy,
        enemySprite,
        false,
        projectileBlockedByShield(projectile, enemy)
      )
      return
    }
    // A shieldbearer's front arc stops the projectile: no damage, no hit effects, no kill, no roll.
    if (this.blockWithShield(projectile, enemy)) return

    projectile.hitSprites.add(enemySprite)
    // Feature 040 Revision 3 (FR-015d): a locked volley arrow flies straight on after its enemy
    if (projectile.lockTarget === enemy) projectile.clearLock()
    const isCrit = this.runRandom.streams.combat() < this.player.critRollChance
    const dealt = skillHitDamage(projectile.damage, 1, isCrit, this.player.critDmg)
    const lethal = enemy.applyDamage(dealt)
    this.damageNumbers.spawn(enemy.sprite.x, enemy.sprite.y, dealt, isCrit)

    if (projectile.piercesRemaining === 0) {
      // Standard — release on first contact
      this.projectiles.release(projectile)
    } else if (projectile.piercesRemaining > 0) {
      // Finite pierce budget — consume one charge
      projectile.piercesRemaining--
    }
    // piercesRemaining === -1: infinite pierce; never released by hits

    if (lethal) this.onEnemyKilled(enemy)
    if (isArrow) this.hitSparks?.play(this.hitContact.x, this.hitContact.y, flightX, flightY)
  }

  /** A projectile overlaps a boss body: like an enemy, without the shield step. */
  private onProjectileHitBoss(
    projectile: Projectile,
    boss: Boss,
    bossSprite: Phaser.Physics.Arcade.Sprite
  ): void {
    if (!projectile.alive || !boss.alive) return
    if (projectile.hitSprites.has(bossSprite)) return
    const isArrow = projectile.look === "arrow"
    if (
      isArrow &&
      !this.arrowTouchesBody(projectile, bossSprite.body as Phaser.Physics.Arcade.Body)
    ) {
      return
    }
    if (projectile.activeSkill) {
      this.resolveActiveProjectileHit(projectile, boss, bossSprite, true, false)
      return
    }
    // Copied before the hit: a releasing hit may reset the projectile (feature 019, hit sparks).
    const flightX = projectile.dirX
    const flightY = projectile.dirY

    projectile.hitSprites.add(bossSprite)
    // Feature 040 Revision 3 (FR-015d): a locked volley arrow flies straight on after its boss
    if (projectile.lockTarget === boss) projectile.clearLock()
    // One crit roll per hit, as for an enemy (feature 036, FR-025)
    const isCrit = this.runRandom.streams.combat() < this.player.critRollChance
    const dealt = skillHitDamage(projectile.damage, 1, isCrit, this.player.critDmg)
    const lethal = boss.applyDamage(dealt)
    this.damageNumbers.spawn(boss.sprite.x, boss.sprite.y, dealt, isCrit)

    if (projectile.piercesRemaining === 0) {
      this.projectiles.release(projectile)
    } else if (projectile.piercesRemaining > 0) {
      projectile.piercesRemaining--
    }

    if (lethal) this.onBossKilled(boss)
    if (isArrow) this.hitSparks?.play(this.hitContact.x, this.hitContact.y, flightX, flightY)
  }

  /**
   * True when the arrow's rectangle touches the target's circle (writes `hitContact` on a touch).
   * The arrow's centre is its own body's `center`, never `sprite.x/y`: Arcade moves every body
   * and runs the overlap callbacks before it copies the movement back to the sprite, so inside a
   * callback the sprite still holds the position from before this physics step (research R4).
   * Reads only; allocates nothing.
   */
  private arrowTouchesBody(
    projectile: Projectile,
    targetBody: Phaser.Physics.Arcade.Body
  ): boolean {
    const arrowBody = projectile.sprite.body as Phaser.Physics.Arcade.Body
    return arrowTouchesCircle(
      arrowBody.center.x,
      arrowBody.center.y,
      projectile.dirX,
      projectile.dirY,
      projectile.hitHalfLength,
      projectile.hitHalfWidth,
      targetBody.center.x,
      targetBody.center.y,
      targetBody.halfWidth,
      this.hitContact
    )
  }

  /**
   * Feature 028 (contracts/active-skills.md "Projectile seam"): the skill that fired the projectile
   * resolves the hit and its return value decides the release. A blocked hit does no damage and is
   * not recorded in `hitSprites`; it still sparks, and the skill may react (a fireball explodes).
   * The spark is played before the release, while the projectile still has its position.
   */
  private resolveActiveProjectileHit(
    projectile: Projectile,
    target: Enemy | Boss,
    targetSprite: Phaser.Physics.Arcade.Sprite,
    isBoss: boolean,
    blocked: boolean
  ): void {
    if (!blocked) projectile.hitSprites.add(targetSprite)
    const release = this.activeSkills.resolveProjectileHit(projectile, target, isBoss, blocked)
    if (blocked) this.abilities.playBlockSpark(projectile.sprite.x, projectile.sprite.y)
    // A blocked projectile is always released (a blocked fireball exploded in the skill first).
    if (release || blocked) this.projectiles.release(projectile)
  }

  /**
   * True when a shieldbearer's front arc stops the projectile (feature 016, FR-007): the
   * projectile is released even when it pierces, with a spark. Reads the body velocity, so it
   * allocates nothing.
   */
  private blockWithShield(projectile: Projectile, enemy: Enemy): boolean {
    if (!projectileBlockedByShield(projectile, enemy)) return false
    this.abilities.playBlockSpark(projectile.sprite.x, projectile.sprite.y)
    this.projectiles.release(projectile)
    return true
  }

  /**
   * Damage from a bolt or a blast (plan review W4): unlike touch and swing damage it skips the
   * touch window and the hurt cooldown (each bolt hits once). Defense still applies, in hurtHero.
   */
  private damageHeroRaw(damage: number): void {
    if (this.debugInvulnerable) return
    if (this.specialSkills.isHeroShielded) return
    if (this.victoryCollector.isCollecting) return
    this.hurtHero(damage)
    this.emitHpNow()
  }

  /**
   * Every hit on the hero goes through here; Defense is applied once, here, so the DEV readout
   * sees the damage taken (feature 036, FR-001).
   */
  private hurtHero(amount: number): void {
    const taken = damageTaken(amount, this.player.def)
    this.player.takeDamage(taken)
    if (import.meta.env.DEV) this.devCombat?.recordDamage(taken, this.stageDir.stageTimeMs)
  }

  /** A shaman fired or a bomber's flash ended (the enemy pool's ability listener). */
  private onEnemyAbility(enemy: Enemy, ability: EnemyAbility): void {
    if (ability === "blast") {
      this.abilities.onBlast(enemy)
      return
    }
    // A full bolt pool skips the shot; the shaman's timer was reset either way.
    this.bolts.fire(
      enemy.sprite.x,
      enemy.sprite.y,
      this.player.container.x,
      this.player.container.y,
      enemy.damage
    )
  }

  /** Touch damage of a boss on the hero; see wireOverlaps. */
  private onBossContact(boss: Boss): void {
    if (!boss.alive) return
    if (this.debugInvulnerable) return
    // The blink landing shield (FR-015a): no damage, and the touch window is not spent
    if (this.specialSkills.isHeroShielded) return
    const touchDamage = tryTouchHit(
      this.touchWindow,
      boss.damage,
      boss.alive,
      false,
      this.victoryCollector.isCollecting
    )
    if (touchDamage <= 0) return

    this.hurtHero(touchDamage)
    this.emitHpNow()
  }

  /** Touch and axe damage of one enemy on the hero; see wireOverlaps. */
  private onEnemyContact(enemy: Enemy): void {
    if (!enemy.alive) return
    // The shaman and the bomber do no touch or swing damage (FR-006).
    if (!enemy.traits.melee) return
    if (this.victoryCollector.isCollecting) return
    if (this.debugInvulnerable) return
    if (this.specialSkills.isHeroShielded) return

    const touchDamage = tryTouchHit(
      this.touchWindow,
      enemy.damage,
      enemy.alive,
      enemy.isFrozen,
      this.victoryCollector.isCollecting
    )
    if (touchDamage > 0) {
      this.hurtHero(touchDamage)
      this.emitHpNow()
    }

    if (this.playerHurtCooldownMs > 0) return

    if (enemy.isFrozen) return
    // Read the container directly: this runs every frame per attacker (no allocation).
    if (!enemy.isPlayerInAxeRange(this.player.container.x, this.player.container.y)) return
    if (enemy.hasDealtDamageThisCycle) return

    enemy.hasDealtDamageThisCycle = true
    this.hurtHero(enemy.damage)
    this.playerHurtCooldownMs = PLAYER_HURT_COOLDOWN_MS
    this.emitHpNow()
  }

  // ─── Run counters ─────────────────────────────────────────────────────────

  /** Emits the kill and gold counters at once (run start / resume) and remembers what went out. */
  private broadcastRunCounters(): void {
    this.counterEmitElapsedMs = 0
    this.lastEmittedKills = this.kills
    this.lastEmittedGold = this.runGold
    phaserBridge.emit("run:run-counters", { kills: this.kills, killGold: this.runGold })
  }

  /** Throttled emit: at most every RUN_COUNTERS_EMIT_INTERVAL_MS and only when a value changed. */
  private tickRunCounters(delta: number): void {
    this.counterEmitElapsedMs += delta
    if (this.counterEmitElapsedMs < RUN_COUNTERS_EMIT_INTERVAL_MS) return
    if (this.kills === this.lastEmittedKills && this.runGold === this.lastEmittedGold) return
    this.broadcastRunCounters()
  }

  // ─── Kill / end-run logic ──────────────────────────────────────────────────

  private onEnemyKilled(enemy: Enemy): void {
    const x = enemy.sprite.x
    const y = enemy.sprite.y
    const xp = enemy.xpValue
    this.deathEmitter.explode(6, x, y)
    const stageTimeMs = this.stageDir.stageTimeMs
    this.kills += 1
    this.activeSkills.onEnemyKilled(enemy)
    if (import.meta.env.DEV) {
      this.devCombat?.recordKill(enemy.archetypeId, stageTimeMs, enemy.firstHitStageMs)
    }
    if (enemy.archetypeId === "splitter") {
      // A splitter pays nothing itself: its XP and gold go to its copies (FR-008, FR-017), and it
      // rolls no drop. The copies appear on the next ability update.
      this.abilities.queueSplit(x, y, enemy.maxHp, enemy.xpValue, enemy.goldValue)
    } else {
      // Feature 037 Revision 2 (FR-021): the gold waits in the purse and drops with the next pile.
      const gold = goldForKill(enemy.goldValue, this.stageNumber, stageTimeMs, this.goldBonus)
      this.dropKillGold(x, y, gold, false)
      this.xpSystem.spawnGem(x, y, xp)
      // Gear drop chance: 1% per regular kill; plus the two stone draws (feature 011) and the
      // scroll draw (012). A mini-boss kill rolls nothing here (feature 015).
      this.gearDrops.tryDropFromEnemy(x, y, enemy.archetypeId, stageTimeMs)
    }
    // A mini-boss's loot is its small chest (FR-022).
    if (enemy.isElite) {
      this.bossDir.setStageTime(stageTimeMs)
      this.bossDir.dropMiniChest(x, y)
    }
    // A splitter spawns no gem: it reports no XP either.
    phaserBridge.emit("run:enemy-killed", { x, y, xp: enemy.archetypeId === "splitter" ? 0 : xp })
    // Feature 034 (research R1, R2): the death clip plays on a corpse with the enemy's look; die()
    // then frees the enemy's slot at once, so the next spawn takes the same slot as before.
    this.corpses.spawnFrom(enemy)
    enemy.die()
  }

  /**
   * Feature 037 Revision 2 (research R12; FR-021): a kill's gold goes to the purse; every tenth
   * gold-giving kill and every boss kill drops the purse as one coin pile at (x, y). The counter
   * rises when the pile reaches the hero (`onKillCoinCollected`). No random draw.
   */
  private dropKillGold(x: number, y: number, gold: number, isBoss: boolean): void {
    const pile = addKillGold(this.killPurse, gold, isBoss)
    if (pile > 0) this.killCoins.spawn(x, y, pile)
  }

  /** A kill coin pile reached the hero, or found no room in the coin pool (FR-022, FR-023). */
  private onKillCoinCollected(amount: number): void {
    this.runGold += amount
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
    const stageTimeMs = this.stageDir.stageTimeMs
    this.kills += 1
    // BossDirector fires the death burst and drops a chest named after the time the boss died at
    this.bossDir.setStageTime(stageTimeMs)
    this.bossDir.onBossKilled(boss, x, y)
    // Read before notifyBossKilled() below moves the clock on: which boss this was (1..3). The
    // first and second drop a skill chest next to the loot chest (FR-020).
    const bossIndex = this.stageDir.bossIndex as 1 | 2 | 3
    this.skillChests.dropForBoss(bossIndex, x, y)
    // Feature 043 (FR-007): the same two bosses also drop an elixir, beside the chest and never under
    // the hero; the system pushes it out of obstacles as the skill chest is.
    if (SKILL_CHEST_BOSS_PHASES.includes(bossIndex)) {
      const heroPosition = this.player.getWorldPosition()
      this.healPickups.dropElixir(x, y, heroPosition.x, heroPosition.y)
    }
    // Spawn XP gems at the boss's death position
    this.xpSystem.spawnGem(x, y, xp)
    // Feature 037 Revision 2 (FR-021): a boss drops the purse and its own gold as one pile.
    const gold = goldForKill(goldValue, this.stageNumber, stageTimeMs, this.goldBonus)
    this.dropKillGold(x, y, gold, true)
    phaserBridge.emit("run:enemy-killed", { x, y, xp })
    // The wall opens first, so the hero is free whether the clock resumes or the stage is won.
    this.arena.open()
    this.stageDir.notifyBossKilled()
  }

  /**
   * The clock reached a boss time: every regular enemy vanishes with no reward and no kill, the
   * arena closes around the hero and the boss appears inside it (FR-011) and inside the visible
   * view (feature 043, FR-024).
   */
  private handleBossStart(bossIndex: 1 | 2 | 3): void {
    this.enemies.vanishAll()
    this.corpses.clearAll()
    // The field clears: bolts in flight and pending splits do not carry into the arena fight.
    this.bolts.clearAll()
    this.abilities.clear()
    const heroPosition = this.player.getWorldPosition()
    this.arena.close(heroPosition.x, heroPosition.y)
    // Feature 043 (FR-024): the boss starts inside the visible view.
    bossSpawnPoint(
      heroPosition.x,
      heroPosition.y,
      this.arena.centreX,
      this.arena.centreY,
      ARENA_RADIUS_PX,
      this.cameras.main.worldView,
      this.bossPoint
    )
    this.bossDir.setStageTime(this.stageDir.stageTimeMs)
    this.bossDir.spawnBoss(bossIndex, this.bossPoint.x, this.bossPoint.y)
  }

  /**
   * Last boss killed: stop the combat side and hand over to the victory collector, which calls
   * `endRun("victory")` once every chest is open, every drop is credited and every kill coin pile
   * and the purse are counted (feature 037 Revision 2).
   */
  private handleVictory(): void {
    if (this.runEnded || this.victoryCollector.isCollecting) return
    this.stageDir.stop()
    this.arena.open()
    this.bolts.clearAll()
    this.specialSkills.disable()
    // A bow shot queued in the last 80 ms would fire after the victory and its arrows would never
    // expire (the collect frames do not update projectiles): cancel it before the clear below.
    this.basicAttack?.disable()
    // Arrow Storm's arrows in flight would otherwise freeze on screen.
    this.projectiles.releaseAll()
    this.activeSkills.clear()
    // A skill chest still on the ground is dropped with the run (it carries no server claim).
    this.skillChests.clear()
    // Feature 043 (FR-016): healing on the ground is not pulled in at the victory; it goes.
    this.healPickups.clear()
    // Clears the active skill: tears down an open blink so timeScale returns to 1, and stops a Storm in flight
    // (feature 027; safe to call again, shutdown() destroys it).
    this.specialSkills.clear()
    this.victoryCollector.begin()
    // The final boss's kill reaches the HUD at once (FR-032): update() stops ticking the throttled
    // counters of the fight, and the collection may be over in a moment. Its gold (feature 037
    // Revision 2) arrives with its coin pile in the collect frames, or in the collector's finish().
    this.broadcastRunCounters()
  }

  /**
   * Ends the run: the result is fixed and reported at once. `died` is true only when the hero's HP
   * reached 0: then the Died clip plays before the pause and the result screen waits
   * DEATH_SCREEN_DELAY_MS. A quit or a victory pauses on the next frame and shows the screen at once.
   */
  private endRun(outcome: RunEndOutcome, died = false): void {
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
    this.stageDir?.stop()
    this.physics.world.pause()

    const stageTimeMs = this.stageDir.stageTimeMs

    // Hero XP for the run (XP per stage minute survived, doubled on a win; the server applies the
    // replay factor). Only reported here:
    // the Vue gameplay sync applies it, together with the kill gold, on run:ended.
    const heroXp = heroXpForRun(stageTimeMs, outcome === "victory")

    // Close the ground tooltip first: no tooltip event may follow `run:ended` (contract T4).
    this.groundTooltip?.close()
    // The joystick goes off before the run is reported over (feature 033, contract C1).
    phaserBridge.emit("run:joystick-enabled", { enabled: false })
    phaserBridge.emit("run:ended", {
      stageTimeMs,
      bossesKilled: this.stageDir.bossesKilled,
      kills: this.kills,
      outcome,
      stageId: this.currentStageId,
      killGold: this.runGold,
      rewards: buildRunRewards(this.ledger, this.runGold, heroXp),
      deathAnimMs: died ? DEATH_SCREEN_DELAY_MS : 0,
    })

    // Commands that arrive before the queued pause takes effect must be rejected.
    this.specialSkills.disable()
    // A queued bow release must not spawn arrows in a scene that no longer updates projectiles.
    this.basicAttack?.disable()
    // Every ending clears the active skill (feature 027, FR-026): an open Void Blink targeting would
    // still take a tap while the scene runs for the Died clip (teleport, blast, kills after
    // run:ended), so its handler and aura go and the time scale returns to 1, as at the victory.
    // This comes before playDied, which ends any skill clip. Safe to call again in shutdown().
    this.specialSkills.clear()
    this.activeSkills.clear()
    this.skillChests.clear()
    this.healPickups.clear()

    if (died) {
      // The scene stays running until the result screen (039 FR-013: at least DEATH_SCREEN_DELAY_MS
      // when there is a Died clip); update() advances the hero, the effects and the scenery, and pauses
      // the scene when the phase has ended. The hero holds the end pose and the enemies hold their
      // current frame meanwhile. A death with no clip (0) pauses at once.
      const clipMs = this.player.playDied()
      this.dyingRemainingMs = clipMs > 0 ? Math.max(clipMs, DEATH_SCREEN_DELAY_MS) : 0
      this.anims.pauseAll()
      if (this.dyingRemainingMs > 0) return
    }

    // The scene pauses next frame and nothing ticks the effects any more: a beam still playing
    // (a quit from the pause overlay, a victory) would stay frozen behind the result screen. A
    // death with a Died clip returned above: the effects keep ticking and finish (feature 018, 019).
    this.lightning?.clear()
    this.hitSparks?.clear()
    this.swordSlashes?.clear()
    this.volleyTrails?.clear()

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

  /** The pause reasons of this scene; every pause or resume goes through `onPauseTransition`. */
  createPauseReasons(): PauseReasons {
    return new PauseReasons(this, { onTransition: () => this.onPauseTransition() })
  }

  /** Not before the start, not paused, not once the run has ended or the hero is dying. */
  canClickGroundDrop(): boolean {
    return (
      this.isActive &&
      !this.waitingForStart &&
      !this.runEnded &&
      this.dyingRemainingMs === 0 &&
      !this.pauseReasons.paused
    )
  }

  /** Every pause or resume of the scene: held inputs reset and an open ground tooltip closes. */
  onPauseTransition(): void {
    this.groundTooltip?.close()
    this.resetAllInputs()
    // The hook runs after the reason set changed: the joystick follows "unpaused" (feature 033).
    if (!this.runEnded && !this.waitingForStart) {
      phaserBridge.emit("run:joystick-enabled", { enabled: !this.pauseReasons.paused })
    }
  }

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
   * The lobby's loadout push (cmd:sync-loadout). It is applied only while the scene idles in the
   * lobby: a run plays with its own loadout, so a push never changes or redraws a running hero
   * (feature 038, FR-004).
   */
  private onLoadoutSync(loadout: HeroLoadout): void {
    if (!this.waitingForStart) return
    if (!this.currentResumeSnapshot) this.player.applyStats(loadout.stats)
    this.applyRunEffects(loadout.effects)
    this.player.updateAppearance({ inventory: loadout.inventory, equipped: loadout.equipped })
  }

  /**
   * Hands the loadout's effects to every system that acts on them: lifesteal and freeze, kill and
   * chest gold, the special skill's cooldown. Called once in create() with the run's loadout and,
   * while the scene idles in the lobby, whenever Vue re-sends the lobby's loadout.
   */
  private applyRunEffects(effects: RunEffects): void {
    this.hitEffects.setEffects(effects)
    this.goldBonus = effects.goldBonus
    this.bossDir.setGoldBonus(effects.goldBonus)
    this.specialSkills.setCooldownReduction(effects.skillCooldownReduction)
  }

  /**
   * The staff's lightning beams and halos (feature 018). Feature 040 Revision 1 (research
   * "plan-review round 2"): the Void Storm shadow pools, and with them the void textures, are built
   * only on a Chain Lightning run; the run's card is found as for the director (the resume
   * snapshot's weapon wins over the start weapon).
   */
  private createStaffLightning(): LightningEffectSystem {
    const basicCardKey = runBasicCardKey(
      this.player.heroId,
      this.currentResumeSnapshot?.equippedWeapon?.weaponType ?? null,
      this.currentWeaponInfo?.weaponType ?? null
    )
    return new LightningEffectSystem(this, staffLightningPoolSizes(basicCardKey))
  }

  /**
   * The sword's fire slashes (feature 023). Feature 040 Revision 2 (research R20 "Pools"): the
   * Trinity Slash embers and ground shadows, and with them the inferno textures, are built only on a
   * Cleave run; the run's card is found as for the director (the resume snapshot's weapon wins over
   * the start weapon).
   */
  private createSwordSlashes(): SwordSlashSystem {
    const basicCardKey = runBasicCardKey(
      this.player.heroId,
      this.currentResumeSnapshot?.equippedWeapon?.weaponType ?? null,
      this.currentWeaponInfo?.weaponType ?? null
    )
    return new SwordSlashSystem(this, swordSlashPoolSizes(basicCardKey))
  }

  /**
   * The Hunter's Volley glow, trail and sparkles (feature 040 Revision 1, research "plan-review
   * round 2": only the run that needs them): built, with their textures and pools, only on a
   * Multishot run; any other run gets null and its context no volley trails. The run's card is
   * found as for the director (the resume snapshot's weapon wins over the start weapon).
   */
  private createVolleyTrails(): VolleyTrailSystem | null {
    const basicCardKey = runBasicCardKey(
      this.player.heroId,
      this.currentResumeSnapshot?.equippedWeapon?.weaponType ?? null,
      this.currentWeaponInfo?.weaponType ?? null
    )
    return basicCardKey === "multishot" ? new VolleyTrailSystem(this) : null
  }

  /**
   * Feature 028: builds the active skill system and the LevelUpDirector that drives it. The
   * system's cooldown factor is the director's cached Focus factor, read through `this.levelUpDir`
   * because the director is built second. The director gets the XP scale of this run's stage and
   * difficulty (T015), a gold callback for the Gold Purse fallback and a heal callback so the HP bar
   * follows a Recovery pick at once.
   *
   * Feature 040: it also gets the run's basic-attack card. The director is built before
   * `restoreSavedHeroState` puts a resumed run's weapon back, so the snapshot's weapon wins over
   * the start weapon here (plan review).
   */
  private createSkillProgression(streams: { combat: Rng; levelup: Rng }): void {
    this.activeSkills = new ActiveSkillSystem({
      scene: this,
      player: this.player,
      enemies: this.enemies,
      bosses: this.bossDir,
      projectiles: this.projectiles,
      random: streams.combat,
      callbacks: {
        onEnemyKilled: (enemy) => this.onEnemyKilled(enemy),
        onBossKilled: (boss) => this.onBossKilled(boss),
        onDamageDealt: (x, y, amount, isCrit) => this.damageNumbers.spawn(x, y, amount, isCrit),
      },
      getCooldownFactor: () => this.levelUpDir.cooldownFactor,
    })
    // An active projectile that runs out (range end, boomerang caught) tells its skill first.
    this.projectiles.setExpiredListener((projectile) =>
      this.activeSkills.onProjectileExpired(projectile)
    )

    // When resuming, seed the LevelUpDirector with the saved skill progression and pending offer
    // so the HUD and any in-flight level-up modal are correct from frame 1. The constructor's
    // `initialState` does the restore; there is no separate restore call.
    const resumeInitState = this.currentResumeSnapshot
      ? {
          level: this.currentResumeSnapshot.currentLevel,
          xp: this.currentResumeSnapshot.currentXp,
          upgrades: this.currentResumeSnapshot.activeUpgrades,
          pendingChoiceKeys: this.currentResumeSnapshot.pendingLevelUpChoices,
        }
      : undefined

    const basicCardKey = runBasicCardKey(
      this.player.heroId,
      this.currentResumeSnapshot?.equippedWeapon?.weaponType ?? null,
      this.currentWeaponInfo?.weaponType ?? null
    )

    this.pauseReasons = this.createPauseReasons()
    this.levelUpDir = new LevelUpDirector(
      this,
      this.player,
      this.activeSkills,
      streams.levelup,
      stageXpScale(this.stageNumber, this.currentDifficulty),
      () => this.grantFallbackGold(),
      // The pick runs while the scene is paused, so the HUD is told now, not on the next tick.
      () => this.emitHpNow(),
      // Nothing to do before resuming: PauseReasons.onTransition already resets the inputs.
      () => undefined,
      resumeInitState,
      // Snapshot immediately when a level-up offer is built (so the pending offer is persisted
      // before the scene pauses) and when a skill chest applies its upgrades (so a resume
      // cannot lose them or apply them twice).
      () => {
        this.saveHeartbeatSnapshot()
      },
      this.pauseReasons,
      { basicCardKey }
    )
  }

  /**
   * The Gold Purse fallback: the base amount goes through the same time scale and gold bonus as a
   * kill, once. It counts as run gold, so it is part of the reported `killGold`.
   */
  private grantFallbackGold(): void {
    this.runGold += goldForKill(
      FALLBACK_GOLD_BASE,
      this.stageNumber,
      this.stageDir.stageTimeMs,
      this.goldBonus
    )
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

  /**
   * Dev-only (T041): frame timings for the dev Performance overlay. The pool times its own passes,
   * `stepPhysics` times the scene's physics step (feature 039) and `update` pushes the raw frame time.
   */
  private wireDevTimings(): void {
    const timings = new DevTimings()
    this.devTimings = timings
    this.devTimingsPayload = {
      separationMs: 0,
      enemyLoopMs: 0,
      physicsMs: 0,
      frameMs: 0,
      holdingEnemies: 0,
    }
    this.enemies.setDevTimings(timings)
    this.unsubs.push(() => {
      this.enemies?.setDevTimings(null)
      this.devTimings = null
    })
  }

  /** Dev-only (T041): sends the rolling timings to the dev Performance overlay, at most every 250 ms. */
  private emitDevTimings(delta: number): void {
    const timings = this.devTimings
    const payload = this.devTimingsPayload
    if (!timings || !payload || !timings.tick(delta)) return
    timings.fillPayload(payload)
    phaserBridge.emit("run:dev-timings", payload)
  }

  /**
   * Dev-only (feature 016 T027, FR-029): hands the stage time to the enemies (for their first-hit
   * stamp) and sends `run:dev-combat` at most once a second of real time.
   */
  private tickDevCombat(delta: number): void {
    const stats = this.devCombat
    if (!stats) return
    const stageTimeMs = this.stageDir.stageTimeMs
    Enemy.setStageTimeMs(stageTimeMs)
    this.devCombatElapsedMs += delta
    if (this.devCombatElapsedMs < DEV_COMBAT_EMIT_INTERVAL_MS) return
    this.devCombatElapsedMs = 0
    phaserBridge.emit("run:dev-combat", stats.snapshot(stageTimeMs, this.bolts.aliveCount))
  }

  // ─── State helpers ────────────────────────────────────────────────────────

  /**
   * The loadout this boot plays with (feature 038, research R1): the run's own from cmd:start-run
   * on a run boot, and the bridge cache only on the idle cold boot. A run boot without a loadout
   * gets null, never the cache.
   */
  private runLoadout(): HeroLoadout | null {
    if (this.shouldAutoStart) return this.currentLoadout
    return this.readLoadout()
  }

  /**
   * The lobby's hero data Vue pushed over the bridge, for the idle scene only. The fallback is only
   * reachable when the engine boots without the Vue gameplay sync (some tests); the app installs
   * the sync first.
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

  // ─── Healing pickups (feature 043) ────────────────────────────────────────

  /**
   * Builds the healing pickups with the stage's schedule. The placement avoids every obstacle of the
   * stage (the active flag ignored), the props and the objects on the ground; a heal shows the HP
   * event at once and a green number over the hero.
   */
  private createHealPickups(runSeed: string): HealPickupSystem {
    const obstacles = this.stageLook?.obstacles ?? null
    const overlapsObstacle = (x: number, y: number, radius: number): boolean => {
      if (obstacles === null) return false
      for (let index = 0; index < obstacles.count; index++) {
        if (obstacleOverlapsCircle(obstacles, index, x, y, radius)) return true
      }
      return false
    }
    return new HealPickupSystem({
      scene: this,
      schedule: STAGES[this.stageNumber - 1].healSchedule,
      runSeed,
      worldMin: WORLD_MIN,
      worldMax: WORLD_MAX,
      propBoxes: this.stageLook?.propBoxes ?? new Float32Array(0),
      overlapsObstacle,
      collectObjects: (out) => {
        let count = this.bossDir.writeChestPoints(out, 0)
        count = this.skillChests.writeChestPoints(out, count)
        count = this.gearDrops.writeDropPoints(out, count)
        return this.killCoins.writePilePoints(out, count)
      },
      onHealed: (amount) => {
        this.emitHpNow()
        this.damageNumbers.spawnHeal(
          this.player.container.x,
          this.player.container.y - HEAL_NUMBER_LIFT_PX,
          amount
        )
      },
    })
  }

  // ─── Obstacles (feature 021) ──────────────────────────────────────────────

  /**
   * Hands the stage's obstacle field to the systems that take it and adds the one POST_UPDATE
   * listener that keeps enemies out of it. Runs once in create(), after the systems exist and
   * before beginRun(). With no field (fallback look, cold boot, looks without
   * obstacles) nothing is added and every system keeps its null field: behaviour as before
   * (FR-020). The teardown is pushed to `unsubs`, so shutdown() undoes it.
   */
  private wireObstacles(): void {
    const field = this.stageLook?.obstacles ?? null
    this.specialSkills.setObstacles(field)
    this.xpSystem.setObstacles(field)
    this.killCoins.setObstacles(field)
    this.bossDir.setObstacles(field)
    this.gearDrops.setObstacles(field)
    this.skillChests.setObstacles(field)
    this.healPickups.setObstacles(field)
    const onObstaclesReturned = (): void => this.pushLootOutOfObstacles()
    this.arena.setObstacleLink(this.stageLook?.arenaLink ?? null, onObstaclesReturned)
    if (field === null) return

    this.events.on(Phaser.Scenes.Events.POST_UPDATE, this.resolveObstaclesAfterStep, this)
    this.unsubs.push(() => {
      this.events.off(Phaser.Scenes.Events.POST_UPDATE, this.resolveObstaclesAfterStep, this)
      this.specialSkills?.setObstacles(null)
      this.xpSystem?.setObstacles(null)
      this.killCoins?.setObstacles(null)
      this.bossDir?.setObstacles(null)
      this.gearDrops?.setObstacles(null)
      this.skillChests?.setObstacles(null)
      this.healPickups?.setObstacles(null)
      this.arena?.setObstacleLink(null, onObstaclesReturned)
    })
  }

  /**
   * The arena gave its obstacles back (its `onObstaclesReturned`): moves every alive gem, kill coin
   * pile, unopened chest and gear drop out of them, so no loot sits inside a rock.
   */
  private pushLootOutOfObstacles(): void {
    this.xpSystem.resolveObstacles()
    this.killCoins.resolveObstacles()
    this.bossDir.resolveObstacles()
    this.gearDrops.resolveObstacles()
    this.skillChests.resolveObstacles()
    this.healPickups.resolveObstacles()
  }

  /**
   * POST_UPDATE (after Arcade wrote the bodies back to the sprites, before the render): moves every
   * alive enemy out of the obstacles, so nothing is drawn inside a rock whatever moved it this
   * frame (research R4, FR-013). Only while the run is active. Allocates nothing.
   */
  private resolveObstaclesAfterStep(): void {
    if (this.waitingForStart || this.runEnded || this.dyingRemainingMs > 0) return
    const field = this.stageLook?.obstacles ?? null
    if (field === null) return
    const hero = this.player.container
    this.enemies.resolveObstacles(field, hero.x, hero.y)
  }

  // ─── Stage look ──────────────────────────────────────────────────────────

  /**
   * Builds the ground, edge and decoration of the stage and sets the camera bounds: the field
   * plus the look's margin on every side (0 for the fallback). The cold boot (no stage set) draws
   * the fallback explicitly, never a stage's look.
   */
  private setupStageLook(): void {
    const look = this.currentStageId ? resolveStageLook(this.stageNumber) : FALLBACK_LOOK
    this.stageLook = new StageLookSystem(this, look, this.stageNumber)
    const margin = this.stageLook.cameraMargin
    this.cameras.main.setBounds(
      WORLD_MIN - margin,
      WORLD_MIN - margin,
      WORLD_SIZE + margin * 2,
      WORLD_SIZE + margin * 2
    )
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

    this.groundTooltip?.destroy()
    this.groundTooltip = undefined

    // A death pauses the global animation manager and runs a dying phase: end both.
    this.dyingRemainingMs = 0
    this.anims?.resumeAll()

    // Stop the heartbeat timer explicitly before the Clock shuts down.
    if (this.heartbeatTimer) {
      this.heartbeatTimer.destroy()
      this.heartbeatTimer = null
    }

    // Belt-and-suspenders: cancel any pending timer callbacks (e.g., a queued
    // scene pause) before Phaser's Clock shutdown removes them anyway.
    this.time?.removeAllEvents()

    // Stop the stage director so no new enemies queue after teardown.
    this.stageDir?.stop()
    this.arena?.destroy()

    // Restart or return to the lobby: the joystick stops steering (once per teardown, feature 033).
    phaserBridge.emit("run:joystick-enabled", { enabled: false })

    // Destroy the input adapter (removes Phaser keyboard/pointer listeners).
    this.input$?.destroy()

    // Release every object pool — returns all active entities to the inactive
    // state so sprites are hidden and physics bodies are disabled.
    this.enemies?.releaseAll()
    this.corpses?.clearAll()
    this.bolts?.clearAll()
    this.abilities?.clear()
    this.projectiles?.releaseAll()
    this.activeSkills?.clear()
    this.skillChests?.clear()
    this.healPickups?.clear()
    this.xpSystem?.releaseAll()
    this.killCoins?.releaseAll()
    this.bossDir?.releaseAll()
    this.gearDrops?.releaseAll()
    this.lightning?.clear()
    this.hitSparks?.clear()
    this.swordSlashes?.clear()
    this.volleyTrails?.clear()

    // Dispose systems that hold bridge subscriptions of their own.
    this.levelUpDir?.destroy()
    this.specialSkills?.destroy()
    this.damageNumbers?.destroy()
    this.stageLook?.destroy()
    this.stageLook = null
  }
}
