# Research: In-Run Skills Rework (feature 028)

All unknowns from the plan's Technical Context are resolved here. Code facts were read on branch
`028-in-run-skills-rework` (from `dev` at 1cd93b2, 027 merged).

## Code facts this plan builds on

- `src/data/skills.catalog.ts` holds 10 cards (`SkillCardDefinition`: `cardKey`, `title`,
  `rarity`, `weight`, `effect`, `maxLevel`, `levelDescriptions`). Read by `LevelUpDirector`,
  `HudLayer` (weapon labels), `PauseOverlay` (`getSkillDefinition`) and
  `combatBalance.rules.ts` (cards in the balance model).
- `LevelUpDirector` (Phaser side) owns the XP curve (`10 × 1.2^(level−1)`, inline constants), the
  offer (weighted, without repeats, `levelup` stream), the pick handshake (pause reason
  `levelUp`, `run:levelup-offer` → `cmd:select-levelup-card` → `run:levelup-applied`), the
  resume restore (`activeUpgrades` as a flat key list, `pendingLevelUpChoices`) and the weapon
  register calls.
- `CombatSystem` holds `WEAPON_LEVELS` (4 levels per weapon), divides the cooldown by
  `player.attackSpeed`, rolls **one** crit per burst on the `combat` stream, and fires
  `ProjectilePool` dots. Hits are resolved in `RunScene.onProjectileHitEnemy/Boss` (Arcade
  overlap, `hitSprites` against double hits, `piercesRemaining`, shieldbearer block).
- `SkillHits.hitArea` (feature 027) is an allocation-free area hit over `enemies.all` and
  `BossDirector.allBosses` with a crit roll per target, optional knockback (regular enemies only),
  optional "hit once" sets, damage numbers through a callback and kills handed over after the
  loops. `skillHitDamage` is pure in `src/data/specialSkills.rules.ts`.
- `Player.addRunBonus` adds flat values; `addRunMultiplier` multiplies the running value (pick-order
  dependent). `Player.applyStats` is applied only while waiting for start (gear is fixed in a run).
  `player.def` is never read for damage.
- XP collection is unconditional (`XpSystem`: gems home in with no radius). `pickupRadius` gates
  only gear drops and chests.
- Regular spawns: `scheduledSpawnsBy(stage, difficulty, t)` = `BASE_SPAWN_RATE (1.2/s) ×
  stageCountMultiplier(stage) (1 + 0.04 × (stage − 1), cap 2.5) × densityOf(difficulty) (hard
  2.5) × cumulative(t)`; the type mix (`compositionAt`) adds richer XP types on later stages.
  Measured expected XP of all scheduled regular enemies over 15 minutes on normal: stage 1
  2,956, stage 10 4,590, stage 30 7,368, stage 50 8,529 (plus 270–1,350 event enemies, 10–14
  mini-bosses at 5 XP, 3 bosses at 25 XP).
- One boss per boss phase (feature 015); `RunScene.onBossKilled` → `BossDirector.onBossKilled`
  (loot chest) → `arena.open()` → `stageDir.notifyBossKilled()`.
- Kill gold goes to `runGold` (reported as `killGold` at run end). The server caps it at
  `floor(maxKillGold(stage, difficulty, t) × (1 + goldBonus))` in `server/src/runs/end-caps.ts`
  (an over-limit value is **capped** and a violation recorded, not refused). `maxKillGold` lives in
  the shared `src/data/runLimits.ts`, copied to the server by `server/scripts/sync-shared.mjs`.
- The effects atlas build (`scripts/effect-art/build.ts`, `config.ts`: `EFFECTS`,
  `EFFECTS_OUTPUT_DIR`, `EFFECTS_BUDGET_BYTES`) writes one atlas; `RunScene.preload` loads it with
  `EFFECTS_ATLAS_KEY`; `tests/unit/effectArt/effectAssetsBudget.spec.ts` pins its frame list
  (69 frames) and 512 KB budget.

## R1. Catalog shape and keys

**Decision**: rewrite `src/data/skills.catalog.ts` around three card kinds.

