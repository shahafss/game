# 03 — Enemies (types, behaviours, spawning, crowd, steering, bolts, bosses, arena, events)

## Overview

Everything that fights the hero. A stage runs a 15-minute **stage clock** (900 000 ms) that stops at three **boss minutes** (L/3, 2L/3, L). While the clock runs, the **StageDirector** spawns a **regular stream** of enemies from a closed-form schedule (rate grows linearly over the stage), mixes in up to three **featured special types** per stage (swarmer, shaman, bomber, shieldbearer, splitter), and fires **timed events** (rush, ring, swarm and mini-boss). At a boss minute every regular enemy vanishes, a circular **arena** closes around the hero and one **boss** spawns inside it; killing it reopens the arena and restarts the clock (the third boss ends the stage in victory).

All regular enemies (including mini-bosses = "elite" and splitter copies) are one pooled `Enemy` class (one orc sprite sheet, tinted and scaled per type) with a walk/attack state machine, a **soft crowd separation** (enemies squeeze; a uniform grid in typed arrays), an **immovable-hero keep-out ring**, and **obstacle collision with edge steering**. Bosses are a separate pooled `Boss` class (procedural texture, straight chase, touch damage only). Enemy stats are pure functions of archetype, stage number and stage time (and difficulty for bosses). All the rules files are pure and allocation-free; identical copies are synced into `server/src/shared/data/` so the server computes the same schedule/timeline counts for its run limits (see 08-server-contract).

Not in this file: the hero's own attacks, HP and death (02-hero-combat), loot rolled by kills and chests (04-loot-items), the obstacle layout and stage looks (05-stages-visuals), the HUD timer and boss warning (06-in-run-ui), the snapshot format (09-state-persistence), pool/perf budgets (10-performance-limits).

## Behaviours

### A. Stage clock and boss minutes

1. **Stage length and boss times.** Every stage is `STAGE_LENGTH_MS = 900_000`; boss times are `[L/3, 2L/3, L] = [300 000, 600 000, 900 000]` ms, cached as a frozen tuple per stage. `src/data/stages.config.ts:12`, `src/data/stages.config.ts:14`, `src/data/stages.config.ts:53`, `src/data/stages.config.ts:64-71`
2. **Clock state** is `{ stageTimeMs, phase: "playing" | "bossFight", bossIndex 0..3, bossesKilled 0..3 }`, created with defaults `0, "playing", 0, 0`. `src/data/stageClock.rules.ts:14-20`, `src/types/stages.ts:28-36`
3. **advanceClock**: only while `phase === "playing"`. `nextTime = min(stageTimeMs + deltaMs, stageLength)`. If the next boss (index `bossIndex`) exists and `nextTime >= bossTime`, the clock snaps to exactly `bossTime`, sets `phase = "bossFight"`, increments `bossIndex` and returns `"bossStart"`; otherwise stores `nextTime`. The clock accumulates fractional ms. `src/data/stageClock.rules.ts:32-48`
4. **onBossKilled (clock)**: not in a fight → `"resume"` (no change). If `bossesKilled >= 3` already → `"victory"` (idempotent). Else `bossesKilled += 1`; if `bossIndex >= 3` → `"victory"` (phase stays `"bossFight"`); else `phase = "playing"` → `"resume"`. `src/data/stageClock.rules.ts:51-59`
5. **clockDisplay**: `"bossFight"` in a fight; `"bossWarning"` while playing and `stageTimeMs >= nextBossTime - 10 000`; else `"playing"`. `src/data/stageClock.rules.ts:61-67`
6. **StageDirector.update** (not called while the scene is paused): returns if stopped or not playing. On `"bossStart"`: the regular-stream counter jumps to `max(spawned, scheduledSpawnsBy(now))` (due spawns are consumed, not drawn), every timeline event with `startMs <= now` is consumed without firing, the clock is emitted, then `onBossStart(bossIndex)` runs — no spawning that frame. Otherwise: `spawnDue()`, then `fireDueEvents()`, then emit the clock. `src/game/systems/StageDirector.ts:146-167`
7. **notifyBossKilled**: ignored when stopped; on `"victory"` fires `onVictory` once (`victoryFired`), sets `stopped`; on `"resume"` just emits the clock. `src/game/systems/StageDirector.ts:170-182`
8. **Integer stage time out**: `StageDirector.stageTimeMs` is `Math.floor(clock.stageTimeMs)`; everything leaving the director (run end, heartbeat, claims, enemy stat scaling in other systems) uses the floored value. (The director itself passes the unfloored `clock.stageTimeMs` to `scaleEnemyStats`, `compositionAt`, `forcedTypeAt`.) `src/game/systems/StageDirector.ts:229-231`, `src/game/systems/StageDirector.ts:390`, `src/game/systems/StageDirector.ts:425-432`
9. **`run:stage-clock` emission** only when the whole second (`floor(t/1000)*1000`), the display, or the shown boss index changed. Shown boss index = current `bossIndex` in a fight, else `min(bossIndex + 1, 3)` (the coming boss). `broadcast()` forces one emission (after `run:started`). `src/game/systems/StageDirector.ts:470-487`, `src/game/systems/StageDirector.ts:220-223`

### B. Regular enemy stream (closed-form schedule)

10. **Spawn rate** (enemies/s) at stage time t: `1.2 × stageCountMultiplier(stage) × density × (1 + 2 × t / L)` (×3 at the end). `src/data/spawnSchedule.rules.ts:40-48`
11. **Scheduled spawns by t** (integer, never decreasing): `floor(1.2 × countMult × density × (s + 2 s² / (2 × Ls)) + 1e-6)` with `s = t/1000`, `Ls = L/1000`. `src/data/spawnSchedule.rules.ts:51-63`
12. **density**: 2.5 on hard, 1 on normal. `src/data/spawnSchedule.rules.ts:23`, `src/data/spawnSchedule.rules.ts:36-37`
13. **stageCountMultiplier** = `min(2.5, 1 + 0.04 × (stage − 1))`. `src/data/enemies.config.ts:163-164`
14. **spawnDue** each playing frame: `dueTotal = scheduledSpawnsBy(now)`, `batchEnd = min(dueTotal, spawned + MAX_BATCH(5))`; while `spawned < batchEnd`, `spawnOne()` returns slots used; 0 (pool full) → `spawned = max(spawned, dueTotal)` and stop (the due enemies are dropped, no backlog). A swarmer group adds its whole size, so `spawned` can run past `dueTotal` and the stream then waits. `src/game/systems/StageDirector.ts:305-316`
15. **spawnOne** order (fixes the RNG draw order): acquire an enemy first (none → return 0, nothing drawn); pick the edge spawn point (2 draws); draw an archetype by weight from `compositionAt(stage, t)` (1 draw, always, even when forced); `forcedTypeAt(stage, t, forcedCount)` may override it (then `forcedCount += 1`); the DEV override replaces the result. If neither the stream type nor the final type is a swarmer: spawn one enemy at the point, return 1. Otherwise draw the group size (1 draw), lay out the group and return the group size. `src/game/systems/StageDirector.ts:419-468`
16. **Composition bands** (each replaces the previous): from 0 ms grunt 100; from 60 000 ms grunt 70 / runner 30; from 180 000 ms grunt 55 / runner 30 / brute 15; from 360 000 ms grunt 40 / runner 30 / brute 20. `src/data/spawnSchedule.rules.ts:71-96`
17. **compositionAt(stage, t)**: segments are the band starts merged with the featured entry times (sorted, deduped); the mix of a segment = its band's entries + every featured type with `entryMs <= segmentStart`, weight `FEATURED_WEIGHT[type]`. Cached per `stage × 7 + segment` (shared frozen arrays). Never contains elite or boss. `src/data/spawnSchedule.rules.ts:113-161`
18. **pickArchetype**: one draw `r × totalWeight`, first entry whose running sum exceeds it; fallback last entry. `src/data/spawnSchedule.rules.ts:164-177`

### C. Featured special types per stage

19. **Start stages**: grunt/runner/brute 1, swarmer 3, shaman 6, bomber 9, shieldbearer 13, splitter 16. `src/data/enemies.config.ts:114-123`
20. **featuredTypes(stage)**: unlocked specials (start stage ≤ stage, in start-stage order). If ≤ 3 unlocked, all of them. Else the debut type (start stage == stage) if any, then from the other unlocked list pick `others[(stage + offset) % others.length]` for offset 0,1,… until 3 are picked (Set dedupes), then re-sorted into start-stage order. Memoized frozen array. Stages 1–2: none. `src/data/featuredTypes.rules.ts:23-55`
21. **Entry time** of a featured type: `60 000 × max(2, 6 − (stage − startStage))` ms (debut stage at 6:00, one minute earlier per stage after, floor 2:00). `src/data/featuredTypes.rules.ts:19-21`, `src/data/enemyTypes.config.ts:54-56`
22. **featuredEntries** = featured types sorted by `entryMs` (stable, ties keep start-stage order). `src/data/featuredTypes.rules.ts:58-67`
23. **Forced first spawn**: `forcedTypeAt(stage, t, forcedCount)` returns `entries[forcedCount].archetype` when `t >= entryMs`, else null; so the first stream draw at or after each entry time spawns that type, in entry order, one entry per draw. `src/data/featuredTypes.rules.ts:87-96`
24. `isTypeActive` exists but the game never calls it (see Oddities). `src/data/featuredTypes.rules.ts:70-81`

### D. Timed events (timeline) and event shapes

