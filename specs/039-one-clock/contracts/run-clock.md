# Contract: run clock (039)

Internal contract (no bridge or server change).

## `src/data/runClock.rules.ts` (pure, no Phaser import)

```ts
export const FRAME_TIME_CAP_MS = 100
export const PHYSICS_SLICE_MAX_MS = 20

/** Real frame time clamped to [0, FRAME_TIME_CAP_MS]; NaN gives 0. */
export function capFrameTime(rawMs: number): number

export interface PhysicsSlices { count: number; sliceMs: number }
/** Equal slices of at most PHYSICS_SLICE_MAX_MS that sum to gameDeltaMs; writes into `out` and returns it. */
export function physicsSlices(gameDeltaMs: number, out: PhysicsSlices): PhysicsSlices
```

## Phaser config (`PhaserBridge.bootEngine`)

`fps: { smoothStep: false, forceSetTimeOut: false }`; no `target`.
`physics.arcade: { debug: false, gravity: { x: 0, y: 0 }, fixedStep: false, customUpdate: true }`.

## RunScene frame contract

1. `create`: `blinkScale = 1` before `applyDebugSpeed(1)` (the Arcade settings come from the config).
2. `update(time, delta)`: the dev `frame` timing gets the raw `delta`; then `frameMs = capFrameTime(delta)`, and every
   other use of the frame delta uses `frameMs`.
3. Main frame: `effectiveDelta = simDelta × blinkScale`; `stepPhysics(time, effectiveDelta)` before `player.move`; then
   01 behaviour 34's order.
4. `stepPhysics(time, gameDeltaMs)`: no-op when the world is paused or `count === 0`; otherwise one
   `world.update(time, sliceMs)` and `count − 1` × `world.step(sliceMs / 1000)`. Sprite sync stays on the plugin's
   `POST_UPDATE` `postUpdate`.
5. Victory frame: `stepPhysics(time, frameMs)` before the hero moves.
6. Dying frame: no physics; `stageLook?.update(frameMs)` added. `endRun` sets the dying time to
   `Math.max(clipMs, DEATH_SCREEN_DELAY_MS)` when the Died clip is longer than 0.
7. `applyClockScales()`: `tweens.timeScale = debugSpeed × blinkScale`, `anims.globalTimeScale = debugSpeed × blinkScale`,
   `time.timeScale = debugSpeed` (guarded with
   `?.` for shutdown); called by `applyDebugSpeed` and by the `onTimeScaleChange` callback, which sets `blinkScale`. `physics.world.timeScale` is no
   longer set.

## SpecialSkillSystem / VoidBlink

- `SpecialSkillSystem`'s constructor gains a separate optional last parameter `onTimeScaleChange?: (scale: number) => void`
  (not part of the shared `SkillCallbacks`). It is called only when `timeScale` actually changes: Blink start → 0.2;
  Blink end, auto-blink or `clear()` while aiming → 1. A `clear()` with no Blink open does not call it.
- `VoidBlink.update` changes no body velocity. Its constructor no longer takes the enemy pool and the projectile
  system, if those were used only by the removed loops.
