# Implementation Plan: Class-Locked Equipment

**Branch**: `031-class-locked-equipment` (from `dev`, after 030 was merged) | **Date**: 2026-11-09 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/031-class-locked-equipment/spec.md` (approved 2026-11-09)

## Summary

Weapons and armor become class-locked (Warrior: swords + Plate, Mage: staves + Cloth, Archer:
bows + Leather); amulets and rings stay classless. The shared inventory and the drops do not
change. Five parts:

1. **One shared rule** (research R2): `canHeroEquip(heroId, baseId)` in
   `src/data/equipment.rules.ts`, built on the existing `getItemClassHero` (R1). The server gets it
   through `sync-shared`.
2. **Server authority** (R3, [contracts/equip-action.md](contracts/equip-action.md)):
   `ActionsService.equip` refuses a wrong-class equip with the new `ITEM_WRONG_CLASS` code (409)
   after the existing not-found and in-run checks; nothing changes. Unequip is not checked.
3. **Lobby** (R4–R7): `usePlayerActions.equip` mirrors the rule (local refusal with
   "Only the <Hero> can wear this."; server refusals roll back with the same text);
   `useEquipWithTransfer` refuses before the transfer prompt; the inventory tooltip (Character
   and Blacksmith, both through `InventoryGrid`) shows a red "Can be equipped by <Hero> only" line
   in place of Equip; the paper doll picker lists only wearable items plus the worn one, with a
   new class empty state; weapons get a class line ("Sword · Warrior weapon").
4. **Remove the class set bonus and ★ marker** (R8): delete `classSet.rules.ts` and the set line
   UI; plain item sums in `computeCharacterStats` (server and lobby share it); `CLASS_SET_SLOTS`
   moves to `items.catalog.ts` as `CLASS_SLOTS` for enhancement and the aura.
5. **Remove the hero–weapon synergy** (R9): delete `HeroWeaponSynergy.ts`, its call, log, tests
   and comments; the basic attack uses each weapon's base values.

Plus: a starter-weapon class test (R12), the audit of tests that equip wrong-class items (R11),
the `docs/vision.md` update (R13), and the balance re-fit the user chose at the gate (D1-A, R10,
FR-013): without the set bonus the band-geared hero misses the feature 016 grunt time-to-kill
window (2.71–3.51 s vs 2.0–3.0 s), so `ENEMY_HP_MULTIPLIER` is lowered by about 0.8× and the five
feature 027 skill-hit anchors are re-recorded.

6. **Cleaner battle view** (US5, R14, added at the gate): remove the HUD's DEV STATS panel and
   Skill Bar, the dead `combat` ref next to them, and the `run:weapons-changed` bridge event that
   only fed the Skill Bar. The dev Performance overlay, dev controls and Mega flash stay.

## Technical Context

**Language/Version**: TypeScript 5 (strict); server TypeScript ~5.9 on Node 22

**Primary Dependencies**: Vue 3 TSX + @emotion/css (lobby), Phaser 4 (only `BasicAttackSystem` and comments change), NestJS 11 + Drizzle (server action); no new dependency

**Storage**: Postgres (server) — no schema change, no migration; client save untouched

**Testing**: Vitest + happy-dom (`tests/unit/**`), server Vitest with PGlite (`server/test/**`), Cypress E2E (one new spec replacing `class-sets.cy.ts`; several specs adjusted)

**Target Platform**: mobile browsers first (390 × 844 Cypress viewport, the user's iPhone), desktop browsers; Railway server

**Project Type**: web game (Vue lobby + Phaser run) with a separate NestJS server

**Performance Goals**: no measurable cost — eligibility is a catalog lookup; picker filtering and tooltip line run in `computed`s; the server adds one in-memory check per equip

**Constraints**: same stats on server and lobby (SC-006); refusal shown in the same notice area and time as other equipment refusals (SC-003); no hover dependency (FR-006); no data migration (FR-008)

**Scale/Scope**: 3 heroes × 21 catalog bases; ~20 source files changed, 4 source files deleted (`classSet.rules.ts`, `classSetLine.ts`, `ClassSetLineRow.tsx`, `HeroWeaponSynergy.ts`); ~25 unit/server test files touched, 1 Cypress spec replaced, ~4 Cypress specs adjusted; `docs/vision.md`

## Constitution Check

*GATE: checked before research and again after design.*

| Principle | Status | Notes |
|---|---|---|
| I. Bridge-Only Boundary | ✅ | The rule lives in `src/data/` (pure, imports only `@/types` and `@/data`); the server receives it through `sync-shared`. One bridge event is removed (`run:weapons-changed`, R14) from `BridgeEventMap`, its emitter and its only listener together; no event is added. Vue imports only composables, `src/data`, `src/types`, tokens. `BasicAttackSystem` stops importing the deleted synergy module; it imports nothing new. |
| II. Server-Owned Player State | ✅ | The server validates the equip (new refusal) before writing; the client mirror only avoids sending a request that would be refused and never writes state on its own. No local-storage change. |
| III. Test-First | ✅ | Each task starts with failing tests (rule table, server refusals, client refusal/rollback, tooltip line, picker filter, weapon line, no-set stats, synergy-free attack stats, starter class). Tests that encode removed behaviour (set bonus, ★, synergy) are deleted or rewritten in the task that removes it, reason stated. Tests that equipped wrong-class items for other reasons switch to own-class or jewelry items with the same intent (R11). Balance tests follow decision D1 (R10), never silently widened. Gate: `npm run lint && npm run build && npm test` and `npm run verify:server` (server code and shared rules change), plus both typechecks. |
| IV. Strict TypeScript & House Style | ✅ | No `any`; TSX `defineComponent`, no directives; Emotion object notation with styles at the bottom; the red line reuses the tooltip's existing red. |
| V. Mobile-First Performance | ✅ | Tooltip opens by tap (existing), line readable without hover. Picker list and lock line computed in `computed`, not in render. No Phaser hot-path change (synergy ran once at construction). No new subscriptions. |
| VI. Simplicity | ✅ | One small pure function reused everywhere; dead code removed (set rules, set UI, ★ badge, synergy, `StatsContext.heroId`, `scaleItemStats` bonus parameter, DEV STATS panel, Skill Bar, the unread `combat` ref, the unused `run:weapons-changed` event, `getActiveSkills` from the registry interface). Two kept items are justified in Complexity Tracking. `CLASS_SLOTS` keeps the two unrelated users working without the deleted module. No new dependency, abstraction or config layer. |
| VII. Server & Account Security | ✅ | The new refusal goes through the same rate-limited, transactional, idempotent action pipeline; nothing is logged beyond the existing error code. |
| VIII. Fair Economy | ✅ | No currency or item creation changes; no ledger row on refusal (equip writes none today). |
| IX. Portable Run Logic | ✅ | The equip rule is pure shared logic. Removing the synergy removes Phaser-side rule logic rather than adding any. |

**Post-design re-check**: unchanged — all ✅. Decision D1-A (R10, FR-013) is a one-constant
re-fit to existing targets; every changed test states the reason (Principle III).

## Project Structure

### Documentation (this feature)

```text
specs/031-class-locked-equipment/
├── spec.md
├── plan.md              # this file
├── research.md          # R1–R14 (R10 = balance decision D1-A, R14 = HUD clean-up)
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── equip-action.md
│   └── ui-test-hooks.md
├── checklists/requirements.md
└── tasks.md             # /speckit-tasks
```

### Source Code (repository root)

```text
src/
├── types/api.ts                         # + ITEM_WRONG_CLASS
├── api/http.ts                          # + ITEM_WRONG_CLASS in known codes
├── data/
│   ├── items.catalog.ts                 # + CLASS_SLOTS (moved); class mapping unchanged
│   ├── equipment.rules.ts               # + canHeroEquip, pickerItemsFor
│   ├── playerMessages.ts                # + ITEM_WRONG_CLASS text, wrongClassMessage()
│   ├── characterStats.rules.ts          # set bonus, bonus param, StatsContext.heroId removed
│   ├── classSet.rules.ts                # DELETED
│   ├── itemOptions.config.ts            # ENHANCEABLE_SLOTS = CLASS_SLOTS
│   ├── heroAura.rules.ts                # CLASS_SLOTS
│   ├── combatBalance.rules.ts           # heroId arg dropped from stats call, comment; D1
│   ├── enemies.config.ts                # D1-A: ENEMY_HP_MULTIPLIER re-fit (FR-013)
│   └── basicAttack.config.ts            # comment
├── composables/
│   ├── usePlayerActions.ts              # local class refusal + refusal message override
│   ├── useEquipWithTransfer.ts          # class refusal before the transfer prompt
│   ├── useCharacterStats.ts             # useClassSetCount removed, heroId arg dropped
│   └── useGameState.ts                  # heroId arg dropped from stats call
├── components/meta/
│   ├── gearThemeLine.ts                 # weapon line + getClassLockLine()
│   ├── ItemTooltip.tsx                  # class-lock line in place of Equip
│   ├── InventoryGrid.tsx                # passes the lock line; showClassMatch removed
│   ├── PaperDollView.tsx                # picker filter + empty state; set line, ★ removed
│   ├── ItemTile.tsx                     # ClassMatchBadge, matchLabelFor, classMatch removed
│   ├── CharacterView.tsx                # showClassMatch removed
│   ├── classSetLine.ts                  # DELETED
│   └── ClassSetLineRow.tsx              # DELETED
├── types/events.ts                     # run:weapons-changed removed (US5)
├── components/game/HudLayer.tsx         # DEV STATS panel, Skill Bar, dead combat ref removed (US5)
└── game/
    ├── systems/LevelUpDirector.ts       # emitWeaponsChanged removed (US5)
    ├── systems/BasicAttackSystem.ts     # synergy call + log removed
    ├── systems/HeroWeaponSynergy.ts     # DELETED
    ├── systems/attacks/AttackStrategy.ts, HitscanLightning.ts   # comments
    └── entities/Player.ts               # comment

server/
├── src/player/actions.service.ts        # ITEM_WRONG_CLASS check in equip
├── src/common/api-error.filter.ts       # + ITEM_WRONG_CLASS
├── src/runs/runs.service.ts             # heroId arg dropped from stats call
└── test/                                # playerActions, starterWeapons, runs, sharedTypes (+ audit R11)

tests/unit/                              # see tasks.md per task
cypress/e2e/
├── class-lock.cy.ts                     # NEW (replaces class-sets.cy.ts)
├── class-sets.cy.ts                     # DELETED
└── gear-slots / happy-path / restart-weapon (+ audit)   # own-class items
docs/vision.md                           # class-locked gear, no set bonus, no synergy
```

**Structure Decision**: existing layout; the shared rule goes in `src/data/` so the server and
the lobby run the same code (Principles I, II, IX).

## Implementation phases (for tasks.md)

1. **Setup**: none (no dependency, no config).
2. **Foundational** — shared rule and code: `canHeroEquip`, `pickerItemsFor`,
   `ITEM_WRONG_CLASS` in types, client/server code maps and messages. Blocks US1 and US2.
3. **US1 (P1)** — server refusal; client mirror and rollback; transfer prompt order; starter
   weapon test; audit and fix of tests that equip wrong-class items (server, unit, Cypress).
4. **US2 (P1)** — tooltip lock line (Character + Blacksmith), picker filter and empty state,
   weapon class line, hero switch.
5. **US3 (P2)** — synergy removal.
6. **US4 (P2)** — set bonus and ★ removal (UI first, then rules and stats with the
   `CLASS_SLOTS` move; server copy via sync; tests), balance follow-through per D1,
   `docs/vision.md`, Cypress specs tied to the set.
7. **US5 (P3)** — remove the DEV STATS panel, the Skill Bar, the dead `combat` ref and the
   `run:weapons-changed` event; reword "DEV STATS" comments that meant the Performance overlay.
8. **Polish** — Cypress `class-lock.cy.ts`, SC-005/SC-007 grep, full gates, E2E run,
   the user's phone check.

US3 and US4 are independent of US1/US2 and of each other except that both touch
`combatBalance.rules.ts` comments (US3) and its stats call (US4): they run in order.

## Complexity Tracking

No constitution violations. Two kept items that Principle VI could question, with the reason:

| Kept | Why | Simpler alternative rejected because |
|---|---|---|
| Bridge event `run:stats-changed` (after US5 no `src/` listener) | E2E seam: `cypress/e2e/gear-slots.cy.ts` reads the first one of a run to prove run-start stats equal the lobby panel (SC-006); Phaser still emits it on every passive pick | Removing it would leave SC-006 without an end-to-end check |
| `ActiveSkillSystem.getActiveSkills()` on the class (removed from the `ActiveSkillRegistry` interface) | The system's only read of its own skill levels; `ActiveSkillSystem.spec.ts` observes levels through it | Removing it would need a new test-only seam into private state for the same checks |
