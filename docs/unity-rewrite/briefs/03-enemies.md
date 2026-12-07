# Brief 03: Enemies

Source: `docs/unity-rewrite/inventory/03-enemies.md`. Section letters (A–Q), "Timings and order" and "Oddities" refer to it.

## Systems and ownership

**Pure rules, shared with the server.** These must stay deterministic and identical:
- stage clock (A), spawn schedule and composition bands (B), featured types (C), timeline and event shapes (D)
- stat scaling (F), special-type rules (K), bolt stepping
- crowd separation and keep-out (H, I), arena geometry (M), obstacle push-out and steering (N)

The server holds byte-identical copies of all 16 rules/config files. Its run limits use `scheduledSpawnsBy`, `eventEnemiesBy`, `miniBossesBy`, `bossesReachedBy`, `compositionAt` and the stats table. In Unity this should be an engine-free C# library, tested against the check values under "Formulas and constants".

**Engine side:**
- **StageDirector** owns the clock, the stream counter, the forced-entry counter, the event cursor and the `spawn` RNG stream. It spawns enemies and mini-bosses, fires events, and calls `onBossStart` and `onVictory`.
- **EnemyPool** is one pooled `Enemy` type for the 8 regular types, splitter copies and elites. Each frame it runs separation once, then per enemy: track, then the walk/attack state machine, then contact damage, then the ability step, then timers.
- **EnemyAbilitySystem** handles shaman fire, the bomber blast and the split queue (copies spawn next tick).
- **EnemyBoltSystem** runs the shaman bolts as a struct-of-arrays.
- **BossDirector** runs a separate `Boss` type that chases straight and does touch damage only. It also owns the boss and mini chests (contents: 04).
- **ArenaSystem** closes and opens the circle, clamps the hero and the boss, and switches obstacles off and on (05).
- **Obstacle resolve pass** runs after physics, for alive enemies only (not bosses).
- **Run scene** holds the kill, contact, boss-start, boss-kill and victory sequences.

Stats are fixed at spawn. They depend on archetype, stage and stage time, plus difficulty for bosses only.

## Data shapes and sizes

- **11 archetypes:** grunt, runner, brute, swarmer, shaman, bomber, shieldbearer, splitter, splitterCopy, elite, boss.
  - Tables per archetype: base stats `{hp, damage, moveSpeed, xpValue, goldValue}`, traits `{behaviour, melee, look{tint, scale}}`, mass, start stage, featured weight.
- **Per-enemy state:** position and last resolved position, archetype, `isElite`, hp/maxHp, damage, speed, xp/gold; attack state, locked aim, per-swing flag, facing; rush, bomber, shaman and shield timers/angles; freeze, knockback, hit flash, steer side, dying flag; skill markers from 02.
- **Timeline event:** `{kind: rush|ring|swarm|miniBoss, startMs, count, archetype | "elite" | "mix"}`. A stage has 19 to 32 events, memoized per (stage, difficulty).
- **Clock:** `{stageTimeMs (fractional), phase: playing|bossFight, bossIndex, bossesKilled}`.
- **Maximum alive:** enemies 3,000 (pool grows from 128 by 32); 1 boss (pool 5); bolts 200; shield arcs 300 (visual only); split queue 256; blast rings and sparks 16 each.

## Events in and out

