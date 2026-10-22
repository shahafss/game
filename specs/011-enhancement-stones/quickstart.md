# Quickstart: validating feature 011

## Prerequisites

- Postgres running and the server started with `DEV_TOOLS=1`, `RATE_LIMIT_PROFILE=test`, `NODE_ENV=development` (README.md#e2e-tests); migration `0003` applied on start.
- Client: `npm run dev`; a 390×844 viewport for the Blacksmith checks.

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

| Check | Where | Spec |
|---|---|---|
| Option table equals FR-004; 10,000 rolls: 1/2/3 shares and value spread within ±1 point, no duplicates, no value out of range | `tests/unit/data/itemOptionsConfig.spec.ts`, `itemOptionsRules.spec.ts` | SC-001 |
| Expected stones per full normal run: stage 1 = 0.05, stage 5 = 0.5 (±10%), Purity 1/5; weakest chance > 0 | `tests/unit/data/stoneDrops.spec.ts` (analytic over the wave table, plus a seeded sanity simulation) | SC-002, FR-008 |
| Character stats = run loadout stats = server snapshot, for enhanced heroes | `characterStatsRules.spec.ts`, `useGameplaySync.spec.ts`, `server/test/runs.spec.ts` | SC-003 |
| Expected set totals ≤ class set; no total above its cap | `itemOptionsBalance.spec.ts` | SC-004, FR-016 |
| Enhance/reset: one stone per success, nothing on refusal, repeat answers once, concurrent requests spend once, ledger rows | `server/test/enhancement.spec.ts`, `server/test-pg` (concurrency) | SC-006, FR-022 |
| Golden chest loot (items, gold, diamonds, scrolls) unchanged for fixed seeds | `tests/unit/data/lootRules.spec.ts` | SC-007 |
| 010 upgrade tests pass; dismantle never grants a scroll or stone | `upgradeRules.spec.ts`, `UpgradeAnvil.spec.ts`, `playerActions.spec.ts`, `upgrades.cy.ts` | SC-008 |
| Stone claims granted once, refused over the limit | `server/test/runClaims.spec.ts` | FR-009 |
| Blacksmith: switch, both anvils, no anvil Equip, tooltip Equip, words | `BlacksmithView.spec.ts`, `cypress/e2e/enhancement.cy.ts` | FR-017, FR-018 |

## Manual checks (Phase D, the user)

1. **Enhance**: DEV "+5 Stones" in the Enhance mode; enhance a helmet. One stone is spent, the helmet shows 1–3 options in the anvil, its tooltip and its card, and its tile has the option pip.
2. **Jewelry and re-enhance**: select a ring in Enhance mode → Enhance is disabled with "Jewelry can't be enhanced." Select the enhanced helmet → "Reset this item first."
3. **Reset**: DEV "+2 Purity"; reset the helmet after the confirmation (it lists the options). The options are gone, one Purity Stone is spent, Enhance works again.
4. **Effects in a run**: grant (dev) a weapon with lifesteal 5%, freeze 15%, more gold 40% and skill cooldown 25%; equip it and run stage 1. HP climbs back while hitting; enemies stop and turn icy for about 1.5 s; the boss never freezes; the special skill's cooldown ring is shorter; the run's kill gold is higher than a run without it. The Character screen's stats equal the run's (HUD values).
5. **Drops**: a stone drop is visible, magnetised and picked up like gear; the run result lists "Enhancement Stone ×1". (With real rates this is rare; a dev run with a temporary high base chance is not needed: the unit simulation covers the rates.)
6. **Upgrades unchanged**: upgrade an enhanced item to +6 and let one attempt fail; the options never change. Dismantle a +9 item: gold and diamonds only, no scroll; the confirmation says the options are lost.
7. **Redesign by eye**: Upgrade | Enhance switch at the top, one tap; the grid stays; each mode's anvil and result animation; no Equip button on the anvil; tapping an item opens its tooltip with Equip/Unequip. The ⭐ tab reads "Skills".
8. **Usability (SC-005)**: someone who hasn't seen the screen upgrades one item and enhances another without help.
