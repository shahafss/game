# Data model: One clock (039)

No stored data changes (no save, server or schema change). The "entities" are the per-frame time values of the run.

| Value | Definition | Used by |
|---|---|---|
| Raw frame time | `game.loop.rawDelta`: real ms since the last frame, unsmoothed (Phaser `smoothStep: false`) | input to the cap; Phaser's own tweens and scene clock |
| Frame time `frameMs` | `capFrameTime(raw)`: NaN or negative → 0, else `min(raw, FRAME_TIME_CAP_MS)`; cap 100 ms | `runElapsedMs`, HUD throttles, damage numbers, dying frame, victory-collect frame, dev timings tick (the overlay's frame average uses the raw value) |
| Raw run time `simDelta` | `frameMs × debugSpeed` | special-skill cooldown and Blink aim window, hurt cooldown, touch window |
| Game time `effectiveDelta` | `simDelta × blinkScale` | physics (movement, overlaps), hero move, enemies, corpses, bolts, abilities, projectiles, attacks, active skills, gems, coins, drops, bosses, stage clock, stage look, effects |
| Blink scale | RunScene `blinkScale`, mirrored from `SpecialSkillSystem.timeScale` by `onTimeScaleChange`: 0.2 while Void Blink aims, 1 otherwise; never multiplied into a velocity | `effectiveDelta`, tweens, sprite animations |
| Physics slices | `physicsSlices(gameDeltaMs)`: `count = ceil(gameDeltaMs / PHYSICS_SLICE_MAX_MS)` (0 when gameDeltaMs ≤ 0), `sliceMs = gameDeltaMs / count`; `PHYSICS_SLICE_MAX_MS = 20` (one slice for any frame from 50 to 144 fps) | RunScene physics step |
| Tween scale | `tweens.timeScale = debugSpeed × blinkScale` (RunScene's own `blinkScale` field, set by `onTimeScaleChange`) | every scene tween |
| Sprite animation scale | `anims.globalTimeScale = debugSpeed × blinkScale` | enemy walk and attack clips (axe window), boss and corpse clips |
| Scene clock scale | `time.timeScale = debugSpeed` (unchanged) | heartbeat, bow release, hit flash, 150 ms re-show |

## States

- **Main frame**: physics steps on game time, then the systems in today's order.
- **Victory collect**: physics steps on `frameMs` (no dev speed, no Blink), as its systems.
- **Dying**: lasts `max(Died clip, DEATH_SCREEN_DELAY_MS)` = 1.5 s; no physics step (world paused at death); hero, effects, damage numbers and **stage look** on `frameMs`.
- **Waiting / inactive / ended / paused scene**: no physics step, no system step.

## Validation rules

- `capFrameTime`: a negative or NaN raw value gives 0 (NaN: treat as 0); values above the cap give the cap.
- `physicsSlices`: `count × sliceMs` equals the input (floating tolerance); `sliceMs ≤ PHYSICS_SLICE_MAX_MS`; count is
  a whole number ≥ 0; the function allocates nothing (writes into a caller-owned scratch object).