**In:** setup (stage, difficulty, `spawn` stream, world bounds, the camera's visible rect, resume snapshot); each frame `effectiveDelta` (frame delta × dev speed × Void Blink scale) and the hero position; `applyDamage`, `freeze`, `applyKnockback` from 02; the obstacle field and arena link from 05; dev commands (Q).

**Out:** `run:stage-clock {whole seconds, playing|bossWarning|bossFight, bossIndex}` on change only (HUD); `run:enemy-killed` (E2E only); hero damage via `player.takeDamage` (one 400 ms touch window shared by all enemies and bosses, a swing cooldown, raw bolt/blast damage); kills feed counters, kill gold, gems, drops, chests and skill hooks (02, 04).

## Ordering the port must keep

**Spawn RNG draw order:** stream = edge (2), archetype (1, always, even when forced), group size (swarmer only); mini-boss = edge (2); rush = side, shift, then 1 per mix slot; swarm = side, shift, rotation, then 1 per slot; ring = 1 per slot. Nothing is drawn when the pool is full or no slot is free. So pool capacity changes the RNG sequence. The `spawn` stream state is saved in the snapshot.

**Stream rules:** at most 5 slots per frame; a full pool drops due spawns (no backlog); a swarmer group uses its whole size of slots; featured types are forced on the first draws after their entry time, in entry order.

**Boss start:** the clock snaps to the boss time; the stream counter jumps ahead and events up to that time are consumed without firing; all regular enemies vanish (dying ones too, no rewards); bolts and splits are cleared; the arena closes; the boss spawns. The clock is frozen during `bossFight`.

**Boss kill:** chests, gem, gold, arena opens, clock resumes (victory after boss 3).

**Frame order** (full list in "Timings and order"): physics and overlaps → hero move and arena clamp → EnemyPool (separation, then per slot track/contact/ability/update) → bolts → split copies → skills, bosses, clamp → StageDirector (boss start, or stream then events) → hurt timers on undilated delta → obstacle pass after physics. AI reads positions one physics step behind; new spawns move from the next frame.

**Stage time:** stats and type picks use the fractional time. Split copies, kill gold and everything sent out use the floored time.

## State saved or synced

**Mid-run snapshot (format: 09):** the clock; `spawnedRegular`, `firedEventCount`, `forcedEntryCount`; the `spawn` RNG state; enemies `{archetype, isElite, x, y, hp}` (+ xp/gold for copies), at most the 2,000 nearest the hero, elites always; in a boss fight the boss `{x, y, hp}` and the arena centre.

**What the server checks:** it never sees enemies, only caps: regular kills ≤ `scheduledSpawnsBy + eventEnemiesBy`, mini chests ≤ `miniBossesBy`, bosses ≤ `bossesReachedBy`, a kill-gold cap, stage time ≤ elapsed × 1.02 + 3 s. Any change to the schedule, timeline, featured types or stats is a server change.

## Performance

- **Enemy cap:** 3,000, which is also the pool size. The Unity spike showed 800 enemies at 60 fps on an iPhone 13. Budgets are in 10.
- **Crowd grid:**
  - 30 px cells covering the view plus 96 px on each side, capped at 256 per axis.
  - Enemies outside the grid get no separation.
  - Each enemy checks at most 24 candidates or 10 neighbours.
  - The order is fixed: own cell, then sides, then corners (reversed for odd indices); lists are filled head-first in pool order. This decides which neighbours the caps cut.
- **Obstacles:** 128 px grid; moves longer than 10 px are split into sub-steps.
- **No culling:** every alive enemy is tracked, moved and resolved every frame.

## Screen-size dependencies

The view is the canvas at zoom 1, so **the visible rect drives gameplay**:
- **Edge spawns** (stream and mini-boss) sit 60 px outside the view, clamped to the world, and at least 220 px from the hero.
  - On a portrait phone, side spawns are close and top/bottom spawns are far.
  - On a 2,560 px monitor, side spawns are about 1,300 px away. Enemies arrive later and more fit on screen, so a wider screen is easier.
- Each side has equal odds, whatever its length.
- **Rush lines and swarms** spawn just outside a view edge.
- **The ring** has a fixed 360 px radius, so it is partly off-screen on a portrait phone.
- **Crowd grid:** a bigger view separates more enemies and costs more.

Decision 10 keeps "a larger screen sees more", so this asymmetry stands unless the plan changes it.

## Oddity decisions that touch this area

- **#6 Recycled mid-death → fix.**
  - The pool needs a dying state that `acquire` and `freeSlots` skip.
  - This changes when spawns fail at the cap, and so the RNG sequence near the cap.
  - Boss start still removes dying enemies.
- **#13 Spawning outside the world → fix.**
  - Rush lines, swarms and the 220 px push-out must end inside the map. The clamp rule is the planner's.
  - The ring already collapses onto the clamp line near walls.
  - Shapes don't affect server limits, but the files are byte-synced, so a rule change reaches the server's copies.
- **#2 One clock.**
  - Physics and AI advance on the same step. This removes the one-step lag and the early boss clamp (Oddity 8).
  - Void Blink ends with the Blink and slows bosses too.
  - Today the stage clock, the schedule and enemy timers all run on the Blink-slowed delta.
- **#7 Resume as it was.** Today restored enemies are re-scaled to the save time and lose all timers (charge, priming, shaman, freeze, knockback, attack state); bolts and pending splits are not saved.
- **#1 DEF reduces damage taken.** The formula is still to be designed. Enemy damage comes from touch, swing, bolt and blast, and all pass 1:1 through `takeDamage` today.
- **#17:** the boss 2 and 3 fights get tuned in play-testing, so keep boss stats data-driven.
- **#12:** Cleave knockback stays one physics step. "Step" needs a definition under the new clock.

## Open points for the architect

1. **Spawn distance vs. aspect ratio.**
   - Keep it tied to the view (decision 10), or use a fixed ring/rect so phone and PC play alike?
   - The server caps counts only, so a wider view isn't rejected. But it changes difficulty and the real kill rate.
   - The same question applies to rush and swarm placement and to ring visibility.
2. **Crowd grid extent:** tied to the view, to a fixed area around the hero, or to the whole world?
3. **#13 clamp rule.** Also: should the edge pick be weighted by side length on wide screens?
4. **Dying enemies and the 3,000 cap:** after #6, do they count? This affects RNG draws and dropped spawns.
5. **Float determinism:**
   - Stat rounding and evaluation order must match the server's JS doubles (the evaluation-order row under "Enemy stats").
   - Use `double` in C# and match `Math.round` semantics.
6. **Resume state for #7:** what to save per enemy (spawn time or stats, timers), whether to save bolts and splits, and the snapshot size at 2,000 enemies.
7. **Void Blink and the stage clock:** should Blink slow the stage clock and the schedule? Check this against the server's `maxStageTimeFor`.
8. **Separation:** bit-exact, or tuned for the engine? The server copies it but never runs it.
9. **Bosses:** should they get obstacle collision or crowd interaction? Today they get neither.
10. **Dev command channel** for the Q hooks (spawn type, crowd, jump, victory, speed).
11. **Hold rule:** shipped off (Oddity 3). Port it or drop it.
