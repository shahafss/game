# Research: Drop Options, Hero XP Curve and Per-Hero Passive Points

Decisions for [spec.md](spec.md). Code references are to `dev` after feature 013.

## R1. Item model: two option groups

**Decision**: `Item` gets a new optional field `dropOptions?: readonly ItemOption[]` (0–3, permanent). The existing `options` field keeps its meaning and becomes "stone options" by documentation only (no rename). The server's `items` table gets `drop_options jsonb NOT NULL DEFAULT '[]'`. `computeItemOptionTotals` sums both groups before the per-kind cap (FR-007). `CreateItemOptions` gets `dropOptions?`, copied onto the item when non-empty.

**Rationale**: renaming `options` would touch every enhance, reset, dismantle, tooltip, ledger and test path for no behaviour change. One extra field keeps feature 011's code paths as they are; the groups stay separate in data, so a Purity Stone can never reach drop options.

**Alternatives**: one list with a `source` tag per option (every reader must filter, and the stone/reset rules become filters, which is easy to get wrong); renaming `options` → `stoneOptions` (large churn).

## R2. Rolling drop options in a chest

**Decision**: `DROP_OPTION_CHANCE = 0.03` in `itemOptions.config.ts`. `rollChestLoot` appends its new draws **last**, after the scroll rank (feature 013 rule "new draws go last"): one chance draw always (so the draw count up to there is fixed), then, only when the chest holds an item, the item's slot is enhanceable and the draw is below 0.03, `rollItemOptions(rng)` (1 + 2 × count draws). `ItemRoll` gets `dropOptions?`. Normal and hard use the same chance. The server's claim grant (`claims.service.ts`) and the client's `BossDirector` both pass `roll.dropOptions` into `createItem`, so the spilled item and the granted item agree; the server writes `drop_options` and lists them in the ledger `created` entry's details. Regular kills and elites never call it (FR-001).

**Rationale**: appending keeps every existing chest outcome for a seed (gold, diamonds, materials, gear) unchanged, so 013's chest golden tests stay valid; the only new outcome is the drop option group.

**Dev support**: the dev grant item DTO accepts `dropOptions` (like `options` today) so E2E tests can create an item with drop options without relying on a 3% roll.

## R3. Stone rolls skip the item's drop options

**Decision**: `rollItemOptions(rng, excludedKinds: readonly ItemOptionKind[] = [])` removes `excludedKinds` from the kind pool before the first kind draw. The draw count and order are unchanged (`1 + 2 × count`), and the uniform pick is over the remaining kinds. `enhanceItem` passes the item's drop option kinds. With at most 3 drop kinds, 9 or more kinds remain, so 3 stone options always fit. The "Possible options" panel of the Enhance view greys out kinds already on the item as drop options.

## R4. Feature 011 rule changes (FR-006)

**Decision**: the enhance refusal "already has options" checks only stone options (`hasOptions` keeps reading `options`). Reset refuses `ITEM_NOT_ENHANCED` when the item has no **stone** options, even if it has drop options, and spends nothing. Reset writes `options: []` and never touches `drop_options`. Dismantle's ledger details and confirmation list both groups (`options` and `dropOptions`). Upgrade, equip and move code don't touch either group (FR-005). A chest amulet or ring never rolls drop options because R2 checks `isEnhanceable`.

## R5. Hero XP curve and XP per run

**Decision**:
- **Cost of a level** (XP to go from level L to L+1, L = 1…49): `xpToNextLevel(L) = 100 + 10 × round(10.05 × L^2.76 × e^(−L/18) / 10)`. Precomputed once into `HERO_XP_TABLE` (cumulative XP to reach each level). `heroLevelFromXp` and `heroLevelProgress` read the table. XP past level 50 keeps accumulating (as today) and changes nothing.
  - Level 2: 110 XP, level 10: 2,720, level 25: 17,180, level 40: 28,450, level 50: 30,640 per level; 818,310 XP in total (today 49,000). Every level costs more than the one before.
