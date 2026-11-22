# Research: One clock (039)

All findings checked against Phaser 4.0.0 in `node_modules/phaser/src` and the code on `dev` at `bb375d7`.

## R1. Where the half-speed comes from, and how to get the real frame time

**Finding.** `fps: { target: 120 }` (`src/game/PhaserBridge.ts:125`) sets `TimeStep._target = 8.333 ms`.
`TimeStep.smoothDelta` (`core/TimeStep.js:563-613`) clamps the delta to `_target` while `_coolDown > 0` (120 frames,
`panicMax`, reset on start, focus and visibility) or while `!inFocus`; it also replaces any delta above `_min` (200 ms)
with an older value and returns the mean of the last 10 deltas. `step()` (`:710-740`) only calls `smoothDelta` when
`smoothStep` is true; otherwise the scene gets `rawDelta` (`max(0, now − lastTime)`).

**Decision.** Set `fps: { smoothStep: false, forceSetTimeOut: false }` and drop `target: 120`. Every scene `update`
then gets the raw frame time. RunScene caps it once at the top of `update` with a pure helper
(`capFrameTime(raw) = min(max(raw, 0), FRAME_TIME_CAP_MS)`, `FRAME_TIME_CAP_MS = 100`, in the new
`src/data/runClock.rules.ts`) and uses the capped value everywhere it used `delta`.

**Rationale.** One switch removes the clamp, the smoothing and the spike replacement, so there is nothing left that
depends on the screen rate. The cap is ours, a named constant, and matches architecture 4.1 (100 ms).

**Alternatives considered.**
- `target: 60`: the clamp would still apply (16.7 ms) on slower devices and in unfocused windows, so a 30 fps phone
  would run at half speed for 2 s after every focus change. Rejected.
- `panicMax: 0` with smoothing kept: still clamps while unfocused, and still averages 10 frames. Rejected.

**Side effect, accepted.** Tweens run on their own `Date.now()` clock (`tweens/TweenManager.js:649-676`): a gap above
500 ms (`maxLag`) advances only 33 ms (`lagSkip`), and shorter gaps advance in full. The scene clock and the sprite
animations get the scene's raw, uncapped delta. So after a hitch of 100–500 ms, those animations catch up the full real
time while the game advances only 100 ms. Only animations and the dev-speed heartbeat use them. A hidden tab stops the
whole game loop (`Game.onHidden` → `loop.pause()`, with the delta reset on return; inventory 01 behaviour 62), so long
gaps cannot reach them. There is no pause on focus loss (`PauseReasons.ts:5`); an unfocused visible window keeps
running, now at full speed.

## R2. One step for physics and the systems

**Finding.** The Arcade plugin calls `world.update(time, delta)` on the scene's `UPDATE` event, before
`RunScene.update` (`physics/arcade/ArcadePhysics.js:142`). With `fixedStep: true` (the default) and `fps: 60` it steps
bodies and runs the colliders (our four overlaps) in 16.667 ms × `timeScale` slices from an accumulator, so a frame can
have 0, 1 or more steps. `world.postUpdate` (on `POST_UPDATE`, after `RunScene.update`) copies body movement to the
sprites. The world config `customUpdate: true` (`ArcadePhysics.js:140`) skips the automatic `update` but keeps
`postUpdate`. With
`fixedStep: false`, `world.update(time, deltaMs)` does exactly one step of `deltaMs` (body pre-update with sprite sync,
integration, colliders). `world.step(seconds)` does one more step (integration and colliders, no sprite sync), which is
what the fixed mode already does for its extra steps.

**Decision.** In the game config (`PhaserBridge.ts`): `physics.arcade: { ..., fixedStep: false, customUpdate: true }`,
so nothing depends on the order inside `create()`. RunScene
steps the world itself, at the place in the frame where the plugin did it (before the hero moves), on the same delta as
the systems:

- main frame: `gameDeltaMs = effectiveDelta` (capped frame time × dev speed × Blink scale);
- victory-collect frame: the capped raw frame time (as its systems);
- dying frame and all early returns: no step (the world is paused at the death today, `RunScene.ts:1903`).

The step is split into `n = ceil(gameDeltaMs / PHYSICS_SLICE_MAX_MS)` equal slices (`PHYSICS_SLICE_MAX_MS = 20`). A pure
helper `physicsSlices(gameDeltaMs, out)` in `runClock.rules.ts` returns the count and the slice length; 0 ms gives no
slice: the first slice with `world.update(time, sliceMs)`, the others with `world.step(sliceMs / 1000)`. The plugin's
own `postUpdate` still syncs sprites after `RunScene.update`, as today.

**Why 20 ms and not 16.67 ms (plan review C2).** Real 60 Hz frame times straddle 16.667 ms (a 1 ms timer reports 16,
17, 17). With 1/60 s as the limit, about two frames in three would take two steps, doubling the physics cost (body
integration, the tree rebuild and the four overlap colliders, `World.js:1019-1050`) on 60 Hz phones. With 20 ms, every
frame from 50 to 144 fps is one step. A step can be up to 20% longer than today's 16.67 ms: a 900 px/s projectile moves
18 px per step against enemy bodies at least 24 px wide, so no crossing is missed (T006 checks this).