- `kind: "active"`: `cardKey` (the active id), `title`, `megaName`, `pairKey` (its passive), 5
  `levelDescriptions`, `rarity`, `weight`.
- `kind: "passive"`: `cardKey`, `title`, `stat` (`atk` | `attackSpeed` | `moveSpeed` | `hp` |
  `critChance` | `critDmg` | `activeCooldown`), `perLevel` (a fraction for
  percentages, a fixed amount for `critChance`/`critDmg`), 5 `levelDescriptions` (each naming
  the new total), `rarity`, `weight`, optional `pairKey` (its active; null for Focus).
- `kind: "fallback"`: `fallback_heal`, `fallback_gold`; never owned, never counted in a slot,
  never written to `activeUpgrades`.

Keys: actives `twin_fang`, `fireball`, `shuriken`, `toxic_pool`, `wind_boomerang`,
`golden_ward`; passives `might`, `haste`, `swift_feet`, `vitality`, `critical_eye`,
`deadly_strikes`, `focus` (Magnet was dropped by the user at the Phase B gate: XP needs no pickup radius). `MAX_SKILL_LEVEL = 5`, `ACTIVE_SLOTS = 6`,
`PASSIVE_SLOTS = 6`, `OFFER_SIZE = 3` live in the catalog file.

The card effect union in `src/types/skills.ts` becomes `ActiveSkillEffect | PassiveSkillEffect |
FallbackEffect`; the old `stat-bonus`, `stat-multiplier`, `new-weapon`, `weapon-upgrade` and
the unused `passive` kinds go (Principle VI). `SkillCard` keeps its fields (`level`, `maxLevel`,
`isMega`, `title`, `description`) and gains `skillKind`.

**Rationale**: one table drives offers, card text, the HUD, the pause screen and the balance model.
**Alternatives**: keep `stat-bonus`/`stat-multiplier` and add pairing beside them, rejected: the
pick-order bug lives in that split.

## R2. Offer and chest rules are pure

**Decision**: `src/data/skillOffers.rules.ts` (pure, Principle IX), on a `RunSkillLevels`
(`Readonly<Record<cardKey, level>>`):

- `canOffer(levels, card)`: level < 5; a not-owned skill only while its kind has a free slot; an
  active at level 4 only if `levels[pairKey] ≥ 1`.
- `rollOffer(levels, rng, size = 3)`: weighted sampling without repeats over `canOffer` cards, one
  `rng()` draw per card; missing places are filled with fallback cards (`fallback_heal` first,
  then `fallback_gold`, then heal again), so an offer is always 3 cards with distinct keys where
  possible. Same order of draws as today (pool order = catalog order).
- `rollChestUpgrades(levels, rng, count = 3)`: the same sampling over **owned** skills that
  `canOffer`, distinct skills, one draw each, then fallback rewards for the missing places.
- `nextCardFor(levels, cardKey)`: the next level, `isMega` (an active going to 5), the title
  (`megaName` for a Mega; `Title Lv.N` above level 1) and the level's description.

The `levelup` stream draws both offers and chest upgrades (chest choices follow the run seed,
FR-021).

**Rationale**: testable without Phaser; the server could run it later.

## R3. Passives apply once to the permanent stat

**Decision**: `src/data/runStats.rules.ts` (pure):

- `runPassiveTotals(levels)`: sums `perLevel × level` per stat.
- `applyRunPassives(permanent: CharacterStats, levels): CharacterStats`: `atk`, `attackSpeed`,
  `moveSpeed` = `permanent × (1 + total)`; `pickupRadius` unchanged; `hp` = `round(permanent.hp × (1 +
  total))`; `critChance`, `critDmg` = `permanent + total`; `def` unchanged.
- `activeCooldownFactor(levels)` = `max(ACTIVE_COOLDOWN_FLOOR, 1 − focusTotal)` (floor 0.5, never
  reached with 5 × 6%).

`Player` keeps `permanentStats` (set in the constructor and in `applyStats`) and gains
`setRunPassives(levels)`: it recomputes every stat from `permanentStats`; when `maxHp` rises it
adds the same amount to `hp` (Vitality heals the gain, FR-017). `addRunBonus` and
`addRunMultiplier` are removed with their tests. `LevelUpDirector` calls `setRunPassives` after
every passive level (pick, chest, resume restore) and then emits `run:stats-changed` as today.

