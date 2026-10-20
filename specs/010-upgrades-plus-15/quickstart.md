# Quickstart: Upgrades to +15 (feature 010)

## Automated gates

```bash
npm run lint && npm run build && npm test
```

```bash
npm run verify:server
```

```bash
npm run typecheck:tests && npm run typecheck:cypress
```

The real-Postgres lock tests (Docker) also cover the new migration:

```bash
npm --prefix server run test:pg
```

E2E: run the server from `server/dist` with `RATE_LIMIT_PROFILE=test`, `DEV_TOOLS=1` and `NODE_ENV=development` (see README.md#e2e-tests). Run one spec at a time under a hard timeout, at most 5 runs:

```bash
perl -e 'alarm 120; exec @ARGV' npx cypress run --spec cypress/e2e/upgrades.cy.ts
```

## What the automated tests prove

| Spec item | Where |
|---|---|
| SC-001 (table = spec, charge = shown cost) | `tests/unit/data/upgradeRules.spec.ts` (15 rows vs spec), `server/test/playerActions.spec.ts` (scripted rolls, ledger deltas), Cypress anvil rows |
| SC-002 (observed rates within 2 points) | `tests/unit/data/upgradeRules.spec.ts` and `tests/unit/data/lootRules.spec.ts` (seeded simulations) |
| SC-003 (never destroyed, ≤1 level, no drop for targets ≤ +7) | `upgradeRules.spec.ts` over all levels × roll grid |
| SC-004 (retry charges once) | `server/test/playerActions.spec.ts` (same `requestId` twice) |
| SC-005 (expected cost to +10 / +15) | `upgradeRules.spec.ts` (seeded climb simulation, within 5%) |
| SC-006 (panel = run stats at +0, +10, +15) | `tests/unit/data/characterStatsRules.spec.ts`: panel and run share `computeCharacterStats` (re-export test), and the guarding test pins the +15 scaling at 2.5× |
| SC-007 / SC-008 ordering rules | `tests/unit/styles/glowSteps.spec.ts`, `tests/unit/data/heroAura.spec.ts`; the look itself is the user's check below |
| Hero item glow (FR-011, R12) | `tests/unit/styles/glowSteps.spec.ts` (outline fields rise per step, `getHeroItemGlowStyle` per-step classes), `tests/unit/game/playerGlow.spec.ts` (run: Glow filter per weapon/armor from +6, rebuilt only on a key change), `tests/unit/components/PaperDollPart.spec.ts` (Character screen: glow copy and `data-glow-step` for weapon and armor from +6, none for helmet, gloves, boots), Cypress bounds check in `upgrades.cy.ts`; the look and the frame rate are the user's check (6b) |
| Chest seed stability | `lootRules.spec.ts` golden values: same items, gold and diamonds as before 010 |

## Manual check (in the app)

1. Start the server and the client (`npm run dev`), sign in, open the Blacksmith.
2. Grant gold, diamonds and scrolls with the DEV buttons. Grant an item and select it at the anvil. At +0 the anvil shows "Cost 70 gold", "Success 100%", "On failure: level kept".
3. Upgrade to +5 (gold only), then to +6 (gold and diamonds). At the +7 → +8 attempt the anvil shows "On failure: 15% chance of level −1".
4. Spend gold until you have less than the next cost: the button is disabled and the anvil says what is missing.
5. With dev grants, take an item to +10, then try +11 without scrolls (refused, scrolls named), then with scrolls. The scroll balance in the top bar drops by the shown amount.
6. Glow: grant one item at each level from +5 to +15 (dev grant with `level`). +5 has no glow, and each level from +6 glows a little stronger than the one below. Approve the 10 steps.
6b. Hero item glow: equip the Warrior with a weapon at +13 and armor at +5. On the Character screen's hero picture and in a run, the weapon itself glows along its outline in the +13 colour and the armor has none. Raise the armor to +8: it glows along its own outline in the +8 colour. Helmet and boots at +15 never glow on the hero. With weapon and armor at +15, play a crowded late wave on your phone and watch the HUD fps; compare with the same items at +5 (no glow). It should hold. (Use the iPhone 11: its GPU is about mid-range today. The iPhone 13 is stronger, so it is only a second check.) Approve the look, the thickness, and outline vs overlapping glow.
7. Aura: equip the Warrior with a weapon, armor, helmet, gloves and boots, all at +11. The paper doll shows the +11 aura. Raise pieces one by one: the aura follows the lowest piece. Unequip one: the aura goes. Start a run at all +15 and check the strongest aura around the hero. Approve the 5 steps.
8. Play a stage-3 or higher run past wave 20 (or use the dev victory trigger on a wave-20 boss). Any scroll the chest gives shows in the run result and the balance. Some runs give none.
9. Dismantle a +8 item a few times (dev grants): about 1 in 4 dismantles adds a scroll, and the dismantle banner says so.
