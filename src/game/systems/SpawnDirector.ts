import type * as Phaser from "phaser";
import { phaserBridge } from "@/game/PhaserBridge";
import { buildWaveDefinition, scaleEnemyStats } from "@/data/waves.config";
import type { EnemyPool } from "@/game/pools/EnemyPool";
import type { Player } from "@/game/entities/Player";

const BREAK_DURATION_MS = 3_000;
const WORLD_PAD = 48;
const MIN_SPAWN_DIST = 220;
const MAX_BATCH = 5;

/** Phase within a single wave lifecycle. */
type WavePhase = "spawning" | "waiting" | "break";

export interface SpawnDirectorOptions {
  worldMin: number;
  worldMax: number;
}

/**
 * M6 Wave Director.
 *
 * Lifecycle per wave:
 *   spawning → (all spawned) → waiting → (0 alive) → break (3 s) → next wave
 *
 * Enemy stats scale with the formula: Stat_New = Stat_Base × 1.15^(wave-1),
 * as defined by `scaleEnemyStats` in waves.config.ts.
 *
 * Bridge events emitted:
 *   run:wave-changed  — at the start of each new wave
 *   run:wave-break    — when the break period begins
 */
export class SpawnDirector {
  private readonly scene: Phaser.Scene;
  private readonly enemies: EnemyPool;
  private readonly player: Player;
  private readonly worldMin: number;
  private readonly worldMax: number;

  private phase: WavePhase = "spawning";
  private waveNumber = 0;
  private totalForWave = 0;
  private spawnedThisWave = 0;
  private spawnIntervalMs = 200;
  private spawnTimer = 0;
  private breakTimer = 0;

  constructor(
    scene: Phaser.Scene,
    enemies: EnemyPool,
    player: Player,
    opts: SpawnDirectorOptions,
  ) {
    this.scene = scene;
    this.enemies = enemies;
    this.player = player;
    this.worldMin = opts.worldMin;
    this.worldMax = opts.worldMax;
    this.beginWave(1);
  }

  update(deltaMs: number): void {
    switch (this.phase) {
      case "spawning":
        this.tickSpawning(deltaMs);
        break;
      case "waiting":
        this.tickWaiting();
        break;
      case "break":
        this.tickBreak(deltaMs);
        break;
    }
  }

  get currentWave(): number {
    return this.waveNumber;
  }

  // ─── private ────────────────────────────────────────────────────────────────

  private beginWave(wave: number): void {
    this.waveNumber = wave;
    const def = buildWaveDefinition(wave);
    this.totalForWave = def.quantity;
    this.spawnIntervalMs = def.spawnIntervalMs;
    this.spawnedThisWave = 0;
    this.spawnTimer = 0;
    this.phase = "spawning";
    phaserBridge.emit({
      type: "run:wave-changed",
      wave,
      isBossWave: def.isBossWave,
    });
  }

  private tickSpawning(deltaMs: number): void {
    this.spawnTimer += deltaMs;
    if (
      this.spawnTimer >= this.spawnIntervalMs &&
      this.spawnedThisWave < this.totalForWave
    ) {
      this.spawnTimer = 0;
      const batch = Math.min(MAX_BATCH, this.totalForWave - this.spawnedThisWave);
      for (let i = 0; i < batch; i++) {
        this.spawnOne();
        this.spawnedThisWave++;
      }
    }
    if (this.spawnedThisWave >= this.totalForWave) {
      this.phase = "waiting";
    }
  }

  private tickWaiting(): void {
    if (this.enemies.countAlive() === 0) {
      this.phase = "break";
      this.breakTimer = 0;
      phaserBridge.emit({ type: "run:wave-break", wave: this.waveNumber });
    }
  }

  private tickBreak(deltaMs: number): void {
    this.breakTimer += deltaMs;
    if (this.breakTimer >= BREAK_DURATION_MS) {
      this.beginWave(this.waveNumber + 1);
    }
  }

  private spawnOne(): void {
    const enemy = this.enemies.acquire();
    if (!enemy) return;
    const { x, y } = this.pickEdgeSpawnPoint();
    const stats = scaleEnemyStats("grunt", this.waveNumber);
    enemy.spawn({ x, y, ...stats });
  }

  /**
   * Picks a position just outside the current camera viewport, clamped to
   * world bounds and pushed at least MIN_SPAWN_DIST away from the player.
   */
  private pickEdgeSpawnPoint(): { x: number; y: number } {
    const cam = this.scene.cameras.main;
    const margin = 60;
    const vl = cam.worldView.left - margin;
    const vr = cam.worldView.right + margin;
    const vt = cam.worldView.top - margin;
    const vb = cam.worldView.bottom + margin;

    const edge = Math.floor(Math.random() * 4);
    let x: number;
    let y: number;
    switch (edge) {
      case 0:
        x = vl + Math.random() * (vr - vl);
        y = vt;
        break;
      case 1:
        x = vr;
        y = vt + Math.random() * (vb - vt);
        break;
      case 2:
        x = vl + Math.random() * (vr - vl);
        y = vb;
        break;
      default:
        x = vl;
        y = vt + Math.random() * (vb - vt);
    }

    x = Math.min(Math.max(x, this.worldMin + WORLD_PAD), this.worldMax - WORLD_PAD);
    y = Math.min(Math.max(y, this.worldMin + WORLD_PAD), this.worldMax - WORLD_PAD);

    const px = this.player.container.x;
    const py = this.player.container.y;
    const dx = x - px;
    const dy = y - py;
    const distSq = dx * dx + dy * dy;
    if (distSq < MIN_SPAWN_DIST * MIN_SPAWN_DIST) {
      const len = Math.max(1, Math.sqrt(distSq));
      x = px + (dx / len) * MIN_SPAWN_DIST;
      y = py + (dy / len) * MIN_SPAWN_DIST;
    }

    return { x, y };
  }
}
