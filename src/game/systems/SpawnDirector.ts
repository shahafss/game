import type * as Phaser from "phaser"
import { phaserBridge } from "@/game/PhaserBridge"
import { buildWaveDefinition, scaleEnemyStats } from "@/data/waves.config"
import type { EnemyArchetype, WaveComposition } from "@/data/waves.config"
import type { EnemyPool } from "@/game/pools/EnemyPool"
import type { Player } from "@/game/entities/Player"
import type { BossDirector } from "@/game/systems/BossDirector"

const BREAK_DURATION_MS = 3_000
const WORLD_PAD = 48
const MIN_SPAWN_DIST = 220
const MAX_BATCH = 5

/** Elite visual constants exported so RunScene can re-apply them during entity reconstruction. */
export const ELITE_TINT = 0xff8030
export const ELITE_SCALE = 1.5

/** Phase within a single wave lifecycle. */
type WavePhase = "spawning" | "waiting" | "break"

export interface SpawnDirectorOptions {
  worldMin: number
  worldMax: number
  /** Optional BossDirector — wired in RunScene after both are created. */
  bossDir?: BossDirector
  /**
   * Total waves for the current stage. When the director attempts to
   * begin a wave number greater than this, it halts spawning and fires
   * `onVictory` so the scene can trigger its victory flow.
   */
  maxWave?: number
  /** Invoked once when the final wave of the stage has been cleared. */
  onVictory?: () => void
  /** Wave number to begin at (1 = default). Used for mid-run resume. */
  initialWave?: number
  /**
   * When true the director skips auto-spawning the first wave and jumps
   * directly to "waiting" phase. Use on mid-run resume when enemies are
   * reconstructed from the snapshot instead of freshly spawned.
   */
  skipInitialSpawn?: boolean
  /** Fired when all enemies in a wave are cleared, just before the break phase starts. */
  onWaveCleared?: (wave: number) => void
}

/**
 * M7 Wave Director — extended from M6 with weighted archetype selection
 * and Boss delegation.
 *
 * Lifecycle per wave (unchanged):
 *   spawning → (all spawned) → waiting → (0 alive + 0 bosses) → break → next
 *
 * New in M7:
 *   - `spawnOne()` rolls a weighted archetype from the wave composition.
 *   - "boss" archetype is forwarded to BossDirector.spawnBoss().
 *   - "elite" archetype spawns from EnemyPool with elite stats + orange tint.
 *   - `tickWaiting()` also checks BossDirector.countAlive() so the break
 *     phase only starts after the boss is defeated.
 */
export class SpawnDirector {
  private readonly scene: Phaser.Scene
  private readonly enemies: EnemyPool
  private readonly player: Player
  private readonly worldMin: number
  private readonly worldMax: number
  private readonly bossDir?: BossDirector
  private readonly maxWave?: number
  private readonly onVictory?: () => void
  private readonly onWaveCleared?: (wave: number) => void

  private phase: WavePhase | "done" = "spawning"
  private waveNumber = 0
  private totalForWave = 0
  private spawnedThisWave = 0
  private spawnIntervalMs = 200
  private spawnTimer = 0
  private breakTimer = 0
  private waveComposition: WaveComposition[] = []
  private victoryFired = false

  constructor(scene: Phaser.Scene, enemies: EnemyPool, player: Player, opts: SpawnDirectorOptions) {
    this.scene = scene
    this.enemies = enemies
    this.player = player
    this.worldMin = opts.worldMin
    this.worldMax = opts.worldMax
    this.bossDir = opts.bossDir
    this.maxWave = opts.maxWave
    this.onVictory = opts.onVictory
    this.onWaveCleared = opts.onWaveCleared
    this.beginWave(opts.initialWave ?? 1)

    if (opts.skipInitialSpawn) {
      // Entities are being reconstructed from a snapshot — mark the wave as
      // already fully spawned so the director waits for kills instead of
      // double-spawning on top of the restored enemies.
      this.spawnedThisWave = this.totalForWave
      this.phase = "waiting"
    }
  }

  update(deltaMs: number): void {
    switch (this.phase) {
      case "spawning":
        this.tickSpawning(deltaMs)
        break
      case "waiting":
        this.tickWaiting()
        break
      case "break":
        this.tickBreak(deltaMs)
        break
      case "done":
        // Stage cleared — nothing to do.
        break
    }
  }

  /** Halts all spawning — used by RunScene on victory / end-of-run. */
  stop(): void {
    this.phase = "done"
  }

  get currentWave(): number {
    return this.waveNumber
  }

  // ─── private ────────────────────────────────────────────────────────────────

