# Research: First Five Enemy Types and Combat Balance (feature 016)

All decisions build on feature 015 (`specs/015-timed-stages/research.md`, R2–R4, R7, R10–R12, R14). The spec's clarifications are final; the two Phase B answers (2026-10-30) are recorded in the spec.

## R0. Plan probe: today's time to kill

A probe (pure rules only, run with `tsx` from the planner's scratch folder, not kept) computed time to kill (TTK) with the model of R3 on today's code:

| | Stage 1 | Stage 8 | Stage 15 | Stage 30 | Stage 50 |
|---|---|---|---|---|---|
| Base hero, grunt at 00:00 (mean W/A/M) | 1.64 s | 2.13 s | 2.75 s | 4.75 s | 9.85 s |
| Band-geared hero, +8 set (superseded; 80% first-win level) | 0.40 s | 0.27 s | 0.23 s | 0.23 s | 0.46 s |

- A full common +8 set is about 4× the base hero's damage rate on stage 1, so FR-023 and FR-024 could not both hold. The user chose the band-geared hero as the target (spec clarification, Phase B).
- Plan review round 1 showed that a full +8 set takes tens of hours to get (about 15 Low scrolls per item, 106 for a set; the first scroll comes after about 45 min on stage 1). The user changed the reference to a full set of the band's newest rarity at **+0**. Probe with the +0 set and the 80% level model, grunt at 00:00, mean of W/A/M:

  | | Stage 1 | Stage 3 | Stage 8 | Stage 15 | Stage 30 | Stage 50 |
  |---|---|---|---|---|---|---|
  | Base hero | 1.64 s | 1.78 s | 2.13 s | 2.75 s | 4.75 s | 9.85 s |
  | +0 band set (level) | 0.84 s (1) | 0.63 s (9) | 0.52 s (14) | 0.48 s (18) | 0.52 s (23) | 0.96 s (27) |

  - One growth constant (≈ 1.023) plus band steps fits to about ±21%. The edges are stage 1 (level 1, while stage 2 is already level 7) and the epic band 30–50 (21 stages with constant gear).
  - A growth per band (`BAND_HP_GROWTH`) brings every stage inside ±20%.
  - Regular HP becomes about ×3.6 (common band) to ×5.7 (epic band) of today's.
- (+8 reference, superseded) The band-geared TTK ranges 0.22–0.46 s across stages. One per-stage HP growth constant cannot hold ±20% on all 50 stages (the best single constant, 1.035, still gives a 1.85 max/min ratio; ±20% allows 1.5). The gear power jumps at each band entry, while today's enemy HP grows smoothly. A per-stage growth of about 1.018 plus one HP step at each band entry gives ±15% on all 50 stages. That is the R2 rule.

## R1. Enemy type framework

**Decision**: `enemies.config.ts` keeps one table per concern, keyed by `EnemyArchetype`:

- `EnemyArchetype = "grunt" | "runner" | "brute" | "swarmer" | "shaman" | "bomber" | "shieldbearer" | "splitter" | "splitterCopy" | "elite" | "boss"`.
  - `caster` is removed everywhere (FR-002): stats, mass, material weight, the 06:00 mix band and tests.
- `RegularArchetype` (types the stream and events can draw) is `"grunt" | "runner" | "brute" | SpecialArchetype`.
  - `SpecialArchetype = "swarmer" | "shaman" | "bomber" | "shieldbearer" | "splitter"`.
  - `splitterCopy` is a regular enemy (pooled, cleared at boss minutes, saved in the snapshot) but is never drawn. It is in `EnemyArchetype` only.
- `ENEMY_START_STAGE`: grunt, runner and brute 1; swarmer 3, shaman 6, bomber 9, shieldbearer 13, splitter 16 (FR-011).
- `ENEMY_TRAITS: Record<EnemyArchetype, EnemyTraits>` is new:
  - `behaviour`: `"chase" | "ranged" | "bomber" | "shield" | "splitter"`.
  - `melee`: whether touch and swing damage apply. It is false for shaman and bomber (spec Assumptions, FR-006).
  - `look`: `{ tint, scale }`.
- Mass (`ARCHETYPE_MASS`, crowd.config): swarmer 1, shaman 1, bomber 1, shieldbearer 3, splitter 2, splitterCopy 1.
- Tints: `Enemy` stores `baseTint` from `look` and restores it (not `clearTint`) when a hit flash, a freeze or the bomber flash ends. Elites get a `baseTint` too, which fixes today's loss of the orange tint after a hit (plan review W2).
- Base stats (FR-010) come from the same `withBaseHp(oldHp)` helper as today's archetypes, so a retune of the HP multiplier (R2) keeps the proportions:
  - shaman `withBaseHp(20)`, bomber `withBaseHp(16)`, shieldbearer `withBaseHp(50)`, splitter `withBaseHp(40)`.
  - The swarmer is `withBaseHp(3)` too: a quarter of the grunt (FR-004, FR-010). The one-hit requirement was dropped (spec clarification, plan review round 1); the reference hero's hits for a swarmer are reported.
  - splitterCopy: a copy's HP is `round(0.3 × parent.maxHp)` (FR-008). Its table HP is `round(0.3 × splitter HP)`, so `scaleEnemyStats("splitterCopy", t, s).hp` is the copy HP of a splitter spawned at `t`. That is what the resume clamp and the DEV spawn read (plan review W1). Its damage is 5, speed 100 and mass 1.
- Behaviour constants live in a new `enemyTypes.config.ts`:
  - Shaman: 260 px keep distance, 200 px retreat threshold, 320 px fire range, 2,500 ms between shots.
  - Bolts: 160 px/s, 3,000 ms life (480 px reach, which covers the 320-px fire range plus the hit radius; spec clarification, plan review round 1), 6 px radius.
  - Bomber: 60 px prime distance, 800 ms flash, 80 px blast radius.
  - Shieldbearer: 90°/s turn rate, ±60° arc.
  - Splitter: 3 copies, 30% HP, 24 px spawn offset.
  - Swarmer groups: 8–12.
  - Pools: 200 bolts.
  - Placement: featured slots 3, entry from minute 6 down to minute 2.

**Rationale**: data-driven traits keep `Enemy.ts` one class with a behaviour switch. That is the smallest change to the pooled entity, which is shared by all 3,000 enemies (Principle VI). A class hierarchy would mean one pool per type.

**Alternatives**: one pool per type (bigger change, splits the crowd separation); behaviour objects per enemy (an allocation per spawn).

## R2. Enemy HP retune (FR-024, FR-026)

**Decision**: `stageHpScale(s) = BAND_HP_STEP[tier] × BAND_HP_GROWTH[tier]^(s − entryStage(tier))`, with `tier = newestTier(s)` (exported as `BandTier` from `gearRarity.rules.ts`, which today keeps it local).
- `newestTier` comes from `gearRarity.rules.ts`; it is already pure and shared.
- `STAGE_HP_GROWTH` (1.0372) is replaced by `BAND_HP_GROWTH`, one growth per band (about 1.02–1.03; the probe's single value 1.023 reaches ±21%).
- `BAND_HP_STEP` has one factor per band: common 1, and each later step large enough that HP never falls at a band entry.
- `ENEMY_HP_MULTIPLIER` is refit so the band-geared (+0 set) mean TTK is 2.5 s: about ×3.6 today's grunt HP on stage 1. The fit sets the exact values.
- Constants are fitted in one task by a test-driven search (like 015's bisection fits) and pinned with their values, then shown in the play-test report (FR-026).
- **Bosses**: the boss would also get the new HP (about 2.5 s × 100 × 1.52 ≈ 6 min for boss 1), which breaks the pacing model's 45-s fight (`BOSS_FIGHT_MODEL_SECONDS`). So the boss gets its own `BOSS_HP_FACTOR` (on top of the shared rule), fitted so the band-geared hero's mean TTK of boss 1 is about 45 s. That keeps the pacing model and XP per hour unchanged. It is reported in the play-test report; the asserted bound is 45 s ± 50%.
- **Mini-boss (elite)**: 50% of the boss HP of the same stage and minute (`ELITE_BOSS_HP_SHARE`, user decision in Phase C 2026-10-30, T034; it replaced the ×10 grunt ratio), about 12–13 s at 00:00 for the band-geared hero; reported.
- Damage growth (1.06 per stage), speed and count growth are unchanged. Stage-time rises stay at ×3.518 unless FR-025 needs a change (R3).

**Rationale**: the gear power of the reference hero jumps at band entries (rarity multipliers 1.0 / 1.25 / 1.6 / 2.1) and moves inside a band only through hero levels. Enemy HP has to follow that shape for one ±20% target to hold on every stage. The spec allows changing the per-stage growth when the balance checks need it (FR-026).

**Consequence for the user** (raised at the gate):
- On stage 1 a fresh hero with only the common +0 weapon (the base hero) takes about 5–6 s per grunt. A full common +0 set (about 0.2 h of drops) brings it to 2.5 s; +8 roughly halves that.
- Each band entry makes enemies visibly tougher in one step.
- **Kill rate**: one target every 2.5 s against a stream of 1.2–3.6 spawns/s means area attacks (sword arc, pierce, chain, cards) carry the crowd. The pacing model assumes every scheduled enemy dies (`MODEL_KILL_SHARE = 1`). If real kills fall short, materials and gear per hour fall below the vision 4.4 figures. Phase D compares real kills (DEV STATS kills/min) with the schedule.

**Alternatives**:
- One growth constant (fails ±20%, R0).
- A 50-entry hand-fitted HP table (exact, but opaque and it hides the rule).
- Weaker gear (changes the 008–010 economy; the user rejected it).

## R3. Time-to-kill model (FR-022–FR-025)

**Decision**: `combatBalance.rules.ts` is rewritten around TTK. The hits-to-kill API of 014 is removed with its test.
- `expectedHit = round(atk × damageMultiplier) × (1 + min(1, critChance) × (critDmg − 1))`, matching the game's `round(atk × mult × (crit ? critDmg : 1))`.
  - `attacksPerSecond = attackSpeed × 1000 / cooldownMs`.
  - `ttkSeconds = hp / (expectedHit × attacksPerSecond)`: continuous, so tuning has no 1-hit steps.
  - Single target, basic attack only. The hero-weapon synergy (extra pierce, radius, bolt) is not modelled.
- `hitsToKill(hero, power, archetype, stage, t)` = `ceil(hp / nonCritHit)`, reported for the swarmer (US4 AS5; no target).
- **Reference heroes** (`HeroPower = { level, skillTree, gear, cards }`):
  - **Base**: level 1, common +0 class weapon only, no passives, no cards. Reported only (FR-023).
  - **Band-geared** of stage s:
    - Seven items of `newestTier(s)` at +0 (spec clarification, plan review round 1): the class weapon, the class-theme armor, helmet, gloves and boots, the amulet and the ring (the first catalog base of each).
    - The hero level comes from the level helper below.
    - `level − 1` passive points go along a fixed order per class:
      - Warrior: vitality 4, strength 5, precision 5, ferocity 5, fury 10, frenzy 10, rampage 10.
      - Archer and Mage: vitality 4, strength 5, precision 5, ferocity 5, deadeye 10, lethality 10, flurry 10.
  - **Card build** of minute m: the band-geared hero plus `REFERENCE_CARD_BUILDS[m]`. Cards apply as `Player.addRunBonus` / `addRunMultiplier` do (bonus adds, multiplier ×(1+m)), after the permanent stats.
- **Card table** (FR-025; hand-written, in `combatBalance.rules.ts`):

  | Minute | Cards |
  |---|---|
  | 03:00 | sharper_strikes 1, critical_eye 1 |
  | 06:00 | sharper_strikes 2, critical_eye 1, deadly_strikes 1, rapid_fire 1 |
  | 09:00 | sharper_strikes 3, critical_eye 2, deadly_strikes 2, rapid_fire 1 |
  | 12:00 | sharper_strikes 3, critical_eye 3, deadly_strikes 3, rapid_fire 1, prismatic_surge 1 |

  If the check fails on some stage, the task lowers card values or raises `TIME_HP_DAMAGE_RISE` (FR-026), and the change is reported.
- **Level helper (spec clarification, Phase B)**: `bandGearedLevel(s)` lives in `tests/unit/data/helpers/frontierModel.ts`, because the frontier model is test-only.
  - Hours on stage k = the expected time to its first win at `FIRST_WIN_RATE = 0.8`: `(1/0.8 − 1) × mean lost wall time + won wall time`, with the lost-run shape of `runEnds(k)`.
  - XP = Σ over k < s of hours_k × `heroXpPerHour(k)`; the level is `heroLevelFromXp`, capped at 50.
  - The frontier model's `WIN_RATE = 0.5` for material, gear and XP pacing is unchanged.
  - The combat rules take the level as input, so `src/data` never imports a test helper.
- **Checks** (`combatBalance.spec.ts`):
  - FR-024: every stage 1–50, mean of the 3 classes, within 2.0–3.0 s.
  - FR-025: every stage, the mean at 06/09/12 is at least the mean at 03:00.
  - US4 AS5: the swarmer's hits are reported (no target).
  - The boss-1 bound of R2.
  - The base hero row, the new types' rows, the elite and the boss are printed by `balanceReport` (FR-023, US4 AS5, SC-004).

**Rationale**: continuous TTK is what the spec asks for (seconds, from the real rate and crit), and it gives smooth fits.

## R4. Featured types and entry minutes (FR-011–FR-015)

**Decision**: a new pure `featuredTypes.rules.ts`:
- `featuredTypes(stageNumber): readonly FeaturedType[]` with `FeaturedType = { archetype: SpecialArchetype, entryMs: number }`. It is memoized per stage and frozen.
  - `unlocked` = the special types with `startStage ≤ s`, in start-stage order.
  - If `unlocked.length ≤ 3`, all are featured.
  - Otherwise the debut type (`startStage === s`), if any, takes a slot. The rest fill from `others` (the unlocked types without the debut type, in start-stage order), starting at index `s mod others.length` and wrapping round, until 3 are featured.
  - The order in the result is start-stage order.
  - `entryMs = 60_000 × max(2, 6 − (s − startStage))`.
- Examples:

  | Stage | Featured types (entry minute) |
  |---|---|
  | 1, 2 | none |
  | 3 | swarmer (06:00) |
  | 6 | swarmer (03:00), shaman (06:00) |
  | 9 | swarmer (02:00), shaman (03:00), bomber (06:00) |
  | 13 | shaman, bomber, shieldbearer (06:00) |
  | 14 | swarmer, bomber, shieldbearer |
  | 16 | splitter (06:00) and two of the four others (index 16 mod 4 = 0: swarmer, shaman) |

- `compositionAt(s, t)`:
  - The base mix uses today's bands without the caster: 0 s grunt 100; 60 s grunt 70 / runner 30; 180 s grunt 55 / runner 30 / brute 15; 360 s grunt 40 / runner 30 / brute 20.
  - Each featured type with `entryMs ≤ t` is added with `FEATURED_WEIGHT[type]`: swarmer 1.5 (one draw is a group of 8–12, so about 13% of the enemies), shaman 8, bomber 8, shieldbearer 6, splitter 6. Tuned in Phase D.
  - The `startStage` parameter is removed: tests use the real start stages now.
  - The cache key is `stage × SEGMENTS + segment`, where the segments are the sorted union of band starts and entry minutes (at most 9). It returns the same frozen array (no allocation).
- Events: ring and swarm draw `"mix"` with `pickArchetype(compositionAt(s, t))`, so featured types join after their entry minute (US2 AS7). Rush stays runners. A swarmer drawn inside an event is one swarmer at that slot (events place their own positions); only a stream draw spawns a group (FR-014).
- **Guaranteed first spawn** (spec FR-013, clarification, plan review round 1):
  - `featuredEntries(s)` lists the featured types sorted by `entryMs`, ties in start-stage order.
  - The director keeps `forcedEntryCount`, saved in the snapshot and restored on resume.
  - On each regular stream draw at time t: if `forcedEntryCount < entries.length` and `entries[forcedEntryCount].entryMs ≤ t`, the draw still calls `pickArchetype` (so the stream stays in step), uses the entry's type instead, and increments the count.
  - A forced swarmer spawns a group.
  - A draw skipped because the pool is full is not a spawn, so the forced entry stays pending.
  - `jumpTo(t)` sets the count to the number of entries with `entryMs < t`.
  - Pure helper: `forcedTypeAt(s, t, forcedCount)` in `featuredTypes.rules.ts` returns the type or null.
  - SC-001 then holds: at 06:00 the stream spawns about 2 enemies a second.
- An entry minute inside a boss quiet window or fight takes effect when regular spawning resumes, because the mix is read at the spawn's stage time (Edge Cases).

**Rationale**: the stage number alone decides it (FR-012), it is O(1) after memoization, and the server reads the same mix through `compositionAt`.

## R5. Swarmer groups (FR-004, FR-014)

**Decision**: when `spawnOne` draws `swarmer` in the regular stream:
- The group size is `8 + floor(rng() × 5)` from the `spawn` stream, drawn right after the type.
- One edge point (`pickEdgeSpawnPoint`) is the centre. The members sit at fixed golden-angle offsets inside a 40-px radius (`swarmerOffsets`, pure, no randomness), so the seed fixes the whole group.
- The group consumes `size` scheduled slots: `regularSpawned += size`. It may run up to 11 slots ahead of `scheduledSpawnsBy(t)`; the stream then waits until the schedule catches up.
- The group ignores `MAX_BATCH` (it spawns whole), and members beyond the free slots are skipped. Their slots stay consumed (Edge Case "Swarmer group and the cap").
- The bound on run-ahead (≤ 11 kills of a 0-gold, weight-0.25 type) is covered by the drop limits' flat allowance. The FR-018 worst-case test includes it.
- **Material budget**: a stream draw of a swarmer fills `MEAN_SWARMER_GROUP = 10` slots. `materialDrops.rules.ts`'s `meanKillWeight` (and the frontier model's kill drops) weigh each entry by `weight × slotsPerDraw` to get the share of slots, so the budget per run stays exact. Events use a slot factor of 1.

## R6. Shaman and enemy bolts (FR-005, FR-020)

**Decision**:
- **Movement**: pure `composeRangedVelocity(dx, dy, distSq, speed, sepX, sepY, out)` in `enemyBehaviour.rules.ts`:
  - beyond 260 px it chases, plus the crowd separation push like every walking enemy (user decision 2026-10-30, Phase C review of T005);
  - below 200 px it retreats at its move speed (directly away);
  - between the two it gets separation only.
  - It never enters the attack state, so no swing and no attacker damage. The keep-out ring still applies, so it can be cornered.
- **Firing**: the pure `shamanFireStep` (enemyBehaviour.rules.ts) counts `shamanFireTimerMs` up with game delta while the shaman is not frozen. At ≥ 2,500 ms and distance ≤ 320 px, the pool's ability listener asks `EnemyBoltSystem.fire(x, y, targetX, targetY, damage)`.
  - On success the timer resets.
  - With no free bolt, the shot is skipped and the timer resets, so the shaman waits for its next one (Edge Case "Bolt pool full").
  - A new shaman starts at 0, so its first shot comes 2.5 s after spawn (in range).
- **`EnemyBoltSystem`** (new, `src/game/systems/`):
  - 200 `Phaser.GameObjects.Image`s created once from a texture generated once.
  - Bolt state lives in preallocated typed arrays: x, y, vx, vy, lifeMs, damage, alive. A pure `stepBolts` in `enemyBolts.rules.ts` moves them and finds the first that hits the hero (radius `HERO_BODY_RADIUS + BOLT_RADIUS`).
  - The scene applies `player.takeDamage(damage)` with the raw damage (no defense, like touch and swing damage today; plan review W4) unless invulnerable or collecting the victory. Bolts skip the 400-ms touch window and the hurt cooldown: each bolt hits once.
  - Bolts hurt heroes only. There is no physics body, so no overlap with enemies.
  - `clearAll()` runs at a boss start (the field clears; bolts are not part of the arena fight) and on shutdown. Bolts are not saved (FR-031, Edge Cases).
  - `aliveCount` feeds DEV STATS.

## R7. Bomber (FR-006)

**Decision**: a pure state step `bomberStep(state, distSq, deltaMs, frozen)` in `enemyBehaviour.rules.ts`. The states are `approach` and `priming(remainingMs)`.
- At `distSq ≤ 60²` it switches to `priming(800)`, with velocity 0 (separation only).
- A frozen bomber's timer is paused. Knockback moves it but keeps the timer.
- Reaching 0 returns `"blast"`. The pool calls the ability listener, and the scene:
  - hurts the hero once if within 80 px (`blastHits(dx, dy)`);
  - plays a pooled blast ring (16 images created once, a 200-ms tween);
  - removes the bomber with `EnemyPool.vanish(enemy)`: no kill, XP, gold or drop (FR-006, FR-019).
- A bomber killed while priming dies normally with its reward (US1 AS5).
- Bombers have `melee: false`: no touch or swing damage. The blast skips the touch window and hurt cooldown.
- The flash is a tint toggled every 100 ms of priming (no allocation).
- Boss start: `vanishAll` removes it with no blast (Edge Case).
- Resume: the priming state is not saved, so a restored bomber starts in `approach`.

## R8. Shieldbearer (FR-007)

**Decision**:
- `shieldFacingRad` turns toward the hero with the pure `turnToward(facing, targetAngle, maxRadPerSec, dtSeconds)` at 90°/s. It does not turn while frozen. While knocked back it keeps turning: the turn runs in `trackTarget` before the knockback early return (Enemy.ts).
- **Block rule** (pure): `shieldBlocks(facingRad, projectileDirX, projectileDirY)` is true when the angle between the facing and the reversed travel direction is ≤ 60°, i.e. the projectile comes at the front arc.
- It is checked in `RunScene`'s Projectile → Enemy overlap, the single path for arrows, storm arrows and every projectile card weapon. A blocked hit:
  - deals no damage and shows no damage number;
  - releases the projectile even if it pierces (Edge Case);
  - plays a small spark.
- Melee (`MeleeCleave`), `HitscanLightning`, chain and area damage call `applyDamage` directly and are never blocked. Knockback works as for every enemy.
- **Look**: a shield arc image from a fixed pool of 300 created once with the enemy pool, taken on spawn and returned on death and vanish. With the pool empty there is no arc (visual only). A blocked hit plays a spark from a pool of 16 (plan review round 2).

## R9. Splitter and copies (FR-008, FR-017, FR-019)

**Decision**:
- On a splitter's kill, `onEnemyKilled`:
  - counts the kill (the hero killed it; spec silent, plan decision);
  - spawns no XP gem, adds no gold and rolls no drop;
  - pushes `{x, y, maxHp, xp, gold}` into a preallocated split queue (capacity 256) in a new `EnemyAbilitySystem`.
- The queue is processed at the start of the next ability update, so the hit that killed the parent never reaches the copies (Edge Case).
  - A full queue drops the split. That only lowers honest totals, and it is not expected with the cap.
- **Copies**:
  - Up to 3, at 24-px offsets at angles 90°, 210° and 330°: fixed, no randomness.
  - As many as `freeSlots()` allows; copies beyond the cap are dropped and are not kills (FR-008, FR-019).
  - Copy i gets `splitShare(total, 3, i)`: `floor(total / 3)`, with the remainder on i = 2 (5 XP → 1, 1, 3; 6 gold → 2, 2, 2). A dropped copy's share is lost (Edge Case).
  - Copy stats: `scaleEnemyStats("splitterCopy", t, s)` for damage and speed, HP `round(0.3 × parent.maxHp)`.
  - A copy never splits.
- Boss start clears the queue and `vanishAll` clears the copies, with no reward (US3 AS4).

## R10. Rewards and drop chances (FR-016, FR-017, US3)

**Decision**:
- XP and gold come from the FR-010 table (swarmer 1/0, shaman and bomber 3/4, shieldbearer and splitter 5/6); `goldForKill` is unchanged.
- **Material weights** (`MATERIAL_ARCHETYPE_WEIGHT`):
  - swarmer 0.25;
  - shaman, bomber, shieldbearer and splitter 3 (the splitter's weight stands for its family when computing the expected run weight);
  - splitterCopy 1 (= 3 / 3, FR-017).
  - New weights are at most the brute's 3, so no new type raises the "best chance of the mix" that the material limits use. That keeps US3 AS6 (only gold's best value may rise). Tuned in Phase D within that bound.
- **Gear chance share**: a pure `gearChanceShare(archetype)` gives splitter 0 (no roll), splitterCopy 1/3 and every other type 1.
- `GearDropSystem.tryDropFromEnemy`:
  - returns early for `splitter` (like `elite`), so no stream moves for the parent;
  - for a copy, the gear roll compares against `chance × 1/3`, and the materials use the copy's weight.
  - The four draws per kill stay in their fixed order.
- An exploded bomber or a dropped copy never reaches `onEnemyKilled`, so it rolls nothing and is not a kill.

## R11. Server limits (FR-018, SC-005)

**Decision**: no server code change.
- The server reads `compositionAt`, `ENEMY_ARCHETYPE_STATS` and `materialDropChance` through the synced copy (`server/scripts/sync-shared.mjs`), so new gold values and the removed caster arrive with the next sync.
- **Why the limits hold**:
  - **Gold**: a slot is worth at most the best gold value of the mix (shieldbearer and splitter 6 once featured). A splitter family's 2 + 2 + 2 equals 6. Per-copy rounding is at most +0.5 each, so it stays inside `GOLD_TOLERANCE = 1.25` (worst: 3 × round(2 × 1.25) = 9 against 7.5, ratio 1.2).
  - **Drops**: a family rolls 3 × chance/3, the same mean as one slot at the splitter's chance. The weights stay ≤ 3 (R10).
  - **Kills**: the kill count is not limited by the server.
  - **Material limits move by normalization only** (spec US3 AS6): `materialDropScales` spreads the same per-run budget over the run's expected kill weight. Removing the caster and adding featured types changes that weight, so per-kill chances (and the limits built on them) shift slightly, while the expected drops of a full run stay equal to the budget.
  - **Swarmer run-ahead** of ≤ 11 slots is inside the flat allowance (R5).
- **Worst-case test** (`runLimits.spec.ts`), on stages 1, 9, 16, 30 and 50, normal and hard, at every minute: two simulated runs: one where every stream and event slot is the mix's highest-gold type with per-copy rounding (ties go to the splitter family; on stages 17–18 a shieldbearer can out-earn a family, 7 vs 6 gold), and one where every slot is a splitter family whose copies all die wherever the splitter is in the mix (US3 AS5). Phase C note 2026-10-30. Its gold (with per-copy rounding) and its mean drops + 4σ stay within `maxKillGold` and the drop limits (FR-018).
- `server/test`'s end-cap and claim tests rerun unchanged (`npm run verify:server`).

## R12. Snapshot and resume (FR-031)

**Decision**:
- Enemies are written by `src/game/util/buildHeartbeatSnapshot.ts` (its input type and enemy write) and restored by `RunScene.hydrateEnemies`, which clamps HP to `scaleEnemyStats(archetype, t, s).hp`. A copy's clamp therefore reads the copy table HP of R1 (plan review W1).
- `MidRunSnapshot` adds `forcedEntryCount` (R4).
- `EnemySnapshot.archetypeId` takes the new union. Copies add `xpValue` and `goldValue` (optional fields, written only for `splitterCopy`), so a resumed copy keeps its share. A copy stays a copy.
- `usePersistence`'s run validator checks every enemy's `archetypeId` against the list of known archetypes. A snapshot with `caster` (or any unknown type) fails validation and the active-run record is discarded (FR-031: no migration). This also drops its pending claims once, which the data-wipe policy accepts.
- On restore, the shieldbearer facing starts toward the hero, the bomber starts in `approach`, the shaman's fire timer is 0 and no bolts or split queue are restored (Edge Cases).

## R13. Dev tools (FR-027–FR-030)

**Decision** (all under `import.meta.env.DEV`, registered in `RunScene.wireCommands` as today):
- **`cmd:debug-spawn-type { archetype: RegularArchetype | "splitterCopy", count: 1 | 10 | 50 }`**: `StageDirector.spawnDebugType` generalizes `spawnDebugGrunts`. It spawns at edge points with the current stage-time stats, as many as fit.
  - A swarmer request spawns single swarmers (the count is the count).
  - It does not touch the schedule.
  - `cmd:debug-spawn-crowd` stays (it fills to the cap with grunts).
- **`cmd:debug-feature-override { archetype: RegularArchetype | null }`**: the director keeps `overrideArchetype`.
  - Every stream draw and every rush, ring and swarm event slot still draws its type as usual (so streams stay in step), then uses the override instead. A forced swarmer in the stream still spawns a group that consumes slots.
  - Mini-bosses stay elites. `null` clears it. Not saved.
  - A pending guaranteed entry still advances on the draw it would have forced; the spawned type is the override.
- **`run:dev-combat`** (new, at most once a second): `{ ttkMsByType, killsPerMinute, damageTakenPerMinute, boltsAlive }`.
  - Each `Enemy` records `firstHitStageMs` on its first damage.
  - A DEV-only `DevCombatStats` keeps fixed ring buffers per type of (kill stage time, TTK), plus kills and damage over the last 60 s of stage time. Damage taken is the amount passed to `Player.takeDamage` (raw, plan review W4), recorded by a DEV hook.
  - Allocation happens only in the once-a-second emit, and only in DEV.
- **UI**:
  - `DevControls.tsx` gets a type cycle button (the 9 drawable types plus the copy), "×1 / ×10 / ×50" spawn buttons, and "Force: <type>" / "Clear force" buttons.
  - The new numbers go in a new child component, `DevCombatPanel.tsx`. It is mounted next to the DEV STATS lines under a plain `import.meta.env.DEV && <DevCombatPanel />`, so a production build drops it (`PerformanceOverlay`'s `ref(import.meta.env.DEV)` cannot be stripped; plan review W3).
  - The production check uses `vi.stubEnv("DEV", false)` registration and render tests, as `tests/unit/game/debugCommandWiring.spec.ts` does. There is no bundle scan (CI runs build and unit tests in separate jobs).
- Dev runs are `runs.dev` on the server, which skips limits (FR-030).

## R14. Looks (FR-003, SC-002)

**Decision**: placeholder looks on the orc sprite, set in `Enemy.spawn` from `ENEMY_TRAITS.look`:

| Type | Look |
|---|---|
| swarmer | yellow-green tint, ×0.6 scale |
| shaman | violet tint, ×1.0 |
| bomber | red-orange tint, ×0.9, flashes white while priming |
| shieldbearer | steel-blue tint, ×1.2, shield arc image |
| splitter | teal tint, ×1.3 |
| splitterCopy | teal tint, ×0.7 |

- The bolt is a violet glowing dot, made by one generated texture.
- The crowd radius and the physics body scale with `look.scale` (`crowdRadius`, `bodyRadius`), as the elite does today.
- The elite (orange, ×1.5) stays distinct. Final art is the visual polish milestone.

## R15. Performance (FR-021, SC-006)

**Decision**:
- Per-type state is plain numeric fields on `Enemy`: fire timer, priming timer, facing, `firstHitStageMs`.
- Behaviour runs through one `switch` on `traits.behaviour` inside `trackTarget`. Ability events go through one listener set once on the pool, like `attackerListener`.
- Bolts, blast rings and the split queue are preallocated. The composition is cached per segment, and `featuredTypes` is memoized.
- No closures, arrays or objects are created in `update` paths.
- The 3,000-enemy check with every type present is the Phase D phone test, using DEV STATS. The plan cannot verify it.

## R16. Docs

**Decision**: `docs/vision.md` 4.4 is updated:
- the new HP rule (growth and band steps, boss factor);
- the TTK target replacing the 3 / 6 hit target;
- the enemy types and the featured rule.

4.4a (class affinity) notes the shieldbearer's lean to Warrior/Mage. The 017 roster stays listed as later.
