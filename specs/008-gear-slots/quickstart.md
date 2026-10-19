# Quickstart: Helmet, Gloves and Boots Slots and Themed Gear (feature 008)

How to check the feature end to end. For the catalog, numbers and UI rules, see [contracts/gear-catalog.md](contracts/gear-catalog.md) and [data-model.md](data-model.md).

## Prerequisites

The local setup from feature 007 (see `specs/007-server-owned-state/quickstart.md` and README.md#server): Postgres running, `server/.env` with `DEV_TOOLS=1`, `NODE_ENV=development` and `RATE_LIMIT_PROFILE=test`.

## Run locally

```bash
npm --prefix server run start:dev
```

`start:dev` runs `sync-shared` first, so the server gets the new catalog. Restart it after changing anything in `src/types` or `src/data`.

```bash
npm run dev
```

## Checks (gate)

```bash
npm run lint && npm run build && npm test
```

```bash
npm run verify:server
```

```bash
npm run typecheck:tests && npm run typecheck:cypress
```

E2E needs the server built and started with `RATE_LIMIT_PROFILE=test` (README.md#e2e-tests); run one spec at a time with a time limit:

```bash
perl -e 'alarm 120; exec @ARGV' npx cypress run --spec cypress/e2e/gear-slots.cy.ts
```

## Manual scenarios

1. **Seven slots** (US1, FR-009): open Character. The left column shows Weapon, Amulet, Gloves; the right shows Armor, Ring, Boots; Helmet sits above the hero portrait. No locked cards. On a 390×844 viewport nothing scrolls sideways.
2. **Get the items** (R8): on Enhancement, press the DEV button "+ All gear". The inventory gains 21 items, one of every base.
3. **Equip** (US1): tap Helmet, pick "Plate Helm", and do the same for gloves and boots. The stats panel goes up by exactly the items' stats (rarity and level scaled). Switch hero: the new hero's slots are empty. Equip the same helmet on the new hero: it leaves the first hero.
4. **Run stats** (SC-002): start a run with all seven slots filled. The in-run stats match the stats panel, and the hero shows a helm and boots layer.
5. **Themes** (US4): open the item card of a plate, a leather and a cloth helmet. Each shows its theme line ("Plate · Warrior gear" and so on) and different stats; amulets and rings show no theme line. The old "Vest of Dexterity" shows "Leather · Archer gear" with its old stats.
6. **Filters** (US5): "Armor" shows armor, helmets, gloves and boots; "Jewelry" shows the three amulets and three rings; "All" shows everything.
7. **Upgrade and dismantle** (US3, SC-004): upgrade gloves and a vest of the same rarity and level; cost and chance are equal. Dismantle boots; the refund equals any item of the same rarity and level.
8. **Drops** (US2): play a run (or use the DEV drop tools) until a helmet, gloves or boots drops; after the run it's in the inventory. While the run is active, another device shows it greyed out.
9. **Existing account** (SC-005): with an account made before this branch, items, stats and loadouts are unchanged and the three new slots are empty.
