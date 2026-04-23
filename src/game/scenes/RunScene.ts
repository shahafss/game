import * as Phaser from "phaser";
import { Player } from "@/game/entities/Player";
import { InputAdapter } from "@/game/input/InputAdapter";
import { phaserBridge } from "@/game/PhaserBridge";
import { useGameState } from "@/composables/useGameState";
import type { CharacterStats } from "@/types/character";
import type { EquipSlot, Item } from "@/types/item";
import type { ItemId } from "@/types/ids";
import { EnemyPool } from "@/game/pools/EnemyPool";
import { ProjectilePool } from "@/game/pools/ProjectilePool";
import { CombatSystem } from "@/game/systems/CombatSystem";
import { SpawnDirector } from "@/game/systems/SpawnDirector";
import { Enemy } from "@/game/entities/Enemy";
import { Projectile } from "@/game/entities/Projectile";
import { ENEMY_ARCHETYPE_STATS } from "@/data/waves.config";

const WORLD_HALF = 1500;
const WORLD_MIN = -WORLD_HALF;
const WORLD_MAX = WORLD_HALF;
const WORLD_SIZE = WORLD_HALF * 2;

const TILE_SIZE = 64;
const TILE_TEXTURE_KEY = "tile_stone";
const PARTICLE_TEXTURE_KEY = "fx_particle";

const HP_EMIT_INTERVAL_MS = 100;
const COMBAT_STATS_EMIT_INTERVAL_MS = 500;
const PLAYER_HURT_COOLDOWN_MS = 600;

const COLOR_BORDER = 0x6b5e4b;
const COLOR_BORDER_RIM = 0xe0b45a;
const BORDER_THICKNESS = 32;

const ENEMY_POOL_CAPACITY = 500;
const PROJECTILE_POOL_CAPACITY = 1024;
const SPAWN_TARGET_CONCURRENT = 320;

/**
 * RunScene — M5 vertical slice.
 *
 * Owns the paper-doll Player, Enemy/Projectile pools, CombatSystem and
 * SpawnDirector. Phaser arcade overlaps handle projectile↔enemy damage
 * and enemy↔player contact. HP / combat stats are pushed to Vue via the
 * PhaserBridge at throttled intervals (≤10Hz) per architecture rules.
 */
export class RunScene extends Phaser.Scene {
  private player!: Player;
  private input$!: InputAdapter;
  private ground!: Phaser.GameObjects.TileSprite;
  private worldBorder!: Phaser.GameObjects.Graphics;

  private enemies!: EnemyPool;
  private projectiles!: ProjectilePool;
  private combat!: CombatSystem;
  private spawner!: SpawnDirector;
  private deathEmitter!: Phaser.GameObjects.Particles.ParticleEmitter;

  private readonly vectorScratch = { x: 0, y: 0 };
  private lastHpEmit = 0;
  private lastCombatEmit = 0;
  private playerHurtCooldownMs = 0;
  private readonly unsubs: Array<() => void> = [];

  constructor() {
    super({ key: "RunScene" });
  }

  create(): void {
    this.buildTileTexture();
    this.buildParticleTexture();
    this.buildBackground();
    this.buildWorldBorder();

    const stats = this.readLiveStats();
    this.player = new Player(this, 0, 0, stats);
    this.player.updateAppearance(this.readEquippedSnapshot());

    const cam = this.cameras.main;
    cam.setBounds(WORLD_MIN, WORLD_MIN, WORLD_SIZE, WORLD_SIZE);
    cam.startFollow(this.player.container, true, 0.15, 0.15);
    cam.centerOn(0, 0);

    this.input$ = new InputAdapter(this);

    this.enemies = new EnemyPool(this, ENEMY_POOL_CAPACITY);
    this.projectiles = new ProjectilePool(this, PROJECTILE_POOL_CAPACITY);

    this.buildDeathEmitter();

    this.combat = new CombatSystem({
      player: this.player,
      enemies: this.enemies,
      projectiles: this.projectiles,
    });

    const orcStats = ENEMY_ARCHETYPE_STATS.grunt;
    this.spawner = new SpawnDirector(this, this.enemies, this.player, {
      targetConcurrent: SPAWN_TARGET_CONCURRENT,
      spawnIntervalMs: 140,
      spawnRadius: 640,
      hp: orcStats.hp,
      damage: orcStats.damage,
      moveSpeed: orcStats.moveSpeed,
      xpValue: orcStats.xpValue,
      goldValue: orcStats.goldValue,
      worldMin: WORLD_MIN,
      worldMax: WORLD_MAX,
    });

    this.wireOverlaps();

    const gameState = useGameState();
    const unsubState = gameState.subscribe((snapshot) => {
      console.log(
        "[RunScene] gameState.subscribe fired — equipped:",
        { ...snapshot.equipped },
        "inventory:",
        snapshot.inventory.length,
      );
      this.player.applyStats(snapshot.stats);
      this.player.updateAppearance({
        inventory: snapshot.inventory,
        equipped: snapshot.equipped,
      });
    });
    this.unsubs.push(unsubState);

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.teardown());
    this.events.once(Phaser.Scenes.Events.DESTROY, () => this.teardown());

