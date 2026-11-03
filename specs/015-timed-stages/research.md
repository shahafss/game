# Research: Timed Stages

Decisions for [spec.md](spec.md). Code references are to `dev` after feature 014. "L" is the stage length in ms (`stageLengthMs`, 900,000 on every stage). "t" is stage time in ms.

## R1. Stage length, boss minutes and the stage clock

**Decision**:
- `stages.config.ts` gets these rules, and `StageConfig.waveCount` becomes `stageLengthMs`:
  - `stageLengthMs(stageNumber) = STAGE_LENGTH_MS` (900,000).
  - `bossTimesMs(stageNumber) = [L/3, 2L/3, L]`, so `BOSS_COUNT = 3`.
  - `bossesReachedBy(stageNumber, t)` is the number of boss times ≤ t.
- `waveCountForStage` is removed.
- `stageClock.rules.ts` holds a small pure state machine, `StageClockState`:
  - Fields: `stageTimeMs`, `phase: "playing" | "bossFight"`, `bossIndex` (0 = none yet, 1–3 = current or last boss), `bossesKilled`.
  - `advanceClock(state, deltaMs, stage)`: stage time grows only in `playing`. When it would cross the next boss time, it stops exactly on that time and returns `"bossStart"`. The caller starts the boss phase.
  - `onBossKilled(state)`: increments `bossesKilled` and goes back to `playing`, or returns `"victory"` after boss 3.
  - `clockDisplay(state, stage)` returns `"playing" | "bossWarning" | "bossFight"`, with `BOSS_WARNING_MS = 10_000` (FR-031).
  - `jumpTo(state, t, stage)`: dev only. It sets the stage time and marks earlier bosses as passed for the timer, so `bossIndex` moves past them while `bossesKilled` stays the same (FR-047).
- The scene's pause reasons (menu, level-up, connection) already stop `RunScene.update`, so stage time stops with them (FR-003). The victory collect phase runs after the final boss, so stage time does not advance there either (the clock is in `bossFight`/done).

**Rationale**: one pure clock gives the game, the snapshot and the server tests the same boss minutes, and the server can replay it.

**Alternatives**: counting stage time in `RunScene` (`runElapsedMs`) next to the wave spawner. The boss pause would then be ad hoc, and nothing could test it outside Phaser.

## R2. Enemy strength, speed and gold by stage time