- **XP per run**: `heroXpForRun(stageNumber, wavesSurvived, victory) = round(HERO_XP_PER_WAVE × waveLengthFactor(stageNumber) × wavesSurvived) × (victory ? 2 : 1)`, with `HERO_XP_PER_WAVE = 50` and `waveLengthFactor(s) = waveSeconds(s) / 22`. `waveSeconds(s) = min(30, 22 + 0.2 × (s − 1))` is the pacing model's wave length from feature 013. It moves from `tests/unit/data/helpers/frontierModel.ts` into `src/data/pacing.config.ts`, so the game rule and the pacing tests share one source. On stage 1, a won 10-wave run gives 1,000 XP, as today (500 for the waves + a 500 bonus). Winning doubles the run's XP on every stage.
- **Pacing check** (SC-004): with a simple play model (50% wins, a lost run earns and lasts exactly half the stage's waves, wave length `waveSeconds`), XP per hour is the same on every stage: 300,000 / 22 ≈ 13,640 XP/h. The fit gives level 10 at 0.68 h, 25 at 11.68 h and 50 at 60.01 h, within 3% of the targets (40 min / 12 h / 60 h). The constants are kept in config, and a unit test checks the three anchors and that the curve is monotone.

**Rationale**: scaling XP per wave by the model's wave length keeps XP per hour flat, so the curve alone sets the pacing and the anchors can't drift with the frontier. The fit form `L^p × e^(−L/c)` grows fast early and slows late (the targets need a cumulative exponent of about 2.9 early and 2.25 late) while staying monotone up to level 49 (the peak is at `p × c ≈ 50`). The 100 XP floor stops levels 2–3 from costing 10 XP.

**Alternatives**: a pure power curve (fitting 12 h and 60 h puts level 10 at 1.3 h, outside ±15%); a piecewise power on the cumulative XP (the cost per level drops at the joint, which breaks "every level costs more"); XP per wave flat (XP/h falls about 27% from stage 1 to 41, so the targets depend on how fast the frontier moves, which nothing models).

**Known risk** (Phase D): FR-013 makes enemies tougher, so real waves may last longer than the model's 22–30 s. The model, and with it SC-004 and 013's material pacing, then over-states real pace. The user's play-test checks it; a retune is a follow-up task if needed.

## R6. Replay XP factor per hero

**Decision**: `heroXpFactor(stageNumber, heroHighestCleared)` in `src/data/heroes.config.ts` uses the material factor's constants (`MATERIAL_FACTOR_STEP` 0.75, `MATERIAL_FACTOR_FULL_STAGES` 2, `MATERIAL_FACTOR_FLOOR` 0.1). Full XP when `stageNumber ≥ heroHighestCleared − 2`, or when the hero has cleared nothing (`heroHighestCleared = 0`). The server decides it at run start from the locked state and stores it on the run (`runs.xp_factor`, check 0.1–1), like `material_factor`. At run end, `heroXp = round(heroXpForRun(...) × xpFactor)`. On a server-accepted victory, the hero's `highestClearedStage` becomes `max(old, stageNumber)`. Unlocks are unchanged (per player).

**Stage card** (FR-010): `StageCard` lists the three heroes. For each it shows a cleared mark when `highestClearedStage ≥ stageNumber` and "XP N%" from `heroXpFactor`, computed client-side with the same pure function. This sits next to the existing "Material drops N%" line.

## R7. Per-hero passive points, derived

**Decision**: a hero's unspent points are **derived**, never stored: `availablePassivePoints(level, heroRanks) = (level − 1) − Σ ranks` (every rank costs 1, R8). `player_states.passive_points` is removed, along with the per-run grant (`computePassivePointsReward`, the wave thresholds 1/5/10/20 and the hard bonus). `PlayerStateDto.passivePoints` is removed; `HeroProgressionDto` gains `passivePoints` (derived, read-only) and `highestClearedStage`. `RunResultDto.passivePointsEarned` stays and now means `levelAfter − levelBefore` (FR-011). Ledger: `skill_node` entries are still written (details: hero, node, new rank) with no balance delta.

**Rationale**: a stored per-hero balance would need a ledger column and balance checks per hero. Deriving points from XP (server-owned) and the tree (server-owned) can't drift and needs no migration of balances.

## R8. The new passive tree: ranked nodes and exclusive forks (proposal for the Phase B gate)

**Decision (shape)**:
- A node has `maxRank` (1–10). Each rank costs exactly 1 point and adds the node's `effectPerRank` (flat `StatBlock`, as today's `effect`). A hero's tree becomes `Record<nodeId, rank>` (was `Record<nodeId, true>`).
- A node has at most one `parent`. A node opens when its parent is at **max rank**. The root has no parent.
- **Exclusive fork**: the children of one parent are alternatives. Once any child has a rank, its siblings (and everything under them) are locked for that hero. A fork with one child is a plain chain.
- Shape: root (4 ranks) → 3 exclusive branches, each a trunk of 3 nodes × 5 ranks (15) → each trunk ends in an exclusive fork of 2 specializations, each 3 nodes × 10 ranks (30). Every full path = 4 + 15 + 30 = **49 points** (FR-012). 28 nodes, 6 builds.
- `canRankUpNode(ranks, availablePoints, nodeId)` refuses in order: `unknown`, `maxed`, `fork_locked` (a sibling of this node or of one of its ancestors has a rank; checked before the parent so a node anywhere on a locked side reports the fork), `prerequisites` (parent not at max rank), `points`. The server action becomes `rankUpSkillNode` (one rank per request) with a new error `NODE_FORK_LOCKED`.
- `assassin_mark` (today's two-parent node) disappears with the old tree; the new tree has no node with two parents.

**Proposed nodes** (effects per rank; totals at max rank in brackets; numbers are tuning values the balance check reports on):

| Node | Ranks | Per rank | Total |
|---|---|---|---|
| **Root: Vitality** | 4 | +5 HP | +20 HP |
| **Branch Might** (offense) | | | |
| Strength | 5 | +2 ATK | +10 ATK |
| Precision | 5 | +1% crit chance | +5% |
| Ferocity | 5 | +0.05 crit dmg | +0.25 |
| ↳ *Berserker*: Fury / Frenzy / Rampage | 10 each | +2 ATK / +0.03 atk speed / +1 ATK +0.02 crit dmg | +20 ATK / +0.3 / +10 ATK +0.2 |
| ↳ *Assassin*: Deadeye / Lethality / Flurry | 10 each | +0.5% crit / +0.05 crit dmg / +0.02 atk speed +2 move | +5% / +0.5 / +0.2 +20 |
| **Branch Guard** (defense) | | | |
| Toughness | 5 | +8 HP | +40 HP |
| Iron Skin | 5 | +1 DEF | +5 DEF |
| Endurance | 5 | +4 HP +0.5 DEF | +20 HP +2.5 DEF |
| ↳ *Juggernaut*: Colossus / Bulwark / Titan | 10 each | +10 HP / +1 DEF / +1 ATK +5 HP | +100 HP / +10 DEF / +10 ATK +50 HP |
| ↳ *Warden*: Fortress / Vigor / Retaliation | 10 each | +1.5 DEF / +6 HP / +1.5 ATK | +15 DEF / +60 HP / +15 ATK |
| **Branch Swiftness** (utility) | | | |
| Quickstep | 5 | +4 move | +20 move |
| Magnetism | 5 | +6 pickup | +30 pickup |
| Tempo | 5 | +0.02 atk speed | +0.1 |
| ↳ *Ranger*: Fleet Foot / Rapid Fire / Keen Eye | 10 each | +3 move / +0.03 atk speed / +0.5% crit | +30 move / +0.3 / +5% |
| ↳ *Scavenger*: Wide Reach / Momentum / Fortune's Edge | 10 each | +5 pickup / +2 move +1 ATK / +0.04 crit dmg +1 HP | +50 pickup / +20 move +10 ATK / +0.4 +10 HP |

Today's full tree (all 11 nodes, 23 points) gives about +85 HP, +23 DEF, +60 move, +30 pickup, +60 ATK, +5% crit, +0.8 crit dmg and +0.5 atk speed. A full new path gives one focused part of that (Might/Berserker: +20 HP, +40 ATK, +5% crit, +0.45 crit dmg, +0.3 atk speed), so a level-50 hero is about as strong as today's full tree in its chosen direction and weaker elsewhere.

**Layout** (FR-012, UI contract): the tree canvas grows from 300 × 440 to 300 × about 760 (scrolls vertically): root, then 3 branch columns of 3 nodes, then 6 specialization columns of 3 nodes (50 px columns, 44 px node buttons with the rank under each, e.g. "3/10").

**Open at the gate**: the user approves or changes the node list and numbers.

## R9. Combat balance (FR-013, FR-014)

**Facts** (level 1, common +0 class weapon, no passives, no crit; `damage = round(atk × weapon damageMultiplier)`):

| Hero | ATK | Weapon multiplier | Hit | Hit interval |
|---|---|---|---|---|
| Warrior (sword) | 10 + 12 = 22 | 1.5 | 33 | 560 ms |
| Archer (bow) | 22 | 1.0 | 22 | 571 ms |
| Mage (staff) | 10 + 10 + 12 = 32 | 1.7 | 54 | 880 ms |

Today a wave-1 grunt has 12 HP on stage 1 (1 hit for everyone) and 12 × 1.06^19 ≈ 36 HP on stage 20 (1–2 hits).

**Spec conflict, needs the user**: the three classes' hits differ by 2.5× (54 vs 22). For stage 1 there is an HP where all three are within 3 ± 1 (88 HP: Warrior 3, Archer 4, Mage 2). With the 3 → 6 doubling, no HP at stage 20 puts all three within 6 ± 1: Warrior needs 133–231, Archer 89–154, Mage 217–378, and Archer and Mage don't overlap. **Plan default**: the target applies to the **mean of the three classes' hits** (3 and 6), with per-class hits reported: stage 1 = 3 / 4 / 2 (W / A / M), stage 20 = 6 / 8 / 4. In time-to-kill (hits × interval) the classes are closer: 1.7 / 2.3 / 1.8 s on stage 1.

**Decision**:
- All archetype base HP × `ENEMY_HP_MULTIPLIER = 88 / 12` (rounded per archetype): grunt 88, runner 59, brute 293, caster 147, elite 880, boss 8,800. Elites and bosses keep their proportion (spec default). A Warrior then needs about 267 hits for a stage-1 boss before in-run power-ups; Phase D judges boss length.
- `STAGE_HP_DAMAGE_GROWTH` splits into `STAGE_HP_GROWTH = 1.0372` (2^(1/19), so stage 20 = 2× stage 1) and `STAGE_DAMAGE_GROWTH = 1.06` (unchanged). The per-wave ×1.15 is unchanged.
- A pure helper `hitsToKill(heroId, weaponType, stageNumber, wave, archetype, extraStats?)` in `src/data/combatBalance.rules.ts` (no Phaser), with a unit test pinning the stage 1/20 means and printing the per-class table. A second case is a level-25 hero with a full Might trunk + 9 Fury ranks (FR-014 mid-game check, reported only).
- **Run limits** (FR-015): limits are minimum times built from spawn time, not kill time, so tougher enemies only make real runs longer; no limit becomes wrong. Gold and drop limits don't depend on HP.

## R10. Data reset (sole player)

**Decision**: three migrations, one per task that changes the schema (generated with `npm --prefix server run db:generate`, then edited by hand where needed, as 0004): `0005` adds `items.drop_options jsonb NOT NULL DEFAULT '[]'` (T003); `0007` adds `runs.xp_factor double precision NOT NULL DEFAULT 1` with the 0.1–1 check (T013); `0006` (T008) does the rest:
- Adds the ledger reason `progress_reset`.
- Writes off every non-zero `player_states.passive_points` balance with one `progress_reset` ledger entry per account, then drops the column and its check. The ledger keeps its `passive_points_delta` column for history, as 012 kept the old material columns.
- Resets `hero_progression` and `skill_tree` to `{}` for every account (the old XP and old node ids don't fit the new curve and tree).

Items, materials, gold and unlocks are kept. No client save migration (the server owns state).

## R11. UI

- **Item card, tooltip** (`ItemOptionsList` used twice): a "Drop options" group (◆ mark, own test id `item-drop-options`) above the stone group (✧, `item-options`). `ItemTile`'s option badge counts both groups and shows ◆ when the item has drop options.
- **Enhance view**: shows both groups. "Possible options" greys out the item's drop kinds, with the line "Drop options stay; a stone can't roll the same option twice". The reset confirmation lists only stone options and adds "Drop options are kept". A one-line info under the option-count chances: "Boss chest gear: 3% chance to come with 1–3 drop options" (FR-002 odds display; there is no chest odds view today).
- **Dismantle confirmation** (`UpgradeAnvil`): lists both groups; an item with only drop options also asks for confirmation.
- **Run result**: "+N passive points" when levels were gained (from `passivePointsEarned`); the XP line shows the factor when below 100% ("+640 XP (56%)").
- **Skills screen**: per-hero points header; ranked nodes; locked fork sides greyed with a lock and the hint "Locked: you chose <sibling>".
- **Stage card**: per-hero XP rows (R6).

## R12. Spec wording change

FR-002 said the chance is "shown with the chest odds", but no chest odds view exists. The plan shows it in the Enhance view (R11). The spec is updated to say so.