  private beginWave(wave: number): void {
    this.waveNumber = wave
    const def = buildWaveDefinition(wave)
    this.totalForWave = def.quantity
    this.spawnIntervalMs = def.spawnIntervalMs
    this.spawnedThisWave = 0
    this.spawnTimer = 0
    this.waveComposition = def.composition
    this.phase = "spawning"

    this.bossDir?.setWave(wave)

    phaserBridge.emit("run:wave-changed", {
      wave,
      isBossWave: def.isBossWave,
    })
  }

  private tickSpawning(deltaMs: number): void {
    this.spawnTimer += deltaMs
    if (this.spawnTimer >= this.spawnIntervalMs && this.spawnedThisWave < this.totalForWave) {
      this.spawnTimer = 0
      const batch = Math.min(MAX_BATCH, this.totalForWave - this.spawnedThisWave)
      for (let i = 0; i < batch; i++) {
        this.spawnOne()
        this.spawnedThisWave++
      }
    }
    if (this.spawnedThisWave >= this.totalForWave) {
      this.phase = "waiting"
    }
  }

  private tickWaiting(): void {
    const enemiesLeft = this.enemies.countAlive()
    const bossesLeft = this.bossDir?.countAlive() ?? 0
    if (enemiesLeft === 0 && bossesLeft === 0) {
      this.onWaveCleared?.(this.waveNumber)
      this.phase = "break"
      this.breakTimer = 0
      phaserBridge.emit("run:wave-break", { wave: this.waveNumber })
    }
  }

  private tickBreak(deltaMs: number): void {
    this.breakTimer += deltaMs
    if (this.breakTimer >= BREAK_DURATION_MS) {
      const nextWave = this.waveNumber + 1
      if (this.maxWave !== undefined && nextWave > this.maxWave) {
        this.fireVictory()
        return
      }
      this.beginWave(nextWave)
    }
  }

  /** Called once when the final wave of the stage has been cleared. */
  private fireVictory(): void {
    if (this.victoryFired) return
    this.victoryFired = true
    this.phase = "done"
    this.onVictory?.()
  }

  private spawnOne(): void {
    const { x, y } = this.pickEdgeSpawnPoint()
    const archetype = this.pickArchetype()

    // Boss waves: delegate entirely to BossDirector
    if (archetype === "boss") {
      this.bossDir?.spawnBoss(x, y)
      return
    }

    const enemy = this.enemies.acquire()
    if (!enemy) return

    const stats = scaleEnemyStats(archetype, this.waveNumber)
    enemy.spawn({ x, y, ...stats })
    enemy.archetypeId = archetype

    // Elite visual distinction: orange tint + 1.5× scale + isElite flag for drop rolls
    if (archetype === "elite") {
      enemy.isElite = true
      enemy.sprite.setTint(ELITE_TINT)
      enemy.sprite.setScale(ELITE_SCALE)
    }
  }

  /** Weighted random sample from the wave composition. */
  private pickArchetype(): EnemyArchetype {
    const comp = this.waveComposition
    let total = 0
    for (let i = 0; i < comp.length; i++) total += comp[i].weight
    let roll = Math.random() * total
    for (let i = 0; i < comp.length; i++) {
      roll -= comp[i].weight
      if (roll <= 0) return comp[i].archetype
    }
    return comp[comp.length - 1].archetype
  }

  /**
   * Picks a position just outside the current camera viewport, clamped to
   * world bounds and pushed at least MIN_SPAWN_DIST away from the player.
   */
  private pickEdgeSpawnPoint(): { x: number; y: number } {
    const cam = this.scene.cameras.main
    const margin = 60
    const vl = cam.worldView.left - margin
    const vr = cam.worldView.right + margin
    const vt = cam.worldView.top - margin
    const vb = cam.worldView.bottom + margin

    const edge = Math.floor(Math.random() * 4)
    let x: number
    let y: number
    switch (edge) {
      case 0:
        x = vl + Math.random() * (vr - vl)
        y = vt
        break
      case 1:
        x = vr
        y = vt + Math.random() * (vb - vt)
        break
      case 2:
        x = vl + Math.random() * (vr - vl)
        y = vb
        break
      default:
        x = vl
        y = vt + Math.random() * (vb - vt)
    }

    x = Math.min(Math.max(x, this.worldMin + WORLD_PAD), this.worldMax - WORLD_PAD)
    y = Math.min(Math.max(y, this.worldMin + WORLD_PAD), this.worldMax - WORLD_PAD)

    const px = this.player.container.x
    const py = this.player.container.y
    const dx = x - px
    const dy = y - py
    const distSq = dx * dx + dy * dy
    if (distSq < MIN_SPAWN_DIST * MIN_SPAWN_DIST) {
      const len = Math.max(1, Math.sqrt(distSq))
      x = px + (dx / len) * MIN_SPAWN_DIST
      y = py + (dy / len) * MIN_SPAWN_DIST
    }

    return { x, y }
  }
}