    phaserBridge.emit({ type: "run:started" });
    this.emitHpNow();
  }

  /**
   * Frame loop order:
   *   1. Apply input → player movement (clamped + animated).
   *   2. Drive enemy tracking + hit-flash decay.
   *   3. Advance projectile lifetimes (auto-release expired ones).
   *   4. Tick combat (auto-fire nearest).
   *   5. Tick spawner (continuous pressure).
   *   6. Emit throttled UI events.
   */
  update(_time: number, delta: number): void {
    const vector = this.input$.readVector(this.vectorScratch);
    this.player.move(vector, delta, WORLD_MIN, WORLD_MAX);

    const playerPos = this.player.getWorldPosition();
    this.enemies.update(delta, playerPos.x, playerPos.y);
    this.projectiles.update(delta);
    this.combat.update(delta);
    this.spawner.update(delta);

    if (this.playerHurtCooldownMs > 0) {
      this.playerHurtCooldownMs -= delta;
    }

    this.lastHpEmit += delta;
    if (this.lastHpEmit >= HP_EMIT_INTERVAL_MS) {
      this.lastHpEmit = 0;
      this.emitHpNow();
    }

    this.lastCombatEmit += delta;
    if (this.lastCombatEmit >= COMBAT_STATS_EMIT_INTERVAL_MS) {
      this.lastCombatEmit = 0;
      this.emitCombatStats();
    }
  }

  /**
   * One-time collider wiring. The groups from the pools already contain
   * every possible sprite (alive or inactive) — disabled bodies are
   * skipped by arcade physics so we pay zero per-frame for dead entities.
   */
  private wireOverlaps(): void {
    this.physics.add.overlap(
      this.projectiles.group,
      this.enemies.group,
      (projSprite, enemySprite) => {
        const projectile = (projSprite as Phaser.Physics.Arcade.Sprite).getData(
          "entity",
        ) as Projectile | undefined;
        const enemy = (enemySprite as Phaser.Physics.Arcade.Sprite).getData(
          "entity",
        ) as Enemy | undefined;
        if (!projectile || !enemy) return;
        if (!projectile.alive || !enemy.alive) return;

        const lethal = enemy.applyDamage(projectile.damage);
        this.projectiles.release(projectile);
        if (lethal) this.onEnemyKilled(enemy);
      },
    );

    this.physics.add.overlap(
      this.player.container,
      this.enemies.group,
      (_playerObj, enemySprite) => {
        const enemy = (enemySprite as Phaser.Physics.Arcade.Sprite).getData(
          "entity",
        ) as Enemy | undefined;
        if (!enemy || !enemy.alive) return;
        if (this.playerHurtCooldownMs > 0) return;

        this.player.takeDamage(enemy.damage);
        this.playerHurtCooldownMs = PLAYER_HURT_COOLDOWN_MS;
        this.emitHpNow();
      },
    );
  }

  private onEnemyKilled(enemy: Enemy): void {
    const x = enemy.sprite.x;
    const y = enemy.sprite.y;
    const xp = enemy.xpValue;
    this.deathEmitter.explode(6, x, y);
    this.enemies.release(enemy);
    phaserBridge.emit({ type: "run:enemy-killed", x, y, xp });
  }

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
    });
    this.deathEmitter.setDepth(7);
  }

  private buildParticleTexture(): void {
    if (this.textures.exists(PARTICLE_TEXTURE_KEY)) return;
    const g = this.make.graphics({ x: 0, y: 0 }, false);
    g.fillStyle(0xffffff, 1);
    g.fillRect(0, 0, 4, 4);
    g.generateTexture(PARTICLE_TEXTURE_KEY, 4, 4);
    g.destroy();
  }

  private emitHpNow(): void {
    phaserBridge.emit({
      type: "run:hp-changed",
      hp: this.player.hp,
      max: this.player.maxHp,
    });
  }

  private emitCombatStats(): void {
    phaserBridge.emit({
      type: "run:combat-stats",
      fps: Math.round(this.game.loop.actualFps),
      enemyCount: this.enemies.countAlive(),
      projectileCount: this.projectiles.countAlive(),
    });
  }

  private readLiveStats(): CharacterStats {
    return useGameState().snapshot().stats;
  }

  private readEquippedSnapshot(): {
    inventory: readonly Item[];
    equipped: Partial<Record<EquipSlot, ItemId>>;
  } {
    const snap = useGameState().snapshot();
    return { inventory: snap.inventory, equipped: snap.equipped };
  }

  private buildTileTexture(): void {
    if (this.textures.exists(TILE_TEXTURE_KEY)) return;
    const g = this.make.graphics({ x: 0, y: 0 }, false);

    g.fillStyle(0x2a1d10, 1);
    g.fillRect(0, 0, TILE_SIZE, TILE_SIZE);
    g.fillStyle(0x3a2a18, 1);
    g.fillRect(0, 0, TILE_SIZE, TILE_SIZE / 2);

    g.fillStyle(0x4e5b2c, 1);
    for (let i = 0; i < 20; i++) {
      const x = Phaser.Math.Between(0, TILE_SIZE - 2);
      const y = Phaser.Math.Between(0, TILE_SIZE - 2);
      g.fillRect(x, y, 2, 2);
    }
    g.fillStyle(0x6e7a3a, 1);
    for (let i = 0; i < 8; i++) {
      const x = Phaser.Math.Between(0, TILE_SIZE - 1);
      const y = Phaser.Math.Between(0, TILE_SIZE - 1);
      g.fillRect(x, y, 1, 1);
    }

    g.lineStyle(1, 0x0f0a06, 0.75);
    g.strokeRect(0, 0, TILE_SIZE, TILE_SIZE);
    g.lineStyle(1, 0x0f0a06, 0.4);
    g.lineBetween(TILE_SIZE / 2, 0, TILE_SIZE / 2, TILE_SIZE);
    g.lineBetween(0, TILE_SIZE / 2, TILE_SIZE, TILE_SIZE / 2);

    g.generateTexture(TILE_TEXTURE_KEY, TILE_SIZE, TILE_SIZE);
    g.destroy();
  }

  private buildBackground(): void {
    this.ground = this.add.tileSprite(
      0,
      0,
      WORLD_SIZE,
      WORLD_SIZE,
      TILE_TEXTURE_KEY,
    );
    this.ground.setOrigin(0.5, 0.5);
    this.ground.setDepth(-100);
  }

  private buildWorldBorder(): void {
    this.worldBorder = this.add.graphics();
    this.worldBorder.setDepth(-50);

    this.worldBorder.fillStyle(COLOR_BORDER, 1);
    this.worldBorder.fillRect(
      WORLD_MIN - BORDER_THICKNESS,
      WORLD_MIN - BORDER_THICKNESS,
      WORLD_SIZE + BORDER_THICKNESS * 2,
      BORDER_THICKNESS,
    );
    this.worldBorder.fillRect(
      WORLD_MIN - BORDER_THICKNESS,
      WORLD_MAX,
      WORLD_SIZE + BORDER_THICKNESS * 2,
      BORDER_THICKNESS,
    );
    this.worldBorder.fillRect(
      WORLD_MIN - BORDER_THICKNESS,
      WORLD_MIN,
      BORDER_THICKNESS,
      WORLD_SIZE,
    );
    this.worldBorder.fillRect(
      WORLD_MAX,
      WORLD_MIN,
      BORDER_THICKNESS,
      WORLD_SIZE,
    );

    this.worldBorder.lineStyle(4, COLOR_BORDER_RIM, 0.95);
    this.worldBorder.strokeRect(WORLD_MIN, WORLD_MIN, WORLD_SIZE, WORLD_SIZE);
  }

  private teardown(): void {
    for (const unsub of this.unsubs) unsub();
    this.unsubs.length = 0;
    this.input$?.destroy();
    this.enemies?.releaseAll();
    this.projectiles?.releaseAll();
  }
}