**Decision**: `waves.config.ts` is renamed to `enemies.config.ts`.
- It keeps `EnemyArchetype`, `RegularArchetype`, `ENEMY_ARCHETYPE_STATS`, `ENEMY_HP_MULTIPLIER`, `ENEMY_START_STAGE` and the per-stage scales: `stageHpScale`, `stageDamageScale`, `stageSpeedMultiplier` and `stageCountMultiplier` (with `STAGE_COUNT_*`).
- The wave growth is replaced by fraction-of-stage growth, where `f = t / L` (clamped to 0..1):
  - `TIME_HP_DAMAGE_RISE = 1.15^9` (≈ 3.518, today's stage-1 rise from wave 1 to wave 10), so `hpDamageTimeScale(f) = 3.518^f`.
  - `TIME_SPEED_RISE = 1.05^9` (≈ 1.551), so `speedTimeScale(f) = 1.551^f`.
  - `TIME_GOLD_RISE = 1.08^9` (≈ 1.999), so `goldTimeScale(f) = 1.999^f` (FR-009).
- `scaleEnemyStats(archetype, stageTimeMs, stageNumber)`. At t = 0 it equals today's wave 1, so 014's 3 / 6 hit targets hold (`combatBalance.rules.ts` uses t = 0).
- Bosses: `bossStats(bossIndex, stageNumber, difficulty) = scaleEnemyStats("boss", bossTimesMs[k−1], s)`. On hard, HP is multiplied by `HARD_BOSS_HP_MULTIPLIER = 2.0` and damage by `HARD_BOSS_DAMAGE_MULTIPLIER = 1.5`. Boss 1 is therefore ×1.52 the base, boss 3 ×3.52 (FR-015, FR-016).
- Mini-boss: the `elite` archetype at its spawn time (the visual of today's elite: tint and ×1.5 scale).
- `goldForKill(goldValue, stageTimeMs, goldBonus)` in `loot.rules.ts`.

**Rationale**: the spec fixes ×3.5 HP/damage and ×2 gold on every stage. An exponential in f keeps today's curve shape over the stage.

## R3. Spawn schedule

**Decision**: `spawnSchedule.rules.ts`.
- **Rate**: `rate(t) = BASE_SPAWN_RATE × stageCountMultiplier(s) × density(d) × (1 + SPAWN_RATE_GROWTH × f)` enemies per second, where:
  - `BASE_SPAWN_RATE = 1.2`
  - `SPAWN_RATE_GROWTH = 2` (×3 at 15:00)
  - `density(normal) = 1` and `density(hard) = HARD_DENSITY = 2.5` (FR-017)
- **Count**: `scheduledSpawnsBy(s, d, t) = floor(BASE × m(s) × density × (T + G × T² / (2 × Ls)))`, where T is t in seconds and Ls is L in seconds. It is closed form and O(1).
- **Full-run counts**: stage 1 normal gives 2,160 regular enemies, stage 39+ 5,400, and hard 2.5× those.
- **Spawner**: each frame the `StageDirector` spawns up to `MAX_BATCH = 5` while `spawnedRegular < scheduledSpawnsBy(t)`. When the cap is full, the scheduled spawn is **skipped**: the counter advances and nothing is queued. A skipped spawn draws nothing from the `spawn` stream, so the draw order stays fixed. When the next 5 do not fit, it skips forward to `scheduledSpawnsBy(t)`, so no backlog builds up.
- **Mix**: `compositionAt(s, t)` uses today's weights with time thresholds instead of waves:
  - `< 60 s`: grunt 100
  - `< 180 s`: grunt 70 / runner 30
  - `< 360 s`: grunt 55 / runner 30 / brute 15
  - else: grunt 40 / runner 30 / brute 20 / caster 10
  - Types are filtered by `ENEMY_START_STAGE`.
  - The elite is removed from the mix (FR-008).
- **Spawn position**: today's `pickEdgeSpawnPoint` (camera edge + margin, at least 220 px from the hero), drawn from the `spawn` stream.
- **Removed**: `buildWaveDefinition`, `effectiveWaveDefinition`, `BREAK_DURATION_MS`, the `HARD_*` wave multipliers, `spawnBatchSize` (replaced by the counter rule) and `SPAWN_INTERVAL_FLOOR_MS`.

**Rationale**: a closed-form N(t) is the same number on the game and the server, needs no table and gives the limits for free (R7). A linear rise of the rate gives the "denser as minutes pass" feel.

**Alternatives**: a per-second rate table (more data, the same result); waves without breaks (keeps wave concepts the spec removes).

## R4. Timeline events

**Decision**: `timeline.rules.ts`.
- `stageTimeline(stageNumber, difficulty): readonly TimelineEvent[]` is sorted by `startMs` and memoized per (stage, difficulty).
- `TimelineEvent = { kind: "rush" | "ring" | "swarm" | "miniBoss", startMs, count, archetype: RegularArchetype | "elite" | "mix" }`. The kind is an open string union, so feature 016 can add kinds.
- The stage is cut into 3 **segments** (between boss minutes, 300 s each). Segment `k` (0..2) gets:
  - **Mini-bosses** (one series over the whole stage, not per segment; plan review round 2):
    - The interval is `miniBossIntervalSec(s) = round(90 − 30 × (s − 1) / 49)` seconds: 90 s on stage 1, 60 s on stage 50.
    - The first mini-boss comes at `round(2/3 × interval)`. Each next one comes one interval after the previous one.
    - A mini-boss that would fall in a boss quiet window `[bossTime − 20 s, bossTime]` moves to `bossTime + 1 s`, and the series continues from there.
    - The series stops before `L − 20 s`.
    - The gap between two mini-bosses is always between 60 and 120 s of stage time, also across a boss minute (FR-020, FR-021).
    - `count = 1` on both difficulties.
  - **Other events**: placed at fixed fractions of the segment, unlocked by stage:

    | Event | Fraction | From stage |
    |---|---|---|
    | swarm | 0.25 | 1 |
    | rush | 0.45 | 1 |
    | ring | 0.75 | 1 |
    | second swarm | 0.60 | 10 |
    | second rush | 0.15 | 25 |
    | second ring | 0.88 | 40 |

    The latest fraction, 0.88 (264 s), is before 280 s, so every event respects the 20-s rule.
  - **Size**: `round(base × stageCountMultiplier(s) × (1 + 0.5 × k) × density(d))`, with bases swarm 24, rush 16 and ring 20.
  - **Archetypes**: rush uses runners, ring and swarm use `"mix"` (the stream's composition at that time), and the mini-boss uses `elite`.
- **Shapes**: pure functions in `eventShapes.rules.ts` (Principle IX). They write into caller-allocated buffers, and their positions and directions come from the run's `spawn` stream.
  - A rush is a line of `count` enemies, 40 px apart, perpendicular to a random side, starting just outside the camera view and moving toward the hero's position at spawn.
  - A ring is `count` enemies evenly spaced on a circle of radius `RING_RADIUS_PX = 360` around the hero, clamped to the world.
  - A swarm is a cluster of radius 80 px just outside a random camera edge.
  - A mini-boss uses an edge spawn point.
  - Rush enemies move on the line's shared heading (toward the hero's position at spawn) for `RUSH_CHARGE_MS = 4_000`, so the line crosses the field, then chase (plan review W6). Ring and swarm enemies chase at once.
- **Counting helpers** (shared with R7): `eventEnemiesBy(s, d, t)` (sum of the counts of non-mini-boss events with `startMs ≤ t`) and `miniBossesBy(s, d, t)`.
- **Cursor**: the director keeps `firedEventCount`. Every frame it fires events with `startMs ≤ t` from the cursor on. An event that does not fit under the cap spawns what fits; the rest is skipped (spec Edge Cases).

**Table (FR-023)**, normal difficulty; hard multiplies every count except mini-bosses by 2.5:

| Stage | Count mult. | Mini-boss interval / per run | Events per segment | Swarm size seg 0/1/2 | Rush size | Ring size |
|---|---|---|---|---|---|---|
| 1 | 1.00 | 90 s / 10 | swarm, rush, ring (3) | 24 / 36 / 48 | 16 / 24 / 32 | 20 / 30 / 40 |
| 10 | 1.36 | 84 s / 10 | + 2nd swarm (4) | 33 / 49 / 65 | 22 / 33 / 44 | 27 / 41 / 54 |
| 20 | 1.76 | 78 s / 11 | 4 | 42 / 63 / 84 | 28 / 42 / 56 | 35 / 53 / 70 |
| 30 | 2.16 | 72 s / 12 | + 2nd rush (5) | 52 / 78 / 104 | 35 / 52 / 69 | 43 / 65 / 86 |
| 40 | 2.50 | 66 s / 13 | + 2nd ring (6) | 60 / 90 / 120 | 40 / 60 / 80 | 50 / 75 / 100 |
| 50 | 2.50 | 60 s / 14 | 6 | 60 / 90 / 120 | 40 / 60 / 80 | 50 / 75 / 100 |

Stage 50 grows over stage 40 through the shorter mini-boss interval and the per-stage HP/damage growth. SC-002 holds: stage 1 has 10 mini-bosses and 9 other events.

Stage-1 mini-boss times (s): 60, 150, 240, 330, 420, 510, 601 (moved out of the quiet window before 10:00), 691, 781, 871. The largest gap on any of the six table stages is 93 s, on stage 20 (208 → 301).

**Rationale**: fixed fractions per segment give a deterministic timeline that is easy to test. Unlocking by stage keeps later stages richer without hand-authoring anything (FR-018, FR-023).

## R5. Boss phase and arena

**Decision**:
- At a boss start the `StageDirector` does the following:
  1. `EnemyPool.vanishAll()` releases every alive or dying enemy with **no** callbacks: no XP, gold, kill, drop or chest. There are no enemy projectiles in the game today (casters do not shoot), so there is nothing else to clear (spec Assumptions).
  2. `ArenaSystem.close(centre)` sets the centre to `arenaCentre(heroPos, WORLD_MIN, WORLD_MAX, ARENA_RADIUS_PX)`, which clamps it inside the world. The wall closes with a short tween.
  3. `BossDirector.spawnBoss(bossIndex)` spawns the boss at `ARENA_RADIUS_PX × 0.7` from the hero on the side away from the hero, inside the arena.
- `ARENA_RADIUS_PX = 400` (about one portrait screen height at the current zoom).
- Every frame, `clampToCircle` keeps the hero's container inside `radius − heroRadius`, and the boss's sprite inside `radius − bossRadius`.
- Gems, gold, gear drops and chests are not clamped. Gems keep homing (FR-012).
- On the boss's death: `ArenaSystem.open()`, the chest drops (as today), and the clock goes back to `playing`. On boss 3 the existing `handleVictory` → `VictoryCollector` takes over.
- Hard: one boss per boss minute (FR-015). `BOSS_POOL_CAPACITY` stays 5.

## R6. Chests: boss chests by boss index, mini-boss small chests

**Decision**:
- **Boss chest**: `rollChestLoot(bossIndex, rng, scales, stageNumber, forceGear)`. It reads the boss index where today's wave number was read: `chestTier = BOSS_CHEST_TIER_STEP × bossIndex` (10 / 20 / 30) for gold (`20 + chestTier × 8 + rng × 20`, ×3), diamonds (`max(1, floor(chestTier × 0.5 + rng × 3))`) and `chestGearChance(bossIndex) = min(1, 0.25 + 0.25 × (bossIndex − 1))`.
  - The chest's material chance is `chestMaterialChance(scales, kind, bossTimeMs)`. With one boss per minute, the divisor is gone.
  - The draw order is unchanged (feature 013/014 goldens are regenerated where `wave` → `bossIndex` changes the value, with the reason stated).
  - Both the game (`BossDirector`) and the server pass `bossIndex = chestIndex + 1`. Boss chests have their own index counter, so in a normal run that is the boss's number. A developer chest continues the counter (contracts/api.md).
  - This keeps today's range from the first boss chest (wave 10) to the last of the longest stage (wave 30) (FR-045).
- **Mini-boss small chest**: `rollMiniChestLoot(stageTimeMs, rng, scales, stageNumber, difficulty)`. Draw order:
  1. Gear chance: hit below `gearDropChance(true, difficulty, stageNumber)`, which is 5% × hard's factor.
  2. Base and rarity, always drawn, using the stage's **elite** odds.
  3. Gold: `round((5 + rng × 10) × goldTimeScale(f) × 2)`, a small share of a boss chest (stage 1: about 20–40 gold against 330 for boss 1's chest).
  4. Diamonds: `rng < 0.25 ? 1 : 0`.
  5. One material: a single draw against the summed chance of scroll, stone and purity at `killWeight("elite", t) × scales`. A hit picks the kind by the ratio of the three, then rolls the scroll rank when the kind is a scroll.
  - It never rolls drop options (014: those are boss chests only).
  - Seeded from `deriveSeed(runSeed, "miniChest:" + index)`.
- **Claim kinds**: a mini-boss kill drops a small chest (the `Chest` entity with a smaller scale and a `kind: "boss" | "mini"` field). It is claimed as the new kind **`miniChest`** with its own index counter (`nextMiniChestIndex`).
  - The `elite` drop kind, claim kind, `nextEliteDropIndex` and `GEAR_DROP_CHANCE_ELITE` as a kill drop are removed (FR-022 replaces it). The constant stays as the small chest's gear chance.
  - A mini-boss kill rolls no per-kill gear or material: its chest is its loot.
- **Chest pool**: `CHEST_POOL_CAPACITY` becomes 20 (up to 12 small chests + 3 boss chests can lie around).

## R7. Server limits (end report and claims)

**Decision**: `runLimits.ts` is rewritten on time:
- `TIMING_TOLERANCE` becomes `STAGE_TIME_TOLERANCE = { ratio: 1.02, flatMs: 3_000 }`: stage time may exceed the server's wall time since the start by at most 2% + 3 s.
  - `maxStageTimeFor(elapsedMs) = elapsedMs × 1.02 + 3000`. The game's stage time only runs while the game runs, so honest runs are always below the wall time.
- `maxRegularKillsBy(s, d, t) = scheduledSpawnsBy(s, d, t) + eventEnemiesBy(s, d, t)`.
- `maxKillGold(s, d, t)` is the sum of:
  - regular kills × the best gold value of `compositionAt(s, t)` × `goldTimeScale(t)`
  - `miniBossesBy` × elite gold × `goldTimeScale(t)`
  - `bossesReachedBy` × boss gold × `goldTimeScale(L)`
  - The total is multiplied by `GOLD_TOLERANCE` (1.25). It is an upper bound because the scales and the mix are monotone in t.
- `maxGearDrops(s, d, t) = dropLimit(maxRegularKillsBy, gearDropChance(false, d, s))`.
- `maxScrollDrops`, `maxStoneDrops` and `maxPurityDrops` use the same kills at the best chance of `compositionAt(s, t)` at `t` (mean + 4σ + 3, as today).
- `maxMiniChests(s, d, t) = miniBossesBy(s, d, t)` and `maxBossChests(s, t) = bossesReachedBy(s, t)`.
- **End report** (`end-caps.ts`, `capEndReport(stageId, difficulty, {outcome, stageTimeMs, bossesKilled, killGold}, elapsedMs, goldBonus)`):
  1. `stageTimeMs > L` → cut to L (`end_rule`, `stage_time_beyond_stage`).
  2. `stageTimeMs > maxStageTimeFor(elapsedMs)` → cut (`duration`, `stage_time_not_reachable`).
  3. `bossesKilled > bossesReachedBy(stageTimeMs)` → cut (`end_rule`, `bosses_over_reached`).
  4. A victory needs `stageTimeMs ≥ L` **and** `bossesKilled = BOSS_COUNT`; otherwise it becomes a death, flagged once (`victory_before_stage_end` / `victory_without_bosses`) (FR-036).
  5. Gold is capped at `floor(maxKillGold(t) × (1 + goldBonus))` (`kill_gold_over_limit`).
- **Dev runs** skip rules 2–5 (as today's dev runs skip the duration, victory and gold limits) but keep rule 1 and `bossesKilled ≤ 3`. That is gate decision 1.
- **Claims** (`claims.service.ts`): every claim carries `stageTimeMs`.
  - A claim on an ended run with `stageTimeMs > result.stageTimeMs` is refused (`stage_time_above_result`).
  - `stageTimeMs > L` is refused (`stage_time_beyond_stage`).
  - `stageTimeMs > maxStageTimeFor(elapsed)` is refused (`stage_time_not_reachable`).
  - Per kind: `gear` / `scroll` / `stone` / `purity` need index < the limit above. A `chest` needs index < `maxBossChests` (`chest_index_over_bosses`); a `miniChest` needs index < `maxMiniChests` (`mini_chest_index_over_limit`).
  - The per-wave `findChestRefusal` (`chests_over_bosses`) is removed: the index rule covers it now that each boss minute has one boss.
  - A dev run's **boss** chest with `index ≥ bossesReachedBy(stageTimeMs)` is a developer chest and rolls with `forceGear` (replaces "dev chest on a wave without a boss", feature 013 R13). Dev runs skip the limits as today.
- `runs.service.ts`: the claims-above-report flag compares `claim.stageTimeMs > stageTimeMs` (`claims_above_stage_time`).

**Rationale**: every limit is a pure function of (stage, difficulty, t), so the server checks exactly the schedule the game plays (II, IX). Kill-limited spawns (the cap) only lower the honest numbers.

## R8. Hero XP per minute

**Decision**:
- `heroXpForRun(stageTimeMs, victory) = round(HERO_XP_PER_STAGE_MINUTE × stageTimeMs / 60_000) × (victory ? 2 : 1)`. It no longer depends on the stage: today's XP per second (50 per 22 s on stage 1, scaled by wave length) is already the same on every stage.
- `HERO_XP_PER_STAGE_MINUTE` is fitted in T012 so that the time-based frontier model (R9) gives 014's anchors within ±10%: level 10 at about 40 min, 25 at about 12 h, 50 at about 60 h. The starting value is 50 × 60 / 22 ≈ 136.4 corrected by the model's wall/stage time ratio (boss fights add wall time), expected about 150.
- `HERO_XP_PER_WAVE` is removed. The replay factor is unchanged.
- The server calls `heroXpForRun(accepted.stageTimeMs, isVictory) × xpFactor`. `ResumeRunModal`'s surrender sends the snapshot's `stageTimeMs`.

## R9. Pacing model, materials and gear

**Decision**:
- **Baseline first** (T002): before any rule changes, a test helper computes today's per-hour values from today's model on stages 1, 10, 20, 30, 40 and 50, and pins them in `tests/unit/data/fixtures/pacingBaseline.ts`, which becomes the reference for SC-007. The values are:
  - scrolls/h, stones/h and purity/h (normal, full rate)
  - hero XP/h
  - gear items/h by tier
  - minutes to the first Low scroll on stage 1
  - the 013 day-anchors
- **Time-based frontier model** (`frontierModel.ts` rewritten):
  - 50% of frontier runs are won; a lost run's death time is uniform over 0..L.
  - A won run is L of stage time + 3 boss fights. A lost run counts the bosses reached before death, and the fight it died in counts as half.
  - The wall time of a boss fight is `BOSS_FIGHT_MODEL_SECONDS = 45` (in `pacing.config.ts`, which drops `waveSeconds`).
  - **Kill rate assumption** (plan review round 2): the model assumes every scheduled enemy dies. In play, enemies alive at a boss minute vanish and spawns are skipped while the cap is full, so real kills, and with them materials, gear and kill gold per hour, can come out below the model. Hero XP is per minute and is not affected. The named constant `MODEL_KILL_SHARE = 1` in `pacing.config.ts` records the assumption. The Phase D play-test compares the kills shown on the result screen with `maxRegularKillsBy`; if the share is clearly below 1, the constant and the budget fit are adjusted in a fix task.
  - Kills: `maxRegularKillsBy` (every scheduled enemy killed) on the death time, half credit in the last minute. Chests: one per boss killed and one per mini-boss.
  - 1 h of play a day.
- **Material budget per minute** (FR-044):
  - `materialBudgetPerMinute(kind, s, d) = MATERIAL_BUDGET_PER_MINUTE_STAGE_1[kind] × materialBudgetCurve(s) × (hard ? 1.5 : 1)`.
  - A full run's budget is that × L in minutes, chests included.
  - The scales come from `expectedWeight(schedule)`: the integral of the spawn count over the mix weights with `killWeight(archetype, t) = weight × MATERIAL_TIME_RISE^f`, where `MATERIAL_TIME_RISE = 1.02^9` (today's stage-1 rise), plus mini-boss chests (elite weight) and boss chests (boss weight 2000). A Simpson sum over 1-s steps is computed once per run.
  - The constants `MATERIAL_BUDGET_PER_MINUTE_STAGE_1` (start value: 0.01303 × 60 / 22 ≈ 0.0355 for scrolls; stone and purity keep their ratios), `MATERIAL_CURVE_GAIN` and `MATERIAL_CURVE_LEVELLING` are refit in T013. The old curve absorbed the growing wave length; per minute it no longer has to.
  - The fit target: per-hour scrolls and stones on stages 1, 10, 20, 30, 40 and 50 within ±10% of the baseline, the first Low scroll in 45 min ±10%, and the 013 day-anchors within ±10%. The test also pins the fitted values within ±5%, as 013 did.
- **Gear**: `hardGearChanceFactor` is recomputed from the schedule (kills, mini chests and boss chests). Kill chances and rarity bands are unchanged (FR-046). `gearScarcity.spec.ts` reports gear per hour against the baseline as information (as in 013), and asserts that hard gives 1.5× normal's items.

## R10. Crowd separation

**Decision**:
- `crowd.config.ts`:
  - `ENEMY_CAP = 1_500` (provisional; Phase D stress test, FR-028)
  - `SEPARATION_SPACING = 0.35` (play-test, 0.25–0.5)
  - `SEPARATION_STRENGTH = 1.2` (the most push a full overlap can give, as a share of the enemy's move speed; above 1, so a push can cancel the inward chase and the crowd comes to rest outside the stop distance, plan review C1)
  - `ATTACK_EXIT_MARGIN_PX = 8` (hysteresis: an attacker leaves the attack state only beyond `STOP_DISTANCE + 8`)
  - `ARCHETYPE_MASS`: grunt 1, runner 1, caster 1, brute 3, elite 4, boss 10
  - `GRID_CELL_PX = 48`
  - `SNAPSHOT_MAX_REGULAR_ENEMIES = 2_000`
- `crowdSeparation.rules.ts` is pure, with no Phaser:
  - `createCrowdBuffers(capacity)` returns typed arrays allocated once: `x`, `y`, `radius`, `mass`, `speed`, `outX`, `outY`, plus the grid's `cellHead` and `next` as Int32Array.
  - `computeSeparation(buffers, count, heroX, heroY, spacing)`:
    1. Bucket the enemies into a uniform grid covering the camera view plus a margin. Enemies outside it get no push.
    2. For each enemy, look at its 3×3 cells. For every neighbour closer than `(rA + rB) × spacing`, add a push proportional to the overlap, split by mass (`mB / (mA + mB)`).
    3. Steering (FR-026): when a neighbour is ahead (dot of the offset with the direction to the hero > 0) and slower, add a sideways component (perpendicular to the heading; the side from the cross product's sign).
    4. Write the result to `outX/outY` (px/s), clamped to `SEPARATION_STRENGTH × speed`.
  - Soft (FR-025): the push is a velocity bias, not a hard constraint. It grows with overlap and reaches the chase speed only at a deep overlap, so enemies behind still squeeze a group tighter than the spacing.
  - `composeEnemyVelocity(dx, dy, distSq, speed, sepX, sepY, inAttack, out)` composes the velocity in one pure function, shared by `Enemy.trackTarget` and the tests. It writes the velocity and the next `inAttack` into `out`:
    - **Walk**: chase + separation.
    - **Attack** (entered at `distSq ≤ STOP_DISTANCE²`, left only beyond `(STOP_DISTANCE + ATTACK_EXIT_MARGIN_PX)²`): separation only, with no chase. A pushed attacker slides a little but keeps attacking, and does not flicker between walk and attack.
    - At rest, an enemy's inward chase is balanced by the push of the neighbours in front. Spacing is kept around the hero, and the ring of attackers is pushed only softly.
  - `STOP_DISTANCE` (38 px) moves from `Enemy.ts` into `crowd.config.ts` so the pure rule can read it.
- `EnemyPool.update` fills the buffers from alive enemies, runs `computeSeparation` and passes `outX/outY` into `Enemy.trackTarget(targetX, targetY, sepX, sepY)`. `trackTarget` uses `composeEnemyVelocity` in walk **and** attack. Frozen and knockback states ignore separation. Spacing 0 skips the pass and gives zero push, which is today's behaviour (FR-024).
- Bosses are not in the enemy pool and never meet regular enemies (they vanish at boss minutes), so "bosses push grunts" needs no code. Brutes and mini-bosses push grunts through mass.
- SC-005 (40 grunts within 200 px) and US4 AS1 (grunts settle apart, not on one point) are checked by a pure simulation that steps `computeSeparation` + `composeEnemyVelocity`, the same two functions the game calls, with the shipped spacing.

**Rationale**: a uniform grid with linked lists in typed arrays is the standard allocation-free broad phase. Arcade colliders between enemies would cost O(n²)-ish and make the separation hard instead of soft.

## R11. Capacity, pools and the gem overflow

**Decision**: `RunScene` sizes the pools from `ENEMY_CAP`:
- `ENEMY_POOL_CAPACITY = ENEMY_CAP`
- `GEM_POOL_CAPACITY = 2 × ENEMY_CAP`
- `PROJECTILE_POOL_CAPACITY = max(1024, ENEMY_CAP)`

`XpSystem.spawnGem` returns nothing as today, but when `acquire()` returns null it calls `director.addXp(value)` straight away (FR-029, SC-006). A unit test fills a small pool and checks that the XP received equals the sum of the values.

Gem colours: `xpGems.rules.ts` has `gemTier(value)`: green below 3, blue below 5, gold from 5. So grunt and runner (1) are green, brute and caster (3) blue, elite (5) and boss (25) gold (FR-033). `XpGem` bakes three textures and sets one in `spawn`.

## R12. Snapshot and resume

**Decision**: see [data-model.md](data-model.md).
- `MidRunSnapshot` drops `currentWave` and `spawnedThisWave` and adds `stageTimeMs`, `phase`, `bossesKilled`, `kills`, `firedEventCount` and `spawnedRegular`.
- `GearDropIdentity.wave`, `ChestIdentity.wave` and the loot snapshots' `wave` become `stageTimeMs`. `nextEliteDropIndex` becomes `nextMiniChestIndex`, and `ChestLootSnapshot` gets `chestKind`.
- Regular enemies are saved nearest first, up to `SNAPSHOT_MAX_REGULAR_ENEMIES`. Selection runs only when more are alive than the maximum, with a preallocated index buffer. Bosses and mini-bosses are always saved.
- The snapshot is built every 3 s by the heartbeat, and also on every loot pickup, inside the frame (`createLootCollectedHandler`). Its size and build cost therefore count on the frame loop.
- XP gems in the snapshot are capped too, at `SNAPSHOT_MAX_GEMS = 500` (in `crowd.config.ts`). When more are alive, the remaining gems' XP is summed into the last saved gem, so no XP is lost on a resume (FR-040, US6 AS3).
- On restore, enemies get the stats of the snapshot's stage time with hp clamped to the saved hp. The boss gets `bossStats(bossIndex)` with its exact saved hp (FR-040).
- `usePersistence`'s validator requires the new fields, so a wave snapshot fails validation and the record is discarded (FR-042).

## R13. Wave removal check

**Decision**: a unit test (`tests/unit/ci/noWaves.spec.ts`) searches `src/` and `server/src/` (except the generated `server/src/shared`) case-insensitively for `/wave/i`, in code, strings and comments. That covers names like `WaveDefinition`, `isBossWaveNumber` and `highestWave`, and UI text.
- The allow list is explicit and empty at the start. An entry needs a file, a line pattern and a reason.
- `SpecialSkillSystem`'s storm "waves" (arrow barrages) are renamed to `STORM_VOLLEYS`, so they need no entry.
- The boss chest's scaling names avoid the word: `BOSS_CHEST_TIER_STEP` and `chestTier` (R6).

This makes FR-039 checkable (plan review W2).

## R14. Dev tools

**Decision** (both gated by `import.meta.env.DEV` in `RunScene`, as today):
- `cmd:debug-jump-to-time { stageTimeMs }` calls `jumpTo` on the clock (R1). It moves `spawnedRegular` to `scheduledSpawnsBy(t)` and the timeline cursor past events with `startMs < t`, so nothing passed fires in a burst. It does not touch the enemies on the field.
- `cmd:debug-set-speed { speed: 1 | 2 | 4 }` (FR-047a) sets `RunScene.debugSpeed`. `update()` multiplies the simulation delta by it (on top of `specialSkills.timeScale`, so every system that already takes `effectiveDelta` speeds up), and sets `physics.world.timeScale = 1 / speed`, `time.timeScale = speed` and `tweens.timeScale = speed` so Arcade bodies, timers and tweens keep up. `runElapsedMs` and the heartbeat interval stay on the real delta: the server sees real time, and dev runs skip the duration rule anyway. Reset to 1 on run start; not saved in the snapshot. Rejected: a "skip a minute" button only, because a jump doesn't put the skipped enemies on the field, so the crowd buildup, difficulty and pacing can't be judged; the speed toggle plays the real stage, faster.
- The dev controls panel (FR-047a) is Vue (`src/components/game/DevControls.tsx`, mounted by `HudLayer` under `import.meta.env.DEV`). It reads the stage time and phase from `run:stage-clock` (already sent for the HUD) and the targets from the pure `nextBossJumpTarget` and `minuteJumpTarget` (rules.md), and sends only bridge commands (Principle I).
- `cmd:debug-spawn-crowd { count }` spawns up to `count` grunts at the edge spawn points, capped by the pool, for the stress test. Dev runs are server dev runs (`runs.dev`), whose claims skip limits, so no server change is needed (FR-047, "and the server's dev flag").
- `cmd:debug-spawn-loot` with kind chest spawns a **boss** chest with the next chest index at the current stage time (R7 developer chest).
