# Implementation Plan: Hero Level Stat Growth

**Branch**: `003-hero-leveling` | **Date**: 2026-10-12 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/003-hero-level-stats/spec.md`

## Summary

Make hero levels matter. Levels become 1-based (1 + one per 1,000 XP, capped at 50) and are
always derived from saved XP. All level tuning lives in `src/data/heroes.config.ts`: a
per-hero `levelGrowth` stat block (FR-002 table), the XP-per-level and cap constants, and pure
helpers (`heroLevelFromXp`, `heroLevelProgress`, `computeHeroLevelBonus`). The level bonus joins
the existing additive stat merge (`computeCharacterStats`) through a new `heroLevelBonus`
context field, used by both the run snapshot (so new and resumed runs get it with no Phaser
change) and the lobby stats composable. `normalizeSave` and `addHeroXp` rewrite the stored
`level` from XP, so old 0-based saves load correctly without a schema change. The carousel shows
the level, the XP bar and "MAX", and no stat chips (user decision 2026-10-12); the stats panel shows a level
contribution; the results modal derives "Level up!" from `rewards.xp` and the hero's current XP.
No bridge events change and `RunScene` is not modified. See [research.md](research.md).

## Technical Context

**Language/Version**: TypeScript ~6.0 (strict), TSX via `@vitejs/plugin-vue-jsx`

**Primary Dependencies**: Vue 3.5, Phaser 4.0, `@emotion/css`, Vite 8. No new dependencies.

**Storage**: Capacitor Preferences with a `localStorage` fallback (web key
`CapacitorStorage.gem-survivor.save.v1`). Save shape and `SAVE_VERSION` unchanged; the meaning of
`heroProgression[*].level` changes to 1-based and derived (research R3).

**Testing**: Vitest 4 + happy-dom + `@vue/test-utils` (`tests/unit/**/*.spec.ts`); Cypress 15
(`cypress/e2e/*.cy.ts`, 390×844).

**Target Platform**: Mobile-first web (portrait); later Capacitor iOS/Android.

**Project Type**: Single-page game client (Vue lobby + Phaser gameplay), no backend.

**Performance Goals**: No change to Phaser hot paths. Lobby derivations run in `computed`.

**Constraints**: Bridge-only boundary (Principle I); offline; backward-compatible saves
(Principle II).

**Scale/Scope**: 7 source files changed (`heroes.config.ts`, `save.ts`, `useGameState.ts`,
`useCharacterStats.ts`, `HeroSelectCarousel.tsx`, `CharacterStatsPanel.tsx`,
`RunResultModal.tsx`); 3 unit specs changed (`saveSchema`, `useGameState`, `useCharacterStats`)
and 4 new (`data/heroLevels`, `components/HeroSelectCarousel`, `components/CharacterStatsPanel`,
`components/RunResultModal`); 1 new Cypress spec (`hero-leveling.cy.ts`). `ARCHITECTURE.md` and
root `plan.md` §15 get a short note. Indirect effects (no code change): `HudLayer.tsx` (initial HP) and
`CharacterView.tsx` (summary bar) read `useCharacterStats().stats`, so they include the level bonus
automatically.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-checked after Phase 1 design: still passing.*

| Principle | Status | How this plan complies |
| --- | --- | --- |
| I. Bridge-Only Boundary | Pass | No bridge events or payloads change. New helpers live in `src/data/` (shared pure code). Vue components import only `src/data/` and composables. `RunScene` is not modified, so its legacy `useGameState` import is neither touched nor extended; the level-up message is derived in Vue (research R7). |
| II. State Ownership & Save Integrity | Pass | `SaveFileV1` shape and `SAVE_VERSION` unchanged; no new fields. `normalizeSave` re-derives `level` from `xp` and sanitizes bad XP; old 0-based saves load with XP intact. Round-trip and old-save tests in `saveSchema.spec.ts`; the one assertion that encoded "stored level passes through" is updated with the reason (research R3). |
| III. Test-First | Pass | Each behaviour task starts with a failing test: helpers and FR-002 table, normalize, `addHeroXp`/snapshot stats, stat merge and breakdown, carousel, panel, results modal, and two E2E seam cases. Verification gate `npm run lint && npm run build && npm test`, plus `npm run typecheck:tests` / `npm run typecheck:cypress` for test tasks. |
| IV. Strict TS & House Style | Pass | `levelGrowth` is a required typed field; no `any`; TSX with `.map()`/`&&`; Emotion object styles at file bottom, `rem` units; English comments. |
| V. Mobile-First Performance | Pass | Carousel per-hero level and ratio move into a `computed` (today `HERO_KEY_STATS` runs in render). No new subscriptions; `RunResultModal` keeps its `useBridge()` auto-cleanup. No Phaser changes. |
| VI. Simplicity & Small Systems | Pass (one recorded deviation) | Tuning in `src/data/`; no new dependency or layer. Dead code removed: duplicate `XP_PER_HERO_LEVEL` constants, `computeHeroLevel`, and `HERO_KEY_STATS`. The stored `level` field becomes write-only and is kept (see Complexity Tracking). |

## Project Structure

### Documentation (this feature)

```text
specs/003-hero-level-stats/
├── plan.md              # This file
├── research.md          # Phase 0: decisions R1–R8
├── data-model.md        # Phase 1
├── quickstart.md        # Phase 1: validation guide
├── contracts/
│   ├── hero-level-api.md    # pure helpers, StatsContext, save behaviour
│   └── ui-test-ids.md       # carousel, stats panel, results modal hooks
├── checklists/requirements.md
└── tasks.md             # Phase 2 (/speckit-tasks)
```

### Source Code (repository root)

```text
src/
├── data/heroes.config.ts                 # levelGrowth, XP_PER_HERO_LEVEL, MAX_HERO_LEVEL, helpers
├── types/save.ts                         # normalizeSave re-derives level
├── composables/
│   ├── useGameState.ts                   # addHeroXp, toSnapshot level bonus, remove local formula
│   └── useCharacterStats.ts              # heroLevelBonus in StatsContext, fromLevel breakdown
└── components/
    ├── meta/HeroSelectCarousel.tsx       # computed level/progress, MAX, test ids; stat chips removed
    ├── meta/CharacterStatsPanel.tsx      # level contribution, DEF decimals, test ids
    └── game/RunResultModal.tsx           # "Level up!" section

tests/unit/
├── data/heroLevels.spec.ts               # new
├── persistence/saveSchema.spec.ts        # changed
├── composables/useGameState.spec.ts      # changed
├── composables/useCharacterStats.spec.ts # changed
└── components/
    ├── HeroSelectCarousel.spec.ts        # new
    ├── CharacterStatsPanel.spec.ts       # new
    └── RunResultModal.spec.ts            # new

cypress/e2e/hero-leveling.cy.ts           # new
```

**Structure Decision**: existing single-project layout. Tuning and pure helpers in `src/data/`,
state rules in the two composables and `normalizeSave`, display in three existing components.

## Implementation Notes

- **Order**: helpers and tuning (R1, R2) → save and state (R3, R4) → stat merge and breakdown
  (R4, R5) → UI (R6, R7) → E2E and docs. US1 (P1) is complete after the state and stat-merge
  steps.
- **Run stats seam**: `RunScene.create()` builds `Player` from `useGameState().snapshot().stats`;
  adding the level bonus in `toSnapshot()` is enough for new and resumed runs (FR-005).
- **Level-up ordering**: `RunScene.endRun()` calls `addHeroXp` before emitting `run:ended`
  (`RunScene.ts` ~lines 906–916). `RunResultModal` relies on that; state it in a comment there.
  If that order ever changes, the E2E level-up case fails.
- **Breakdown precision**: the stats panel uses three `computeCharacterStats` calls so the tree
  contribution is exactly 0 without passive nodes (research R5, plan review C1).
- **Rounding**: `computeHeroLevelBonus` rounds each value to 2 decimals; displays apply their own
  formatters (research R6, contracts/ui-test-ids.md). Unit tests compare summed floats with
  `toBeCloseTo`.
- **Carousel copies**: the carousel renders each hero three times; component and E2E tests scope
  to the centred card (`aria-pressed="true"`).
- **E2E seeding**: use `seedSave(buildSeedSave({ heroProgression: … }))` in `onBeforeLoad`.
  Register the `run:hp-changed` listener before clicking START BATTLE (the first emit happens in
  `beginRun()`); surrender at wave 1 grants 50 XP.

## Complexity Tracking

| Item | Why kept | Simpler alternative rejected because |
| --- | --- | --- |
| `heroProgression[*].level` stays in the save although nothing reads it (Principle VI: unused fields are removed) | Keeps the `SaveFileV1` shape and existing round-trip tests stable; the stored value is always rewritten from XP, so it cannot mislead; it keeps saves readable for debugging and for M16 cloud sync | Removing it changes the save shape and every fixture that builds `heroProgression`, for no player-visible gain |

## User decisions from plan review (2026-10-12)

1. SC-005: each carousel chip shows the level part in brackets above level 1 (`HP +84 (+24)`).
2. US2-1: the level-1 Mage card gains a `CRIT DMG +50%` chip; ASPD keeps today's `+0.5` format.

Both are recorded in spec.md › Clarifications.

3. Chip width (round-3 review W4): long chips such as `CRIT DMG +295% (+245%)` may overflow the
   ~114 px card at 390 px. The user chose no layout change for now and judged it after
   implementation.

## User decision after testing (2026-10-12)

Decisions 1–3 above are superseded: the carousel cards show **no stat chips at all** (including
the two archetype chips cards had before this feature). Each card keeps the name, level badge,
XP bar ("MAX" at the cap) and special skill row. Stats and the level contribution live only in
the Character tab's stats panel. See spec.md › Clarifications (Session 2026-10-12), research R6
(superseded note), and tasks Phase 8.
