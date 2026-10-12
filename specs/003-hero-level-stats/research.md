# Research: Hero Level Stat Growth

**Feature**: [spec.md](spec.md) | **Plan**: [plan.md](plan.md) | **Date**: 2026-10-12

The spec has no open clarifications. This file records the design decisions, based on the code
as it stands on branch `003-hero-leveling` (forked from `dev` after feature 002).

## Findings in the current code

- Hero XP is awarded in two places, both through `addHeroXp(heroId, amount)` in
  `src/composables/useGameState.ts`: `RunScene.endRun()` (`wave * 50 + (victory ? 500 : 0)`),
  called **before** it emits `run:ended`, and `ResumeRunModal.handleSurrender()`
  (`currentWave * 50`).
- `addHeroXp` stores `{ xp, level: floor(xp / 1000) }` (0-based) and defaults a missing entry to
  `{ xp: 0, level: 0 }`. `XP_PER_HERO_LEVEL = 1000` is declared twice: in `useGameState.ts` and in
  `HeroSelectCarousel.tsx`.
- Run stats come from one place: `toSnapshot().stats` in `useGameState.ts`, built with
  `computeCharacterStats({ inventory, equipped, skillTree, heroBaseStats })`. `RunScene.create()`
  builds the `Player` from `useGameState().snapshot().stats`, for new and resumed runs alike, and
  re-applies `snapshot.stats` only while waiting for start. The lobby panel uses the separate
  `useCharacterStats()` composable, which builds the same context.
- `computeCharacterStats` = `applyStatBlock(BASE_CHARACTER_STATS, heroBonus, ...gear, passive)`,
  all additive. `StatContribution.fromGear` currently includes the hero archetype bonus (gear-only
  total minus base).
- `HeroSelectCarousel` shows `Lv.{prog.level}`, an XP bar `(xp % 1000) / 1000`, and two
  hard-coded key-stat chips per hero (`HERO_KEY_STATS`) from the archetype bonus only. It renders
  each hero three times (loop illusion), so per-hero test ids match three elements.
- `CharacterStatsPanel` formats DEF with `toFixed(0)`, which would hide the 0.5 DEF Warrior gain.
- `RunResultModal` handles `run:ended` through `useBridge()` (auto-cleanup) and already reads
  `useGameState`.
- `normalizeSave` passes `heroProgression` through unchanged. `saveSchema.spec.ts` uses an
  inconsistent fixture (`warrior: { xp: 800, level: 5 }`) and asserts that `level` 5 survives
  the round trip.

## R1: Where the tuning lives

**Decision**: `src/data/heroes.config.ts` holds all level tuning: a new required
`levelGrowth: StatBlock` field on `HeroConfig` (the gain per level above 1) plus the exported
constants `XP_PER_HERO_LEVEL = 1000` and `MAX_HERO_LEVEL = 50`. The gains are written as literal
values from the FR-002 table; a comment states the rule (10% of the archetype bonus + 2 HP).

**Rationale**: FR-011 wants one place. Hero data already lives in `heroes.config.ts`, and
`src/data/` is shared pure code that both Vue and Phaser may import (Principle I). Literal values
are easier to retune than a formula; a unit test locks the FR-002 table.

**Alternatives considered**: a new `heroLevels.config.ts` (splits hero tuning across two files);
deriving gains as `0.1 × baseStats + 2 HP` at runtime (hides the actual numbers and makes
per-hero retuning awkward).

## R2: Pure level helpers

**Decision**: add pure helpers next to the tuning in `heroes.config.ts`:

- `heroLevelFromXp(xp)` → `min(MAX_HERO_LEVEL, 1 + floor(xp / XP_PER_HERO_LEVEL))`; a non-finite
  or negative `xp` counts as 0.
- `heroLevelProgress(xp)` → `{ level, ratio, isMax }`; `ratio` is `(xp % 1000) / 1000` below the
  cap and `1` at the cap.
- `heroLevelBonusFromXp(heroId, xp)` → `computeHeroLevelBonus(heroId, heroLevelFromXp(xp))`;
  the single entry point both stat context builders use, so they cannot drift.
- `computeHeroLevelBonus(heroId, level)` → `StatBlock` of `(level − 1) × levelGrowth[key]`, each
  value rounded to 2 decimals (same rule as `scaleItemStats`), empty at level 1 or for an
  unknown hero; `level` is clamped to `1..MAX_HERO_LEVEL`.