25. **Timeline per (stage, difficulty)**, memoized (key `stage × 2 + (hard ? 1 : 0)`), sorted by `startMs` (stable sort, mini-bosses first in insertion order). `src/data/timeline.rules.ts:81-122`
26. **Mini-boss times**: interval `round(90 − 30 × (stage − 1) / 49)` s (90 on stage 1, 60 on stage 50). First at `round((2/3) × intervalSec) × 1000` ms, then every interval, while `< L − 20 000`. A time inside a quiet window `[bossTime − 20 000, bossTime]` (inclusive both ends) moves to `bossTime + 1 000` and the sequence continues from there. Count is independent of difficulty. `src/data/timeline.rules.ts:54-79`
27. **Wave events**: the stage is cut into 3 segments of L/3 = 300 000 ms. Each placement with `fromStage <= stage` fires in every segment k at `round(k × segMs + fraction × segMs)` with `count = round(baseCount × countMult × density × (1 + 0.5 k))`. Placements: swarm 0.25 (from stage 1, 24, mix); rush 0.45 (1, 16, runner); ring 0.75 (1, 20, mix); swarm 0.6 (10, 24, mix); rush 0.15 (25, 16, runner); ring 0.88 (40, 20, mix). `src/data/timeline.rules.ts:44-51`, `src/data/timeline.rules.ts:88-102`
28. **fireDueEvents**: fires every event with `startMs <= t` in order, once each, advancing the cursor. `src/game/systems/StageDirector.ts:328-336`
29. **fireEvent**: a mini-boss → `spawnMiniBoss()`. Otherwise `fitting = min(count, freeSlots())`; `fitting <= 0` → nothing (no RNG drawn). Positions are computed for the full `count`; only the first `fitting` are used. Per slot: acquire (null → stop), type = `mix` → `pickArchetype(compositionAt(t))` (1 draw), else the fixed archetype; DEV override replaces any non-elite type; stats at current t; a rush enemy then `startCharge(heading)`. A swarmer drawn in a mix slot is a single swarmer (no group). `src/game/systems/StageDirector.ts:339-399`
30. **Ring shape**: `count` points at angle `i × 2π/count`, radius 360 px around the hero, each coordinate clamped to `[worldMin + 48, worldMax − 48]`. No RNG. `src/data/eventShapes.rules.ts:33-47`, `src/game/systems/StageDirector.ts:351-360` **Changed by 043 (feature 043):** the ring is an oval around the hero, semi-axes `max(220, viewWidth/2 + 40)` and `max(220, viewHeight/2 + 40)` (`RING_VIEW_MARGIN_PX` 40), so it follows the view; the points are spread evenly by angle, clamped to the world as before; no RNG.
31. **Rush shape**: 2 draws: side = `floor(r × 4)` (0 top, 1 right, 2 bottom, 3 left), shift = `r − 0.5`. Line middle along the edge = `edgeStart + edgeLen/2 + shift × edgeLen × 0.5`; the line sits 60 px outside that edge; points 40 px apart, centred on the middle. Heading = unit vector from the line middle to the hero (`(0, 1)` if zero length). Not clamped to the world. `src/data/eventShapes.rules.ts:54-91` **Changed by 034:** points and the line middle are now clamped to the spawn area (48 px inside the map); the heading comes from the clamped middle (equal to before when nothing was clamped); the draws are unchanged. **Changed by 043 (feature 043):** the line is placed on the view grown by 100 px; one row at 40 px spacing when it fits the grown edge, else packed rows (`RUSH_PACKED_SPACING_PX`) from the outer limit inwards; every point is at least 220 px from the hero; draws unchanged (2).
32. **Rush charge**: a rush enemy moves on the fixed heading at `moveSpeed` (+ crowd push, keep-out applied) for `RUSH_CHARGE_MS = 4 000` ms of game time, walk animation of the heading, never attacks or holds while charging; then it chases normally. `src/data/eventShapes.rules.ts:11`, `src/game/entities/Enemy.ts:519-523`, `src/game/entities/Enemy.ts:701-734`, `src/game/entities/Enemy.ts:621-622`
33. **Swarm shape**: 3 draws: side, shift (as rush), rotation `r × 2π`. Centre is `80 + 20 = 100` px outside the edge at the shifted point; points on a sunflower: radius `80 × sqrt((i + 0.5)/count)`, angle `rotation + i × goldenAngle` (`π(3 − √5)`). Not clamped to the world. `src/data/eventShapes.rules.ts:98-128` **Changed by 034:** points are now clamped to the spawn area (48 px inside the map); the draws are unchanged. **Changed by 043 (feature 043):** the centre is `SWARM_CENTRE_OUTSIDE_PX` (20) outside the view edge, slid along the edge to at least 300 px from the hero, and a guard pushes any point closer than 220 px out; draws unchanged (3); `swarmPositions` gains the hero position.
34. **Spawn view** for rush/swarm and edge points: the camera `worldView` moved (never resized) back inside `[worldMin, worldMax]` on each axis; a view larger than the world is centred on it. `src/data/spawnView.rules.ts:10-34`, `src/game/systems/StageDirector.ts:490-497`

### E. Edge spawn points (stream, mini-boss, DEV spawns)

35. **pickEdgeSpawnPoint**: view rect grown by 60 px; edge = `floor(r × 4)` (0 top, 1 right, 2 bottom, other left); position along the edge = one more draw; clamp both coordinates to `[worldMin + 48, worldMax − 48]`; if then closer than 220 px to the hero, push it out along the hero→point direction to exactly 220 px (`length = max(1, dist)`, so a point closer than 1 px ends at `dist × 220` px; not re-clamped). `src/game/systems/StageDirector.ts:503-546` **Changed by 034:** the point now lives in the pure `src/data/spawnPoints.rules.ts` (`edgeSpawnPoint`) and the result is clamped again after the 220 px push-out, so the clamp wins over the distance. **Changed by 043 (feature 043):** the point now comes from `areaSpawnPoint` in `src/data/spawnPoints.rules.ts`, not the edge: 1 draw picks the screen (`ON_SCREEN_SPAWN_SHARE` 0.25, uniform in the view) or the band (the view grown by `SPAWN_OUTER_MARGIN_PX` 100, four strips), then up to `SPAWN_AREA_TRIES` tries of 2 draws; a try wins at `MIN_SPAWN_DIST_PX` (220) plus `keepOut` from the hero (`keepOut` = 40 for a swarmer group, else 0) and, in the band, at most `100 − keepOut` beyond the view; the winner is clamped to `[worldMin + 48, worldMax − 48]`; no winner pushes the last try out radially and clamps it. A view with no size is replaced by a 390 x 844 view centred on the hero. Rush, swarm and ring follow the same area (ring: oval around the hero following the view, 0 draws; rush: one row at 40 px spacing, or packed rows when the edge is too short; swarm: centre 20 px outside the edge, slid to at least 300 px from the hero) and every point ends at least 220 px from the hero. The boss spawn point (behaviour 91) is the first of today's direction, up, down, left that lies inside the view shrunk by `BOSS_VIEW_INSET_PX` and inside the arena. Counts, timing and strength unchanged.
36. **Swarmer group**: size `8 + floor(r × 5)` (8..12); offsets on a golden-angle spiral radius `40 × sqrt((i + 0.5)/n)`, angle `i × goldenAngle` (no rotation draw); each member at point + offset clamped to `[worldMin + 48, worldMax − 48]`; members beyond pool capacity are skipped but all `n` slots count as used. `src/data/spawnSchedule.rules.ts:180-181`, `src/data/enemyBehaviour.rules.ts:193-200`, `src/game/systems/StageDirector.ts:446-467`

### F. Enemy stats

