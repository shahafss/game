# Quickstart: validating feature 012

## Prerequisites

- Postgres running and the server started with `DEV_TOOLS=1`, `RATE_LIMIT_PROFILE=test`, `NODE_ENV=development` (README.md#e2e-tests); migration `0004` applied on start.
- Client: `npm run dev`; a 390×844 viewport for the inventory and Blacksmith checks.

## Automated gates

```bash
npm run lint && npm run build && npm test
```

```bash
npm run verify:server
```

```bash
npm --prefix server run test:pg
```

```bash
npm run typecheck:tests && npm run typecheck:cypress
```

```bash
npm run test:e2e:ci
```

What the automated tests prove:

| Proof | Where | Spec |
|---|---|---|
| Rank map, stack chunking | `tests/unit/data/materials.spec.ts` | FR-001, FR-009 |
| Budget formula (levels off, valid to 200), chances from budget and wave table, rank odds by stage, rank roll (one draw), frontier factor | `tests/unit/data/materialDrops.spec.ts` | FR-005a–c |
| Upgrade cost 1/2/3 for all 15 targets × 5 rarities; matching rank only | `tests/unit/data/upgradeRules.spec.ts`, `server/test/playerActions.spec.ts` | FR-002, FR-003, SC-001 |
| Expected scrolls to +5/+10/+15 = 5.4 / 26.3 / 224.7 (±1%) | `tests/unit/data/upgradeRules.spec.ts` (expected-cost block) | FR-003 (research R6) |
| Simulated full runs, stages 1–5 and 50/100/200 (synthetic tables): materials per run within ±10% of the budget, rank shares ±2 pt, per minute rising, hard per minute below the next normal stage, doubled enemies keep the budget, boss-chest hits ±2 pt of the derived chance | `tests/unit/data/materialDrops.spec.ts` | SC-002 |
| Pacing: stage-5 frontier, 1 h/day → +10 ≈ 9 days, +15 ≈ 75 days (±15%; Phase D target) | `tests/unit/data/materialPacing.spec.ts` | FR-005d, SC-006 |
| Frontier factor decided at start, stored, returned on resume, applied to claims and limits | `server/test/runs.spec.ts`, `server/test/runClaims.spec.ts` | FR-005c |
| Chest items, gold, diamonds golden for fixed seeds unchanged; every boss chest draws the scroll hit; rank drawn last | `tests/unit/data/lootRules.spec.ts` (golden captured before the change) | FR-006, SC-005 |
| Scroll claim: rank from seed, once per index, limit refusal, repeat answer | `server/test/runClaims.spec.ts` | FR-006, US3 AC4 |
| Ledger: material deltas, never-negative refusal rolls back everything, concurrent spends | `server/test/ledger.spec.ts`, `test:pg` lock tests | FR-014, SC-003 |
| Migration 0004: columns gone, reset entry, no materials | `server/test/schema.spec.ts` | FR-013 |
| Inventory tabs, material tiles, tooltip, no scroll pill, anvil counts | component specs | FR-010–FR-012, US2 |
| End-to-end: grant → upgrade spends the right rank; Materials tab stacks | `cypress/e2e/materials.cy.ts` | US1, US2 |

## Manual checks (phone viewport)

1. **Fresh account**: inventory → Gear tab shows; Materials tab says "No materials yet". Currency bar shows gold and diamonds only.
2. **Dev grant** (Blacksmith dev button): Materials tab shows Low, Medium, High, Highest scrolls ×5 each, Enhancement Stone ×2, Purity Stone ×2. Grant again → Low shows two stacks of 5.
3. **Tooltip**: tap a Medium scroll → name, count, "Used for: upgrading rare items…", drop sources, Close only.
4. **Upgrade a rare item** at +0: cost chip "Medium scroll × 1", "You have 5". Upgrade → Medium count 4 (one stack of 4). Bring it to +6 (dev): chip says × 2.
5. **Wrong rank**: with only Low scrolls, select a legendary item → button disabled, "Needs a Highest scroll".
6. **Blacksmith Materials tab**: tapping a material opens the tooltip and the anvil keeps its item.
7. **Stage card**: with stage 5 unlocked (dev grant), stage 2 shows "Material drops 75%" and stage 1 "Material drops 56%"; stages 3–5 show nothing. A scroll tooltip shows the selected stage's rank odds.
8. **Run**: play stage 1 (dev runs may use `spawnLoot` kind `scroll`) → a scroll drop appears, is collected, and the results list "Low scroll ×1" (or its rank); the Materials tab shows it.
9. **Enhance mode**: stone counts match the Materials tab; enhancing spends one Enhancement Stone.
10. **Run length check** (research R18 assumption, plan review W2): time one full normal run of stage 1 and one of stage 5 at the frontier; minutes ÷ waves should be near 0.37 (22 s per wave; measured by the user 2026-10-22, was 30 s). If later waves are much slower, the per-minute rise (FR-005a) and the pacing (SC-006) need a retune of `materialDrops.config.ts` with real times.
