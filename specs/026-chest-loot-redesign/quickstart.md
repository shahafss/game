# Quickstart: validating feature 026

Prerequisites: `npm ci` in the root and in `server/`; Postgres only for E2E (README.md#e2e-tests).

## 1. Automated gates

```bash
npm run lint && npm run build && npm test
```

```bash
npm run verify:server
```

```bash
npm run typecheck:tests && npm run typecheck:cypress
```

What the unit tests prove (each points at a spec item):

| Check | Test file | Spec |
|-------|-----------|------|
| Odds of every source on stages 1–60: sum 1, unlocked tiers only, halving, early tiers, legendary, ladder | `tests/unit/data/gearRarity.spec.ts` | FR-001–FR-005, SC-002 |
| Drop-level roll: one draw, 30/50/80%, 16/8/4/2/1 split; a dropped +N item equals an upgraded +N item | `tests/unit/data/gearRarity.spec.ts`, `tests/unit/data/lootRules.spec.ts` | FR-009, SC-003 |
| Seeded chest samples on stages 1, 10, 15, 25, 30, 41, 50: ≥ 1 gear, ≤ 3 drops, drop 1 gear, count shares within 1 point | `tests/unit/data/lootRules.spec.ts` | FR-006, FR-007, SC-001 |
| Draw order of each rule (a scripted rng) | `tests/unit/data/lootRules.spec.ts` | FR-013 |
| Material budget per full run (scroll = today, stone = half, purity = stone / 5) on 1, 5, 10, 15, 20, 30, 40, 50; slot total ≤ 0.7 | `tests/unit/data/materialDrops.spec.ts` | FR-010, SC-004 |
| Replay cut: same seed at factor 1 and 0.3 gives the same chest gear; cut materials leave slots empty | `tests/unit/data/lootRules.spec.ts` | FR-010, FR-012 |
| Hard: full hard run gear = 1.5 x normal (within 1%) on 1–50; chests identical | `tests/unit/data/gearScarcity.spec.ts` | FR-011, SC-005 |
| HP table and reference hero unchanged | `tests/unit/data/enemies.spec.ts`, `combatBalance.spec.ts` | FR-019 |
| Client and server roll the same chests and drops for the same seed | `server/test/runClaims.spec.ts` | FR-013, FR-014, SC-006 |
| SC-007 information table printed | `tests/unit/data/gearScarcity.spec.ts` (information test) | SC-007 |

## 2. E2E

```bash
npm run test:e2e:ci
```

The run-loot and enhancement specs open developer chests and collect their loot; they must pass
with the new chest contents (every chest has gear now).

## 3. Play-test (SC-008, the user)

1. `npm run dev` with the server running; start stage 1 normal.
2. Kill mini-bosses and the three bosses; open each chest. Every chest spills at least one gear
   piece next to the gold and diamonds; boss 3's chest often spills 2–3 drops.
3. Click a ground item with the mouse: the label shows `+N` for an upgraded piece.
4. In the inventory, an upgraded drop shows `+N`, its stats and its next upgrade step.
5. Repeat on a late stage (dev stage unlock): boss chests show Epic most of the time and often a
   scroll or stone in drops 2–3.