37. **scaleEnemyStats(archetype, t, stage)** at spawn (stats are fixed for the enemy's life): `f = clamp(t / L, 0, 1)`; HP = `round(baseHp × 6.9^f × stageHpScale(stage))`; damage = `round(baseDmg × 6.9^f × 1.06^(stage−1))`; speed = `round(baseSpeed × (1.05^9)^f × min(1.2, 1 + 0.005 (stage−1)))`; XP and gold unscaled. Boss HP = `round(23340 × 6.9^f × stageHpScale × 0.0945)`; elite HP = `round(0.5 × that boss HP)` at the same t. `src/data/enemies.config.ts:255-256`, `src/data/enemies.config.ts:268-293`
38. **stageHpScale**: tier = highest of common(1)/uncommon(8)/rare(15)/epic(30) whose entry stage ≤ stage; scale = `BAND_HP_STEP[tier] × BAND_HP_GROWTH[tier]^(stage − entryStage)`. `src/data/enemies.config.ts:65-104`, `src/data/enemies.config.ts:167-173`
39. **Base HP** = `round(oldHp × 19.45)`; splitter copy base HP = `round(0.3 × round(40 × 19.45))`. `src/data/enemies.config.ts:199`, `src/data/enemies.config.ts:213-236`
40. **bossStats(bossIndex, stage, difficulty)** = `scaleEnemyStats("boss", bossTimes[bossIndex−1], stage)`; on hard HP `round(hp × 2.0)`, damage `round(dmg × 1.5)`. Elites and regular enemies ignore difficulty. `src/data/enemies.config.ts:299-311`
41. **Kill gold** (computed by the scene) = `round(goldValue × (1.08^9)^f × (1 + goldBonus))` with f at the kill's stage time. `src/data/loot.rules.ts:317-322`, `src/data/enemies.config.ts:259-260`  **Changed by 037 (Revision 2):** the amount is unchanged, but it goes to a purse and is counted when a coin pile reaches the hero (04 rule 21).

### G. The Enemy entity: spawn, walk/attack state machine, animation

42. **One class for every regular type**: orc sprite sheets (walk 20 frames, attack 10, death 10), base sprite size 40 px from a 480 px frame (`scale = 40/480 × lookScale`), depth 6, arcade circle body of `(20 − 2) × 480/40 = 216` source px with offset 24 (world radius 18 × lookScale, ×1.5 for an elite), no gravity, no world-bounds collision. `src/game/entities/Enemy.ts:26-39`, `src/game/entities/Enemy.ts:264-279`
43. **spawn(opts)** resets everything (not holding, alive, not dying, traits/look/tint from `ENEMY_TRAITS`, first-hit −1, type state, stats, `isElite = false`, charge, hit flash, freeze, knockback, attack flags, `lastDir = "front"`), sets position and `resolvedX/Y` to the spawn point, `steerSide = 0`, scale `ORC_SCALE × lookScale`, tint, alpha 1, plays `orc_walk_front`, takes a shield arc for a shieldbearer, enables the body. `src/game/entities/Enemy.ts:310-356`
44. **trackTarget(heroX, heroY, sepX, sepY, dt, blocked)** per frame for alive enemies, in order: clear `isHolding`; frozen → velocity 0, nothing else (no state change); a shieldbearer turns its shield (also while knocked back, needs `dt > 0`; the first tracked frame snaps the facing to the hero); knocked back → velocity 0, return; charging → `chargeOnHeading`, return; otherwise compute the 4-way direction, then the velocity by behaviour (ranged → `composeRangedVelocity`, never attacking; priming bomber → push only; else `composeEnemyVelocity`, non-melee never attacking); `isHolding = blocked && !boss && !attacking`; apply `keepOutsideHero` when `dt > 0`; set body velocity; then the animation state (below). `src/game/entities/Enemy.ts:372-504`
45. **Walk vs attack** (`composeEnemyVelocity`): attacking when `distSq <= 38²` (entering) or `<= (38 + 8)²` (already attacking). Attacking or holding → velocity = crowd push only; walking → `unit(toHero) × speed + push`. `src/data/crowdSeparation.rules.ts:299-320`
46. **Attack animation**: on entering the attack state the attack direction is locked to the unit vector to the hero, `hasDealtDamageThisCycle = false`, `orc_attack_<dir>` plays (repeat −1, 20 fps, 10 frames = 500 ms per swing). On each `animationrepeat` a re-aim is flagged and the per-swing flag reset; the next tracked frame re-locks the direction and switches clips only if the cardinal direction changed. Mid-swing nothing changes. Leaving attack clears all attack flags; the walk clip `orc_walk_<dir>` (10 fps, 20 frames) plays when its key changed. `src/game/entities/Enemy.ts:282-302`, `src/game/entities/Enemy.ts:460-503`, `src/game/scenes/RunScene.ts:1854-1903`
47. **Cardinal direction**: `|dx| > |dy|` → right/left by sign of dx, else front (dy > 0) / back; `distSq < 1` → keep the last direction. Attack-direction lock is skipped when `distSq < 1`. `src/game/entities/Enemy.ts:815-832`
48. **Axe damage window**: `attackDamageActive` is true while an `orc_attack*` clip shows a frame whose Phaser `frame.index` is 3..6 (Phaser's index is 1-based: sheet frames 2..5). `isPlayerInAxeRange` = window active and the hero point within 18 px of the point 24 px ahead of the enemy along the locked attack direction (reach up to 42 px). `src/game/entities/Enemy.ts:54-61`, `src/game/entities/Enemy.ts:282-292`, `src/game/entities/Enemy.ts:529-536`
49. **isAttacking** = alive && in attack state && melee. `src/game/entities/Enemy.ts:256-258`
50. **Hit flash**: `applyDamage` subtracts the full amount (HP can go negative), reports `min(amount, hpBefore)` to the hit listener, stamps `firstHitStageMs` (DEV clock) once, tints `0xff4030` for 80 ms; returns `hp <= 0`. `src/game/entities/Enemy.ts:538-547`
51. **Tint priority** when no hit flash shows: icy `0x9fd8ff` while frozen > bomber flash `0xfff3b0` on its "on" beats > base tint (type tint / elite orange) > plain sprite. `src/game/entities/Enemy.ts:751-761`
52. **Freeze** (from the hero's hit effects, 02): `freezeRemainingMs = max(left, 1 500)`, clears knockback, pauses the animation; frozen enemies do not move, turn, attack, touch-hit, prime-flash or fire. Ends via countdown in `update` (animation resumes, tint restored). `src/game/entities/Enemy.ts:582-589`, `src/game/entities/Enemy.ts:631-638`
53. **Knockback** (from the sword cleave, 02): ignored when dead, frozen, distance ≤ 0 or direction length < 1e-6; slides `distance` px over 120 ms of game time by moving the sprite directly in `update`; interrupts the swing (attack state and flags cleared). `src/game/entities/Enemy.ts:558-571`, `src/game/entities/Enemy.ts:623-630`
54. **Crowd radius** = `20 × lookScale` (×1.5 elite); **body radius** = `18 × lookScale` (×1.5 elite). `src/game/entities/Enemy.ts:507-516`

### H. Crowd separation (soft, squeezable crowd)

55. **When**: once per frame in `EnemyPool.update`, before any enemy moves, only when the pool has a camera and spacing > 0 (always true in the game: spacing 0.35). Inputs per alive enemy (pool array order): position, crowd radius, mass (`ARCHETYPE_MASS`), move speed. `src/game/pools/EnemyPool.ts:134-173`
56. **Grid**: origin = view top-left − 96 px; cell 30 px; columns/rows = `min(256, ceil((viewSize + 192)/30))`; enemies outside the grid get zero push and no hold. Each cell is a linked list built by inserting at the head in pool order, so the highest-index enemy of a cell is scanned first (this order decides which candidates are cut by the caps). `src/data/crowdSeparation.rules.ts:130-158`
57. **Neighbour scan** per enemy: own cell, then side cells (−1,0) (1,0) (0,−1) (0,1), then corners (−1,−1) (1,−1) (−1,1) (1,1); odd-indexed enemies scan the 8 outer cells in reverse order. Every other enemy met is a candidate; stop after 24 candidates or 10 neighbours inside the personal space. `src/data/crowdSeparation.rules.ts:43`, `src/data/crowdSeparation.rules.ts:185-270`
58. **Push**: personal space `ps = (rA + rB) × 0.35`. For a neighbour at distance `d < ps`: `overlap = (ps − d)/ps`, `massShare = 2 mB/(mA + mB)`, magnitude `1.2 × speedA × overlap × massShare`, along the unit vector away from the neighbour (coincident: along x, −1 when own index < other, else +1). `src/data/crowdSeparation.rules.ts:227-252`
59. **Side-step**: if that neighbour is ahead (`dot(other − self, headingToHero) > 0`) and slower, add `1.2 × speedA × overlap` along `side × (hy, −hx)` where `side = sign(cross(heading, other − self))` (+1 when positive, else −1). `src/data/crowdSeparation.rules.ts:253-261`
60. **Clamp**: total push length ≤ `1.2 × speedA`. Output px/s. `src/data/crowdSeparation.rules.ts:275-279`
61. **Hold rule is OFF** (`HOLD_ENABLED = false`): no enemy holds, no slide, no wedge. The code (blocked by a nearer neighbour inside a 45° cone; hysteresis ×1.5; front-row slide at 0.5 × speed; wedge detection with flank sine ≥ 0.7) is kept for a later retune; bosses and charging rush enemies are never allowed to hold. `src/data/crowd.config.ts:56-81`, `src/data/crowdSeparation.rules.ts:171-287`, `src/game/entities/Enemy.ts:248-250`
62. **Push application**: enemy `i`-th alive gets push `i`; frozen and knocked-back enemies ignore it. `src/game/pools/EnemyPool.ts:174-199`

### I. Hero keep-out ring (immovable hero)

63. **keepOutDistance(bodyR)** = `min(13 + bodyR − 2, 38 − 2)`. `src/data/crowdSeparation.rules.ts:326-330`
64. **keepOutsideHero**: with `dt > 0` and the enemy not on the hero's point: inward speed is limited to `max(−speed, (dist − keepOut)/dt)`; the excess inward component is removed (an enemy already inside is moved out at up to `speed`). Applied to walkers, attackers, rangers, priming bombers and charging enemies (not to frozen or knocked-back ones). `src/data/crowdSeparation.rules.ts:338-359`, `src/game/entities/Enemy.ts:447-457`, `src/game/entities/Enemy.ts:717-727`

### J. Damage to the hero

65. **Contact handler** `onEnemyContact` runs (a) from the arcade overlap hero-body × enemy-body and (b) every frame for each enemy with `isAttacking` (right after its `trackTarget`). It returns for a dead or non-melee enemy (shaman, bomber), during victory collection, DEV invulnerability, or the hero's blink shield. `src/game/scenes/RunScene.ts:1360-1380`, `src/game/pools/EnemyPool.ts:194`, `src/game/scenes/RunScene.ts:1600-1606`
66. **Touch damage**: `tryTouchHit`: if the enemy is alive, not frozen, not collecting, and the shared touch window is 0 → window = 400 ms, damage = `enemy.damage`. One window is shared by all enemies, elites and bosses; it ticks down by `simDelta` each frame. `src/game/util/touchDamage.ts:4-35`, `src/game/scenes/RunScene.ts:1608-1618`, `src/game/scenes/RunScene.ts:1249`
67. **Axe swing damage** (same call, after touch): only if the global hurt cooldown is 0, the enemy is not frozen, `isPlayerInAxeRange(hero container x, y)` and `!hasDealtDamageThisCycle` → `enemy.damage`, set the per-swing flag, global cooldown 50 ms. Touch and swing can both land in one frame. `src/game/scenes/RunScene.ts:1620-1631`, `src/game/scenes/RunScene.ts:167`, `src/game/scenes/RunScene.ts:1248`
68. **Boss touch damage**: overlap hero × boss body → same touch window (`frozen` always false), `boss.damage`. No swing. `src/game/scenes/RunScene.ts:1581-1597`
69. **Raw damage** (bolts, blasts): skips the touch window and cooldown; blocked by DEV invulnerability, blink shield or victory collection. All hero damage goes through `player.takeDamage` (see 02 for what it does with defense). `src/game/scenes/RunScene.ts:1550-1562`

### K. Special types

70. **Traits table**: behaviour (`chase | ranged | bomber | shield | splitter`), melee flag, look (tint or null, scale). grunt/runner/brute chase, melee, plain, 1; swarmer chase, melee, `0xb5e61d`, 0.6; shaman ranged, not melee, `0x9b59ff`, 1; bomber bomber, not melee, `0xff5a1f`, 0.9; shieldbearer shield, melee, `0x4682b4`, 1.2; splitter splitter, melee, `0x20b2aa`, 1.3; splitterCopy chase, melee, `0x20b2aa`, 0.7; elite chase, melee, `0xff8030`, 1 (scaled ×1.5 separately); boss chase, melee, plain, 1 (the Boss class ignores it). `src/data/enemies.config.ts:142-161`
71. **Swarmer**: a normal chaser; the stream spawns it as a group (behaviour 36); gives 0 gold. `src/data/enemies.config.ts:219`
72. **Shaman movement** (`composeRangedVelocity`, `d` = distance to hero): `d > 260` → chase at speed + crowd push; `200 < d <= 260` → crowd push only; `0 < d <= 200` → back away at speed, no crowd push; `d = 0` → push only. Never enters the attack state, never touch/swing damage. Keep-out ring still applies. `src/data/enemyBehaviour.rules.ts:34-61`, `src/game/entities/Enemy.ts:423-425`
73. **Shaman fire timer**: when not frozen, `timer += delta`; below 2 500 ms nothing; at ≥ 2 500 and `d <= 320` → fire and reset to 0; out of range the timer holds at exactly 2 500 (fires the first frame it is in range). Runs during knockback. `src/data/enemyBehaviour.rules.ts:108-123`, `src/game/pools/EnemyPool.ts:207-220`
74. **Shaman bolt**: fired from the shaman's position toward the hero's current position, damage = the shaman's (spawn-scaled) damage; a full bolt pool skips the shot (timer already reset). `src/game/scenes/RunScene.ts:1565-1578`
75. **Bolt simulation**: 200 slots in typed arrays; `fireBolt` takes the first free slot (−1 if none), velocity = unit(target − origin) × 160 px/s (`(160, 0)` if target == origin), life 3 000 ms. `stepBolts`: per alive slot `life −= delta`; `<= 0` → dies without moving; else moves `v × delta/1000`; the first bolt (lowest slot) within the hit radius of the hero dies and is reported; later bolts in that frame are not tested. Hit radius = hero body 13 + bolt 6 = 19 px. Bolts ignore obstacles, the arena and enemies. `src/data/enemyBolts.rules.ts:18-87`, `src/game/systems/EnemyBoltSystem.ts:17`, `src/game/systems/EnemyBoltSystem.ts:63-82`
76. **Bolt look**: 12×12 texture, outer disc `0xb06cff` r 6, inner disc `0xf0e0ff` r 3; 200 images made at scene create, depth 8.5; an image is shown while its slot is alive. Cleared at boss start, at victory and on shutdown. `src/game/systems/EnemyBoltSystem.ts:12-28`, `src/game/systems/EnemyBoltSystem.ts:38-55`, `src/game/systems/EnemyBoltSystem.ts:85-93`
77. **Bomber**: approach = a normal chaser that never attacks. When `d <= 60` it switches to priming with 800 ms (the switch ignores freeze). Priming: stands still (crowd push + keep-out only), countdown only while not frozen, continues even if the hero walks away; at `<= 0` → blast. `src/data/enemyBehaviour.rules.ts:74-94`, `src/game/entities/Enemy.ts:426-430`
78. **Bomber flash**: on the first `update` in priming the flash turns on; then toggles every 100 ms (accumulator, `−= 100`); paused while frozen; tint `0xfff3b0` on "on" beats. `src/game/entities/Enemy.ts:764-782`
79. **Blast**: if the hero (container) is within 80 px of the bomber → raw damage = bomber damage; plays a blast ring; the bomber vanishes (no kill count, XP, gold, drop). Killing a bomber before it blasts is an ordinary kill. `src/game/systems/EnemyAbilitySystem.ts:174-180`, `src/data/enemyBehaviour.rules.ts:97-98`
80. **Blast ring / block spark effects**: fixed pools (16 + 16) of images with a linear grow-and-fade: ring scale 0.2 → 1 over 300 ms (texture 164 px, 4 px stroke `0xff8a3c`, r 80), spark scale 1 → 0.3 over 160 ms (disc r 8 `0xeaf6ff`); alpha `1 − progress`; depth 9; `play` with all busy is skipped. `src/game/systems/EnemyAbilitySystem.ts:18-25`, `src/game/systems/EnemyAbilitySystem.ts:37-119`, `src/game/systems/EnemyAbilitySystem.ts:150-167`
81. **Shieldbearer facing**: turns toward the hero by at most `π/2 rad/s × dt`, short way round (`turnToward`, angles wrapped to (−π, π]); snapped to the hero on the first tracked frame after spawn/restore; not while frozen. `src/data/enemyBehaviour.rules.ts:126-144`, `src/game/entities/Enemy.ts:392-404`
82. **Shield block**: a projectile from the hero's projectile pool that overlaps a shieldbearer is blocked when `−(cos f × vx + sin f × vy) >= cos(π/3) × |v|` (it flies into the 120° front arc; uses the projectile body velocity; zero velocity never blocks). A blocked basic projectile is released even if it pierces, plays a spark at the projectile, deals no damage and no hit effects. An active-skill projectile is resolved by its skill with `blocked = true` (no damage, not recorded as hit), spark, always released. Melee, beams and area skills are not blocked. `src/data/enemyBehaviour.rules.ts:147-152`, `src/game/scenes/RunScene.ts:139-143`, `src/game/scenes/RunScene.ts:1421-1432`, `src/game/scenes/RunScene.ts:1520-1544`
83. **Shield arc visual**: one image per shieldbearer from a 300-image pool (none left → no arc; blocking still works): arc r 28 px, 5 px line `0xcfe8ff` alpha 0.9 from −60° to +60°, texture 66 px, depth 7, scaled by look scale 1.2, follows the sprite position and facing each `update`; given back on death, reset and vanish. `src/game/pools/ShieldArcPool.ts:8-73`, `src/game/entities/Enemy.ts:645-649`, `src/game/entities/Enemy.ts:784-793`
84. **Splitter death**: counts as a kill (kills +1, `run:enemy-killed` with xp 0), but gives no gold, no XP gem and no drop; queues a split `(x, y, maxHp, xpValue, goldValue)` (queue of 256, full → dropped). `src/game/scenes/RunScene.ts:1664-1668`, `src/game/systems/EnemyAbilitySystem.ts:191-200`
85. **Split**: on the next `abilities.update` (the same frame when the splitter died in the physics overlap, i.e. to a hero projectile (nothing in the enemy loop damages enemies); the next frame when it died later in the frame, e.g. to the basic attack or a skill), 3 copies per queued split at offsets `(cos θ, sin θ) × 24` for θ = 90°, 210°, 330° (`(0, 24)`, `(−20.78, −12)`, `(20.78, −12)`); HP `round(0.3 × parent maxHp)`; damage/speed from `scaleEnemyStats("splitterCopy", floored stage time)`; XP and gold = `splitShare(parentValue, 3, i)` = `floor(v/3)` each, remainder to the last copy (base 5 XP → 1, 1, 3; base 6 gold → 2, 2, 2). Copies beyond pool capacity are skipped. The queue is emptied at boss start. `src/game/systems/EnemyAbilitySystem.ts:208-234`, `src/data/enemyBehaviour.rules.ts:155-190` **Changed by 034:** the copies are now clamped 48 px inside the map (`EnemyAbilitySystem.ts`).
86. **Gear chance share** read by the drop system: splitter 0, splitter copy 1/3, others 1. `src/data/enemyBehaviour.rules.ts:203-207`

### L. Mini-bosses (elite)

87. **spawnMiniBoss**: acquire (none → the event is lost), edge spawn point, `scaleEnemyStats("elite", t)`, `isElite = true`, base tint and tint `0xff8030`, sprite scale ×1.5 (after spawn reset the scale to `40/480`). Crowd radius 30, body radius 27, mass 4, chases and swings like a grunt. `src/game/systems/StageDirector.ts:402-412`, `src/game/systems/StageDirector.ts:43`
88. **Elite kill**: normal kill (gold with goldValue 20, XP gem 5, the drop roll returns early for elites) plus a small chest dropped at the death point (chest contents: 04). `src/game/scenes/RunScene.ts:1669-1679`, `src/game/systems/BossDirector.ts:154-164`  **Changed by 037 (Revision 2):** the elite's gold goes to the purse like a regular kill and counts toward the 10th-kill pile.

### M. Bosses and the boss arena

89. **Boss start** (`handleBossStart`, same frame as the clock hit the boss time): every regular enemy vanishes (alive and dying; no XP/gold/kill/drop/chest), bolts cleared, pending splits cleared, arena closes around the hero, boss spawn point computed, boss chest stage time set, boss spawned. Gems and drops on the ground stay. `src/game/scenes/RunScene.ts:1720-1737`, `src/game/pools/EnemyPool.ts:292-301` **Changed by 034:** a boss start also clears every corpse (`CorpsePool.clearAll`); regular enemies are only alive ones now, since a killed enemy frees its slot at once.
90. **Arena centre** = hero position with each axis clamped to `[worldMin + 400, worldMax − 400]` = `[−1100, 1100]`. `src/data/arena.rules.ts:22-32`
91. **Boss spawn point** = hero + unit(centre − hero) × 0.7 × 400 (= 280 px); hero exactly on the centre → direction `(1, 0)`. `src/data/arena.rules.ts:65-80` **Changed by 043 (feature 043):** the point is the first of today's direction, up, down, left (280 px from the hero) that lies inside the visible view shrunk by `BOSS_VIEW_INSET_PX` (48) and within the arena margin; else today's point clamped into the shrunk view; a view with no size (camera not rendered yet) is first replaced by a 390 x 844 view centred on the hero, so the boss still starts on screen; today's point is kept only when the view shrunk by 48 px is empty or inverted. `src/data/arena.rules.ts`
92. **Arena close**: wall = a stroked circle r 400, 6 px, `0xff5030`, depth 7, alpha tweened 0 → 0.85 over 450 ms; the stage's obstacles overlapping the circle stop blocking at once and fade out (05). Resume: same at the saved centre, alpha 0.85 at once, obstacles hidden at once. Open: wall hidden at once; obstacles block again and fade in; when any came back, gems, chests, drops and skill chests are pushed out of them. `src/game/systems/ArenaSystem.ts:9-13`, `src/game/systems/ArenaSystem.ts:91-124`, `src/game/scenes/RunScene.ts:2202-2227`
93. **Arena constrain** (twice per frame, after the hero moves and after the bosses move; only while closed): hero container clamped to the circle of radius `400 − 13 = 387`, each alive boss sprite to `400 − 60 = 340`, by projecting onto the circle. Loot is never clamped. `src/game/systems/ArenaSystem.ts:130-164`, `src/game/scenes/RunScene.ts:170`, `src/game/scenes/RunScene.ts:1220`, `src/game/scenes/RunScene.ts:1244`
94. **Boss entity**: procedural 48×48 texture (crown, crimson head/body, red eyes, tusks, belt), drawn ×2.5 (120 px), depth 7; arcade circle r 20 texture px at offset (4, 4) → 50 px in the world. `src/game/entities/Boss.ts:6-67`, `src/game/entities/Boss.ts:103-124`
95. **Boss movement**: straight chase at `moveSpeed`; velocity 0 when within 2 px (`distSq < 4`). No crowd push, no keep-out ring, no obstacle collision, never frozen (`freezable = false`), no knockback, no attack animation (touch damage only, behaviour 68). `src/game/entities/Boss.ts:148-160`, `src/game/systems/BossDirector.ts:237-245`
96. **Boss hit**: like `Enemy.applyDamage` (full amount, reports `min(amount, hp)`, red `0xff4030` for 80 ms, then `clearTint`). `src/game/entities/Boss.ts:162-183`
97. **Boss pool** 5, chest pool 20; `spawnBoss` silently does nothing if the pool is exhausted. `src/game/systems/BossDirector.ts:61-62`, `src/game/systems/BossDirector.ts:193-198`
98. **Boss kill** (`onBossKilled` in the scene): kills +1; boss director stage time = now; death burst of 32 particles (lifespan 700 ms, speed 90–320, scale 2.5 → 0, alpha 1 → 0, tints `0xff2020 0xff7030 0xffd040 0xffaa10`, depth 9), boss released, boss chest dropped (04); skill chest for boss 1 and 2 (04); XP gem 25; kill gold with goldValue 200; `run:enemy-killed`; arena opens; clock notified (resume play or victory). `src/game/scenes/RunScene.ts:1693-1714`, `src/game/systems/BossDirector.ts:122-132`, `src/game/systems/BossDirector.ts:224-228`  **Changed by 037 (Revision 2):** the boss's gold goes to the purse and the kill empties it into a coin pile at the boss position.
99. **Victory** (after the third boss): stage director stopped, arena opened, bolts cleared, then the scene's victory collection (01/04). `src/game/scenes/RunScene.ts:1743-1764`

### N. Obstacles: enemy collision and edge steering

100. **When**: on the scene's POST_UPDATE (after Arcade copied the body moves to the sprites), only while a run is active (not waiting, not ended, not in the hero's dying phase) and only when the stage look has an obstacle field (05). Bosses, bolts and projectiles are not resolved. `src/game/scenes/RunScene.ts:2195-2240`
101. **Per alive, non-dying enemy**: `resolveMove(field, resolvedX/Y → sprite x/y, bodyRadius)`. If it moved the enemy, `steerAroundObstacles(...)` with the kept `steerSide`, the sprite goes to the steered point and the returned side is kept; otherwise `steerSide = 0`. Then `resolvedX/Y = sprite`. Covers every way an enemy moved (chase, push, knockback, charge, spawn, split copy, restore). `src/game/pools/EnemyPool.ts:232-277`
102. **resolveMove**: step length ≤ 10 px → one push-out at the target. Longer → `ceil(len/10)` equal parts; until the first deflection each part target is on the exact line (the last part is exactly `to`); after it, each part continues from the deflected point by the same part vector. Returns true when the end differs from `to` by > 0.001 px on an axis. `src/data/obstacleCollision.rules.ts:481-513`
103. **pushOutOfObstacles**: reads only the obstacles listed in the point's grid cell (128 px cells; an obstacle is listed in every cell its bounds + 48 px touch), up to 2 passes; an active obstacle whose rounded-rect is overlapped by more than 0.001 px pushes the centre to exactly `cornerRadius + radius` from the inner rectangle along the normal; a centre inside the inner rectangle leaves by the nearest side (ties: left, right, top, bottom). A point outside the field reads nothing. `src/data/obstacleCollision.rules.ts:168-227`
104. **steerAroundObstacles**: `lost = to − resolved`; `|lost| < 0.01` → keep side (±1) or 0, no move. Find the nearest active obstacle within `cornerRadius + r + 1` of the resolved point (cell of that point; none → 0). Normal = unit(resolved − closest inner-rect point) (degenerate → `−lost/|lost|`); tangent = `(−ny, nx)`; `toward = tangent · (hero − obstacleCentre)`. A kept side is dropped when `side × toward < −(|tx| × innerHalfW + |ty| × innerHalfH + 8)`. No side → `toward > 1` → +1, `< −1` → −1, else the sign of the enemy's own tangent offset from the obstacle centre (`< 0` → −1, else +1). Result = `resolveMove(from → from + tangent × side × |to − from|)` (the full chase step along the edge; the pushed-out slide is dropped). `src/data/obstacleCollision.rules.ts:565-677`
105. **Arena and obstacles**: `setArenaState(closed)` deactivates every active obstacle whose rounded rect overlaps the arena circle (centre, r 400); opening reactivates them (the stage-look side reactivates every inactive obstacle). `src/data/obstacleCollision.rules.ts:524-562`, `src/game/systems/StageObstacles.ts:144-183`

### O. Death, vanish and pooling

106. **Kill** (`onEnemyKilled`): enemy death burst (6 particles, lifespan 380 ms, speed 60–180, scale 1 → 0, alpha 1 → 0, tints `0x4e6b2c 0x6ea74a 0x3e5a25`, depth 7), kills +1, active-skill kill hook (02), then splitter split or gold + XP gem + drop roll, elite mini chest, `run:enemy-killed {x, y, xp}`, then `die(cb)`. `src/game/scenes/RunScene.ts:1653-1687`, `src/game/scenes/RunScene.ts:1906-1918`  **Changed by 037 (Revision 2):** "gold" here means a purse entry; a coin pile drops on every 10th gold-giving kill (04 rule 21).
107. **die**: clears freeze and knockback, `alive = false`, `isDying = true`, attack flags off, shield arc returned, body disabled with velocity 0, plays `orc_death` (10 frames at 10 fps = 1 000 ms, no repeat); on its `animationcomplete` the callback releases the enemy (if the scene is still active). `src/game/entities/Enemy.ts:591-617` **Changed by 034:** the death clip now plays on a separate view-only corpse (`CorpsePool`); the enemy frees its slot at once. A bomber killed mid-priming-flash now falls in its base tint (the corpse copies the base tint, plus the remaining hit flash). A frozen enemy killed during its 80 ms hit flash now shows the remaining red flash (at most 80 ms) on its corpse; before, the freeze cleanup wiped it at once.
108. **vanish / vanishAll**: release with no callbacks (bomber blast; boss start; dying enemies are reset too). `src/game/pools/EnemyPool.ts:124-127`, `src/game/pools/EnemyPool.ts:292-301` **Changed by 034:** only alive enemies are released; there are no dying enemies in the pool any more.
109. **Pool**: capacity `ENEMY_CAP = 3 000` (also the enemy cap), 128 built at create, grows by 32 when no item is free; `acquire` returns the first item with `alive === false` — which includes a dying enemy (see Oddities); null only at capacity. `freeSlots = capacity − countAlive`. `src/data/crowd.config.ts:6-19`, `src/game/pools/ObjectPool.ts:85-116`, `src/game/pools/EnemyPool.ts:283-286`, `src/game/scenes/RunScene.ts:474-481` **Changed by 034:** `acquire` can no longer hand out a dying enemy; a killed enemy frees its slot at once and its death clip plays on a separate corpse.
110. **EnemyPool.update** walks the whole backing array: alive enemies get `trackTarget`, the attacker contact call, the ability step, then `update`; dying ones only `update` (timers, flash). `src/game/pools/EnemyPool.ts:174-199` **Changed by 034:** there are no dying enemies in the walk; their flash and clip run in `CorpsePool.update` and on the corpse sprite.

### P. Resume (restore)

111. **Playing phase**: each saved non-boss entry is acquired (pool full → skipped) and spawned with `scaleEnemyStats(archetype, snapshot stage time)`; a splitter copy takes its saved xp/gold (fallback: table value); `hp = min(savedHp, maxHp)`; `isElite` re-applies the orange tint and ×1.5 scale. Not restored: rush charge, bomber priming, shaman timer, shield facing (re-snapped), freeze, knockback, attack state, steer side. Snapshot contents and caps (2 000 regular enemies nearest the hero; elites and bosses always): 09. `src/game/scenes/RunScene.ts:886-913`, `src/data/crowd.config.ts:115`  **Changed by 038:** an entry saved with `maxHp`, `damage` and `moveSpeed` takes them as they are (`restoredEnemyStats`), with no `scaleEnemyStats` re-scaling; an entry saved before 038 is re-scaled as described. Bosses are unchanged.
112. **Boss-fight phase**: if the fight's boss is already dead (`bossesKilled >= bossIndex`, or final fight with no boss entry) → nothing restored, then `arena.open()` + `notifyBossKilled()` after the loot is back (victory or resume). Else the arena is restored at the saved centre and the boss restored at the saved position with `hp = min(saved, maxHp)` (non-finite or ≤ 0 → rejected); a missing/unusable boss entry respawns the fight's boss at the spawn point. The clock resumes paused in `bossFight`. `src/game/scenes/RunScene.ts:820-876`, `src/game/systems/BossDirector.ts:205-213`, `src/game/scenes/RunScene.ts:583-606`
113. **StageDirector initial state** restores stage time, phase, boss index, bosses killed, stream position (`spawnedRegular`), event cursor (`firedEventCount`) and `forcedEntryCount`; the timeline is rebuilt from the rule. `src/game/systems/StageDirector.ts:115-143`

### Q. DEV-only hooks (removed from production builds)

114. `cmd:debug-spawn-type {archetype ∈ regular types + splitterCopy, count ∈ 1|10|50}`: spawns up to count at edge points with current-time stats (copy: 30% of the current splitter's max HP, share index 0); swarmers come singly; the schedule is untouched (but the spawn RNG is drawn). `src/game/scenes/RunScene.ts:1044-1051`, `src/game/systems/StageDirector.ts:265-298`
115. `cmd:debug-spawn-crowd {count}`: `count` grunts the same way (the panel sends 3 000). `src/game/scenes/RunScene.ts:1134-1138`
116. `cmd:debug-feature-override {archetype | null}`: every stream draw and event slot spawns that type instead (draws still happen; elites stay elites; a swarmer draw stays a group of its size, a swarmer override turns any draw into a group). Not saved. `src/game/systems/StageDirector.ts:284-286`, `src/game/systems/StageDirector.ts:386-389`, `src/game/systems/StageDirector.ts:431-436`
117. `cmd:debug-jump-to-time {stageTimeMs}` (not in a boss fight): target = `clamp(floor(t), 0, L − 1)`; clock `jumpTo` (phase playing, `bossIndex` = number of boss times `< target`, kills unchanged); stream position = `scheduledSpawnsBy(target)`; forced entries = entries with `entryMs < target`; event cursor = events with `startMs < target`. `src/game/systems/StageDirector.ts:190-212`, `src/data/stageClock.rules.ts:73-77`
118. `cmd:debug-trigger-victory`: releases every enemy and boss, then `handleVictory`. `cmd:debug-set-speed {1|2|4}`: simulation speed (Arcade `timeScale = 1/speed`, every system gets `delta × speed`). Dev panel jump targets: "Next boss" = `nextBossTime − 10 000` if later than now; "+1:00" = `min(t + 60 000, L − 1)` if later. `src/game/scenes/RunScene.ts:1025-1035`, `src/game/scenes/RunScene.ts:1118-1128`, `src/data/stageClock.rules.ts:89-101`

## Formulas and constants

Notation: `L` = stage length (ms), `t` = stage time (ms), `f = clamp(t/L, 0, 1)`, `s` = stage number (1..50), `density` = 2.5 hard / 1 normal. All distances are world px (zoom 1), speeds px/s, times ms of game time unless said otherwise.

### Clock and timeline

| Name | Value / formula | Source |
|---|---|---|
| `STAGE_LENGTH_MS` (L) | 900 000 ms, every stage | `src/data/stages.config.ts:12` |
| `BOSS_COUNT` | 3 | `src/data/stages.config.ts:14` |
| Boss times | `[L/3, 2L/3, L]` = 300 000, 600 000, 900 000 ms | `src/data/stages.config.ts:64-71` |
| `BOSS_WARNING_MS` | 10 000 ms before the next boss time | `src/data/stageClock.rules.ts:9` |
| `DEBUG_SPEEDS` | 1, 2, 4 | `src/data/stageClock.rules.ts:80` |
| Mini-boss interval | `round(90 − (90 − 60) × (s − 1) / 49)` s | `src/data/timeline.rules.ts:54-59` |
| First mini-boss | `round((2/3) × intervalSec) × 1000` ms | `src/data/timeline.rules.ts:66` |
| `MINI_BOSS_QUIET_MS` | 20 000 ms (window `[boss − 20 000, boss]`, and no mini-boss at or after `L − 20 000`) | `src/data/timeline.rules.ts:23` |
| `MINI_BOSS_AFTER_BOSS_MS` | 1 000 ms | `src/data/timeline.rules.ts:31` |
| Segments | 3 × (L/3 = 300 000 ms); segment size growth 0.5 per segment | `src/data/timeline.rules.ts:26`, `src/data/timeline.rules.ts:33` |
| Event start | `round(k × L/3 + fraction × L/3)` | `src/data/timeline.rules.ts:95` |
| Event count | `round(baseCount × stageCountMultiplier(s) × density × (1 + 0.5 k))` | `src/data/timeline.rules.ts:96-98` |
| `RING_RADIUS_PX` | 360 (**removed by 043**: the ring is an oval, `RING_VIEW_MARGIN_PX` 40 beyond half the view's width and height; see behaviour 30) | `src/data/eventShapes.rules.ts:7` |
| `RUSH_SPACING_PX` | 40 | `src/data/eventShapes.rules.ts:8` |
| `SWARM_RADIUS_PX` | 80 | `src/data/eventShapes.rules.ts:9` |
| `RUSH_CHARGE_MS` | 4 000 | `src/data/eventShapes.rules.ts:11` |
| Rush line offset outside view edge | 60 | `src/data/eventShapes.rules.ts:14` |
| Swarm centre outside view edge | `80 + 20` = 100 | `src/data/eventShapes.rules.ts:16` |
| `EDGE_SPREAD` | 0.5 (shift range ±0.25 of the edge) | `src/data/eventShapes.rules.ts:18` |
| Golden angle | `π × (3 − √5)` rad | `src/data/eventShapes.rules.ts:19`, `src/data/enemyBehaviour.rules.ts:22` |

### Spawning

| Name | Value / formula | Source |
|---|---|---|
| `BASE_SPAWN_RATE` | 1.2 enemies/s | `src/data/spawnSchedule.rules.ts:19` |
| `SPAWN_RATE_GROWTH` | 2 (rate ×3 at the end) | `src/data/spawnSchedule.rules.ts:21` |
| Rate | `1.2 × countMult(s) × density × (1 + 2t/L)` | `src/data/spawnSchedule.rules.ts:40-48` |
| Scheduled by t | `floor(1.2 × countMult × density × (sec + 2 sec²/(2 Lsec)) + 1e-6)` | `src/data/spawnSchedule.rules.ts:51-63` |
| `HARD_DENSITY` | 2.5 | `src/data/spawnSchedule.rules.ts:23` |
| `MAX_BATCH` | 5 slots per frame | `src/data/spawnSchedule.rules.ts:25` |
| `stageCountMultiplier` | `min(2.5, 1 + 0.04 (s − 1))` (cap reached at stage 39) | `src/data/enemies.config.ts:54-56`, `src/data/enemies.config.ts:163-164` |
| Edge spawn | view ± `VIEW_MARGIN` 60, clamp to world ± `WORLD_PAD` 48, at least `MIN_SPAWN_DIST` 220 from the hero | `src/game/systems/StageDirector.ts:38-40` |
| Swarmer group | 8 + floor(r × 5) (8..12); mean 10 (material budget only); radius `40 × sqrt((i + 0.5)/n)` | `src/data/enemyTypes.config.ts:47-51` |
| `FEATURED_SLOTS` | 3 | `src/data/enemyTypes.config.ts:54` |
| Entry minute | `max(2, 6 − (s − startStage))` | `src/data/enemyTypes.config.ts:55-56`, `src/data/featuredTypes.rules.ts:19-21` |
| `FEATURED_WEIGHT` | swarmer 1.5, shaman 8, bomber 8, shieldbearer 6, splitter 6 | `src/data/enemyTypes.config.ts:58-64` |
| World | `[−1500, 1500]` on both axes | `src/data/world.config.ts:4-7` |

### Enemy stats

| Name | Value / formula | Source |
|---|---|---|
| `ENEMY_HP_MULTIPLIER` | 19.45 (base HP = `round(oldHp × 19.45)`) | `src/data/enemies.config.ts:199`, `src/data/enemies.config.ts:213` |
| `TIME_HP_DAMAGE_RISE` | 6.9 (HP, damage × `6.9^f`) | `src/data/enemies.config.ts:244` |
| `TIME_SPEED_RISE` | `1.05^9` = 1.5513282159785162 | `src/data/enemies.config.ts:246` |
| `TIME_GOLD_RISE` | `1.08^9` = 1.9990046271044333 | `src/data/enemies.config.ts:248` |
| `STAGE_DAMAGE_GROWTH` | 1.06 (damage × `1.06^(s−1)`) | `src/data/enemies.config.ts:107` |
| Speed stage mult | `min(1.2, 1 + 0.005 (s − 1))` (cap at stage 41) | `src/data/enemies.config.ts:109-111`, `src/data/enemies.config.ts:179-180` |
| Balance tier entry stage | common 1, uncommon 8, rare 15, epic 30 | `src/data/enemies.config.ts:65-70` |
| `BAND_HP_GROWTH` | common 1.0835, uncommon 1.011, rare 1.008, epic 1.0049 (per stage into the tier) | `src/data/enemies.config.ts:91-96` |
| `BAND_HP_STEP` | common 1, uncommon 1.851, rare 2.565, epic 4.034 | `src/data/enemies.config.ts:99-104` |
| HP | `round(baseHp × 6.9^f × STEP[tier] × GROWTH[tier]^(s − entry))` | `src/data/enemies.config.ts:167-173`, `src/data/enemies.config.ts:275-285` |
| Damage | `round(baseDamage × 6.9^f × 1.06^(s−1))` | `src/data/enemies.config.ts:276`, `src/data/enemies.config.ts:288` |
| Speed | `round(baseSpeed × 1.5513282159785162^f × speedMult(s))` | `src/data/enemies.config.ts:277`, `src/data/enemies.config.ts:289` |
| `BOSS_HP_FACTOR` | 0.0945: boss HP = `round(23340 × 6.9^f × hpScale(s) × 0.0945)` | `src/data/enemies.config.ts:205`, `src/data/enemies.config.ts:279` |
| `ELITE_BOSS_HP_SHARE` | 0.5: elite HP = `round(0.5 × bossHp(t))` | `src/data/enemies.config.ts:211`, `src/data/enemies.config.ts:284` |
| Boss f | the boss's own boss time (1/3, 2/3, 1) | `src/data/enemies.config.ts:304` |
| `HARD_BOSS_HP_MULTIPLIER` / `HARD_BOSS_DAMAGE_MULTIPLIER` | 2.0 / 1.5 (then rounded) | `src/data/enemies.config.ts:250-252` |
| Splitter copy HP | `round(0.3 × parentMaxHp)` | `src/data/enemyTypes.config.ts:38`, `src/data/enemyBehaviour.rules.ts:173` |
| Kill gold | `round(goldValue × 1.9990046271044333^f × (1 + goldBonus))` | `src/data/loot.rules.ts:317-322` |
| Evaluation order (added in verification) | the time and stage factors are multiplied first: HP `baseHp × (6.9^f × hpScale(s))`, boss `23340 × (6.9^f × hpScale(s)) × 0.0945`, damage `baseDamage × (6.9^f × 1.06^(s−1))`, speed `baseSpeed × (1.5513282159785162^f × speedMult(s))`, then rounded. Left-to-right order gave the same integers on all 50 stages × every 250 ms × 11 types; keep the code order to be safe at float .5 ties | `src/data/enemies.config.ts:275-289` |

Check values (from the code, for port tests): stage 1 grunt at t = 0: hp 233, dmg 6, speed 70; at t = 900 000: hp 1608, dmg 41, speed 109. Elite on stage 1 at t = 60 000: hp 1255, dmg 25, speed 77. Bosses stage 1 normal: b1 4199/67/69, b2 7994/127/80, b3 15219/242/93 (hp/dmg/speed); hard: 8398/101, 15988/191, 30438/363. Stage 50 normal: 18678/1158/83, 35560/2204/96, 67698/4197/112; hard: 37356/1737, 71120/3306, 135396/6296. `stageHpScale`: s7 1.617981285235138, s8 1.851, s14 1.9765752469192754, s15 2.565, s29 2.867707280971987, s30 4.034, s50 4.448287190117589. Scheduled spawns: stage 1 normal 480 by 300 000 ms, 2160 by 900 000 ms; stage 50 hard 13 500 by 900 000 ms. Mini-boss interval: s1 90 s, s25 75 s, s50 60 s.

Stage 1 normal timeline (19 events, `startMs kind count`): 60000 miniBoss 1, 75000 swarm 24, 135000 rush 16, 150000 miniBoss 1, 225000 ring 20, 240000 miniBoss 1, 330000 miniBoss 1, 375000 swarm 36, 420000 miniBoss 1, 435000 rush 24, 510000 miniBoss 1, 525000 ring 30, 601000 miniBoss 1, 675000 swarm 48, 691000 miniBoss 1, 735000 rush 32, 781000 miniBoss 1, 825000 ring 40, 871000 miniBoss 1. Stage 50 hard has 32 events.

Featured types (`type@entryMs`): s1–2 none; s3 swarmer@360000; s4 swarmer@300000; s5 swarmer@240000; s6 swarmer@180000, shaman@360000; s9 swarmer@120000, shaman@180000, bomber@360000; s13 shaman@120000, bomber@120000, shieldbearer@360000; s16 swarmer@120000, shaman@120000, splitter@360000; s17 bomber, shieldbearer @120000, splitter@300000; s18 swarmer, shieldbearer @120000, splitter@240000; s19 swarmer, shaman @120000, splitter@180000; s20 and s50 swarmer, shaman, bomber @120000.

### Enemy body, movement and attack

| Name | Value / formula | Source |
|---|---|---|
| Sprite | 40 px from a 480 px frame (`ORC_SCALE = 40/480`) × look scale; depth 6 | `src/game/entities/Enemy.ts:26-31`, `src/game/entities/Enemy.ts:267` |
| `CROWD_RADIUS_PX` | 20 × look scale (× `ELITE_CROWD_RADIUS_MULTIPLIER` 1.5 for an elite) | `src/data/crowd.config.ts:33-35`, `src/game/entities/Enemy.ts:507-510` |
| Body radius | `(20 − 2) × look scale` (× 1.5 elite); arcade circle 216 source px, offset 24 | `src/game/entities/Enemy.ts:36-39`, `src/game/entities/Enemy.ts:513-516` |
| `STOP_DISTANCE` | 38 (enter attack at `d <= 38`) | `src/data/crowd.config.ts:85` |
| `ATTACK_EXIT_MARGIN_PX` | 8 (leave attack only at `d > 46`) | `src/data/crowd.config.ts:99` |
| Axe zone | centre 24 ahead along the locked direction, radius 18; Phaser frame index 3..6 of the attack clip | `src/game/entities/Enemy.ts:54-61` |
| Orc clips | walk 20 frames @10 fps loop; attack 10 frames @20 fps loop (500 ms swing); death 10 frames @10 fps once (1 000 ms) | `src/game/scenes/RunScene.ts:1857-1902` |
| Hit flash | `0xff4030`, 80 ms | `src/game/entities/Enemy.ts:32`, `src/game/entities/Enemy.ts:543-544` |
| Freeze | 1 500 ms, tint `0x9fd8ff` | `src/data/itemOptions.config.ts:110`, `src/game/entities/HitListener.ts:8` |
| Knockback slide | 120 ms | `src/data/basicAttack.config.ts:33` |
| `HERO_BODY_RADIUS` | 13 | `src/data/crowd.config.ts:87` |
| Keep-out distance | `min(13 + bodyR − 2, 38 − 2)`: grunt/runner/brute/shaman 29; elite 36 (capped); others `11 + 18 × lookScale` | `src/data/crowd.config.ts:95-97`, `src/data/crowdSeparation.rules.ts:326-330` |
| Keep-out velocity limit | inward ≤ `max(−speed, (d − keepOut)/dt)` | `src/data/crowdSeparation.rules.ts:354` |

### Crowd separation

| Name | Value / formula | Source |
|---|---|---|
| `SEPARATION_SPACING` | 0.35 (personal space = `(rA + rB) × 0.35`, e.g. two grunts 14 px) | `src/data/crowd.config.ts:24` |
| `SEPARATION_STRENGTH` | 1.2 (push and clamp = `1.2 × speed`) | `src/data/crowd.config.ts:29` |
| Push magnitude | `1.2 × speedA × (ps − d)/ps × 2 mB/(mA + mB)` | `src/data/crowdSeparation.rules.ts:229-232` |
| Side-step | `1.2 × speedA × (ps − d)/ps` perpendicular to the hero heading | `src/data/crowdSeparation.rules.ts:254-261` |
| `GRID_CELL_PX` | `ceil(2 × 20 × 1.5 × 0.5)` = 30 | `src/data/crowd.config.ts:41-43` |
| `GRID_VIEW_MARGIN_PX` | 96 around the camera view | `src/data/crowd.config.ts:83` |
| Max grid | 256 × 256 cells | `src/data/crowdSeparation.rules.ts:24` |
| `SEPARATION_MAX_NEIGHBOURS` / `_CANDIDATES` | 10 / 24 | `src/data/crowd.config.ts:49-50` |
| `ARCHETYPE_MASS` | grunt 1, runner 1, swarmer 1, shaman 1, bomber 1, shieldbearer 3, splitter 2, splitterCopy 1, brute 3, elite 4, boss 10 | `src/data/crowd.config.ts:101-113` |
| Hold rule (off) | `HOLD_ENABLED` false; cone 45°, release ×1.5, slide 0.5 × speed, flank sin 0.7 | `src/data/crowd.config.ts:56-81` |

### Special types, bolts, effects

| Name | Value | Source |
|---|---|---|
| Shaman keep / retreat / fire range | 260 / 200 / 320 px | `src/data/enemyTypes.config.ts:8-12` |
| Shaman fire interval | 2 500 ms | `src/data/enemyTypes.config.ts:13` |
| Bolt speed / life / radius / pool | 160 px/s / 3 000 ms (reach 480 px) / 6 px / 200 | `src/data/enemyTypes.config.ts:16-19` |
| Bolt hit radius | 13 + 6 = 19 px | `src/game/systems/EnemyBoltSystem.ts:17` |
| Bomber prime distance / flash / blast radius | 60 px / 800 ms / 80 px | `src/data/enemyTypes.config.ts:23-25` |
| Bomber flash toggle / tint | 100 ms / `0xfff3b0` | `src/data/enemyTypes.config.ts:27-29` |
| Shield turn rate | π/2 rad/s | `src/data/enemyTypes.config.ts:32` |
| Shield half arc | π/3 rad (120° arc) | `src/data/enemyTypes.config.ts:34` |
| Splitter copies / HP share / offset | 3 / 0.3 / 24 px | `src/data/enemyTypes.config.ts:37-39` |
| Effect pools | shield arcs 300, blast rings 16, block sparks 16 | `src/data/enemyTypes.config.ts:42-44` |
| Split queue | 256 | `src/game/systems/EnemyAbilitySystem.ts:18` |
| Ring / spark life | 300 / 160 ms | `src/game/systems/EnemyAbilitySystem.ts:21-22` |
| Mini-boss scale | ×1.5, tint `0xff8030` | `src/game/systems/StageDirector.ts:43`, `src/data/enemies.config.ts:144` |

### Boss and arena

| Name | Value | Source |
|---|---|---|
| `ARENA_RADIUS_PX` | 400 | `src/data/arena.rules.ts:5` |
| Boss distance share | 0.7 (280 px from the hero) | `src/data/arena.rules.ts:8` |
| Hero margin | 13 (hero clamp radius 387) | `src/game/scenes/RunScene.ts:579` |
| `BOSS_ARENA_MARGIN_PX` | 60 (boss clamp radius 340) | `src/game/scenes/RunScene.ts:170` |
| Wall | colour `0xff5030`, line 6 px, alpha 0.85, depth 7, fade-in 450 ms | `src/game/systems/ArenaSystem.ts:9-13` |
| Boss texture / scale | 48 px / 2.5 (120 px); body r 20 at (4, 4) → 50 px | `src/game/entities/Boss.ts:8-9`, `src/game/entities/Boss.ts:115-116` |
| Boss stop distance | 2 px (`distSq < 4`) | `src/game/entities/Boss.ts:154` |
| Boss / chest pools | 5 / 20 | `src/game/systems/BossDirector.ts:61-62` |
| Boss death burst | 32 particles, 700 ms, speed 90–320, scale 2.5 → 0 | `src/game/systems/BossDirector.ts:122-132`, `src/game/systems/BossDirector.ts:225` |

### Damage to the hero

| Name | Value | Source |
|---|---|---|
| `TOUCH_HURT_COOLDOWN_MS` | 400 ms shared touch window | `src/game/util/touchDamage.ts:4` |
| `PLAYER_HURT_COOLDOWN_MS` | 50 ms global swing cooldown | `src/game/scenes/RunScene.ts:167` |
| Damage applied | `enemy.damage` 1:1 (`hp = max(0, hp − amount)`) | `src/game/entities/Player.ts:346-352` |

### Obstacles (enemy side)

| Name | Value | Source |
|---|---|---|
| Sub-step length | `OBSTACLE_MIN_HALF_THICKNESS_PX` = 10 px | `src/data/stageLooks.config.ts:38` |
| Grid cell / query margin | 128 px / 48 px (actor radius must be ≤ 48) | `src/data/stageLooks.config.ts:50-52` |
| Push epsilon / passes | 0.001 px / 2 | `src/data/obstacleCollision.rules.ts:47`, `src/data/obstacleCollision.rules.ts:51` |
| Steer: min lost / contact slack / side dead zone / keep slack | 0.01 / 1 / 1 / 8 px | `src/data/obstacleCollision.rules.ts:565-571` |

## Data

- `src/data/enemies.config.ts` — `ENEMY_ARCHETYPE_STATS: Record<EnemyArchetype, { hp, damage, moveSpeed, xpValue, goldValue }>`, 11 entries (grunt, runner, brute, swarmer, shaman, bomber, shieldbearer, splitter, splitterCopy, elite, boss). `hp` is written as `withBaseHp(oldHp)` with oldHp 3..1200 (splitterCopy: `round(0.3 × withBaseHp(40))`); damage 3..35; moveSpeed 50..160 px/s; xpValue 1..25; goldValue 0..200. The elite's table HP is never used (its HP comes from the boss). `ENEMY_TRAITS: Record<EnemyArchetype, { behaviour, melee, look: { tint: number | null, scale } }>` 11 entries. `ENEMY_START_STAGE: Record<RegularArchetype, number>` 8 entries (1..16). `BALANCE_TIER_ENTRY_STAGE`, `BAND_HP_GROWTH`, `BAND_HP_STEP`: 4 entries each. Type lists `SPECIAL_ARCHETYPES` (5), `REGULAR_ARCHETYPES` (8), `ENEMY_ARCHETYPES` (11; the snapshot validator reads it). `KillMaterialArchetype` = all but elite and boss (04).
- `src/data/enemyTypes.config.ts` — scalar tuning constants of the special types + `FEATURED_WEIGHT` (5 entries).
- `src/data/crowd.config.ts` — scalar crowd/pool constants + `ARCHETYPE_MASS` (11 entries, 1..10). Pool sizes: enemies 3 000 (128 initial), gems `2 × 3 000` (256 initial), projectiles `max(1 024, 3 000)` (128 initial), growth chunk 32; snapshot caps 2 000 enemies / 500 gems (09, 10).
- `src/data/spawnSchedule.rules.ts` — `COMPOSITION_BANDS` (4 bands of `{ fromMs, entries: { archetype, weight }[] }`).
- `src/data/timeline.rules.ts` — `EVENT_PLACEMENTS` (6 entries of `{ kind, fraction, fromStage, baseCount, archetype }`). `TimelineEvent = { kind: "rush" | "ring" | "swarm" | "miniBoss", startMs, count, archetype: RegularArchetype | "elite" | "mix" }`.
- `src/data/pacing.config.ts` — `BOSS_FIGHT_MODEL_SECONDS = 45`, `MODEL_KILL_SHARE = 1`: read only by pacing tests, never by the game.
- Runtime state: `StageClockState` (`src/types/stages.ts:28-36`); `FeaturedType = { archetype, entryMs }`; bolt buffers (typed arrays of capacity 200); crowd buffers (typed arrays of capacity 3 000 + a 65 536-cell head array).

## Inputs and outputs

In:
- From the run setup (RunScene `create`): stage number, difficulty, the run's seeded `spawn` RNG stream (01/09), world bounds, camera (`worldView` for spawn edges and the crowd grid; scale mode RESIZE at zoom 1, so the view is the canvas size), resume snapshot fields (stage time, phase, boss index, bosses killed, `spawnedRegular`, `firedEventCount`, `forcedEntryCount`, enemies, arena centre). `src/game/scenes/RunScene.ts:470-488`, `src/game/scenes/RunScene.ts:576-606`
- Per frame: `effectiveDelta` (frame delta × DEV speed × blink time scale) to the enemy pool, bolts, abilities, boss director and stage director; hero position = the hero container. `src/game/scenes/RunScene.ts:1209-1245`
- From hero combat (02): `Enemy.applyDamage / Boss.applyDamage` (projectiles, melee cleave, active and special skills), `Enemy.freeze()` (hit effects), `Enemy.applyKnockback()` (sword), `poisonedUntilMs` and `wardHitMs` markers (active skills; reset on spawn).
- From stage looks (05): the obstacle field and the arena obstacle link (`closeArena` / `openArena`).
- DEV commands: `cmd:debug-spawn-type`, `cmd:debug-spawn-crowd`, `cmd:debug-feature-override`, `cmd:debug-jump-to-time`, `cmd:debug-trigger-victory`, `cmd:debug-set-speed` (`src/types/events.ts:241`, `src/types/events.ts:258-277`).

Out:
- `run:stage-clock { stageTimeMs (whole seconds), display: "playing" | "bossWarning" | "bossFight", bossIndex }` → HUD timer and boss warning (06), DEV controls. `src/game/systems/StageDirector.ts:486`, `src/types/events.ts:55-61`
- `run:enemy-killed { x, y, xp }` per regular, elite and boss kill (splitter: xp 0); no consumer in the app (E2E tests only). `src/game/scenes/RunScene.ts:1681`, `src/game/scenes/RunScene.ts:1710`
- DEV: `run:dev-timings { separationMs, enemyLoopMs, physicsMs, frameMs, holdingEnemies }`, `run:dev-combat { ttkMsByType, killsPerMinute, damageTakenPerMinute, boltsAlive }`. `src/types/events.ts:69-88`
- Callbacks inside the scene: `onBossStart(bossIndex)`, `onVictory()` (StageDirector); hit listener (enemy/boss → lifesteal/freeze, 02); attacker listener (→ `onEnemyContact`); ability listener (`"shot" | "blast"`); bolt `onHeroHit(damage)`; blast `onHeroBlast(damage)`; `player.takeDamage`. Kills feed: kill counter and kill gold (`run:run-counters`, 06), XP gems (04), `GearDropSystem.tryDropFromEnemy` (04), boss and mini chests (04), skill chests after boss 1 and 2 (04), active-skill kill hooks (02).
- Snapshot reads (09): every alive enemy `{ archetypeId, isElite, x, y, hp }` (+ `xpValue`, `goldValue` for a splitter copy), every alive boss `{ x, y, hp }`, arena centre, clock, cursors.
- Server contract (08): the server holds byte-identical copies of `enemies.config.ts`, `enemyTypes.config.ts`, `enemyBehaviour.rules.ts`, `enemyBolts.rules.ts`, `crowd.config.ts`, `crowdSeparation.rules.ts`, `eventShapes.rules.ts`, `featuredTypes.rules.ts`, `pacing.config.ts`, `spawnSchedule.rules.ts`, `spawnView.rules.ts`, `arena.rules.ts`, `stageClock.rules.ts`, `timeline.rules.ts`, `obstacleCollision.rules.ts`, `stages.config.ts` (synced by `server/scripts/sync-shared.mjs`). Its run limits use `scheduledSpawnsBy + eventEnemiesBy` (max regular kills), `miniBossesBy` (mini chests), `bossesReachedBy`, `compositionAt` and the stats table (best XP/gold value), `goldTimeScale` (kill-gold cap). Any change to the schedule, timeline, featured types or stats changes what the server accepts. `src/data/runLimits.ts:45-133`

## Timings and order

Frame order (main run loop, `RunScene.update`, after Phaser's Arcade step):
1. Arcade world update (scene UPDATE event, before `RunScene.update`): bodies integrate the velocities set last frame; overlap callbacks run: projectile × enemy, projectile × boss, hero × enemy (touch/swing), hero × boss (touch). Kills from projectiles happen here.
2. `player.move` (02), then `arena.constrain` (hero, bosses).
3. `enemies.update(effectiveDelta, hero)`: crowd separation for all alive enemies → for each pool slot in order: `trackTarget` (velocity, attack state) → `onEnemyContact` if attacking → shaman/bomber ability step (bolt fired / blast resolved immediately) → `enemy.update` (charge timer, knockback slide, freeze, hit flash, bomber flash, shield arc). `src/game/pools/EnemyPool.ts:134-204`
4. `bolts.update` (move, expire, first hero hit → raw damage).
5. `abilities.update`: queued splitter copies spawn (stats at the floored stage time); blast rings and sparks age.
6. Projectiles, skills, effects, XP, drops (02/04) … `bossDir.update` (bosses chase, chests open), `arena.constrain` again.
7. `stageDir.update`: clock advance → boss start (vanish all, clear bolts/splits, close arena, spawn boss) **or** stream spawns then timeline events; then the clock emit.
8. Stage look update (obstacle fades), then `playerHurtCooldownMs` and the touch window tick by `simDelta` (not slowed by the blink time scale), HUD emits, hero death check.
9. POST_UPDATE: Arcade writes the body moves back to the sprites, then `resolveObstaclesAfterStep` pushes every alive enemy out of obstacles and steers it.

Consequences: AI reads sprite positions from before this frame's body movement is written back (one physics step behind); enemies spawned in step 7 are first tracked next frame (zero velocity until then) but are pushed out of obstacles in step 9 of the same frame; splitter copies spawned in step 5 are tracked next frame.

Event orders that matter:
- Spawn RNG draw order: stream draw = edge (2) → archetype (1) → group size (1, swarmer only); mini-boss = edge (2); rush = side, shift (2) then one per mix slot (none: runner); swarm = side, shift, rotation (3) then one per slot; ring = one per slot only; nothing is drawn for a spawn that cannot happen (pool full / no room).
- Boss start: clock snaps to the boss time → stream counter jumps → events up to the boss time consumed → clock emitted → enemies vanish → bolts and splits cleared → arena closes → boss spawns.
- Boss kill: kill counted → chest (stage time = kill time) → skill chest → XP gem → gold → `run:enemy-killed` → arena opens (obstacles return, loot pushed out) → clock resumes (`"playing"`) or victory.
- Enemy kill: burst → kills → skill hook → split or gold/gem/drop → elite mini chest → `run:enemy-killed` → death clip (1 000 ms) → release. **Changed by 034:** the order now ends corpse spawned (clip plays on the corpse) → `enemy.die()` frees the slot at once; there is no release after the clip on the enemy.
- Featured entries are forced on the first stream draws at or after their entry time, one per draw, in entry-time order.
- Within a frame, the shaman fire check runs after its movement, the bomber's priming check after its movement; the blast resolves in the same call.

## Edge cases

- **Pool full**: stream spawns due now are dropped (`spawned` jumps to `dueTotal`); events spawn only `min(count, freeSlots)` and use the first positions of the shape (a partial ring is an arc from angle 0, not a spread subset); a mini-boss with no room is lost with its chest; splitter copies and swarmer members beyond capacity are skipped. `src/game/systems/StageDirector.ts:305-316`, `src/game/systems/StageDirector.ts:344-345`
- **Swarmer runs ahead**: a group uses its whole size of schedule slots, so `spawned` can exceed `dueTotal`; the stream then waits until the schedule catches up.
- **Boss minute ties**: events at exactly a boss time are consumed, not fired (`<=`). Mini-bosses never land in `[boss − 20 000, boss]`; a moved one starts 1 000 ms after the boss time. No mini-boss starts at or after `L − 20 000` (880 000).
- **Victory**: the clock phase stays `"bossFight"` and the display stays `"bossFight"`.
- **Clock end**: `advanceClock` clamps at L, and L is the third boss time, so the third boss always stops the clock; a DEV jump can pass at most bosses 1–2 (targets ≤ L − 1), so the final boss is always fought; a jumped run can win with fewer than 3 `bossesKilled`.
- **Resume into a dead boss fight**: a snapshot taken during victory collection still says `bossFight`; the boss is not respawned and `notifyBossKilled` ends in victory (or resumes play for an earlier boss).
- **Hero on top of an enemy** (`distSq < 1`): direction and attack aim keep their last values; coincident crowd neighbours separate along x by index; keep-out skips a zero distance.
- **Frozen enemies**: keep their attack state but deal no touch or swing damage; a frozen bomber can still enter priming (countdown waits); a frozen shaman's timer does not advance.
- **Knocked-back enemies**: no chase or attack, but their body can still touch-hit the hero; a knockback on a frozen enemy is ignored.
- **Rush enemies** do not attack while charging and can overshoot the hero; they are never clamped to the world.
- **Spawn points outside the world**: rush lines, swarm clusters and the 220 px push-out are not clamped, so near a world edge enemies can appear outside `[−1500, 1500]` and walk in (no world-bound collision; obstacle push-out ignores points outside the field).
  - **Changed by 034:** no longer true; rush lines, swarm clusters, splitter copies and the push-out are clamped to `[−1452, 1452]`.
- **Ring near a world edge**: ring points are clamped per axis to `[−1452, 1452]`, so part of the ring collapses onto the clamp line (enemies stacked, then separated by the crowd push).
- **Very large screens**: the crowd grid is capped at 256 cells per axis (30 px), so a view wider/taller than 7 488 px leaves the far enemies without separation.
- **Bolts**: only the lowest-slot bolt can hit per frame; others inside the radius hit on later frames. A full bolt pool silently skips shots.
- **Shield arc pool empty** (> 300 shieldbearers): no arc drawn, blocking unchanged.
- **Restore**: enemies saved inside a rock are pushed out on the first POST_UPDATE; a saved boss with a non-finite or ≤ 0 HP is replaced by a fresh boss; a splitter copy without saved rewards falls back to the table (1 XP, 2 gold).
- **Physics overlap with a dying enemy**: `die()` disables the body, and `onEnemyContact` returns for a dead enemy.

## Oddities

1. **Dying enemies are recycled mid-animation.** `ObjectPool.acquire` returns the first item with `alive === false`, and `die()` sets `alive = false` while the 1 000 ms death clip plays, so the next spawn can take a dying enemy and cut its death clip short. `spawn()` does not call `deathCleanup`, so the stale `animationcomplete` once-listener stays on the sprite and fires (with the new one) on that enemy's next death — a harmless double release. `freeSlots()` also counts dying enemies as free. Decide whether Unity keeps the cut-short death. `src/game/pools/ObjectPool.ts:85-94`, `src/game/entities/Enemy.ts:310-356`, `src/game/entities/Enemy.ts:610-616`
   **Changed by 034:** fixed. Dying enemies are no longer handed out again; the death clip plays on a separate corpse, and the stale `animationcomplete` double release is gone. Corpses freeze during the hero's death phase (the Unity plan lets them finish on real time); corpse cap 1,024 in the browser, 4,096 in the Unity plan.
2. **Axe frame window off by one versus the comment.** The comment says "0-indexed frames 3–6", but Phaser 4's `AnimationFrame.index` is 1-based (`node_modules/phaser/src/animations/Animation.js:402`), so the damage window is sheet frames 2–5 (0-indexed), i.e. 100–300 ms into each 500 ms swing. `src/game/entities/Enemy.ts:52-55`, `src/game/entities/Enemy.ts:287-290`
3. **Hold rule shipped off**: `HOLD_ENABLED = false` makes the blocker/slide/wedge code, `isHolding`, `canHold`, `holdAllowed` and the hold feedback dead in the game (tests still exercise it). `src/data/crowd.config.ts:56`
4. **"Defense" that is never applied** (corrected in verification; was "does not exist"): comments say touch/swing/bolt damage "skips the defense". ~~there is no defense stat~~ The hero does have a `def` stat (`Player.def`, filled from gear and passives, only sent out in `run:stats-changed` for the stats panels), but nothing in the run reads it: `Player.takeDamage` subtracts the raw amount for every source. `src/game/scenes/RunScene.ts:1546-1549`, `src/game/entities/Player.ts:346-352`, `src/game/entities/Player.ts:78`, `src/game/scenes/RunScene.ts:2098` **Changed by 036:** fixed in the browser: every hit on the hero (enemy touch, axe swing, boss touch, shaman bolt, bomber blast) goes through `damageTaken(raw, def)` in `src/data/heroCombat.rules.ts` (`max(1, round(raw × 100 / (100 + def)))`, `DEFENSE_K = 100`), then `Player.takeDamage`.
5. **Boss death burst toggle never used**: `BossDirector.setParticlesEnabled` says RunScene's low-FPS guard toggles it, but nothing calls it; the burst always plays. `src/game/systems/BossDirector.ts:230-234`
6. **Unused helpers**: `isTypeActive` (featured types) and `aliveBolts` (bolt rules) are never called by the game; `pacing.config.ts` is test-only; the elite's table HP is never used. `src/data/featuredTypes.rules.ts:70-81`, `src/data/enemyBolts.rules.ts:89-93`, `src/data/pacing.config.ts:1-12`
7. **`run:enemy-killed` has no app consumer** (only Cypress waits on it); it is still emitted for every kill.
8. **Arena clamp is one step early for bosses**: the boss is clamped in `RunScene.update`, but Arcade adds the frame's body movement to the sprite in POST_UPDATE afterwards, so a boss can sit up to one physics step outside 340 px at render time (corrected next frame). The hero is exact: it moves by setting its container position directly, so the clamp holds. `src/game/systems/ArenaSystem.ts:130-164`
9. **Bosses ignore everything the crowd obeys**: no separation, keep-out ring or obstacle collision (obstacles inside the arena are switched off, so it rarely matters); the `"boss"` entries of `ENEMY_TRAITS` and `ARCHETYPE_MASS` are never read for a real boss. `src/game/entities/Boss.ts:148-160`
10. **Restored enemies are re-scaled to the snapshot time**: a grunt spawned at 1:00 and restored at 5:00 gets 5:00 damage and speed and a 5:00 max HP (saved HP clamped to it); rush charge, bomber priming, shaman timer, freeze and knockback are lost. `src/game/scenes/RunScene.ts:886-913`  **Changed by 038:** the save keeps each regular enemy's `maxHp`, `damage` and `moveSpeed` and a resume restores them with no re-scaling (saved HP is still clamped to the max); bosses save nothing new; a save written before 038 is re-scaled as before.
11. **Composition band weights**: the last band sums to 90 (others 100); harmless because weights are relative, but brute's share is 20/90.
12. **Spawn points can leave the world** (rush, swarm, the 220 px push-out after clamping), and nothing keeps enemies inside the world. `src/data/eventShapes.rules.ts:54-128`, `src/game/systems/StageDirector.ts:531-543`
    **Changed by 034:** fixed; every spawn path is clamped 48 px inside the map.
13. **The stage director mixes floored and unfloored stage time**: it scales stats and picks types with the fractional clock, while splitter copies and kill gold use the floored `stageTimeMs`. Sub-millisecond, but visible in exact-match tests.
14. **Shaman keeps firing while knocked back**, and a bomber starts priming while frozen (only the countdown checks freeze). `src/game/pools/EnemyPool.ts:207-220`, `src/data/enemyBehaviour.rules.ts:80-87`
15. **`Player.getWorldPosition()` allocates a new object per call** and is called every frame by the scene and by `BossDirector.update` (perf note for 10). `src/game/entities/Player.ts:489-491`, `src/game/systems/BossDirector.ts:239`
16. **Comment drift in `bossSpawnPoint`**: it says the boss stands "on the side of the arena centre away from the hero", but the code places it 280 px from the hero toward the centre (it can pass the centre when the hero is near it). `src/data/arena.rules.ts:60-80`
17. **Recycled enemies can spawn one stale physics step off their spawn point** (added in verification; read from the Arcade source, not observed in play). A disabled body is skipped by Arcade's `preUpdate`/`postUpdate`, so it keeps `position − prevFrame` from the last step of its previous life. Every spawn happens in `RunScene.update` (after the world step); `spawn()` only sets the sprite position and `body.enable = true`, so the same frame's `postUpdate` adds that stale delta (about one frame of its old velocity, a few px) to the new sprite before the obstacle pass. A Unity port does not need to copy this. `node_modules/phaser/src/physics/arcade/Body.js:1126-1155`, `node_modules/phaser/src/physics/arcade/Body.js:1241-1281`, `node_modules/phaser/src/physics/arcade/World.js:964-968`, `src/game/entities/Enemy.ts:341-355`

## Files covered

- src/data/enemies.config.ts
- src/data/enemyTypes.config.ts
- src/data/enemyBehaviour.rules.ts
- src/data/enemyBolts.rules.ts
- src/data/crowd.config.ts
- src/data/crowdSeparation.rules.ts
- src/data/eventShapes.rules.ts
- src/data/featuredTypes.rules.ts
- src/data/pacing.config.ts
- src/data/spawnSchedule.rules.ts
- src/data/spawnView.rules.ts
- src/data/arena.rules.ts
- src/data/stageClock.rules.ts
- src/data/timeline.rules.ts
- src/data/obstacleCollision.rules.ts
- src/game/entities/Enemy.ts
- src/game/entities/Boss.ts
- src/game/systems/EnemyAbilitySystem.ts
- src/game/systems/EnemyBoltSystem.ts
- src/game/systems/BossDirector.ts
- src/game/systems/ArenaSystem.ts
- src/game/systems/StageDirector.ts
- src/game/pools/EnemyPool.ts
- src/game/pools/ShieldArcPool.ts
- src/game/pools/ObjectPool.ts
- src/game/util/touchDamage.ts
