# Implementation Plan: Upgrades to +15

**Branch**: `010-upgrades-plus-15` | **Date**: 2026-10-19 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/010-upgrades-plus-15/spec.md`

## Summary

The diamond-only ladder to +10 becomes the approved per-level ladder to +15 (spec FR-002, "ladder B"). Each attempt costs gold, from +6 also diamonds, and from +11 also rare scrolls. Failures for targets +8 and higher may drop the item one level. One shared table in `src/data` drives the anvil preview and the server's roll. The server draws two rolls (success, then level drop), charges all three materials in one ledger entry, and refuses an unpaid attempt before rolling.

Rare scrolls are a new server-held balance (one column, one ledger delta). They come from two sources, both by chance: boss chests at wave 20 (30%) and wave 30 (60%), drawn last from the run's seeded chest roll so existing loot is unchanged, and dismantling an item at +8 or higher, or a legendary (25%).

Visuals: the 4 glow tiers become 10 per-level steps from +6 to +15. A new hero aura (5 steps, +11 to +15, set by the lowest of the 5 class pieces) shows around the hero in the run and on the paper doll. Both come from shared pure rules and token tables.

## Technical Context

**Language/Version**: TypeScript ~5.9 (strict), Node 22

**Primary Dependencies**: Vue 3 (TSX) + `@emotion/css`; Phaser 4 (Player glow and aura sprites); NestJS 11 + Drizzle ORM (server)

**Storage**: Postgres. One migration: `player_states.rare_scrolls`, `ledger_entries.rare_scrolls_delta`, `items_level_check` widened to 15 ([data-model.md](data-model.md))

**Testing**: Vitest (client and server, PGlite), `test:pg` (Docker Postgres), Cypress E2E (390×844)

**Target Platform**: mobile-first web client (Netlify) + single Railway server

**Project Type**: web game (client + independent server project)

**Performance Goals**: glow and aura sprites are rebuilt only when their step changes, never per frame; lobby animations use `opacity`/`transform` only; the aura step is a `computed` (Principle V)

**Constraints**: every roll on the server (Principle II); chest draw order unchanged for existing draws (R5); never more than one level lost, never destroyed (FR-003, FR-004); gems buy nothing here (FR-008)

**Scale/Scope**: about 100 players. 2 shared rules files rewritten, 1 new rules file, tokens rewritten for glow and aura, 1 migration, about 6 server call sites, 6 Vue components, 1 Phaser entity, 1 new E2E spec

## Constitution Check

| Principle | Check | Status |
|---|---|---|
| I Bridge-only | No new bridge event. Phaser computes the aura from the loadout snapshot it already gets, using the pure `heroAura.rules.ts`. Scrolls reach Vue from the server's claim answer, not through Phaser. New `src/data` code is pure and synced by `sync-shared.mjs`. | ✅ |
| II Server-owned state | The server draws the success, level-drop and dismantle-scroll rolls with the crypto `ROLL_SOURCE`, and chest scrolls with the server-made run seed. The client only previews odds from the shared table. Scrolls are a server balance in `PlayerStateDto`. | ✅ |
| III Test-first | Every task starts with a failing test (rules table, rolls, simulations, ledger, claims, migration, UI, aura). Verification gate plus `verify:server` for server tasks, and `test:pg` in CI. Tests encoding the old brackets and 4 tiers are updated in the task that changes the behaviour, with the reason stated. | ✅ |
| IV Style | TSX `defineComponent`, emotion object styles at the bottom, `rem`, no `any`. | ✅ |
| V Mobile/perf | No per-frame allocation. Aura and glow sprites are built on a step change only and torn down on the next change and in `destroy`. CSS animations on opacity/transform with `translateZ(0)`. The aura step is a `computed`. **R12 (2026-10-20)**: the hero's weapon and armor Glow filters cost a per-frame render pass each (2 small, bounds-sized passes for 1 hero); this is gated by an automated bounds check (no full-screen filter pass) and the user's phone frame-rate check at Phase D, with a cheap silhouette fallback, see Complexity Tracking. | ✅ (gated) |
| VI Simplicity | One table replaces the brackets, and the old helpers are removed. Scrolls are a column like gold and diamonds; no generic materials layer (R3). No new dependency. Dev buttons are behind `import.meta.env.DEV`. | ✅ |
| VII Security | Upgrades stay one locked, idempotent transaction. Refusals happen before any roll or write. The ledger's never-negative guard covers scrolls. Rate limits unchanged. | ✅ |
| VIII Fair economy | Every material change goes through the ledger. Odds and the level-drop chance are shown before each attempt (FR-005). Scrolls and protection can't be bought (FR-008); no shop entry is added. | ✅ |
| IX Portable run logic | The new rules (upgrade table and rolls, chest scrolls, dismantle scroll, aura step) are pure in `src/data`. Chest scrolls use the server-provided seed. | ✅ |

Post-design re-check: unchanged, all ✅. Re-check for R12 (2026-10-20): Principle V gated, one Complexity Tracking entry.

## Project Structure

### Documentation (this feature)

```text
specs/010-upgrades-plus-15/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── player-api.md
│   └── visuals.md
└── tasks.md
```

### Source Code (repository root)

```text
src/types/
├── item.ts                     # MAX_ITEM_LEVEL 10 → 15
├── currency.ts                 # CurrencyDelta + rareScrolls
└── api.ts                      # PlayerStateDto.rareScrolls, upgrade/dismantle results, claim/result loot, error codes, DevGrantRequest
src/data/
├── upgrade.config.ts           # UPGRADE_STEPS + getUpgradeStep, dismantle scroll eligibility; brackets removed
├── upgrade.rules.ts            # applyUpgradeRoll(item, successRoll, dropRoll), dismantle(item, scrollRoll)
├── loot.config.ts              # RARE_SCROLL_CHEST_CHANCES
├── loot.rules.ts               # rollChestLoot → rareScrolls (drawn last)
├── heroAura.rules.ts           # NEW: heroAuraStep, heroAuraStepFor
└── playerMessages.ts           # NOT_ENOUGH_GOLD, NOT_ENOUGH_SCROLLS
src/styles/tokens.ts            # GLOW_STEPS (+6…+15, with outlineStrengthMin/Max and outlineRem), AURA_STEPS (+11…+15); getGlowStep/getGlowStyle/getHeroItemGlowStyle
src/composables/
├── useGameState.ts             # rareScrolls in state/snapshot/apply/merge; canAfford with 3 materials
├── useEnhancement.ts           # step preview + missing materials; new result shape
└── useRunSync.ts               # mergeRunGrant passes rareScrolls
src/components/meta/
├── EnhancementView.tsx         # cost rows, level-drop line, missing-material text, banners, DEV "+5 Scrolls"
├── CurrencyBar.tsx             # scroll balance
├── PaperDollView.tsx           # HeroComposite aura layer (data-aura-step); passes part levels
├── PaperDollPart.tsx           # weapon/armor outline glow layer (data-glow-step, R12)
├── ItemTile.tsx, ItemCard.tsx  # use the per-step glow (call sites unchanged where the API is kept)
src/components/game/RunResultModal.tsx  # scrolls in loot
src/game/entities/Player.ts     # weapon + armor outline glow (Glow filter, R12); hero aura sprite
server/src/
├── db/schema.ts                # columns + checks; migration 0002 via db:generate
├── player-core/ledger.service.ts        # rareScrolls delta, NOT_ENOUGH_GOLD/SCROLLS
├── player-core/player-state.service.ts  # DTO rareScrolls
├── player/actions.service.ts   # upgradeItem (3 costs, 2 rolls), dismantleItem (scroll roll)
├── runs/claims.service.ts      # chest scrolls in grant, stored grant, lootOf
└── dev/dev.dto.ts, dev.service.ts       # grant/reset scrolls
docs/vision.md                  # §4.2 decided; §10 Q2 answered; decision log
tests/unit/...                  # see tasks
server/test/...                 # playerActions, runClaims, runEnd, ledger, schema, devTools
cypress/e2e/upgrades.cy.ts      # NEW
```

**Structure Decision**: the existing layout. Rules in `src/data`, visuals in `src/styles/tokens.ts`, UI in `src/components/meta`, server changes in the existing services, and no new module.

## Design notes

- Decisions R1–R11: [research.md](research.md). API deltas: [contracts/player-api.md](contracts/player-api.md). Glow and aura values: [contracts/visuals.md](contracts/visuals.md).
- **Chest draw order** (R5) is the one subtle point: the scroll draw comes after the diamond draw, and only for waves ≥ 20. A golden-value test captured *before* the change pins items, gold and diamonds for a set of seeds.
- **Old rows**: `run_claims.granted` jsonb written before 010 has no `rareScrolls`, so every reader uses `?? 0`. Existing items keep their level, including +10 items now able to go on.
- **Balance check** (SC-005): from +0, about 11,000 gold and 70 diamonds to +10, and about 167,000 gold, 1,460 diamonds and 100 scrolls to +15. A stage-5 run averages about 0.9 scrolls, so +15 on one item takes on the order of 100 stage-5 runs of scrolls. This was approved as "ladder B" and "medium" drop rates in the clarifications.
- **Item visuals** (changed 2026-10-20, R12): the equipped weapon and armor glow along their own outline in their level's step, in the run (Phaser 4 Glow filter on the weapon sprite and on an armor sub-container, gated by a bounds check and the user's phone fps check, with a silhouette fallback) and on the paper doll's hero picture (CSS drop-shadow on an image copy, opacity pulse). The armor halo sprite is removed. The aura stays the whole-hero effect.

## Complexity Tracking

| Deviation | Why needed | Simpler alternative rejected because |
|---|---|---|
| A per-frame Glow filter pass on the hero's weapon and armor in the run (R12) | The user wants the item itself to glow along its shape, and chose a real shader after a rendered comparison (2026-10-20) | The 8-offset silhouette is cheaper and is kept as the fallback if the phone frame-rate check at Phase D drops |
