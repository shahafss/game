# Implementation Plan: Level-Up Card Look

**Branch**: `030-levelup-card-look` (from `dev`, after 029 was merged) | **Date**: 2026-11-08 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/030-levelup-card-look/spec.md` (approved 2026-11-08)

## Summary

Redesign the in-run level-up screen and the boss skill chest screen as direction A "Plaque
cards" (title plate, build strip, 3 tall portrait cards with real painted icons), with no change
to offers, picks, chest upgrades, pause/resume or the 250 ms flash (FR-024). Four parts:

1. **Run build over the bridge** (research R1): `run:levelup-offer` and `run:skill-chest-opened`
   gain a `build` field (owned actives and passives with levels, in first-pick order), filled by
   `LevelUpDirector` from the levels it already keeps. `SkillCard.pairedActiveTitle` is removed.
2. **Card icon sheet** (R3): a hand-run build `scripts/card-art/build.ts` cuts the 21 CraftPix
   icons into one WebP sprite (`src/assets/cardIcons/card-icons.webp`, 7 × 3 cells of 128 px,
   ≈ 75 KB, budget 100 KB); the in-battle skills atlas is not touched.
3. **Card face rules** (R2): a pure Vue-side helper `cardFace()` derives everything a card shows
   (base name, Mega name and sub-line, icon key, pips, New tag, pair socket and owned state,
   "Mega needs" line, text without the "MEGA …:" prefix) from the card, the catalog and the build.
4. **New screen** (R4–R9): `LevelUpModal` keeps state and bridge handlers; new `BuildStrip` and
   `OfferCard` components draw the look; CSS-only motion (staggered rise, pick lift/drop, chest
   pip pop, Mega sweep, reduced-motion fades); the pick emits its command when its ≤ 450 ms
   animation ends, so the run stays paused until then.

## Technical Context

**Language/Version**: TypeScript 5 (strict), Node 22 (build script run with Node's type stripping, as the other art scripts)

**Primary Dependencies**: Vue 3 TSX, @emotion/css, Phaser 4 (only `LevelUpDirector` changes); `sharp` (existing dev dependency) for the icon build; no new dependency

**Storage**: none (no save or server change)

**Testing**: Vitest + happy-dom + @vue/test-utils (`tests/unit/**`); Cypress E2E (one new spec; existing helpers unchanged)

**Target Platform**: mobile browsers first (reference: the user's iPhone, WebKit), 360 × 640 minimum portrait; desktop browsers

**Project Type**: web game (Vue UI + Phaser run) with a separate NestJS server (untouched)

**Performance Goals**: no visible stutter on the iPhone during entry, pick, pop and sweep (SC-003); entry done ≤ 700 ms after the cards appear (600 ms planned), resume ≤ 700 ms after a pick (450 ms planned)

**Constraints**: in-battle skills atlas does not grow (433,760 / 524,288 B); card icon sheet ≤ 102,400 B; text ≥ 11 px; transform/opacity-only animations; no gameplay change; test hooks of FR-025 keep working

**Scale/Scope**: 1 Phaser system (LevelUpDirector), 2 shared types, 1 rewritten Vue component + 5 new files under `src/components/game/levelUp/`, 1 asset folder, 1 build script, tokens (+2 colours); 9 new or changed test files + 1 Cypress spec

## Constitution Check

*GATE: checked before research and again after design.*

| Principle | Status | Notes |
|---|---|---|
| I. Bridge-Only Boundary | ✅ | The build travels in the two existing `run:*` payloads, declared in `BridgeEventMap`. Vue imports only `src/types`, `src/data` (catalog, read-only), `src/styles/tokens`, `src/assets/cardIcons` and `useBridge`; nothing under `src/game/`. The director imports nothing new from Vue. |
| II. Server-Owned Player State | ✅ | Run build is ephemeral Phaser state, reported through the bridge. No player state, save or server change. |
| III. Test-First | ✅ | Each task starts with failing tests (tasks.md): card-face rules, director `build` payload, icon asset/budget, build config, modal behaviour (pick lock, delayed emit, chest not tappable, strip). Tests change only where the spec changes behaviour (FR-011 socket on actives, FR-020/FR-018 delayed emits) or a type changes (`build` in payload literals, removed `pairedActiveTitle`), each with the reason stated. Gate: `npm run lint && npm run build && npm test`, plus both typechecks and `verify:server` (shared types are synced to the server). |
| IV. Strict TypeScript & House Style | ✅ | TSX `defineComponent` with named exports, no directives, Emotion object notation with styles at the bottom, `rem` units, colours from tokens; inline style only for the icon sprite's background size/position (dynamic positional/size values); animation delays come from Emotion style functions. |
| V. Mobile-First Performance | ✅ | Touch-first whole-card targets (≥ 96 × 200 px); all motion is CSS keyframes on `transform`/`opacity` with `translate3d`; no per-frame script; backdrop blur removed (R9); card faces computed once per offer in `computed()`. No Phaser hot-path change: the build snapshot allocates only when a level-up or chest opens. Every `bridge.on` in the modal keeps its automatic cleanup through `useBridge`; timers cleared on unmount. |
| VI. Simplicity | ✅ | No new dependency. One new build script follows the existing art-script pattern (stated need: FR-023 needs a separate icon sheet). Dead field `pairedActiveTitle` removed; `SkillCard.title` and `maxLevel` stay with a stated reason (research R2). No dev-only UI added. |
| VII–IX | ✅ | Not affected (no server, economy or gameplay-rule change). |

Post-design re-check: unchanged. The design adds no events, no persisted state and no
dependency; the only shared-type changes are the `build` field and the removed card field.

## Project Structure

### Documentation (this feature)

```text
specs/030-levelup-card-look/
├── spec.md
├── plan.md              # this file
├── research.md          # R1–R10 decisions
├── data-model.md        # RunBuild, CardIconKey, CardFace, modal states
├── quickstart.md        # build, checks, play-test script
├── contracts/
│   ├── bridge-events.md # payload changes
│   ├── card-icons.md    # build script + asset module
│   └── ui-test-hooks.md # kept and new test ids
├── checklists/requirements.md
└── tasks.md             # /speckit-tasks
```

### Source Code (repository root)

```text
src/
├── types/
│   ├── skills.ts                 # + RunBuildSlot, RunBuild; − SkillCard.pairedActiveTitle
│   └── events.ts                 # build field on run:levelup-offer, run:skill-chest-opened
├── game/systems/
│   └── LevelUpDirector.ts        # buildSnapshot() at the 3 emit sites; buildCard without pairedActiveTitle
├── assets/cardIcons/             # NEW
│   ├── card-icons.webp           # build output (committed)
│   ├── layout.ts                 # CARD_ICON_KEYS + grid constants (no imports)
│   ├── index.ts                  # CARD_ICON_SHEET_URL only
│   └── SOURCES.md
├── components/game/
│   ├── LevelUpModal.tsx          # rewritten: state, timers, bridge; layout shell
│   └── levelUp/                  # NEW
│       ├── BuildStrip.tsx
│       ├── OfferCard.tsx
│       ├── cardFace.ts           # pure view helper
│       ├── cardIcon.ts           # cardIconSheetClass, cardIconStyle(), warmCardIconSheet()
│       └── levelUpMotion.ts      # timing constants + keyframes
└── styles/tokens.ts              # + colors.ironDeep, colors.inkDeep

scripts/card-art/                 # NEW
├── build.ts
└── config.ts

package.json                      # + "card-art:build"

tests/unit/
├── components/LevelUpModal.spec.ts          # updated + new cases
├── components/levelUp/cardFace.spec.ts      # NEW
├── components/levelUp/cardIcon.spec.ts      # NEW (style maths, warm-up)
├── components/levelUp/OfferCard.spec.ts     # NEW
├── components/levelUp/BuildStrip.spec.ts    # NEW
├── components/levelUp/levelUpMotion.spec.ts # NEW
├── components/levelUp/lookRules.spec.ts     # NEW (source scan for FR-022 rules)
├── cardArt/buildConfig.spec.ts              # NEW
├── cardArt/cardIconAssets.spec.ts           # NEW (folder, keys, budget, pixel size)
├── systems/LevelUpDirector.spec.ts          # build payload; pairedActiveTitle assertions replaced
├── components/GroundTooltip.spec.ts         # payload literals + build
└── components/HudLayer.spec.ts              # payload literal + build

cypress/e2e/levelup-cards.cy.ts              # NEW: strip shows the picked skill
```

**Structure Decision**: Single web project; Vue UI in `src/components/game/`, Phaser in
`src/game/`, shared types in `src/types/`, art build scripts in `scripts/`, matching the existing
layout (item-art and effect-art features).

## Risks and mitigations

- **Cypress helpers and the delayed pick**: `answerOpenOffer` and `answerLevelUpIfOpen` wait for
  `run:levelup-applied`, which now fires ~450 ms after the click; the modal unmounts in the same
  step (research R5), so `forceLevelUp` never sees a stale modal after those helpers. Covered by
  running the full E2E suite in the verification task.
- **128 px icons on a 3× screen**: the Mega frame (~4 rem = 64 px CSS, 192 device px) is slightly
  upscaled; acceptable per the spec's measured 128 px budget. If the play-test finds it soft, the
  cell can grow to 160 px within the 100 KB budget (config change, rebuild).
- **Text fit**: the longest Mega texts at 11 px in a ~104 px card. happy-dom does no layout, so
  the fit cannot be unit-tested; it is checked on a 360 × 640 viewport in the browser preview
  (verification task: a crafted offer with the longest names and texts emitted through the dev `window.__bridge__`) and in the user's
  play-test (SC-001).

## Revision 1 (2026-11-09, from the user's T019 play-test)

The user's play-test gave five points. Spec: US6, FR-026–FR-033, FR-008/FR-013/FR-022/FR-023/FR-025
edited. Research R11–R15, data-model §7, contracts/ui-test-hooks.md "Revision 1".

1. **Skills Acquired as icons** (US6, FR-028–FR-031; R11, R12): a pure helper
   `acquiredSkillsOf(keys)` turns a flat list of taken keys (a key repeated per level, the shape of
   `activeUpgrades` and `run:skills-restored`) into view models (level, Mega, icon key, name,
   level label, description, frame colour). A new component `AcquiredSkillIcons` draws the icon
   row and one click/tap tooltip. `PauseOverlay` keeps a flat list of taken keys (from
   `run:levelup-applied` and `run:skills-restored`) instead of its deduplicated chip objects;
   `ResumeRunModal` reads `activeRun.activeUpgrades` in a `computed()`. No bridge, type or server
   change.
2. **Megas missing** (FR-029; R11): root cause = both screens deduplicate keys and print the base
   catalog title and description, so nothing ever derives the level and a level 5 active shows as
   its base skill. Chest upgrades are not the cause: `openSkillChest()` emits `run:levelup-applied`
   per upgrade and `activeUpgrades` holds them. Counting the keys (as `replayUpgrades` does) fixes
   both screens.
3. **Hover transition** (FR-013; R15): a `transform` transition of `HOVER_LIFT_MS` (150 ms) on
   tappable cards under `@media (hover: hover)`, off under reduced motion.
4. **Animated title border** (FR-026; R14): a circling gold glint, a rotated `::before` layer
   behind an inner bronze face, transform-only, off under reduced motion.
5. **Plate colour** (FR-027; R13): new tokens `colors.bronze` (plate face) and `colors.bronzeRim`
   (the title plate's dim frame); normal name plates and the title plate become dark bronze with
   gold text. Mega (gold) and fallback (stone) plates are unchanged.

### Constitution check (Revision 1)

| Principle | Status | Notes |
|---|---|---|
| I. Bridge-Only Boundary | ✅ | No new events. `PauseOverlay` keeps listening to `run:levelup-applied`, `run:skills-restored`, `run:started`; `ResumeRunModal` reads `useGameState`. The new files import only `@/data/skills.catalog`, `@/styles/tokens`, `@/types/*`, `@/assets/cardIcons/layout`, `cardIcon.ts`, `cardFace.ts` and `reducedMotion` from `levelUpMotion.ts`. `components/meta` importing a `components/game` component has precedent (`RunItemsList`). |
| II. Server-Owned Player State | ✅ | Read-only: the resume screen shows the server's saved `activeUpgrades`. |
| III. Test-First | ✅ | Each task starts with failing tests. Changed tests: the Pause and Resume skill tests that read text rows and descriptions now read icons and tooltips (FR-028, FR-030), each with its reason. |
| IV. Strict TypeScript & House Style | ✅ | TSX `defineComponent`, Emotion object notation, `rem`, tokens only (two new tokens), inline style only for the sprite's background size/position. |
| V. Mobile-First Performance | ✅ | Tap-first tooltip (click works the same with a mouse; no hover); view models in `computed()`; the document listeners exist only while a tooltip is open and are removed on close and unmount; animations transform-only. |
| VI. Simplicity | ✅ | One helper, one component; the Mega text rule is shared with `cardFace` (exported, not copied). No dependency. |

### Source changes (Revision 1)

```text
src/styles/tokens.ts                              # + colors.bronze, colors.bronzeRim
src/components/game/levelUp/levelUpMotion.ts      # + HOVER_LIFT_MS, TITLE_GLINT_MS, titleGlintKeyframes
src/components/game/levelUp/OfferCard.tsx         # bronze name plate; hover transition
src/components/game/levelUp/cardFace.ts           # export megaText() (shared Mega text rule)
src/components/game/LevelUpModal.tsx              # title plate: bronze face + circling glint border
src/components/game/acquiredSkills/               # NEW
├── acquiredSkills.ts                             # acquiredSkillsOf(keys) (pure)
└── AcquiredSkillIcons.tsx                        # icon row + tap/click tooltip
src/components/game/PauseOverlay.tsx              # Skills Acquired → AcquiredSkillIcons
src/components/meta/ResumeRunModal.tsx            # Skills Acquired → AcquiredSkillIcons

tests/unit/components/acquiredSkills/acquiredSkills.spec.ts        # NEW
tests/unit/components/acquiredSkills/AcquiredSkillIcons.spec.ts    # NEW
tests/unit/components/PauseOverlay.spec.ts                         # skills tests rewritten
tests/unit/components/ResumeRunModal.spec.ts                       # skills tests rewritten
tests/unit/components/levelUp/{OfferCard,levelUpMotion,lookRules,cardFace}.spec.ts, LevelUpModal.spec.ts  # additions
cypress/e2e/levelup-cards.cy.ts                                    # + pause shows the picked skill's icon
```

### Risks (Revision 1)

- **Outside-tap closing vs. icon toggling**: a document `pointerdown` that closes the tooltip
  must ignore pointer downs on the icons themselves, or tapping the open icon would close and
  reopen it (R12). Covered by unit tests.
- **Glint layer size**: the rotating layer must cover the plate's diagonal at every title width;
  sized from the plate's width (R14), checked in the browser task at 360 and 1280 px.
- **Resume screen data lag**: `activeUpgrades` is the last saved snapshot; a pick after the last
  save may be missing there (existing save timing, spec Assumptions); not changed here.

## Complexity Tracking

No constitution violations.
