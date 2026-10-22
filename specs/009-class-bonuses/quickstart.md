# Quickstart: Class Set Bonuses (feature 009)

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

E2E (server from `server/dist` with `RATE_LIMIT_PROFILE=test`, `DEV_TOOLS=1`, `NODE_ENV=development`; see README.md#e2e-tests), one spec at a time under a hard timeout:

```bash
perl -e 'alarm 120; exec @ARGV' npx cypress run --spec cypress/e2e/class-sets.cy.ts
```

## Manual check (in the app)

1. Start the server and the client (`npm run dev`), sign in, open the Character screen with the Warrior shown.
2. With the dev tools, grant a common sword, Plate Cuirass, Plate Helm, Plate Gauntlets and Plate Greaves (contract rows in `specs/008-gear-slots/contracts/gear-catalog.md`).
3. Equip the sword only: the set line reads "Plate Set 1/5 ⓘ"; tapping it shows "Gear stats bonus" and the three tiers, none highlighted; tap outside closes it; plate items and the sword show the match marker, cloth and leather items don't.
4. Equip the Plate Helm: "Plate Set 2/5 ⓘ" (tooltip highlights "2 pieces: +10%"); HP rises by 33 (30 + 10%), not 30.
5. Equip the other three: "Plate Set 5/5 ⓘ" (tooltip highlights "5 pieces: +30%"); the stats panel matches [contracts/class-sets.md](contracts/class-sets.md) (Warrior row: hp +143, atk +18.2, def +15.6 over no gear, give or take rounding).
6. Start a run: the in-run stats equal the panel; the sword still has its wider reach.
7. Move the Plate Helm to the Mage: the Warrior drops to "4/5" (tooltip highlights "4 pieces: +20%"), the Mage line reads "Cloth Set 0/5 ⓘ" and the Mage's HP rises by exactly 30.
8. Equip an amulet and a ring on the Warrior: the count doesn't change.
