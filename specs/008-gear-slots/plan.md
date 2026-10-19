# Implementation Plan: Helmet, Gloves and Boots Slots and Themed Gear

**Branch**: `008-gear-slots` | **Date**: 2026-10-18 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/008-gear-slots/spec.md`

## Summary

Gear goes from 4 to 7 slots (weapon, armor, helmet, gloves, boots, amulet, ring), and the catalog from 6 to 21 items: three per slot. Armor, helmet, gloves and boots come in plate (Warrior), leather (Archer) and cloth (Mage) themes, and amulets and rings get two new classless variants each. The existing items keep their ids and stats; the vest becomes the leather armor.

Technically this is mostly data:

- **Shared rules**: widen `EquipSlot`/`EQUIP_SLOTS`, add an optional `theme` to catalog entries, and add the 15 new catalog entries. The server gets them through `sync-shared`.
- **Server**: no migration and no new endpoint. Equip, unequip, upgrade, dismantle, claims and dev grants are already slot-generic (R1, R2), so the server work is tests.
- **Loot**: drop rules are unchanged. The uniform roll over 21 catalog keys gives each slot 1/7 (R5); seeded loot test expectations are updated.
- **Client UI**: the paper doll gets real Gloves/Boots slots and a Helmet slot above the portrait. Other UI changes: helmet/gloves/boots slot icons, a theme line on item cards and tooltips, the Armor filter covering the new slots, and a DEV "+ All gear" button (R7, R8).
- **Phaser**: the hero's head and boots layers follow the helmet and boots slots instead of ring and amulet.

The balance proposal (exact stats, +37.5% gear ceiling, new drop shares) is in [contracts/gear-catalog.md](contracts/gear-catalog.md) for the user to approve (SC-006).

## Technical Context

**Language/Version**: TypeScript strict. Client: Vite + Vue 3 TSX + Phaser 4. Server: NestJS 11, TypeScript ~5.9, Node 22.

**Primary Dependencies**: existing only; no new npm dependencies.

**Storage**: Postgres (Railway), PGlite in server tests. No schema change (R2).

**Testing**: Vitest (client `tests/unit`, server `server/test`), Cypress E2E against the real server.

**Target Platform**: web (Netlify client, Railway server); Capacitor later.

**Project Type**: web game client plus HTTP API server in one repository (`src/`, `server/`).

**Performance Goals**: 60 fps in runs is unchanged. The appearance mapping runs only on state changes, never per frame.

**Constraints**: 390×844 portrait, touch-first; the Character screen must not scroll sideways (FR-009, SC-001).

**Scale/Scope**: about 100 players. 15 new catalog entries; about 12 client files and 2 shared files touched; no server source change expected beyond what type-checking requires.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-checked after Phase 1 design.*

| Principle | Check | Status |
|---|---|---|
| I. Bridge-Only Boundary | Slot and catalog changes live in `src/types` and `src/data` (pure, no Vue/Phaser). The theme label is read in Vue components from `@/data/items.catalog`; Phaser reads equipped items from the existing snapshot. No new bridge event. The server imports only via `sync-shared`. | ✅ |
| II. Server-Owned Player State | Equip, unequip, upgrade, dismantle and loot stay server actions or claims; the client sends no state. Drop contents stay decided on the server from the seed. | ✅ |
| III. Test-First | Each task starts with failing tests (R9). The seeded loot expectations change because the catalog grows; they are updated in the same task with the reason stated, not weakened. Gates: client gate, `verify:server`, both type checks, the new E2E spec. | ✅ |
| IV. Strict TypeScript & House Style | `Record<EquipSlot, …>` exhaustiveness drives the UI changes; no `any`; TSX without directives; Emotion object styles. | ✅ |
| V. Mobile-First Performance | Layout fits 390×844; Player appearance mapping stays in the state-change handler; no new per-frame work or allocations. | ✅ |
| VI. Simplicity | No new abstraction or config layer; the locked-slot placeholders are removed; theme stored only in the catalog; DEV button gated by `import.meta.env.DEV`. | ✅ |
| VII. Server & Account Security | No new endpoint or input. Unknown slots are still refused; actions stay atomic and rate-limited as today. | ✅ |
| VIII. Fair Economy | No currency or odds change paid for with money. Loot and upgrade results are still recorded in the ledger, and upgrade odds are still shown before each attempt. No daily rewards or energy. | ✅ |
| IX. Portable Run Logic | Stat and drop rules stay pure in `src/data`; drops still come from the server seed. | ✅ |

Post-design re-check (after research, data model and contract): no violations. Complexity Tracking stays empty.

## Project Structure

### Documentation (this feature)

```text
specs/008-gear-slots/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   └── gear-catalog.md
├── checklists/
│   └── requirements.md
└── tasks.md             # /speckit-tasks
```

### Source Code (files this feature touches)

```text
src/
├── types/item.ts                     # EquipSlot (7), EQUIP_SLOTS, GearTheme, ItemBase.theme
├── data/items.catalog.ts             # 21 entries, GEAR_THEME_HERO
├── data/loot.rules.ts                # unchanged code; behaviour changes through the catalog
├── composables/useInventory.ts       # Armor filter covers helmet/gloves/boots
├── components/meta/
│   ├── PaperDollView.tsx             # 7 slots, helmet above portrait, no locked cards, labels
│   ├── ItemTile.tsx                  # SlotIcon for helmet/gloves/boots
│   ├── ItemCard.tsx                  # theme line
│   ├── ItemTooltip.tsx               # theme line
│   └── EnhancementView.tsx           # DEV "+ All gear"
└── game/entities/
    ├── Player.ts                     # head layer ← helmet, boots layer ← boots
    └── playerAppearance.ts           # new: pure slot → layer item lookup

server/                               # no source change expected; new/updated tests only
└── test/                             # playerActions, runs/claims, dev grant, upgrade/dismantle on new slots

tests/unit/
├── data/itemsCatalog.spec.ts         # new: catalog shape, themes, budgets, unchanged originals
├── data/lootRules.spec.ts            # seeded expectations updated; slot distribution (SC-003)
├── data/equipmentRules.spec.ts       # new slots
├── data/characterStatsRules.spec.ts  # 7-slot stat sum (SC-002)
├── composables/useInventory.spec.ts  # filter mapping
└── components/…                      # PaperDollView, ItemCard/ItemTooltip theme line, Player appearance

cypress/
├── e2e/gear-slots.cy.ts              # new: equip new slots, stats panel, in-run stats
└── support/storage.ts                # GEAR_TEMPLATES if a test needs the new bases

docs/vision.md                        # §4.1: armor themes and 21-item catalog
```

**Structure Decision**: the existing client + server layout. The feature is mostly shared data, plus UI. Server code is reached only through the shared types.

## Phases (for /speckit-tasks)

1. **Shared data** (blocks everything): types, catalog, catalog tests, loot test updates and the distribution test. Server type check and tests (`verify:server`) must stay green with the widened slot list.
2. **US1 equip**: server tests for equip/unequip/loadout on new slots; the paper doll with seven slots; the 7-slot stats test; Player appearance mapping.
3. **US2 drops**: server claim test that a new base can be granted with its slot; the run-loot path needs no code change.
4. **US3 upgrade/dismantle**: server tests for parity (SC-004); Enhancement screen lists the new items (no code change expected) plus the DEV "+ All gear" button.
5. **US4 themes**: theme line in ItemCard and ItemTooltip.
6. **US5 filters**: Armor filter mapping and slot icons.
7. **Polish**: E2E spec, `docs/vision.md` §4.1, quickstart run, full gates.

## Complexity Tracking

No violations.