**Rationale.** Every frame now advances physics by exactly the time the systems advance (FR-005). No frame lacks a step
on 120 Hz screens (120 steps per second there instead of 60, which US3 scenario 1 intends; the cost per frame is
unchanged). Hits are checked at least every 20 ms of game time (FR-006), up to the 100 ms cap (5 slices; today's fixed
loop also runs several steps after a slow frame).
Sprite sync and the obstacle push-out on `POST_UPDATE` keep today's order (FR-007).

**One order change (plan review round 2, W2).** Today `world.update` runs before `RunScene.update` and before its early
returns. Now the step sits inside the main frame, after the `isCollecting` check. A projectile that kills the last boss
calls `handleVictory()` from an overlap callback inside `stepPhysics`. The remaining slices and the rest of that main
frame then run once more in full, as already happens for a Warrior melee kill in the same frame. T005 pins this with a
probe: a victory begun inside the step causes no death and no throw in that frame.

**Alternatives considered.**
- Step the whole `update` (all systems) in slices: same timing for movement, but the system cost grows ×n on slow
  devices, where it hurts most. Rejected (constitution V).
- Keep the fixed 60 Hz physics and step the systems at 60 Hz too: this is the full fixed-step loop the user ruled out.
- One physics step per frame with no slicing: a 100 ms frame moves a fast projectile up to ~90 px in one step. Rejected
  (FR-006).

## R3. Void Blink without changing velocities

**Finding.** `VoidBlink.update` multiplies every alive enemy's and projectile's body velocity by 0.2 on every aiming
frame (`VoidBlink.ts:250-263`). Enemies set their velocity again every frame, so they end at 0.2×. Projectiles keep
theirs (set at fire, ricochet turn or boomerang steer), so they shrink 0.2ⁿ and stay slow. Bosses set full velocity in
`Boss.update` and are not in the loop. The scene already passes `effectiveDelta` (Blink-scaled) to every system's timers,
so only the physics movement lacks the Blink.

**Decision.** With R2, physics moves on `effectiveDelta`, so every body (enemies, bosses, projectiles, knockback) moves
at 0.2× while the Blink aims and at full speed once `timeScale` is back to 1. Remove the two velocity loops from
`VoidBlink.update` and the `enemies`/`projectiles` fields the Blink no longer needs for them (keep any it still uses).
Update the class doc comment.

**Rationale.** One time scale value, nothing stored is multiplied (architecture 4.2). Bosses' timers already run on
`effectiveDelta` (`bossDir.update`), so a boss is fully slowed.

**Alternatives.** Divide velocities back at the Blink's end: fragile (ricochets, boomerang steering, new shots during
the Blink). Rejected.

## R4. Tweens and the scene clock

**Finding.** Scene tweens: weapon swing (`WeaponSwing.ts:79-102`), item glow pulse (`HeroItemGlow.ts:126`), hero aura
(`Player.ts:473`), Cleave swing (`MeleeCleave.ts:162`), chest and drop pops (`Chest.ts:124`, `GearDrop.ts:236-316`,
`SkillChestSystem.ts:129-145`), boss entry (`BossDirector.ts:471`), arena wall fade (`ArenaSystem.ts:98`). All draw the
run's world. `tweens.timeScale = debugSpeed` today (`RunScene.ts:1198`). Damage numbers are stepped by hand on the raw
delta (feature 027), not tweens. The scene clock (`time.timeScale = debugSpeed`) drives the heartbeat (delay × speed to
stay 3 s real), the bow's 80 ms release (`ProjectileAttack.ts:107-112`, Archer only), the hero hit flash and the 150 ms
level-up re-show.

**Finding (plan review round 2, C1).** A fourth clock: Phaser's sprite animations. They play the regular enemies' walk
and attack clips (10 and 20 fps, `RunScene.ts:1975-2015`), bosses and corpses. They advance by
`delta × timeScale × anims.globalTimeScale` (`animations/AnimationState.js:1507`) on the raw frame delta. The axe damage
window is gated by the attack clip's frames 3–6 (`Enemy.ts:287-296`), and the per-swing re-aim by `animationrepeat`
(`:302-305`). Nothing sets `globalTimeScale` today, so the dev speed doesn't reach these clips either.

**Decision.** RunScene keeps the Blink scale in its own field `blinkScale` (1 at `create`). `applyClockScales()` sets
`tweens.timeScale = debugSpeed × blinkScale` and `anims.globalTimeScale = debugSpeed × blinkScale` (FR-009: enemy swings
slow with the Blink; FR-008: the dev speed reaches them too). The `AnimationManager` is game-wide, but the game has one
scene; the hero rig is stepped by hand (`rig.update(deltaMs)`) and is not affected. `applyClockScales()` reads nothing from `specialSkills`, which `create()` builds only after
`applyDebugSpeed(1)` (plan review C1). The method is called by the dev speed command and by a new
`onTimeScaleChange` constructor parameter of `SpecialSkillSystem`. That parameter is called from the Blink's existing
`setTimeScale`, only when the value changes. It is not put in the shared `SkillCallbacks`. The scene clock keeps
`debugSpeed` only.

