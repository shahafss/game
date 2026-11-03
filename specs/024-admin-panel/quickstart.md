# Quickstart: Admin Panel (feature 024)

How to check the feature works. Contracts: [admin-api.md](contracts/admin-api.md), [admin-ui.md](contracts/admin-ui.md).

## Automated checks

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

The admin E2E spec stubs the admin routes, so it runs with the usual E2E server (README.md#e2e-tests): start the built server, then `npx start-server-and-test dev http://localhost:5173 'cypress run --spec cypress/e2e/admin-panel.cy.ts'`. CI runs it in the `e2e` job.

## Manual check (local)

1. Start the server once, sign in to the game with your email account, and read your account id from the database (`SELECT id FROM accounts WHERE email = '<your email>';`) or from the `GET /auth/me` answer in the browser's network tab. The game screens don't show the id.
2. Stop the server, set `ADMIN_ACCOUNT_IDS=<your id>` in `server/.env`, start it again. A malformed id must stop startup with an error naming `ADMIN_ACCOUNT_IDS`.
3. Open the Account screen: the "Admin panel" button is there. Sign in on another account (or a second guest in a private window): no button.
4. Find yourself by id, then by email. Find a random UUID: "No account was found."
5. Grant 500 gold and 3 Enhancement Stones with a reason; confirm; balances update. Remove 200 gold. Check the history shows both, newest first, with your id and the reasons (US2 independent test).
6. Try to remove more Purity Stones than you have: the refusal names your count; nothing changed (US2-4).
7. Grant a rare +7 sword; open the Character screen: it is in the inventory, unworn. Equip it, then remove it in the panel: the hero no longer wears it (US3-3, US3-4).
8. Start a run with an item equipped, remove that item in the panel from another tab, finish the run: the run's stats were unchanged and the item does not come back (US3-6).
9. Play on a phone (`npm run dev:phone`): the panel is usable by touch at phone width (SC-001: find + one change in under a minute).

## Production

Read the production account id with the same query in Railway's Postgres console, set `ADMIN_ACCOUNT_IDS` on Railway to it and redeploy (README.md#environment-variables). Without it the panel is never shown and every admin route answers 403.
