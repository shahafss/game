# Implementation Plan: Class Set Bonuses for Own-Class Gear

**Branch**: `009-class-bonuses` | **Date**: 2026-10-19 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/009-class-bonuses/spec.md`

## Summary

A hero wearing 2, 4 or 5 pieces of their own class (weapon, armor, helmet, gloves, boots; sword/plate = Warrior, bow/leather = Archer, staff/cloth = Mage) gets +10%, +20% or +30% on those pieces' stats. The rule is one pure module in `src/data` used inside `computeCharacterStats`, the single function behind the stats panel, the run loadout and the server's run snapshot, so in-run stats keep equal the panel and the server applies the same rule. The Character screen gets a set line under the paper doll ("Plate Set 2/5 ⓘ") that opens a small tier chart on tap, and a match marker on own-class items. Hero–weapon synergies stay as they are. No storage, endpoint or migration change.

## Technical Context

**Language/Version**: TypeScript ~5.9 (strict), Node 22

**Primary Dependencies**: Vue 3 (TSX) + `@emotion/css`, Phaser 4 (untouched), NestJS 11 server (one call site)

**Storage**: none new (derived from catalog + loadout)

**Testing**: Vitest (client and server), Cypress E2E (390×844)

**Target Platform**: mobile-first web client + Railway server

**Project Type**: web game (client + independent server project)

**Performance Goals**: stat computation stays O(slots); computed once per state change in `computed()` (Principle V)

**Constraints**: in-run stats equal the panel (SC-001); identical rule on client and server (FR-007)

**Scale/Scope**: 1 new rules module, small catalog additions, 3 call sites, 1 new UI component, 1 prop on `ItemTile`, 1 E2E spec

## Constitution Check

| Principle | Check | Status |
|---|---|---|
| I Bridge-only | No new bridge event; Phaser receives the bonus inside the existing `cmd:sync-loadout` stats. New code in `src/data` is pure (no Vue/Phaser/DOM), synced to the server by `sync-shared.mjs`. | ✅ |
| II Server-owned state | Nothing stored; the server computes the run snapshot's stats with the same rule. Equip actions unchanged. | ✅ |
| III Test-first | Tests per task (rules, stats, UI, server, E2E); verification gate and `verify:server` for the server task. | ✅ |
| IV Style | TSX `defineComponent`, emotion object styles, no `any`. | ✅ |
| V Mobile/perf | Set count in `computed()`; set line fits 390 px; marker uses no animation. | ✅ |
| VI Simplicity | One rules module + constants; no new layer. Synergy file left untouched (R4). | ✅ |
| VII Security | No endpoint or action change. | ✅ |
| VIII Fair economy | Bonus comes only from gear found in play; nothing bought. | ✅ |
| IX Portable run logic | The new combat-affecting rule is pure in `src/data`. The existing synergy (Phaser-side) isn't touched by this feature, so it stays put (R4). | ✅ |

Post-design re-check: unchanged, all ✅. No Complexity Tracking entries.

## Project Structure

### Documentation (this feature)

```text
specs/009-class-bonuses/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/class-sets.md
└── tasks.md
```

### Source Code (repository root)

```text
src/data/
├── items.catalog.ts            # + WEAPON_TYPE_HERO, HERO_GEAR_THEME, getItemClassHero
├── classSet.rules.ts           # NEW: tiers, set slots, count, bonus lookup, next tier
└── characterStats.rules.ts     # StatsContext.heroId (required); scaleItemStats bonus; set bonus applied
src/composables/
├── useCharacterStats.ts        # passes shown heroId; exposes class set count for the UI
└── useGameState.ts             # snapshot passes selected heroId
src/components/meta/
├── classSetLine.ts             # NEW: pure formatters of the set line and its tier chart
├── ClassSetLine.tsx            # NEW: the line under the paper doll
├── PaperDollView.tsx           # renders ClassSetLine; classMatch on slot cards + picker rows
├── InventoryGrid.tsx           # classMatch on tiles for the shown hero
└── ItemTile.tsx                # + classMatch prop (corner badge)
server/src/runs/runs.service.ts # snapshotLoadout passes heroId
docs/vision.md                  # §4.1: the decided set bonus
tests/unit/...                  # see tasks
server/test/runs.spec.ts        # loadout stats with a set
cypress/e2e/class-sets.cy.ts    # NEW
```

**Structure Decision**: existing layout; rules in `src/data`, UI in `src/components/meta`, one server call site.

## Design notes

- Rule, rounding and tier data: [research.md R1–R3](research.md), [contracts/class-sets.md](contracts/class-sets.md).
- The panel's breakdown (`buildBreakdown`) needs no change: the bonus is part of the gear contribution because it's computed inside `computeCharacterStats`.
- `useCharacterStats` already derives everything for `game.shownHeroId`; it also returns `classSetCount` (computed) so `ClassSetLine` and the markers don't recount in render (Principle V).
- Synergy/weapon-class agreement is guarded by a unit test, not by changing the synergy file (R4).

## Balance (FR-008, for approval)

See [contracts/class-sets.md § Balance effect](contracts/class-sets.md#balance-effect-fr-008): full own-class set = 42 of 55 gear points for every class; tiers add +2.7 / +7.4 / +12.6 points (+4.9% / +13.5% / +22.9% of full gear) at any rarity and level in proportion. No retune.

## Complexity Tracking

None.