`update()` computes `effectiveDelta = simDelta × this.blinkScale` too (one source for the Blink scale; it equals
`specialSkills.timeScale` through the callback).

**Rationale.** FR-012: the Mage's swing, glow and aura slow with the Blink and stay with the slash. All tweens are
world visuals, so one rule fits all (spec assumption: decorative animations follow game time). The scene clock stays:
only the Mage has the Blink, and the Mage uses neither the bow release nor anything else on it that should slow;
keeping it avoids re-timing the heartbeat (constitution VI).

**Alternatives.** Move every hero tween to hand-stepped animation: larger change for the same result. Rejected.

## R5. Scenery during the hero's death

**Finding.** `updateDying` (`RunScene.ts:1366-1379`) steps the hero, beams, sparks, slashes and damage numbers on the
raw delta, not `stageLook`. The dying phase lasts the Died clip (`player.playDied()`), then the scene pauses; the result
screen appears at `DEATH_SCREEN_DELAY_MS = 1500`.

**Finding (continued).** The Died clip plays 500 ms and the rig holds its end pose (`heroArt.config.ts:120-124`), so
today the scene pauses about 1 s before the result screen.

**Decision.** Add `this.stageLook?.update(delta)` (capped raw delta) to `updateDying`, and make the dying phase last
`Math.max(this.player.playDied(), DEATH_SCREEN_DELAY_MS)` in `endRun`. The hero holds the end pose, enemies stay frozen
(`anims.pauseAll()` and no enemy update, as today), effects and scenery move until the result screen appears, and then
the scene pauses. A death with no Died clip (0) still pauses at once, as today. `canClickGroundDrop` already refuses
while dying.

**Rationale.** FR-013 and SC-005 ask for the whole 1.5 s. Keeping the scene alive for 1 s more costs only the effects
and scenery steps.

## R6. Dev timings and comments (10 #3)

**Decision.** The physics timing measures the manual step (start and end of the slice loop) instead of
`PRE_UPDATE`→`WORLD_STEP`; the `WORLD_STEP` listener is removed. `frame` pushes the raw, uncapped frame time (the
scene's `delta`, before the cap, so a hitch shows in full) and its comment says so (the 30-frame average stays: it is a
readout). Comments that say "(capped) frame delta" (`RunScene.ts` bolt comment, `EnemyBoltSystem.ts:7-10`,
`DevTimings.ts:53-54`) are corrected to name the 100 ms cap. The RunScene frame-loop header and the `applyDebugSpeed`
doc are updated (Arcade's inverse `timeScale` is no longer used; delete that line).

## R7. Dev speed

**Finding.** Dev speed multiplies `simDelta`, Arcade's `timeScale` (inverse) and both Phaser clocks.

**Decision.** Physics now runs on `effectiveDelta`, which already includes the dev speed, so drop
`physics.world.timeScale = 1 / speed`. Tweens follow R4; the scene clock keeps `speed`. Everything still speeds up
together (FR-008). At ×4, a 100 ms frame gives 400 ms of game time = 20 slices, the same order as today's fixed loop
at timeScale ¼.

## R8. Tests that encode the old timing

- `tests/unit/systems/skills/VoidBlink.spec.ts`: velocity-scaling cases become "no velocity is changed" (regression for
  02 #3), with the reason stated.
- `tests/unit/systems/SpecialSkillSystem.spec.ts`: add the time-scale callback.
- `tests/unit/game/RunSceneCapture.spec.ts` `createSpeedProbe` (`:1016-1207`) runs the real `update()`: its world stub
  gains `update`/`step`/`isPaused`, and its two `physics.world.timeScale` assertions become stepped-time assertions.
- `tests/unit/game/runSceneDeath.spec.ts:474-478` and `:588` call `update` with 2000 and 1000 ms (capped now, T003).
- New pure tests: `tests/unit/data/runClock.rules.spec.ts` (cap; slices: 0, 16, 16.667, 17, 20, 20.1, 33.4, 100, 400 ms;
  equal slices that sum to the input).
- New scene-level tests (with a stubbed world): slices per frame, Blink scale reaching physics and tweens, no step
  while waiting, dying or paused, victory step on raw time, `stageLook.update` in the dying frame, bosses slowed.
- Cross-rate test: a pure simulation through `physicsSlices` at 30/60/120/144 fps and a 10 fps frame. It checks that
  no time is lost or added and that no projectile crossing is missed. The "same kills at every rate" part of SC-002 is
  a manual check (quickstart step 6); a full-scene version is not practical in Vitest.
- `PhaserBridgeBoot.spec.ts`: `smoothStep: false`, no `target`, `fixedStep: false`, `customUpdate: true`.

## R9. Rules pack and server

No rule tables change. `runClock.rules.ts` holds frame-time helpers; they are not server rules (constitution IX:
pure, but nothing for the server to check). The server is unchanged: stage times now keep up with wall time, which only
helps any later plausibility check.