Every consumer derives the level from XP with these helpers. The duplicate `XP_PER_HERO_LEVEL`
and `computeHeroLevel` in `useGameState.ts` and `HeroSelectCarousel.tsx` are removed.

**Rationale**: one formula, testable without Vue, used by the composables, the carousel, the
panel, and the results screen. Rounding each per-stat bonus removes float noise such as
`3 × 0.05 = 0.15000000000000002` at the source (spec edge case, SC-001).

**Alternatives considered**: keep the level formula private to `useGameState` and expose a
getter (the carousel and modal would still need progress and cap logic, so the formula would
leak or be duplicated again).

## R3: Saved level field and old saves

**Decision**: keep `HeroProgressionEntry { xp, level }` and `SAVE_VERSION = 1`. `level` becomes
1-based and is always rewritten from `xp`:

- `normalizeSave` maps every `heroProgression` entry to
  `{ xp: sanitized xp, level: heroLevelFromXp(xp) }`. It never throws: a non-object entry
  (`null`, a number) or a non-number, non-finite or negative `xp` becomes XP 0. A throw would make
  `loadSave` fall back to an empty save and the next save would wipe the player's progress
  (`usePersistence.ts:54-60`).
- `addHeroXp` defaults a missing entry to XP 0 and writes `level: heroLevelFromXp(newXp)`. XP
  keeps accumulating past the cap (FR-009).
- Consumers read the level through the helpers from `xp`, never trusting the stored `level`
  (FR-010).

The `saveSchema.spec.ts` round-trip assertion `level === 5` for `xp: 800` encodes the old
"stored level passes through" behaviour; it is updated in the same task to expect the derived
level (1) and XP 800 preserved, with the reason stated (Principle III).

**Rationale**: no new saved data and no shape change, so no migration (Principle II). Deriving on
load means an old 0-based save (2,400 XP stored as level 2) reads as level 3 everywhere, which is
the spec's accepted "displayed level goes up by one" edge case.

**Alternatives considered**: drop `level` from the save (shape change for no gain); bump
`SAVE_VERSION` with a migration (heavier than a pure re-derivation).

## R4: Merging the level bonus into stats

**Decision**: add an optional `heroLevelBonus?: StatBlock` to `StatsContext`.
`computeCharacterStats` applies `BASE + heroBaseStats + heroLevelBonus + gear + passive`. Both
context builders pass it: `toSnapshot()` in `useGameState.ts` (run stats) and the `_combined`
computed in `useCharacterStats()` (lobby panel), each from
`heroLevelBonusFromXp(heroId, progression[heroId]?.xp ?? 0)`.

**Rationale**: additive like gear and passives (FR-004). Because `Player` is built from
`snapshot().stats`, new and resumed runs pick up the bonus with no Phaser change (FR-005), and
`RunScene` (legacy debt file) is not touched. XP is only awarded at run end, so the level cannot
change between starting and resuming a run.

**Alternatives considered**: pass `heroId` and `level` into `StatsContext` (couples the pure stat
merge to hero config); fold the bonus into `heroBaseStats` (loses the separate level line in the
breakdown).

## R5: Level line in the stats panel

**Decision**: `StatContribution` gains `fromLevel`. Three `computeCharacterStats` calls:
(a) without the level bonus and without the passive tree, (b) with the level bonus and without
the tree, (c) the full total. Then `fromGear = (a) − base` (still including the archetype bonus,
as today), `fromLevel = (b) − (a)`, `fromPassiveTree = (c) − (b)`. With no passive nodes, (b)
and (c) are the same sum in the same order, so `fromPassiveTree` is exactly 0. A shorter
`total − gearOnly − fromLevel` was rejected: the float leftovers (e.g. `4.2e-17` for the Archer's
attack speed at Lv.2) would render a `-0%✦` tree span (plan review C1). Both
`breakdownCharacterStats` and the `_combined` computed use the three calls. `CharacterStatsPanel` shows a third bonus span for `fromLevel` (hidden when 0), and the
DEF format shows one decimal when the value is not whole.

**Rationale**: FR-013 with the smallest change; the sum invariant
`base + fromGear + fromLevel + fromPassiveTree = total` stays testable.

**Alternatives considered**: also split the archetype bonus out of `fromGear` (a correct but
unrelated fix; out of scope).

## R6: Carousel key stats

