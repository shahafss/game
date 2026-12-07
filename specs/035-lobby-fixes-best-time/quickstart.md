# Quickstart: validating feature 035

## Prerequisites

- `npm install` at the root and in `server/`; Docker for `test:pg`; the Cypress binary for E2E.
- API server for E2E: see README.md#e2e-tests (`DEV_TOOLS=1`, `RATE_LIMIT_PROFILE=test`, `STARTER_WEAPONS=0`,
  `NODE_ENV=development`, port 3000, a Postgres). Run the new migration on that database first (the server applies
  migrations at start, as for earlier features).

## Deploy order

Server first (it applies migration 0011 on start), then the client: a new client reads `bestStageTimes`, which an old
server does not send.

## Automated checks

```bash
npm run lint && npm run build && npm test
npm run verify:server
npm --prefix server run test:pg
npm run typecheck:tests && npm run typecheck:cypress
npm run test:e2e:ci -- --spec "cypress/e2e/run-end-flow.cy.ts,cypress/e2e/accounts.cy.ts,cypress/e2e/gear-slots.cy.ts"
```

Expected: all green; the run-end-flow spec reads the per-stage best time.

## Manual checks (user)

1. Fresh guest: no stage card shows "Best".
2. Stage 1 Normal, die at about 0:30 → stage 1 Normal shows "Best: 00:30"; Hard shows none; stage 2 none.
3. Play stage 1 Normal again for less time → unchanged; longer → raised.
4. Character tab → stats panel: Atk Speed and Crit Dmg read as "125%"/"150%" style totals and "+25%" style parts; the
   skill tree shows "+5% Atk Spd" style node texts.
5. Shop: "Coming soon" + the cosmetics line. Account → Delete account: new warning text (cancel).
6. Blacksmith: equip, unequip, transfer, upgrade success → banners show item, slot and hero names.
7. Sign out of an email account / delete an account → connection screen, then a new guest; no "Continue as guest" or
   "Create account" anywhere.
