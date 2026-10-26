# Research: 50 Stages with Stage-Based Gear Rarity

**Feature**: 013-stages-gear-rarity | **Date**: 2026-10-23

The numbers below come from a scratch model of the new wave tables and the 012 lost-run model (wave length 22 s on stage 1, +0.2 s per stage, 30 s from stage 41 (FR-014); 50% wins on the frontier, death wave uniform over the stage's waves, a death wave's kills counted half and its boss chests not at all, 1 h of play a day). The implementation re-checks every number with Vitest simulations (tasks T009 and T015); a retune changes only config constants.

## R1. Stage generation (FR-001, FR-002, FR-003)

**Decision**: `src/data/stages.config.ts` builds `STAGES` with `Array.from({ length: STAGE_COUNT })` from one function `buildStage(stageNumber)`:

- `STAGE_COUNT = 50`; id `stage_<n>` (today's ids `stage_1`…`stage_5` stay).
- Theme `STAGE_THEMES[(n - 1) % 5]`: name, background and description of today's five stages (Cursed Crypt `bg_crypt`, Ashen Forest `bg_forest`, Sunken Citadel `bg_citadel`, Volcanic Wastes `bg_volcano`, Abyssal Throne `bg_abyss`). Descriptions are rewritten as theme flavour only (today's texts name unlock rules that no longer exist).
- Tier `floor((n - 1) / 5) + 1`; the name gets a Roman numeral for tier ≥ 2 ("Cursed Crypt II" = stage 6, "Cursed Crypt III" = stage 11, "Abyssal Throne X" = stage 50).
- `waveCountForStage(n) = 10 + 5 × floor((n - 1) / 10)` (10/15/20/25/30).
- `StageConfig` gains `stageNumber` and loses `unlockCondition`. `stageNumberOf(id)` reads the stage from a `Map` of id → stage (throws on unknown ids as today; a `Map` also rejects keys like `"constructor"`, which a plain object lookup would not).

`stages.rules.ts` keeps only `markStageCompleted` (next stage on a server-checked victory; null after stage 50). `evaluateUnlocks` and every `highestWave`-based unlock are removed, on the server too (`runs.service.ts` end of run). `highestWave` stays in player state for the "Best: Wave" line.

**Alternatives**: keep a hand-written list (rejected by FR-001); separate names per stage (out of scope).

## R2. Wave tables per stage, boss waves with company (FR-004, FR-005, FR-006, FR-007)

**Decision**: every wave function takes the stage number.