**Rationale**: FR-014 by construction: the result depends only on the totals.
**Alternatives**: keep incremental application with a reorder, rejected (fragile on resume).

## R4. Active skills: one system, six small classes

**Decision**: `CombatSystem.ts` is replaced by `src/game/systems/ActiveSkillSystem.ts` (the
orchestrator, implements the renamed `ActiveSkillRegistry`: `addSkill`, `setSkillLevel`,
`getActiveSkills`; it builds its own `SkillHits` on the run's `combat` stream, apart from the
special skills' instance on `skills`) and one class per active under `src/game/systems/actives/`:
`TwinFang.ts`, `Fireball.ts`, `Shuriken.ts`, `ToxicPool.ts`, `WindBoomerang.ts`,
`GoldenWard.ts`. Each implements `ActiveSkill { setLevel(level); update(deltaMs,
cooldownFactor); clear() }` and builds its fixed pools in its constructor, which runs when the
skill is first added (never per cast). Tuning per level lives in
`src/data/activeSkills.config.ts`; per-skill pure maths (fan angles, boomerang path, meteor
fall, bounce search order, tick timing) in `src/data/activeSkills.rules.ts`.

- **Cooldowns** (FR-010): each skill accumulates game delta (the same `effectiveDelta` the
  combat system gets today) against `cooldownMs[level] × cooldownFactor` (Focus only). The
  accumulator is capped at one period, as today. `player.attackSpeed` is not read.
- **Damage** (FR-009): `skillHitDamage(player.atk, multiplier, isCrit, player.critDmg)` with
  `isCrit = combat() < player.critChance` **per enemy hit**.
- **Cooldown factor without allocation** (plan review W4): `LevelUpDirector` keeps one cached
  `RunSkillLevels` object and the cached `activeCooldownFactor`, rebuilt only on a pick, a chest
  upgrade or a restore; `getCooldownFactor()` returns the cached number.
- **`Targetable`** (today exported by `CombatSystem.ts` and imported by `BasicAttackSystem.ts`,
  `attacks/AttackStrategy.ts`, `attacks/HitscanLightning.ts`, `attacks/ProjectileAttack.ts`) moves
  to `src/game/util/math.ts` beside `TargetLike`; the four importers follow.
- **Pure motion and timing**: the boomerang's velocity step (`boomerangStep`: out phase with
  deceleration, then homing to a point) and the tick schedule (`ticksDue(elapsedInPoolMs,
  stepMs, tickMs)`) are pure in `activeSkills.rules.ts`; `Projectile.update` and the pool classes
  call them (Principle IX).
- **Clock**: `ActiveSkillSystem` keeps `elapsedMs`, the sum of the deltas it is updated with (game
  time), and hands it to the skills; poison and bloom timing read it.
- **Hero position**: the classes read `player.container.x/y`, never `getWorldPosition()` (which
  allocates).

**Moving actives reuse `ProjectilePool`** (Twin Fang, Shuriken, Fireball, Wind Boomerang): the
pool's Arcade overlap with enemies and bosses already exists and is the cheapest broad phase in
the scene (no spatial grid exists). `Projectile` gains:

- `look`: adds `dagger`, `daggerMega`, `shuriken`, `fireball`, `wind` (texture and frame from the
  skills atlas, body radius per look in `skillArt.config.ts`); only the look switch changes the
  texture, as today.
- `activeSkill: ActiveSkill | null` and `damageMultiplier`: an active projectile carries no fixed
  damage or crit; the skill resolves the hit.
- `mode`: `pierce` (today's behaviour), `ricochet`, `explode`, `boomerang`.
- `spin` (rad/s) for the shuriken and `frameCount`/`fps` for animated looks, stepped in `update`.

`RunScene.onProjectileHitEnemy/Boss` keep the shared steps (double-hit guard, arrow narrow phase,
shield block) and hand an active projectile to `activeSkills.resolveProjectileHit(projectile,
target, isBoss)`, which applies damage, shows the number, reports kills and returns whether to
release. A shieldbearer's block is tested first without releasing (the block test is split out
of `blockWithShield`); an active projectile that is blocked goes to
`resolveProjectileHit(projectile, target, isBoss, blocked = true)`, so a fireball explodes on the
shield and the others are released, with the block spark either way. `ProjectilePool` gets one
`onExpired(projectile)` listener, called before a release at range end, so a fireball explodes
at the end of its range.

