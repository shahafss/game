# Research: Chest and Gear Drop Redesign (feature 026)

All numbers below were computed on 2026-11-04 with the repository's own rules (schedule, timeline,
budget curve) by a fitting script in the planner's scratchpad. "Full run" = a won run of the
stage at normal difficulty, full material factor, every scheduled enemy killed (the
`MODEL_KILL_SHARE = 1` convention of 015). "Per hour" (SC-007 only) = full won runs back to back,
one run = 900 s of stage time + 3 boss fights x 45 s (`BOSS_FIGHT_MODEL_SECONDS`) = 17.25 min.

## R1. Rarity odds: the unlock bands

**Decision**: a new pure function `gearRarityOdds(source, stageNumber)` with
`source: "kill" | "mini" | "boss"` (the old `"regular" | "elite" | "chest"` names go). Per stage:

| Stages | Newest tier | Unlocked (older, newest last) | Band first → last |
|--------|-------------|-------------------------------|-------------------|
| 1–14 | uncommon | common, uncommon | 1 → 14 |
| 15–29 | rare | common, uncommon, rare | 15 → 29 |
| 30+ | epic | common, uncommon, rare, epic | 30 → 50 (held above 50) |

Build order of the odds (FR-003), for a source and a stage:

1. `legendary` = 0 for kills and below stage 41; mini 0.0005 → 0.002, boss 0.005 → 0.02, linear on
   41 → 50, held above 50 (FR-004, today's numbers).
2. `early` (boss only) = Rare on stages 10–14 and Epic on stages 25–29, `0.02 x (stage - 9)` and
   `0.02 x (stage - 24)`: 2 / 4 / 6 / 8 / 10%.
3. `remainder = 1 - legendary - early`.
4. `share = 0.10 + 0.50 x progress + bonus`, `progress = min(1, (stage - first) / (last - first))`,
   `bonus` = 0 (kill), 0.15 (mini), 0.30 (boss). The newest tier gets `share x remainder`.
5. The rest, `(1 - share) x remainder`, is split over the older unlocked tiers with weights
   1, 1/2, 1/4 (the tier right below the newest first), normalised. One older tier takes it all.

The odds of a stage and source are memoised and frozen as today (no allocation per drop).

**"Share" is a share of the remainder** (FR-003 step order): on stage 14 a boss chest piece is
Rare 10%, Uncommon 0.9 x 0.9 = 81%, Common 9%. User Story 2 AS2 ("the Uncommon share is ... 90%
(boss)") reads with the same word; the tests check the FR-003 construction.

Odds check (percent; c / u / r / e / l):

| Stage | Kill | Mini chest | Boss chest |
|-------|------|------------|------------|
| 1 | 90 / 10 | 75 / 25 | 60 / 40 |
| 14 | 40 / 60 | 25 / 75 | 9 / 81 / 10 (early Rare) |
| 15 | 30 / 60 / 10 | 25 / 50 / 25 | 20 / 40 / 40 |
| 29 | 13.33 / 26.67 / 60 | 8.33 / 16.67 / 75 | 3 / 6 / 81 / 10 (early Epic) |
| 30 | 12.86 / 25.71 / 51.43 / 10 | 10.71 / 21.43 / 42.86 / 25 | 8.57 / 17.14 / 34.29 / 40 |
| 50 | 5.71 / 11.43 / 22.86 / 60 | 3.56 / 7.13 / 14.26 / 74.85 / 0.20 | 1.40 / 2.80 / 5.60 / 88.20 / 2.00 |

The roll stays `rollRarityFromOdds` (one draw, legendary first, then epic, rare, uncommon,
common). 013's property "the same draw never gives a lower rarity on a higher stage" no longer
holds at band edges (the boss chest's Common share grows from 9% on stage 14 to 20% on stage 15,
because the early Rare ends and the halving starts over) and is dropped with 013's tests. Its intent,
"a higher stage is never worse", is kept as a weaker test: the mean rarity index of every source
never falls from stage N to N + 1 on stages 1–60 (checked: it rises at every band edge, e.g. boss
14 → 15 from 1.01 to 1.20, kill 29 → 30 from 1.47 to 1.59).

**Alternatives**: keep 013's entry stages (8/15/30) and only widen the tiers: rejected, the user
set stages 1–14 as the first band. Share of all pieces instead of the remainder: rejected, it
breaks "sums to 1" on stages with an early tier at the boss chest's 90%.

## R2. The HP / combat table stays separate (FR-019)

**Decision**: today's `RARITY_ENTRY_STAGE` (common 1, uncommon 8, rare 15, epic 30) and
`newestTier()` are no longer drop rules. They move to `src/data/enemies.config.ts` as
`BALANCE_TIER_ENTRY_STAGE` and `balanceTier(stageNumber)`, unchanged in value; `enemies.config`
(band HP) and `combatBalance.rules` (reference hero gear) import them from there. The old
constants `BAND_SHARE_START/END`, `ELITE_SHARE_BONUS`, `CHEST_GEAR_CHANCE_FIRST/STEP`,
`chestGearChance`, `newestTierShare` and `GearSource` are removed (Principle VI).

**Rationale**: the name `newestTier` would mean two things (stage 1's drop newest tier is now
Uncommon while its HP tier stays Common). A rename at the move makes the split explicit; enemy HP
and the 2.5 s reference TTK are unchanged byte for byte (the 016 tests keep passing unchanged
except for the import path).

**Alternatives**: keep the names in `gearRarity.config` with a comment: rejected (confusing, and
it keeps the gear module the owner of combat numbers).

## R3. Upgraded drops (FR-009)

**Decision**: `rollDropLevel(rng, source)` draws exactly one number `u`:
`upgradeChance` = 0.30 (kill), 0.50 (mini), 0.80 (boss). `u < 1 - upgradeChance` → level 0.
Otherwise `v = (u - (1 - upgradeChance)) / upgradeChance` is compared with the cumulative weights
16 / 8 / 4 / 2 / 1 over 31 (+1 first): `v < 16/31` → +1, `< 24/31` → +2, `< 28/31` → +3,
`< 30/31` → +4, else +5. Constants: `DROP_UPGRADE_CHANCE = { kill: 0.3, mini: 0.5, boss: 0.8 }`,
`DROP_LEVEL_WEIGHTS = [16, 8, 4, 2, 1]` in `src/data/gearRarity.config.ts`.

A dropped +N item is `createItem({ ..., level: N })` with `investedDiamonds: 0`: stats, upgrade
path, scroll rank and dismantle gold all read `level` already (`upgrade.rules`, `upgrade.config`
`dismantleLevelBonus`), so no other rule changes. The server's items insert already writes
`item.level`.

**Alternatives**: a second draw for the level: rejected (one draw is enough and keeps the order
short).

## R4. Chest drop count and slots (FR-006, FR-007)

**Decision**: `CHEST_DROP_COUNT_ODDS` in `src/data/loot.config.ts`:
mini `[0.70, 0.22, 0.08]`, boss 1 `[0.50, 0.35, 0.15]`, boss 2 `[0.30, 0.45, 0.25]`,
boss 3 `[0.15, 0.45, 0.40]` (1 / 2 / 3 drops). A boss index above 3 (a developer chest beyond the
bosses, R11) uses boss 3's row, as `bossTimesMs` already does for the stage time. Expected extra
slots (drops 2–3) per chest: mini 0.38, boss 1 0.65, boss 2 0.95, boss 3 1.25.

Drop 1 is always gear. Each of drops 2–3 makes one **slot draw** `u` against the slot's material
chances (R5) at the run's material factor `f`:

```
[0, q_scroll x f)                          scroll
[.., + q_stone x f)                        Enhancement Stone
[.., + q_purity x f)                       Purity Stone
[q_total x f, q_total)                     empty (cut by the below-frontier factor)
[q_total, 1)                               gear
```

`q_total = q_scroll + q_stone + q_purity` (full factor). Whether a slot is gear depends only on
`u >= q_total`, never on `f`. **Every non-gear slot (scroll, stone, purity or empty) always makes
exactly one more draw, the rank draw, used only when the slot is a scroll** (plan review C1): a
slot draw that is a scroll at `f = 1` may be a stone or empty at `f = 0.3`, and without the fixed
rank draw every later draw of the chest would shift. With it, a non-gear slot always makes 2
draws and a gear slot's count depends only on the gear piece (options), so the whole chest's gear
(base, rarity, level, options of every piece) is exactly the frontier's for the same seed and a
cut material leaves its slot empty (FR-010, FR-012, the clarify answer). With `f = 1` the empty
segment has zero width.

## R5. The material model refit (FR-010)

**Budget** (`MATERIAL_BUDGET_PER_MINUTE_STAGE_1`): scroll unchanged (0.03226); stone halved
0.01971 → **0.009855**; purity stays stone / 5 → **0.001971**. Curve, rank odds, hard 1.5x and the
below-frontier factor unchanged.

**Chest slot weights**: today's elite (20) and boss (2000) entries of
`MATERIAL_ARCHETYPE_WEIGHT` were per-chest weights. They become per-**slot** weights in new
constants `MINI_CHEST_SLOT_WEIGHT = 1200` and `BOSS_CHEST_SLOT_WEIGHT = 1500`; the archetype
table keeps every kill archetype except the two chest givers
(`Record<KillMaterialArchetype, number>`, `KillMaterialArchetype = Exclude<EnemyArchetype, "elite" | "boss">`,
so `splitterCopy: 1` stays; plan review C2). Mini-bosses and bosses never roll per-kill materials
since 015.

**Chest slot chance** of kind `m` in a chest of kind `c` opened for a mini-boss / boss at stage
time `t`:

```
q_m(c, t) = chestScale_m(stage) x W_c x rise(t)
chestScale_m(stage) = budget_m(stage, normal) / (K_normal + sum_mini 0.38 x W_mini x rise(t_i)
                                                          + sum_k   E_k  x W_boss x rise(t_k))
```

`K_d` is the expected total kill weight of a full run on difficulty `d` (the regular stream and
the timeline's regular events, today's `expectedWeight` without its elite and boss terms), `rise`
today's `MATERIAL_TIME_RISE ^ stageFraction`, `t_i` the mini-boss start times and `t_k` the boss
times. `chestScale` is read **on normal at full factor**, so chests are identical on hard and on
replays (only `f` cuts them, R4): "chests identical on hard" (FR-011) holds for the gear/material
split too, and the hard gear factor (R6) is exact.

**Kill scale** of kind `m` on difficulty `d` at factor `f`:

```
killScale_m(stage, d, f) = f x (budget_m(stage, d) - chestExpected_m(stage, d)) / K_d
chestExpected_m(stage, d) = sum over the chests of a full run on d of E_c x q_m(c, t)
```

On normal `killScale = f x chestScale` (same algebra as today). The per-kill chance is today's
`killScale x archetypeWeight x rise(t)`. So a full run's expected materials are exactly
`f x budget` on both difficulties, by construction (SC-004 holds to rounding, well inside 2%).

**Fit** (`W_mini`, `W_boss` were swept; 1200 / 1500 chosen):

| Stage | Scroll budget | Share kills / mini / boss (today) | Mini chest scroll per chest (first → last mini-boss) | Boss slot material total (boss 1 / 2 / 3) |
|-------|---------------|-----------------------------------|------------------------------------------------------|-------------------------------------------|
| 1 | 0.484 | 0.271 / 0.369 / 0.360 (0.345 / 0.021 / 0.634) | 1.65% → 1.93% | 0.08 / 0.08 / 0.09 |
| 5 | 1.196 | 0.282 / 0.364 / 0.355 (0.357 / 0.020 / 0.623) | 4.0% → 4.7% | 0.19 / 0.20 / 0.21 |
| 10 | 1.988 | 0.357 / 0.325 / 0.318 (0.439 / 0.018 / 0.543) | 6.0% → 7.0% | 0.28 / 0.30 / 0.32 |
| 15 | 2.685 | 0.374 / 0.332 / 0.294 (0.470 / 0.018 / 0.512) | 7.5% → 8.8% | 0.35 / 0.37 / 0.40 |
| 20 | 3.297 | 0.408 / 0.313 / 0.278 (0.505 / 0.017 / 0.478) | 8.7% → 10.2% | 0.41 / 0.43 / 0.46 |
| 30 | 4.308 | 0.452 / 0.302 / 0.246 (0.560 / 0.016 / 0.423) | 10.0% → 11.7% | 0.47 / 0.50 / 0.53 |
| 40 | 5.089 | 0.487 / 0.293 / 0.220 (0.605 / 0.016 / 0.379) | 10.6% → 12.4% | 0.50 / 0.53 / 0.56 |
| 50 | 5.693 | 0.476 / 0.308 / 0.216 (0.604 / 0.017 / 0.379) | 11.6% → 13.5% | 0.55 / 0.58 / 0.62 |

- Mini chests: about 1.7% scroll per chest on stage 1 and 12% on stage 50 (the spec's target),
  their share of the budget 2% → about 31–37%.
- Kills give less than today on every stage (27% vs 35% on stage 1, 48% vs 60% on stage 50).
- Stage-50 boss chests: 55–62% of drops 2–3 are materials ("most", as the spec allows).
- The largest slot material total on stages 1–50 is 0.616 (boss 3, stage 50), so a slot never
  becomes all material and the `min(1, ...)` clamps never bind; a test pins `q_total <= 0.7` on
  stages 1–50. Stages beyond 50 do not exist yet; a later feature that adds them re-checks this.
- On hard the kill share of the 1.5x budget is 0.51–0.68 (always positive).

**Alternatives**: one scale per run for kills and chests (today's shape): rejected, hard and replay
chests would hold a different gear/material split, so "chests identical on hard" and the exact
hard factor would fail. Fixed per-stage slot tables: rejected, the weight model reuses 012/015's
machinery and keeps the budget exact by construction.

## R6. Gear amounts and the hard kill factor (FR-011)

Expected gear of a chest opened at stage time `t`: `1 + E_c x (1 - q_total(c, t))` (drop 1 plus the
gear slots; independent of the factor). Per full normal run:

```
N_kill = kills_normal x 0.01
N_chest(d) = sum over the chests of a full run on d of (1 + E_c x (1 - q_total(c, t)))
hardGearChanceFactor(stage) = (1.5 x (N_kill + N_chest(normal)) - N_chest(hard)) / (kills_hard x 0.01)
```

Memoised per stage, derived (not hand-set). Today's mini-boss count is the same on both
difficulties, so `N_chest(hard) = N_chest(normal)`. Values: **0.758 (stage 1) → 0.660 (stage 40)
→ 0.663 (stage 50)**, today 0.620 → 0.608. `gearDropChance(difficulty, stage)` drops its
`isElite` parameter (mini chests no longer use a gear chance) and is `0.01 x factor` on hard.

## R7. Draw order of every rule (FR-013)

Every rule takes its own `rng` from `createRng(deriveSeed(runSeed, "<kind>:<index>"))` as today
(kill gear `gear:<i>`, boss chest `chest:<i>`, mini chest `miniChest:<i>`, scroll `scroll:<i>`);
the seeds and keys do not change. The order is part of each rule and is written in its doc
comment and in [contracts/shared-rules.md](contracts/shared-rules.md):

- **Kill gear** (`rollGearDrop`): base, rarity (kill odds), level (kill). 3 draws.
- **Boss chest** (`rollChestLoot`): drop count, gold, diamonds; then for each drop in order:
  drops 2–3 first make the slot draw (R4); every non-gear slot (scroll, stone, purity, empty) then
  makes the rank draw, used only for a scroll (fixed draw count, R4); a gear piece draws base,
  rarity (boss odds), level (boss), the drop-option chance, and only on a hit on an enhanceable
  slot `rollItemOptions` (`1 + 2 x count` draws).
- **Mini chest** (`rollMiniChestLoot`): drop count, gold, diamond chance; then the drops exactly
  as the boss chest, with the mini odds, mini level chances and mini slot chances.
- **Kill materials, scroll rank of a kill scroll**: unchanged.

Variable draw counts are fine because each chest has its own derived stream. Rolls for a given
seed differ from before (accepted, FR-013; player data may be wiped).

## R8. Chest roll shape and the claim (FR-014)

`ChestRoll` becomes `{ drops: ChestDrop[]; gold; diamonds }` with
`ChestDrop = { kind: "gear"; item: ItemRoll } | { kind: "material"; material: MaterialId }`
(a scroll's material id carries its rank, e.g. `scroll_low`); an empty slot is not in `drops`.
`chestItems(roll)` and `chestMaterials(roll)` (counts, so two scrolls of the same rank are 2)
read it. `ItemRoll` gains `level: number`.

The server's chest claim grants every gear piece (rarity, level, options) and the material counts
in the one transaction it already uses, writes one ledger row per item (details gain `level`)
and one row for gold, diamonds and materials, as today. `scalesOf(run)` and its cache go (their
only callers were the chest rolls; the limits build their own scales); chests take
`run.materialFactor`. Claim limits: kill gear and kill materials follow the
shared rules (new hard factor, new kill scales) automatically; chest limits (chests per boss and
mini-boss reached) stay. Dev runs keep skipping the limits.

## R9. Client wiring

- `BossDirector` gets the run's `materialFactor` (from `buildRunRandomWiring`, which already has
  it) instead of `materialDropScales`, rolls through the new rules, spills every gear drop with its
  level and every material unit as 025 does, and reports the chest claim once.
- `GearDropSystem.rollDropItem` creates the item with the rolled level; its per-kill material
  chances use the new kill scales (`materialDropScales` keeps its name and signature, it now returns
  kill scales).
- Ground tooltip (FR-016): `GroundDropArt` item variant gains `level`; `GearDrop` sets it on spawn
  (reused object, no allocation); `GroundTooltip` shows `<name> +N` for `N > 0`. The lobby already
  shows `level` on `ItemTile`, `ItemCard`, `ItemTooltip`, the Blacksmith and the paper doll; the
  run result list is checked by a task.
- Resume: chest indices and spilled items are already in the snapshot; an item's `level` is part
  of `Item`, nothing new.

## R10. Frontier model and pacing tests

`tests/unit/data/helpers/frontierModel.ts` reads chest gear from `chestGearChance` and chest
materials from the old chest chances. It is rewired to the new rules (expected chest gear R6,
expected chest materials R5, the new odds), so `gearScarcity`, `materialPacing` and
`heroLevels` keep their meaning:

- `materialPacing`: scrolls per hour stay within the 10% band of the baseline (the budget is the
  same; the time spread shifts a little from boss chests to mini chests); stones and purity are
  compared with **half** the baseline (a deliberate change, reason stated in the test).
- `gearScarcity`: the 013 assertions (no tier below its entry stage, only common on 1–7, strict
  rarity order) are replaced by the 026 ones (R1 mean-index rule, unlocked tiers only, SC-005
  hard ratio); the information print gains the SC-007 table.
- The pinned-constants test of 015 T013 is updated for the new stone and purity budget values.

## R11. Developer chests (FR-015)

The `forceGear` parameter and both callers' "beyond the bosses reached" checks are removed. A
developer chest (`cmd:debug-spawn-chest`) is rolled like any boss chest of its index (boss index
above 3 → boss 3's drop-count row and time). The server keeps refusing such an index in normal runs
(`chest_index_over_bosses`); dev runs skip the limits as today.

## R12. SC-007 information (not targets)

Per full normal run (gear pieces by source; today in brackets):

| Stage | Kills | Mini chests | Boss chests | Total | Upgraded | +5 |
|-------|-------|-------------|-------------|-------|----------|----|
| 1 | 24.3 (24.3) | 13.6 (0.5) | 5.6 (1.5) | 43.5 (26.3) | 18.6 | 0.60 |
| 8 | 31.1 (31.1) | 13.0 (0.5) | 5.1 (1.5) | 49.2 (33.1) | 19.9 | 0.64 |
| 15 | 39.6 (39.6) | 14.0 (0.55) | 4.8 (1.5) | 58.3 (41.6) | 22.7 | 0.73 |
| 20 | 44.6 (44.6) | 13.8 (0.55) | 4.6 (1.5) | 63.0 (46.7) | 23.9 | 0.77 |
| 30 | 56.4 (56.4) | 14.8 (0.6) | 4.4 (1.5) | 75.6 (58.5) | 27.8 | 0.90 |
| 41 | 67.5 (67.5) | 16.0 (0.65) | 4.4 (1.5) | 87.9 (69.7) | 31.8 | 1.02 |
| 50 | 67.5 (67.5) | 16.9 (0.7) | 4.2 (1.5) | 88.6 (69.7) | 32.0 | 1.03 |

Total gear per run rises 65% on stage 1, 49% on stage 8 and 27% on stage 50. Today nothing drops
upgraded.

Newest tier of the new band, per hour of full won runs (17.25 min each), and hours to a full
7-slot set of it (7 x H(7) = 18.15 pieces of that tier, uniform over the 7 slots):

| Stage | Newest (new) | New: pieces/h | New: hours to set | Today: same tier/h | Today: hours | Today's own newest tier: /h, hours |
|-------|--------------|---------------|-------------------|--------------------|--------------|------------------------------------|
| 1 | uncommon | 28.1 | 0.65 | 0 | never | common 91.5, 0.20 |
| 8 | uncommon | 75.2 | 0.24 | 16.7 | 1.09 | uncommon 16.7, 1.09 |
| 15 | rare | 32.5 | 0.56 | 19.8 | 0.92 | rare 19.8, 0.92 |
| 20 | rare | 73.0 | 0.25 | 66.4 | 0.27 | rare 66.4, 0.27 |
| 30 | epic | 38.6 | 0.47 | 25.7 | 0.71 | epic 25.7, 0.71 |
| 41 | epic | 127.5 | 0.14 | 133.9 | 0.14 | epic 133.9, 0.14 |
| 50 | epic | 197.7 | 0.09 | 218.9 | 0.08 | epic 218.9, 0.08 |

Legendary per hour on stage 41 / 50: new 0.10 / 0.41, today 0.03 / 0.11 (more chest pieces carry
the same per-piece chance). The frontier model (50% wins) prints its own version of both tables in
the information test (T-task in Phase 6).