**Decision**: replace the hard-coded `HERO_KEY_STATS` with data-driven chips. For each hero, a
`computed` builds `{ level, ratio, isMax, chips }` where the chips are every stat whose
`baseStats[key] + levelBonus[key]` is non-zero; each chip shows that total and, when the level
bonus for that stat is non-zero, the level part in brackets (`HP +84 (+24)`, user decision
2026-10-12), in a fixed order
(HP, DEF, ATK, CRIT, CRIT DMG, SPD, ASPD, PICKUP), each with a per-stat formatter (HP/ATK/SPD/
PICKUP whole numbers, DEF up to 1 decimal, CRIT and CRIT DMG as whole percentages, ASPD up to 2 decimals with
trailing zeros trimmed, so `+0.5` stays as today and `+0.55` appears at Lv.2). At level 1 the
Warrior, Mage and Archer show the same chip values as today, and the Mage gains a CRIT DMG chip
(+50%) because crit damage grows with level (user decision 2026-10-12). From level 2, the Mage and Archer gain
an HP chip. At the cap, the XP bar is full and a "MAX" label replaces the progress.

**Rationale**: FR-007 and SC-005 (every stat a level improves is visible on the card), with no
per-hero lists to keep in sync with `levelGrowth`. Moving the per-hero derivation into a
`computed` keeps it out of the render function (Principle V).

**Alternatives considered**: keep two signature chips per hero (hides the universal +2 HP and the
Mage's crit damage growth, failing SC-005); always show HP on every card (shows "+0" at level 1);
totals only without the level part (the user chose to show the level part, so the card alone tells
which stats the level improved, SC-005).

**Superseded (2026-10-12, after user testing)**: the chips overflowed the ~114 px cards at high
levels, and the user removed them. **New decision**: the carousel cards show no stat chips. The
`computed` keeps `{ level, ratio, isMax }` only; `STAT_CHIP_DEFS`, `StatChipDef`, the chip
interfaces, `statRowStyle`, `statChipStyle`, and the `computeHeroLevelBonus` import are deleted
(Principle VI: no dead code). Stats and the level contribution are shown only in the Character
tab's `CharacterStatsPanel` (R5, FR-013, SC-005). Note: today's pre-feature cards had two
archetype chips per hero; those are removed too, by the user's choice.

## R7: "Level up!" on the results screen

**Decision**: `RunResultModal` derives the level-up on the Vue side in its `run:ended` handler:
`xpAfter = heroProgression[selectedHeroId]?.xp ?? 0`,
`levelAfter = heroLevelFromXp(xpAfter)`,
`levelBefore = heroLevelFromXp(max(0, xpAfter − event.rewards.xp))`. When
`levelAfter > levelBefore`, it shows one "Level up!" line with `levelAfter`. No bridge or
`RunScene` change.

**Rationale**: `RunScene.endRun()` already calls `addHeroXp` before emitting `run:ended`, and
`run:ended` already carries `rewards.xp`. Deriving it in Vue keeps the bridge contract and the
legacy-debt `RunScene` untouched (Principle I). Several levels at once and the cap fall out of
the helper (FR-014). The ordering dependency is documented in a code comment and covered by the
E2E test, which exercises the real `RunScene` path.

**Alternatives considered**: add `heroLevelBefore/After` to the `run:ended` payload (touches
`RunScene` and `BridgeEventMap` for data Vue can already derive); move the XP award from
`RunScene` into Vue (a worthwhile legacy-debt cleanup, but a behaviour move outside this
feature's scope).

## R8: Test strategy

**Decision**:

- Unit (Vitest): level helpers and the FR-002 table (`tests/unit/data/heroLevels.spec.ts`);
  `normalizeSave` re-derivation and round trip (`saveSchema.spec.ts`); `addHeroXp`, `toSnapshot`
  stats per hero and level, reset (`useGameState.spec.ts`); `computeCharacterStats` and the
  breakdown with a level bonus (`useCharacterStats.spec.ts`); component tests for the carousel,
  the stats panel, and the results modal (new files under `tests/unit/components/`).
- E2E (Cypress, one new spec `cypress/e2e/hero-leveling.cy.ts`): (a) a seeded Warrior at level 4
  starts a run, and resumes a saved run, whose first `run:hp-changed` reports `max` 184
  (100 + 60 + 3 × 8); (b) a seeded Warrior with 999 XP surrenders a run at wave 1 (+50 XP), the results modal shows "Level up!"
  with level 2, and the lobby card shows "Lv.2" afterwards.

**Rationale**: unit tests cover every rule cheaply; the two E2E cases prove the two seams that
unit tests cannot: Vue stats reaching the Phaser `Player`, and the real `endRun` ordering behind
the level-up message.