**Area actives use `SkillHits.hitArea`** (fireball and meteor explosions, Toxic Pool ticks,
Golden Ward ring), so bosses, crit per target, knockback and kill hand-over stay one code path.
Each active class keeps its own `AreaHit` member and refills it per hit.

**Rationale**: six behaviours do not fit one 4-row table; classes per skill follow 027's
`skills/` pattern (Principle VI). Reusing the projectile pool keeps one physics path.
**Alternatives**: every active scans `enemies.all` per frame per projectile (about 50k distance
checks a frame at Megas with 3,000 enemies), rejected for phones.

## R5. Per-skill behaviour (start values in data-model.md)

- **Twin Fang** → Blade Fury: a fan of `count` daggers (odd counts, so one flies on the aiming
  line) at the nearest target (`nearestTarget`, 520 px as today), `pierce` mode with 0 pierces at
  levels 1–4. Blade Fury: 7 daggers in a narrow 24° fan, 2 pierces each, `daggerMega` art, so a
  single target takes 3 of them (FR-011; data-model §5 single-target table).
- **Fireball** → Meteor Strike: one or more fireballs at the nearest target, `explode` mode: the
  first hit (or the range end, or a shield) releases it and calls `hitArea` at that point with
  `explosionRadius`, then plays an explosion sprite from a fixed pool (Revision 3: the Fireball's explosion is the 14 `flame2` burst frames of pack 460474, look `fireballBurst`; Fire Explosion is the meteor's impact only. Revision 2: the 12 pack-153715 `Fire Explosion` frames, look `fireExplosion`, replacing `Flame` / `Explosion_1`), centred on the struck target. Meteor Strike: every
  cooldown, `count` meteors aim at the densest crowd cells (R6); each meteor sprite (the same 12
  meteor frames) falls from `METEOR_FALL_OFFSET` (up and to the left) to the point over
  `METEOR_FALL_MS`, while a shadow sprite under the point grows from 0.2 to 1 scale and alpha;
  the impact calls `hitArea` and plays the explosion. With fewer non-empty cells than meteors,
  the extra meteors repeat the fullest cell, each shifted by `METEOR_REPEAT_OFFSET_PX` (24) on
  a fixed ring, so a lone boss takes every meteor (plan review W3). The shadow texture (a soft dark ellipse) is
  generated once with `Graphics.generateTexture` in the scene (like `Chest`'s texture).
- **Shuriken** → Storm Star: `ricochet` mode: on a hit, the shuriken (still alive) turns to the
  nearest alive enemy or boss within `BOUNCE_RANGE_PX` that is not in its `hitSprites`
  (`nearestUnhitTarget`, allocation-free, R7); with no such target or no bounces left it is
  released. Storm Star: more bounces; on its last hit it splits into `splitCount` shurikens
  fired outward in an even fan, each with 1 bounce (they are pooled projectiles; a full pool skips
  the split).
- **Toxic Pool** → Venom Bloom: every cooldown, a pool appears at the nearest enemy (or, with
  none in range, at a random point `POOL_FALLBACK_DISTANCE_PX` around the hero, `combat`
  stream). It lasts `durationMs` and ticks `hitArea` (no knockback) every `tickMs`. Each tick
  passes a member `Set<Enemy>` as `hitEnemies` (cleared before the tick), then walks it and sets
  `poisonedUntilMs = elapsedMs + POISON_MEMORY_MS` on each (a new number field on `Enemy`, reset
  on spawn), then clears it; `SkillHits` needs no change. Venom Bloom:
  `ActiveSkillSystem.onEnemyKilled(enemy)` (called from `RunScene.onEnemyKilled`) only **queues**
  a bloom at the death point (a fixed queue of `BLOOM_QUEUE_SIZE` 8 points, at most one per
  `BLOOM_MIN_INTERVAL_MS`); the queue is turned into pools at the start of the next `update`, so
  a bloom never hits inside another `hitArea`'s kill loop. A full queue or pool skips it. Art: the 10
  `Explosion_9` frames, played once to the full cloud, then held on the last 3 frames in a loop,
  then faded.
- **Wind Boomerang** → Typhoon (**Revision 2, 2026-11-07**, data-model §5: level 5 has no crescents; a random-direction typhoon moves in a straight line for 1.5 s and ticks `hitArea` six times, `typhoon` frames looped, not a projectile; the Cyclone text below describes levels 1–4 only): a `wind` crescent thrown at the nearest target in `boomerang`
  mode: out for `outMs` (decelerating), then it homes back to the hero's current position and is
  released within `CATCH_RADIUS_PX` of him (or after `MAX_FLIGHT_MS`). At the turn its
  `hitSprites` are cleared, so each enemy can be hit once out and once back. Levels 1–4 vary the count, speed and size. The 18 `Double Wind Slashes` frames loop while it flies.
- **Golden Ward** → Divine Halo (**superseded 2026-11-07** by data-model §5 "Revision 1": orbiting orbs, contact hits, no knockback; Divine Halo = gold ring of packed orbs; **and 2026-11-08** by "Revision 4": levels 1–4 are hitting magenta sparks, the halo's 3 sparks hit on top of its band, still no knockback): an always-on ring sprite on the hero (the 12 `Strength Buff`
  frames looping, under the hero) and a `hitArea` at the hero every `tickMs` (its cooldown, so
  Focus shortens it) with `radius` and `knockback`. Divine Halo: larger radius, more damage,
  stronger push and a gold tint pulse.

## R6. Densest crowd for Meteor Strike

**Decision**: pure `densestCells(enemyXs, enemyYs, aliveCount, originX, originY, halfSizePx,
cellPx, counts: Int32Array, out: Float64Array, wanted)` in `activeSkills.rules.ts`: counts the
alive enemies in a square grid centred on the hero (`METEOR_GRID_HALF_PX` 480, `cellPx` 96 → a
10 × 10 grid, scratch arrays allocated once by `Fireball`), and writes the centres of the `wanted`
fullest cells (ties: nearest to the hero; empty grid: the nearest target, else nothing fires).
`Fireball` fills reusable `Float64Array` position buffers from `enemies.all` (alive only) once per
meteor cast, not per frame. Bosses count as a cell with `BOSS_CELL_WEIGHT` (10), so a boss fight
still aims at the boss.

**Rationale**: O(n) per cast, no allocation, testable. **Alternatives**: per-enemy neighbour
counts (O(n²)), rejected.

## R7. Allocation-free target search

**Decision**: `nearestTarget` in `src/game/util/math.ts` gets a sibling
`nearestUnhitTarget(origin, enemies, bosses, maxDistSq, excluded: ReadonlySet<unknown>)` (no
Phaser import, so `math.ts` stays a pure helper) that skips
dead targets and sprites in `excluded`. No closures or arrays are created per call.

## R8. Level-up pace scales with the stage's XP

**Decision**: `src/data/runLevel.rules.ts` (pure):

- `RUN_XP_BASE = 30`, `RUN_XP_STEP = 15`; `baseXpRequired(level) = 30 + 15 × (level − 1)`.
- `expectedStageXp(stage, difficulty)`: the XP of every scheduled regular enemy
  (`scheduledSpawnsBy` differences per second × the mean `xpValue` of `compositionAt`, swarmer
  slots counted as `slotsPerDraw` describes) plus the event enemies, over the full stage, cached
  per stage and difficulty.
- `stageXpScale(stage, difficulty) = expectedStageXp(stage, difficulty) / expectedStageXp(1,
  "normal")` (stage 1 normal = 1; stage 30 about 2.6, stage 50 about 3.1 from the measured XP; hard about 2.5× its normal).
- `runXpRequired(level, scale) = round(baseXpRequired(level) × scale)`.

`LevelUpDirector` takes the scale in its constructor (RunScene computes it once from the run's
stage and difficulty) and uses `runXpRequired` instead of its inline constants. Hero XP (meta) is
untouched.

**Pace check** (SC-001, SC-002): a unit test simulates a run per stage (1, 10, 30, 50) with a
test-only `PACE_KILL_SHARE = 0.9` (declared in the spec, not exported by the rules) of scheduled regular and event enemies killed when they spawn, every
mini-boss and boss killed, and no skill chests: the first level-up lands at 25–35 s and the 15:00
level gives 17–20 level-ups, and the stage spread is ≤ 2 levels. A measurement on stage 1 with
the new curve: 100% kills → 17 picks from regular enemies alone, first at 24 s; with the event
enemies, mini-bosses and bosses the 0.9 model lands at about 18. The exact kill share is a model
constant, not gameplay.

**Rationale**: the user agreed "scales with the stage's spawn density"; counting XP instead of
enemies also covers the richer mix of later stages (stage 50 regular XP per enemy is 15% above
stage 1's). Hard follows from the same rule.

## R9. Boss skill chests

**Decision**: a small `src/game/systems/SkillChestSystem.ts`:

- `drop(x, y)` from `RunScene.onBossKilled` when the killed boss's phase index is 1 or 2
  (`SKILL_CHEST_BOSS_PHASES = [1, 2]` in `skillChest.config.ts`), next to the loot chest
  (`SKILL_CHEST_OFFSET_PX`), through `resolveDropPoint` with the stage's obstacles. Fixed pool of
  2 sprites (the existing procedural chest texture with `SKILL_CHEST_TINT` and a soft pulse).
- `RunScene.onBossKilled` reads `this.stageDir.bossIndex` **before** `notifyBossKilled()` to know
  the phase (a `Boss` has no index). `skillChests.update()` runs only in the main update, never in
  the victory-collect or dying loops. `pushLootOutOfObstacles()` also calls
  `skillChests.resolveObstacles()` when the arena opens.
- Each update, a dropped chest within `player.pickupRadius` opens when
  `levelUpDir.canOpenSkillChest` is true (no level-up offer waiting, no chest screen open).
  Opening first **frees the chest** (so it is no longer in `skillChests.snapshot()`), then calls
  `levelUpDir.openSkillChest()`, which rolls `rollChestUpgrades` (R2), applies the 3 upgrades or
  fallback rewards, saves a heartbeat snapshot right away (the upgrades are in `activeUpgrades`
  and the chest is gone from the loot list, so a resume never applies them twice or loses them;
  plan review C1), sets pause reason `skillChest` and emits `run:skill-chest-opened`.
- Vue shows the 3 upgrades with `LevelUpModal` in a chest mode (display-only cards, one
  "Continue" button) and sends `cmd:close-skill-chest`; the director clears the pause reason.
  While the chest screen is open the scene is paused, so no level-up can trigger; a level-up that
  is already waiting blocks the chest from opening (FR-022).
- Snapshot: a ground chest is a new `LootSnapshot` member `{ type: "skillChest", x, y }`,
  written through `src/game/util/buildHeartbeatSnapshot.ts` (its context gains the skill chests)
  and restored through `src/game/util/hydrateRunLoot.ts` (a new `skillChest` branch in
  `RunLootTargets` that calls `SkillChestSystem.restore`). A resume while the chest screen is open does not show it
  again: the upgrades were applied and saved (accepted, light).

**Rationale**: separate from `BossDirector`'s loot chests, which carry server claims and gear.

## R10. Fallback cards and gold

**Decision**: `fallback_heal` heals `FALLBACK_HEAL_SHARE` (0.3) of max HP (`Player.heal`).
`fallback_gold` calls the director's `onGoldGranted()` (no argument); `RunScene` adds
`goldForKill(FALLBACK_GOLD_BASE (40), stageNumber, stageTimeMs, goldBonus)` to `runGold` (the
`killGold` of the end report), so the time scale and the gold bonus are applied once, exactly as
for a kill (plan review W2). Values in `src/data/fallbackCards.config.ts`.

Server limit (FR-005a): `runLimits.ts` gains `maxRunLevelUpsBy(stage, difficulty, t)` (the most
XP a run can have by `t`: every scheduled regular and event enemy at the best `xpValue` of the mix,
every mini-boss and boss reached, through `runXpRequired` with the stage's scale) and
`maxFallbackGold(stageId, difficulty, t) = (maxRunLevelUpsBy + 3 × skillChestsReachedBy(t)) ×
FALLBACK_GOLD_BASE × goldTimeScale(stage, ∞)`. `maxKillGold` adds it before the gold tolerance.
The server changes only through `sync-shared.mjs`; its end-cap code is unchanged, and a run over
the limit is capped and recorded as today (the spec's FR-005a/SC-008 wording is aligned to this).
A server test pins a run with gold cards within the limit (kept in full) and one above (capped).

## R11. Skills atlas

**Decision**: the effect-art build gets a second target. `scripts/effect-art/config.ts` adds
`SKILL_EFFECTS` (definitions below), `SKILLS_OUTPUT_DIR = "src/assets/skills"`,
`SKILLS_BUDGET_BYTES = 524_288`; `checkEffectInputs` takes the list to check. `build.ts` reads
`--atlas skills` (default: `effects`, so the existing command and its output are unchanged) and
writes `skills-atlas.webp` + `.json`. New npm script `skill-art:build` = `node
scripts/effect-art/build.ts --atlas skills`, run by hand with the packs in `~/Downloads`.

| key | pack folder | frameDir | frames | build scale (start) |
|---|---|---|---|---|
| `dagger` | `Liors Fantasy RPG Icons Pack` | `256x256/Daggers` | `Dagger1.png` | 0.2 |
| `daggerMega` | same | same | `Dagger6.png` | 0.2 |
| `meteor` | `craftpix-net-153715-fire-and-earth-magic-sprites-for-top-down-games` | `Meteor/PNG` | `Meteor_Frame_01..12.png` | 0.15 |
| `explosion` (replaced by `fireExplosion`, Revision 2) | `craftpix-net-840730-free-animated-explosion-sprite-pack` | `PNG/Explosion_1` | `Explosion_1..10.png` | 0.35 |
| `shuriken` | same 840730 | `PNG/Explosion_7/4` | `Explosion_3_2.png` | 0.3 |
| `toxic` | same 840730 | `PNG/Explosion_9` | `Explosion_1..10.png` | 0.3 |
| `wind` | `craftpix-net-837255-free-magic-slash-effects-asset-pack` | `Double Wind Slashes/PNG` | `Double Wind Slashes_Frame_01..18.png` | 0.15 |
| `ward` | `craftpix-net-207889-magic-buff-effects-pack-for-top-down-games` | `Strength Buff/PNG` | `Strength Buff_Frame_01..12.png` | 0.3 |

Source sizes checked: Meteor 1024 × 320, Explosion_1 550 × 550, Strength Buff 640 × 800,
Double Wind Slashes 800 × 600, the cyan star 150 × 150, daggers 256 × 256. The design talk's
estimate is about 276 KB; the build prints the total and refuses to write over budget. Scales
are start values: the play test may change them within the budget.

`src/game/effects/skillAssets.ts` (Phaser-side, like `effectAssets.ts`) exports
`SKILLS_ATLAS_KEY`, `SKILLS_ATLAS_URLS` and the frame-name arrays; the frame counts live in
`src/data/skillArt.config.ts`. `RunScene.preload` loads the atlas beside the effects atlas. A new
`tests/unit/effectArt/skillAssetsBudget.spec.ts` pins the files, the 512 KB budget and the 65
frame names; the effects budget spec is untouched (SC-006: its atlas files are not rebuilt).
`src/assets/skills/SOURCES.md` lists the packs and licences. **Open item**: Lior's pack ships no
licence file; the user confirms the download page's terms (recorded in SOURCES.md) before
release. It does not block the build.

## R12. Level-up card, HUD and pause screen

**Decision**: `LevelUpModal.tsx`: pips for every non-fallback card (5), the title from the card
(the director already puts the Mega name in it), the subtitle "Choose a skill to grow stronger",
fallback cards without pips, cards keyed by `card.id` (an offer can hold two heal cards; the pick
still sends `cardKey`); a chest mode (R9) with its own test ids (`skill-chest-modal`,
`skill-chest-card-<cardKey>-<index>`, `skill-chest-continue`), so the Cypress helpers that click
`levelup-card-*` never touch a display-only chest card. `HudLayer` reads active titles from the
new catalog by `cardKey` (the weapon id is the card key) and draws `MAX_SKILL_LEVEL` pips instead
of its hard-coded 4. `PauseOverlay` and `src/components/meta/ResumeRunModal.tsx` move to
`getSkillDefinitionByKey` and show each definition's `description` (a one-line summary every
active and passive carries; fallback keys are never recorded). `GroundTooltip` also hides on
`run:skill-chest-opened`. Layout and styles otherwise unchanged (FR-026).

## R13. Bridge events

- Unchanged shape: `run:levelup-offer { cards }`, `cmd:select-levelup-card`,
  `run:levelup-applied`, `run:skills-restored`, `run:skill-mega { weaponId }`,
  `run:weapons-changed` (lists the actives; `weaponId` = active key; `isMega` = level 5).
- New: `run:skill-chest-opened { upgrades: SkillCard[] }` (the 3 applied upgrades, each at its
  new level, or fallback cards) and `cmd:close-skill-chest {}`.
- `run:levelup-applied` is also emitted once per applied chest upgrade, and for fallback picks
  too (the Cypress helpers `answerOpenOffer` / `answerLevelUpIfOpen` wait for it after any pick);
  `PauseOverlay` ignores fallback keys and keys it already lists (one chip per skill).

## R14. Resume and old saves

`activeUpgrades` keeps its flat format (a key repeated per level, grouped in pick order). Restore
applies **only two filters**: an unknown key (an old save's `arcane_orb`, `sharper_strikes`,
`prismatic_surge`, `iron_skin`, `rapid_fire`) is skipped and a level above 5 is ignored. It never
applies the slot or pair checks, because `[twin_fang ×5, swift_feet]` must restore Blade Fury
although Swift Feet comes later in the list (plan review W1). `pendingLevelUpChoices` with an
unknown key drops the pending offer (today's behaviour). No migration (sole player, data may be
wiped). Cypress `cypress/support/storage.ts` uses `["might"]` instead of `["sharper_strikes"]`.

## R15. Balance model (FR-025)

`combatBalance.rules.ts` applies `power.cards` through `applyRunPassives` (the game's own rule)
instead of reading `stat-bonus`/`stat-multiplier` effects. New reference builds (picks are levels
per passive; actives are not modelled, as before):

| minute | cards |
|---|---|
| 3 | might 1, critical_eye 1 |
| 6 | might 2, critical_eye 1, deadly_strikes 1, haste 1 |
| 9 | might 3, critical_eye 2, deadly_strikes 2, haste 2 |
| 12 | might 4, critical_eye 3, deadly_strikes 3, haste 2 |

`CARD_BUILD_TOLERANCE = 0.05` in the rules file; the FR-025 test becomes `at(minute) ≥ at(3) ×
(1 − 0.05)` on all 50 stages. If it fails, the per-level values of Might, Haste, Critical Eye or
Deadly Strikes are lowered (not the builds, not the tolerance) and the change is reported.

## R17. Product vision

`docs/vision.md` is updated in the same feature (Governance): the FR-025 card check now has a 5%
tolerance (line about "never kills a grunt faster" and the 0.1% margin), the weapon-card rework
line becomes the 028 skill set (6 actives, 7 passives, pairing, 5 levels), the bosses at 05:00
and 10:00 also drop a skill chest, and the run level curve and its stage scale are described.

## R16. What leaves

`CombatSystem.ts` and `tests/unit/systems/CombatSystem.spec.ts` (replaced), `WEAPON_LEVELS`,
`WeaponLevelConfig`, `Player.addRunBonus/addRunMultiplier`, the old card kinds, the old XP
constants in `LevelUpDirector`, and the hero config field `startingWeaponId` (no code reads it,
and the Mage's value names the removed Arcane Orb; Principle VI).
