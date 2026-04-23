import type { BuiltLayers, LayerLocal, PlayerLayer } from "./PlayerLayers";

export type AnimState = "idle" | "walk" | "attack";

const WALK_FREQ_HZ = 7;
const WALK_BOB_PX = 1.8;
const IDLE_FREQ_HZ = 1.1;
const IDLE_BOB_PX = 0.6;
const ATTACK_DURATION_MS = 220;

/**
 * Deterministic, frame-free animation for the paper-doll. Every layer
 * is fed from the same `phaseMs` counter so "Walk"/"Idle"/"Attack" stay
 * bit-for-bit synced — we never tween individual layers independently.
 *
 * Attack is a one-shot state: the scene calls `triggerAttack()` and the
 * animator auto-returns to `Walk`/`Idle` when the attack phase expires.
 */
export class PlayerAnimator {
  private readonly layers: BuiltLayers;
  private state: AnimState = "idle";
  private phaseMs = 0;
  private attackElapsedMs = 0;
  private attackDirX = 1;

  constructor(layers: BuiltLayers) {
    this.layers = layers;
  }

  setMovement(isMoving: boolean): void {
    if (this.state === "attack") return;
    this.state = isMoving ? "walk" : "idle";
  }

  triggerAttack(dirX: number): void {
    this.state = "attack";
    this.attackElapsedMs = 0;
    this.attackDirX = dirX >= 0 ? 1 : -1;
  }

  update(deltaMs: number, isMoving: boolean): void {
    this.phaseMs += deltaMs;

    if (this.state === "attack") {
      this.attackElapsedMs += deltaMs;
      if (this.attackElapsedMs >= ATTACK_DURATION_MS) {
        this.attackElapsedMs = 0;
        this.state = isMoving ? "walk" : "idle";
      }
    } else {
      this.state = isMoving ? "walk" : "idle";
    }

    this.applyLocals();
  }

  private applyLocals(): void {
    const t = this.phaseMs / 1000;

    let bobY = 0;
    let sway = 0;
    if (this.state === "walk") {
      bobY = Math.sin(t * WALK_FREQ_HZ * Math.PI * 2) * WALK_BOB_PX;
      sway = Math.sin(t * WALK_FREQ_HZ * Math.PI * 2) * 0.6;
    } else if (this.state === "idle") {
      bobY = Math.sin(t * IDLE_FREQ_HZ * Math.PI * 2) * IDLE_BOB_PX;
    }

    for (const layer of this.layers.all) {
      applyStandardLocal(layer, bobY, sway);
    }

    if (this.state === "attack") {
      this.applyAttackToWeapon();
    } else {
      resetLayerLocal(weaponLocal);
      this.layers.weapon.applyTransform(weaponLocal);
    }
  }

  private applyAttackToWeapon(): void {
    const p = Math.min(1, this.attackElapsedMs / ATTACK_DURATION_MS);
    const swing = Math.sin(p * Math.PI);
    weaponLocal.x = swing * 10 * this.attackDirX;
    weaponLocal.y = -swing * 4;
    weaponLocal.rotation = -swing * 1.1 * this.attackDirX;
    weaponLocal.scaleX = 1;
    weaponLocal.scaleY = 1;
    this.layers.weapon.applyTransform(weaponLocal);
  }

  getState(): AnimState {
    return this.state;
  }
}

const applyStandardLocal = (
  layer: PlayerLayer,
  bobY: number,
  sway: number,
): void => {
  standardLocal.x = layer.kind === "boots" ? 0 : sway;
  standardLocal.y = layer.kind === "boots" ? 0 : bobY;
  standardLocal.rotation = 0;
  standardLocal.scaleX = 1;
  standardLocal.scaleY = 1;
  layer.applyTransform(standardLocal);
};

const resetLayerLocal = (local: LayerLocal): void => {
  local.x = 0;
  local.y = 0;
  local.rotation = 0;
  local.scaleX = 1;
  local.scaleY = 1;
};

const standardLocal: LayerLocal = {
  x: 0,
  y: 0,
  rotation: 0,
  scaleX: 1,
  scaleY: 1,
};

const weaponLocal: LayerLocal = {
  x: 0,
  y: 0,
  rotation: 0,
  scaleX: 1,
  scaleY: 1,
};