- `buildWaveDefinition(stageNumber, wave)` and `effectiveWaveDefinition(stageNumber, wave, difficulty)`. `WaveDefinition` gains `bossCount` (0 on regular waves); `"boss"` leaves `composition` and stays an `EnemyArchetype` for stats and weights only.
- Regular quantity: `round((20 + 6 × wave) × stageCountMultiplier(n))`; elite waves `round(base × 0.8) + 1` as today. `stageCountMultiplier(n) = min(2.5, 1 + 0.04 × (n - 1))` (linear "+4% per stage"; reaches the cap at stage 39).
- Boss waves (`wave % 10 === 0`, inside the stage's wave count): `round(base × 0.5)` regular enemies with that wave's normal composition (no elites; the elite rule stays "every 5th wave that is not a boss wave"), plus `bossCount` bosses.
- `bossCountForWave(n, wave, waveCount)`: 1 on stages 1–20; on stages 21–40 the last boss wave (`floor(waveCount / 10) × 10`) has 2, on 41–50 it has 3; earlier boss waves 1. Hard: `min(HARD_MAX_BOSSES = 5, count × HARD_QUANTITY_MULTIPLIER)`, so always 5 on hard (as today). Regular enemies on hard ×5 as today.
- Spawn interval (FR-006: spawn time per wave about constant across stages): `spawnIntervalMs = max(SPAWN_INTERVAL_FLOOR_MS, round(today's interval ÷ stageCountMultiplier(n)))`, where today's interval is `max(120, 800 − 25w)` on normal and `max(60, round(0.4 × that))` on hard (the difficulty is applied first, then the stage). Quantity and interval both scale by the count multiplier, so `ceil(quantity / MAX_BATCH) × interval` stays close to stage 1's on every stage and both difficulties (within 15%: the `ceil` of few batches on low waves moves it by up to about 14%, e.g. stage 10 wave 1 at 3.99 s against 4.65 s; later waves are within a few percent). `SPAWN_INTERVAL_FLOOR_MS = 20`: the smallest interval this rule produces is 24 ms (hard's 60 ms ÷ the 2.5 cap; normal's is 48 ms), so the floor never binds today; it sits just above one 60 fps frame (16.7 ms), because `SpawnDirector` spawns at most one batch per frame, and guards a later retune of the count cap from asking for intervals the game cannot play. (Today the spawner resets its timer per batch, so a real interval rounds up to whole frames: hard's late waves on stages 39+ would spawn at about 33 ms instead of 24 ms. T005 makes it subtract the interval instead, so the average interval matches the nominal one, still at most one batch per frame; the server's minimum-time limits use the nominal interval, so they stay on the safe side.) Boss waves (half company) use the same interval. Longer clearing of tougher waves is modelled by FR-014's wave length, not by spawn time.
- Stats: `scaleEnemyStats(archetype, wave, stageNumber)`: today's per-wave curve times `STAGE_HP_DAMAGE_GROWTH = 1.06` per stage above 1 (HP and damage) and speed × `min(1.2, 1 + 0.005 × (n - 1))`. Bosses use the same function. All three values are named constants in `waves.config.ts` for the Phase D retune (SC-007).
- Start-stage table (FR-007): `ENEMY_START_STAGE: Record<RegularArchetype, number>` with grunt, runner, brute, caster = 1. `compositionForWave(n, wave)` leaves out types whose start stage is above `n`. Feature 014 adds rows.

**Game side**: `SpawnDirector` gets `stageNumber`; `beginWave` reads the stage's definition and, when `bossCount > 0`, spawns all bosses at once at edge points in `beginWave` (spawn stream), before any interval passes, so a snapshot taken right after the wave starts already holds them (a later start would let a resume in "waiting" end the wave without a boss), then the regular enemies by interval as on any wave. `pickArchetype` never sees `"boss"`. The wave ends when enemies and bosses are all dead (unchanged `tickWaiting`). `BossDirector` already has `stageNumber`; it gets `difficulty` for boss stats and chest rolls. `RunScene`'s restore path passes the stage to `scaleEnemyStats`. Pools: bosses 5 (enough), chests 10 (unchanged).

**Alternatives**: bosses inside the composition with a weight (rejected: the boss count would be random); a separate boss timer (no need).

**Alive limit, no skipped spawns** (FR-006, user 2026-10-26): `RunScene` creates the enemy pool once with `ENEMY_POOL_CAPACITY = 500`, on every device, so at most 500 enemies are alive at once. Today `SpawnDirector.spawnOne` returns when `enemies.acquire()` gives null and the caller still counts the spawn, so the enemy is lost and never drops anything. The fix: the batch decision moves into a pure helper `spawnBatchSize({ spawned, total, freeSlots })` in `src/data/waves.config.ts` (Principle IX: spawn scheduling becomes portable run logic), returning `min(MAX_BATCH, total − spawned, freeSlots)`; `SpawnDirector` checks for free slots before it picks a spawn point or draws an archetype (no allocation and no spawn-stream draw for a spawn that cannot happen) and counts only real spawns, so the remaining enemies of the batch wait for the next interval tick and spawn as soon as kills make room (bosses use their own pool of 5, never blocked by regular enemies). The wave moves to "waiting" only when every enemy has spawned, so the wave ends only when all spawned and died. A full pool costs only a cheap `acquire` scan per tick (no allocation). The server's limits stay valid: a slower spawn only makes the run longer than its minimum-time limit, and the drop limits already assume every enemy is killed, which is now true. The limit stays 500 everywhere (one limit, so a stage is equally hard on phone and desktop); Phase D checks phone frame rate with 500 alive and whether it can rise (SC-007). **Resume** (plan default, gate question): today a resume restores the alive enemies and puts the spawner in "waiting", so the enemies of the wave not yet spawned at the last heartbeat are lost; with waves of up to 2,425 that can be most of a wave. The heartbeat snapshot gains `spawnedThisWave` (`buildHeartbeatSnapshot.ts`, `src/types/save.ts`), and a resume continues spawning the rest of the wave, so FR-006's "never skipped" also holds across a reload. An older snapshot without the field resumes as today.

## R3. Gear rarity bands by stage (FR-008, FR-009, FR-010, FR-021)

**Decision** (user, 2026-10-25 second round): gear progresses by tier in order, through **rarity bands by stage**, never through the player's items. One new pure module, `src/data/gearRarity.config.ts` + `gearRarity.rules.ts`:

- `RARITY_ENTRY_STAGE = { common: 1, uncommon: 8, rare: 15, epic: 30 }`; `LEGENDARY_ENTRY_STAGE = 41`.
- `newestTier(s)`: the highest of common/uncommon/rare/epic whose entry stage ≤ s.
- `newestTierShare(s)`: 0 on stages 1–7; in a band, linear from `BAND_SHARE_START = 0.1` on the band's first stage to `BAND_SHARE_END = 0.9` on its last (uncommon 8–14, rare 15–29, epic 30–50; held at 0.9 above 50).
- `gearRarityOdds(source, s)`:
  - regular: newest tier = share, the tier below = 1 − share (stages 1–7: common 1).
  - elite: as regular with share `min(1, share + ELITE_SHARE_BONUS = 0.3)`, scaled by `1 − legendary`, plus legendary `ramp(0.0005 → 0.002)` from stage 41 to 50 (held beyond; 0 below 41).
  - chest: the newest tier = `1 − legendary`, legendary `ramp(0.005 → 0.02)` over stages 41–50.
  - Odds are memoized per (source, stage) in a `Map` and returned frozen (no allocation per drop).
- `rollRarityFromOdds(rng, odds)`: one draw, legendary checked first, then epic, rare, uncommon, common. Every cumulative threshold is non-decreasing in the stage (shares only grow inside a band, and a new band's entry turns "the tier below" into the old newest tier), so the same draw never gives a lower rarity on a higher stage (US1 scenario 3).
- **Ladder** (user 2026-10-26: ties allowed): regular ≤ elite ≤ chest by mean rarity index on every stage. Elite and chest tie where elites already drop only the newest tier (stages 13–14, stages 26–29); regular < elite on every stage from 8 (the band share is at most 90%, so the elite's +30 points always add something).
- **Chest gear chance** (FR-010): `chestGearChance(wave) = min(1, 0.25 + 0.25 × max(0, floor(wave / 10) − 1))`: 25% on wave 10, 50% on 20, 75% on 30 (this is the later-boss bonus; it replaces the stage shift of the first round). Dev chests on non-boss waves get 25%, except in dev runs, where the test-only switch makes them always hold gear (R13).
- **Stat multipliers** (FR-021): `rarity.config.ts` legendary `statMultiplier` 3.0 → **2.85** (others unchanged: 1.0 / 1.25 / 1.6 / 2.1). With +10% per level, tier T at +15 beats tier T+1 at +8 for every pair (2.5 vs 2.25, 3.125 vs 2.88, 4.0 vs 3.78, 5.25 vs 5.13); 2.9 would leave only 0.6% at epic → legendary, which stat rounding could erase. Checked on today's catalog with the 0.01 rounding: no pair reverses; three tiny stats (critChance 0.04, attackSpeed 0.05) tie. The next tier passes the old +15 at about +9 to +11 (common → uncommon ties at +10 and passes at +11; epic → legendary passes at +9). `itemFactory` bakes the multiplier into `baseStats` at creation, so existing legendaries keep their stats (FR-019; data may be wiped anyway).

**Reported as information** (FR-010, not asserted; frontier play, normal, all sources, wave length per FR-014):

| Stage | Newest tier (share) | Items per hour by tier | Hours to a full 7-slot set of the newest tier | Legendary |
|---|---|---|---|---|
| 1 | common | common 83 | 0.2 h | – |
| 8 | uncommon (10%) | common 84, uncommon 14 | 1.3 h | – |
| 15 | rare (10%) | uncommon 126, rare 21 | 0.9 h | – |
| 20 | rare (39%) | uncommon 92, rare 67 | 0.3 h | – |
| 30 | epic (10%) | rare 183, epic 31 | 0.6 h | – |
| 41 | epic (54%) | rare 133, epic 178 | 0.1 h | every 18 h |
| 50 | epic (90%) | rare 28, epic 282 | 0.1 h | every 4.6 h |

So a full set of each tier is practically certain before its band ends (the user's "full common before the first uncommon", 7 slots, any class). What makes a player keep their gear is FR-021: a new tier at +0 is weaker than the old tier at about +3, so it pays off only once upgraded. How long a player stays in a band is set by the stage difficulty (per-stage scaling, Phase D, SC-007): the tuning target is to leave a band when that tier's gear is around +8 to +10. The bands match the material pacing's reference frontiers (stage 5 common with Low scrolls, stage 20 rare with Medium, stage 50 epic with High, legendary with Highest as the chase), so R6 needs no change.

**Alternatives**: a smooth curve from stage 1 (first round; rejected: a smooth curve cannot keep tiers in order, and with one rare+ item per chest a rare dropped every 6 minutes); odds that look at owned items (rejected by the user); a higher chest gear chance (chests are a small share of supply either way; 25% keeps them a moment, not a stream).

## R4. Draw order and determinism (FR-016, SC-005)

**Decision**:

- `rollGearDrop(rng, source, stageNumber)`: elite → rarity draw (one number against the elite odds), then base (unchanged order); regular → base, then **a new rarity draw** (today a regular kill draws only the base). So the base of every regular and elite drop is unchanged for a seed.
- `rollChestLoot(wave, rng, scales, stageNumber, bossCount)`: **at most one item**: the gear-chance draw (`< chestGearChance(wave)`), then a base and a rarity number against `gearRarityOdds("chest", stageNumber)`, **always drawn** and used only on a hit; then gold, diamonds, the three material draws (chests come only from bosses, so there is no non-boss path) and the rank on a scroll hit. The draw count does not depend on the hit: 8 draws for a chest (gear chance, base, rarity, gold, diamonds, scroll, stone, purity), plus 1 for the rank on a scroll hit. The item-count draw and the extra items are gone, so gold, diamonds and materials for a given seed differ from before (accepted, FR-016/FR-019). `ChestRoll.items` stays an array (length 0 or 1) so the callers and the claim response keep their shape.
- Dev chests use the same rule (plus `forceGear` on a wave without a boss in a dev run, R13). The dev debug drop is dev-only and keeps its explicit rarity.
- On a 2- or 3-boss wave a chest's material chance is shared by the bosses (R6), so its material outcome can differ from a 1-boss wave's chest at the same index; its item, gold and diamonds cannot.
- A chest with no item still opens, grants gold, diamonds and materials, and is claimed as today; T008 checks the chest UI and the run loot ledger with an empty `items`.
- The drop-chance draw (`dropChance` stream, one per non-boss kill) keeps its place; on hard only the threshold changes (R5).
- A golden test of today's regular and elite bases for fixed seeds is captured **before** the loot rules change (task T006, before T008); T008 adds a test of the new chest draw order (a scripted rng sequence shows which number feeds which field, on a hit and on a miss).

## R5. Hard gear chance (FR-011, SC-006)

**Decision**: `hardGearChanceFactor(stageNumber)` in `loot.rules.ts`, pure and derived from the wave tables:

`factor(s) = (1.5 × (Nk(s) + Nc(s)) − Hc(s)) ÷ Hk(s)`

over a full (won) run of stage s: `Nk` / `Hk` the expected gear items from kills on normal / hard at today's chances (Σ waves of regular kills × 0.01 + elite kills × 0.05, kills = quantity × composition share, unrounded, boss waves' company included), `Nc` / `Hc` the expected chest items (Σ over boss waves of `bossCount × chestGearChance(wave)`). `gearDropChance(isElite, difficulty, stageNumber)` returns 1% / 5% on normal and × `hardGearChanceFactor(s)` on hard. `GearDropSystem` computes its threshold once per run; `runLimits.maxGearDrops` / `maxEliteDrops` use the same function, so the claim limits follow. Rarity on hard uses the normal odds of the stage. The factor is memoized per stage in a `Map` (valid for stages above 50 too).

| Stage | 1 | 5 | 11 | 21 | 31 | 41–50 |
|---|---|---|---|---|---|---|
| Factor | 0.266 | 0.270 | 0.288 | 0.287 | 0.293 | 0.293 |

The factor is positive on every stage (min 0.266), so the formula never needs a clamp; a test asserts it stays in (0, 1). SC-006's ±10% is checked by the frontier model on every stage 1–50 (it holds by construction; the test guards a later change of either table).

**Alternatives**: a fixed 0.3× (close on long stages, but not derived; FR-011 asks for the derivation); fewer chests on hard (rejected: every boss drops its own chest, FR-005).

## R6. Material budget per wave (FR-013, FR-014, FR-015, SC-003, SC-004)

**Decision**: `materialDrops.config.ts` replaces the per-run budget with a per-wave budget on a stage curve:

- `MATERIAL_BUDGET_PER_WAVE_STAGE_1`: scroll **0.01303**, stone **0.007963** (scroll × 0.11 / 0.18, 012's ratio), purity **0.001593** (stone ÷ 5).
- `materialBudgetCurve(s) = 1 + MATERIAL_CURVE_GAIN × (1 - e^(-(max(1, s) - 1) / MATERIAL_CURVE_LEVELLING))`, gain **18.84**, levelling **51.75** (stage 5 ×2.401, stage 20 ×6.789, stage 50 ×12.53). The longer levelling than the rank odds' 20 is needed because the model's wave length grows 0.2 s per stage up to stage 41: the budget per wave must keep growing at least that fast for materials per hour not to drop.
- `materialBudget(kind, s, difficulty) = perWave × curve(s) × waveCountForStage(s) × (hard ? 1.5 : 1)`.
- Per-kill and chest chances stay `budget × factor ÷ expected weight of the stage's wave table` (012), the table now including boss waves' regular enemies.
- **Boss chest weight is per boss wave, shared by its bosses**: a boss wave's chests together weigh `MATERIAL_ARCHETYPE_WEIGHT.boss` (2000 × growth), each chest `÷ max(1, bossCount)` (dev chests on non-boss waves use 1). Without this, the 2nd/3rd boss on stages 21 and 41 moves budget into chests that lost runs never open, and materials per hour drop 4.3% at 20→21 and 3.5% at 40→41 (SC-004 fails). The chest's material chance gets the wave's `bossCount` (`chestMaterialChance(scales, kind, wave, bossCount)`); on hard 5 chests share it.

**Fit result** (frontier, wave length 22 s + 0.2 s per stage capped at 30 s, 50% wins, 1 h/day; target ±15%; grid search over gain and levelling with the first-Low anchor fixing the stage-1 budget, constrained to SC-004 with at least +0.2% per step):

| Check | Result | Target |
|---|---|---|
| First Low scroll, stage 1 | 45.0 min | 45 min |
| Stage 5, common, Low: +10 / +15 | 9.3 d / 79.6 d | 9 d / 75 d |
| Stage 20, rare, Medium: +15 | 91.5 d | 89 d |
| Stage 50, epic, High: +15 | 70.4 d | 75 d |
| Stage 50, legendary, Highest: +15 (info) | 142 d | ≈ 150 d |
| Scrolls per hour, stage N+1 ÷ stage N, N = 1..49 | min 1.002 (40→41) | ≥ 1 |

Scrolls per hour (all ranks): stage 1 1.57, 5 3.67, 10 5.94, 11 7.41, 20 10.85, 21 10.92, 30 13.23, 31 13.76, 40 15.25, 41 15.28, 50 17.19. The worst error is 6.2% (stage 5 +15). A fit without the margin (gain 15.5, levelling 39.5) is closer (worst 2.3%) but leaves 40→41 at +0.005%, too thin for rounding in the implemented tables; the plan takes the margin. If the implemented tables still fail SC-004 at 40→41 or 20→21, the fix is a lower `MATERIAL_ARCHETYPE_WEIGHT.boss` (re-run the fit; T015 says so).

The below-frontier factor, the scroll rank odds and hard's 1.5× stay as in 012. The pacing test (`materialPacing.spec.ts`) is rewritten around the three reference frontiers, the first-Low check and the SC-004 sweep, reusing 012's lost-run model and `meanScrollsTo`.

**Alternatives**: keep 012's per-run budget (dips at every wave step, rejected in the design session); the 012 `stageCurve` shape on the per-wave budget (cannot hit both anchors: stage 5 ÷ stage 1 must be about 2.4, the 012 curve gives 4.54); the first round's gain 8.031 / levelling 20 (fitted at 22 s on every stage; with the growing wave length it gives stage 20 +15 in 105 d and stage 50 in 106 d, and dips at 40→41).

## R7. Server checks (FR-017)

**Decision**: `runLimits.ts` uses the stage everywhere (its `stageId` parameters were reserved for this):

- `spawnTimeMs(stageNumber, wave, difficulty)`, `minMsToReachWave`, `minMsForVictory`, `maxKillGold` read the stage's definitions (more enemies, boss waves now have regular enemies and a spawn time).
- `maxGearDrops` counts every non-boss kill (regular waves, elite waves' non-elites as today, and boss waves' regular enemies) at `gearDropChance(false, difficulty, stageNumber)`; `maxEliteDrops` at `gearDropChance(true, difficulty, stageNumber)`.
- `maxMaterialDrops` counts boss waves' regular enemies too (today it skips boss waves entirely).
- `bossesInWave(stageId, wave, difficulty)` returns the definition's `bossCount`; `bossesUpToWave(stageId, wave, difficulty) = Σ bossesInWave(stageId, w, difficulty)` for w ≤ wave; `isEliteClaimWave(stageId, wave)`.
- `claims.service.ts`: the `chest` rule `no_boss_in_wave` and `findChestRefusal` (`chests_over_bosses`) pass the run's stage; the count query is unchanged (chests claimed in this wave ≥ bosses → refuse). The chest grant passes `stageNumber` and `bossesInWave(...)` to `rollChestLoot`; the gear grant passes the source and stage to `rollGearDrop`.
- **Chest index limit** (FR-017, new): in `findRefusal`'s `chest` case, after `no_boss_in_wave`, refuse with `{ reason: "claim_over_limit", rule: "chest_index_over_bosses", limits: { limit } }` when `claim.index >= bossesUpToWave(stage, claim.wave, difficulty)`. The index counts boss deaths in order from 0, so the chest of the last boss that can have died by the end of the claim's wave has index `limit − 1`. Pure (no query); dev runs keep their exemption like `chests_over_bosses` (`run.dev` skips it). Today the index is limited only by the DTO's `MAX_INDEX` (1,000,000), so a modified client could try indexes until a chest roll suits it.
- **Claim index of extra chests**: no change. The chest index is the run-wide counter `BossDirector.nextChestIndex` (one per boss death, in death order), and the seed label is `chest:<index>`. Its item, gold and diamonds depend only on the seed, index, stage and wave, and every chest is its own claim `(run, "chest", index)` granted once.
- `end-caps.ts` needs no code change beyond the stage-aware limits. `dev.dto.ts` `MAX_STAGES` 20 → 50 (`unlockStages`).

## R8. Stage selection with 50 stages (FR-018)

**Decision**: keep the `StageCarousel` (one `StageCard` per stage, scroll-snap, arrows) and add above it a compact **stage jump bar**: five block chips "1–10" … "41–50" (a block with no unlocked stage is dimmed but still tappable, to look at locked stages) and a **"Frontier"** chip that scrolls to the highest unlocked stage. Tapping a chip scrolls the carousel to the first stage of the block (or the frontier); selection then follows the existing settle-on-scroll rule (a locked stage is shown but not selected). The card shows "Stage N" above the name, the wave count, a lock line "Clear <previous stage name>" and 012's material-drops line. 50 cards are a small list (standard rendering, no virtualization, per CLAUDE.md). Chips are buttons ≥ 2.75 rem tall.

**Alternatives**: a vertical list or grid screen (larger UI change; not needed); virtualization (not needed for 50).

## R9. Hard bosses and chests (FR-005, edge cases)

Covered by R2 (`min(5, …)`) and R7. Five chests per hard boss wave already work today (claims, pools, BossDirector counter); each has the chest gear chance, and the per-stage hard factor (R5) counts them.

## R13. Test-only chest switch and why players can never reach it (FR-022)

**Decision**: in a **dev run**, a chest whose wave has no boss always holds gear: `rollChestLoot(..., forceGear)` treats the gear-chance draw as a hit when `forceGear` is true; the draw still happens, so the draw order and count stay fixed. Only the developer command `cmd:debug-spawn-loot` creates a chest on a wave without a boss.

- Server: `claims.service.ts` passes `forceGear = run.dev && bossesInWave(stage, claim.wave, difficulty) === 0`.
- Game: `BossDirector` gets a `devRun` option, set by `RunScene` from `import.meta.env.DEV`, and passes `forceGear = devRun && bossCount(wave) === 0`. Every run started from a development build is a dev run (`useRunSync` sends `dev: true` only under `import.meta.env.DEV`), so both sides agree.

Why no real player can use it or the developer chests (each guard already exists and gets a test in T008/T013):

1. **No developer commands in the production game.** The debug command handlers sit in the `if (import.meta.env.DEV)` block of `RunScene.wireCommands` and are removed from the production build (`npm run build` = `vite build`, production mode); production `useRunSync` never sends `dev: true`.
2. **The production server refuses dev runs.** `runs.service.ts` answers `400` to `dev: true` unless dev tools are on (`DEV_TOOLS_FLAG`).
3. **Dev tools cannot be on in production.** `server/src/config/config.ts` stops server startup when `DEV_TOOLS=1` is set with any `NODE_ENV` other than development or test (unset counts as production), and `app.module.ts` loads the `/dev/*` module only when dev tools are on.
4. **A modified game client gains nothing.** In a normal run, the server refuses a chest claim in a wave without a boss (`no_boss_in_wave`), an index beyond the bosses so far (`chest_index_over_bosses`) and more chests than bosses in a wave (`chests_over_bosses`). `forceGear` requires `run.dev`, which a normal run never has.

**Alternatives**: retry developer chests until one holds gear (no switch, but a flaky test); a new API field to force gear (more surface on the production API; rejected).

## R14. Touch damage (FR-023, SC-008; Phase D, 2026-10-26)

**Today**: `RunScene` registers two overlaps. Player × enemies hurts only when `enemy.isPlayerInAxeRange()` (the axe frames 3–6) and the enemy has not hit this swing (`hasDealtDamageThisCycle`), with a global 50 ms `PLAYER_HURT_COOLDOWN_MS`; body contact was removed on purpose earlier ("invisible wall of death"). Player × bosses already hurts on contact with `BOSS_HURT_COOLDOWN_MS = 400`.

**Decision**: one **touch window** of 400 ms (`TOUCH_HURT_COOLDOWN_MS`, today's boss-contact value, so boss touch is not weakened) shared by regular enemies, elites and bosses. In the enemy overlap callback, before the axe check: if the enemy is alive, not frozen, the victory collection is not running and the touch window is 0, the hero takes `enemy.damage` and the window restarts. The axe-swing path then runs unchanged with its own 50 ms cooldown and per-swing flag (a touch hit does not consume the swing). The boss overlap uses the same shared touch window instead of `bossHurtCooldownMs`. The window decreases in `update` like the existing cooldowns and resets on `create`/restart. Keep the decision in a small pure helper (`src/game/util/touchDamage.ts`: `tryTouchHit(state, input): number` returning the damage to apply or 0, and `tickTouchWindow(state, deltaMs)`), allocation-free, so it is unit-tested without Phaser.

**Order in the enemy overlap** (`RunScene.ts` ~917–935): after `!enemy || !enemy.alive` and the victory-collection guard, call the touch helper (it takes the frozen flag as input) and `emitHpNow()` on a hit; only then the existing `playerHurtCooldownMs`, `isFrozen`, `isPlayerInAxeRange` and `hasDealtDamageThisCycle` checks, unchanged, so the 50 ms axe cooldown never blocks a touch hit. Both hits can land in the same frame (touch + swing), by design.

**Signature (allocation-free)**: `tryTouchHit(state, damage, alive, frozen, collecting): number` with primitive arguments, and `tickTouchWindow(state, deltaMs)`; `state` is one object created with the scene.

**Geometry note**: orcs stop walking at `STOP_DISTANCE = 38` px, while the bodies overlap only within about 31 px (hero circle 13, enemy body ~18). So a hero standing still among swinging orcs takes swing damage only; touch damage lands when the hero moves into enemies (or enemies are pushed into the hero). The hero's arcade body is a circle on a Container; confirm with the arcade debug view during the manual check that it is centred on the hero (no code change unless it is not).

**Faster swing (user, 2026-10-26)**: the orc attack animations get their own frame rate, 20 fps instead of the shared 10 (`RunScene` animation setup ~1066–1097: a new `ATTACK_FRAME_RATE = 20` for the four `orc_attack_*` clips; walk and death stay at 10). The damage frames stay 3–6, so the first hit lands 0.15 s into a swing and each orc hits at most once per 0.5 s. Update the `Enemy.ts` comment "10-frame clip at 10 fps = 1 s/cycle".

**Why**: the user could walk through crowds unhurt; a level 5 archer cleared 10 waves of stage 20 with common gear. Full damage on touch with a short window keeps crowds deadly without instant death. Keeping the axe path means no damage source gets weaker.

**Risk**: E2E specs that play waves (happy-path, boss-resume, run-loot, run-end-flow, special-cooldown) may now lose the hero. They use dev runs and short waits; if one fails because the hero died, report it to the coordinator (no dev HP command exists; adding one is a design decision), never weaken FR-023.

## R15. Nearest-target aiming (FR-024, SC-008; Phase D, 2026-10-26)

**Today**: `CombatSystem.findTarget`, `ProjectileAttack.execute` and `HitscanLightning.execute` look for the nearest **boss** in range first and fall back to the nearest regular enemy only when no boss is in range. Elites are regular enemies (no priority), but bosses always win.

**Decision**: one shared pure helper `nearestTarget(origin, enemies, bosses, rangeSq): Targetable | null` (in `src/game/util/math.ts` next to `nearest`, Phaser-free) that takes the nearest of the nearest enemy and the nearest boss by squared distance (no allocation; ties go to the regular enemy, which is irrelevant in play). All three call sites use it; the lightning chain after the first strike is unchanged (it already chains to the next-closest). `MeleeCleave` (facing arc), areas and the Mage's blink are not aimed and stay unchanged. Update the `CombatContext.bosses` doc comment ("bosses are prioritised") to say bosses are ordinary targets.

## R10. Data and migration (FR-019)

No migration and no schema change: `unlocked_stages` is a jsonb list of ids and `selected_stage_id` text. Old accounts keep working (their unlocked ids `stage_1..5` exist), and the user may wipe all data at release. Existing items are untouched. Resume snapshots from before 013 resume with the new wave tables (dev only; the user's data may be wiped).

## R11. Documents (FR-020)

`docs/vision.md`: §3 (where we are: 50 stages), §4.4 (stage structure: wave counts, boss waves with company and multi-boss, per-stage scaling, unlock by clearing, start-stage table for 014, gear rarity by stage), §4.2 (pacing anchors and the three reference frontiers, per-wave budget), §4.3 (stone budget wording: per wave), decision log entries 2026-10-23 and 2026-10-25 (rarity bands, chest gear chance, legendary multiplier 2.85, hard factor per stage, wave length in the model, chest index limit); the rarity multipliers wherever §4 names them.

## R12. Tests touched

Client: `stagesRules`, `waves`, `runLimits`, `materialDrops`, `materialPacing`, `stoneDrops`, `lootRules` (regular/elite base golden captured first), `useStageManager`, `runRandomWiring`, `SpawnDirector`, `BossDirector`, `GearDropSystem`, new `gearRarity` and `gearScarcity` specs, `StageCarousel`/`StageCard` component specs. Server: `runs`, `runEnd` (unlock by condition removed), `runClaims` (multi-boss chest limit, chest index limit, hard gear limits), `devTools` (50 stages). Cypress: `stage-lock.cy.ts` (50 stages, jump bar), `materials.cy.ts` if it names stages, `run-loot.cy.ts` (chests with 0 or 1 item; the developer chest always holds gear through the test-only switch, R13). `materialPacing.spec.ts` is adapted in T004 (stage 5 has 10 waves, bosses leave the composition) and rewritten in T015; `runClaims.spec.ts` claims on stage 3 waves 15/20 move to stage 31 (T004). Tests that encode the old rules are updated in the task that changes the rule, with the reason (Principle III).
