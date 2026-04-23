import type * as Phaser from "phaser";
import type { EnemyPool } from "@/game/pools/EnemyPool";
import type { Player } from "@/game/entities/Player";

export interface SpawnDirectorOptions {
  /** Target concurrent Orc count; spawner throttles when exceeded. */
  targetConcurrent: number;
  /** Base spawn cadence in ms per Orc request. */
  spawnIntervalMs: number;
  /** Distance from the player at which to spawn (screen edge feel). */
  spawnRadius: number;
  hp: number;
  damage: number;
  moveSpeed: number;
  xpValue: number;
  goldValue: number;
  worldMin: number;
  worldMax: number;
}

/**
 * M5 Spawn Director — continuous edge-of-view pressure.
 *
 * We're NOT driving waves yet (that's M6). For the vertical slice we
 * just keep a target number of orcs alive at all times, spawned just
 * outside the camera viewport so they "walk on" from the edges and
 * converge on the player. This is enough to stress-test the 300+ enemy
 * perf budget while keeping the spawn code tiny.
 */
export class SpawnDirector {
  private readonly scene: Phaser.Scene;
  private readonly enemies: EnemyPool;
  private readonly player: Player;
  private readonly opts: SpawnDirectorOptions;
  private elapsedMs = 0;

  constructor(
    scene: Phaser.Scene,
    enemies: EnemyPool,
    player: Player,
    opts: SpawnDirectorOptions,
  ) {
    this.scene = scene;
    this.enemies = enemies;
    this.player = player;
    this.opts = opts;
  }

  update(deltaMs: number): void {
    this.elapsedMs += deltaMs;
    if (this.elapsedMs < this.opts.spawnIntervalMs) return;
    this.elapsedMs = 0;

    const alive = this.enemies.countAlive();
    if (alive >= this.opts.targetConcurrent) return;

    const needed = Math.min(
      8,
      this.opts.targetConcurrent - alive,
    );
    for (let i = 0; i < needed; i++) {
      this.spawnOne();
    }
  }

  private spawnOne(): void {
    const enemy = this.enemies.acquire();
    if (!enemy) return;

    const { x, y } = this.pickEdgeSpawnPoint();
    enemy.spawn({
      x,
      y,
      hp: this.opts.hp,
      damage: this.opts.damage,
      moveSpeed: this.opts.moveSpeed,
      xpValue: this.opts.xpValue,
      goldValue: this.opts.goldValue,
    });
  }

  /**
   * Picks a point just outside the current camera viewport so the Orc
   * visibly strides in from offscreen. Clamped to world bounds so we
   * never spawn behind the wall graphics.
   */
  private pickEdgeSpawnPoint(): { x: number; y: number } {
    const cam = this.scene.cameras.main;
    const margin = 60;
    const viewLeft = cam.worldView.left - margin;
    const viewRight = cam.worldView.right + margin;
    const viewTop = cam.worldView.top - margin;
    const viewBottom = cam.worldView.bottom + margin;

    const edge = Math.floor(Math.random() * 4);
    let x: number;
    let y: number;
    switch (edge) {
      case 0:
        x = viewLeft + Math.random() * (viewRight - viewLeft);
        y = viewTop;
        break;
      case 1:
        x = viewRight;
        y = viewTop + Math.random() * (viewBottom - viewTop);
        break;
      case 2:
        x = viewLeft + Math.random() * (viewRight - viewLeft);
        y = viewBottom;
        break;
      default:
        x = viewLeft;
        y = viewTop + Math.random() * (viewBottom - viewTop);
    }

    const pad = 48;
    x = Math.min(
      Math.max(x, this.opts.worldMin + pad),
      this.opts.worldMax - pad,
    );
    y = Math.min(
      Math.max(y, this.opts.worldMin + pad),
      this.opts.worldMax - pad,
    );

    const px = this.player.container.x;
    const py = this.player.container.y;
    const dx = x - px;
    const dy = y - py;
    const distSq = dx * dx + dy * dy;
    const minDist = 220;
    if (distSq < minDist * minDist) {
      const len = Math.max(1, Math.sqrt(distSq));
      x = px + (dx / len) * minDist;
      y = py + (dy / len) * minDist;
    }

    return { x, y };
  }
}
