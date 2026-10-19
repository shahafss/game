# Quickstart: Server-Owned Player State (feature 007)

How to run the feature and check it works end to end. For the endpoints and data, see [contracts/player-api.md](contracts/player-api.md), [contracts/client-state.md](contracts/client-state.md) and [data-model.md](data-model.md).

## Prerequisites

- Node 22, and Docker for Postgres (or a local Postgres 17).
- `server/.env` from `server/.env.example`, with `DATABASE_URL`, `JWT_ACCESS_SECRET`, **`DEV_TOOLS=1`** and **`RATE_LIMIT_PROFILE=test`** (both new; development and tests only).
- Client `.env.development` already points to `http://localhost:3000`.

## Run locally

```bash
docker run -d --name gem-pg -e POSTGRES_PASSWORD=dev -p 5432:5432 postgres:17-alpine
```

```bash
npm --prefix server install
```

```bash
npm --prefix server run start:dev
```

`start:dev` runs `sync-shared` first (R1), which copies `src/types` and `src/data` into `server/src/shared`. Restart it after changing shared rules.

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
npm --prefix server run test:pg
```

```bash
npm run test:e2e:ci
```

E2E now needs the server running with `DEV_TOOLS=1` and a database (R14). CI starts both itself.

## Scenarios

1. **First launch creates a guest (Story 4):** clear site data, open the game online. The lobby appears with no welcome screen. The account screen shows a guest with the starting state: 0 gold, stage 1, Warrior.
2. **Server-owned actions (Story 1):** use `POST /dev/player/grant` (or the dev panel) to give 100 diamonds and two items. Equip, upgrade and dismantle. After each action, reload the page: the state is the same. Check the database: the ledger's sums equal the balances (`assertLedgerBalanced` also runs in the tests).
3. **Two devices (Story 1 AC 4, Story 5):** add an email to the guest. Sign in to it in a second browser profile. Change the equipment in one and open the lobby in the other: the change is there. Start a run in profile A. In profile B, the lobby shows the "run in progress on another device" notice and is view-only: equip and Start run are refused. Abandon from the notice: B's lobby becomes usable, and A's run then says it ended on another device. With no run, a change in one profile appears in the other within about 15 seconds while its lobby is visible (FR-014c).
4. **Run rewards (Story 2):** finish stage 1. The results screen shows the XP, gold and passive points the server granted, the same amounts as before this feature for the same waves. Pick up loot mid-run, then close the tab and reopen it. The item is in the inventory, and the resume offer appears.
5. **Tampering (Story 2 AC 4):** runs started by the dev client are dev runs and skip the limits, so start a **normal** run through the API instead: `POST /runs` without `dev`, with the guest's access token and an `X-Device-Key`. 10 seconds later, call `POST /runs/:id/end` with `outcome: "victory"` and `survivedWaves` set to the stage's wave count. No end rewards are granted, `capped: true` is returned, and a `review_flags` row exists. Claim the same gear index twice: one grant only.
6. **Connection (Story 3):** with DevTools set to offline, reload: the connection-required screen appears. Back online, Retry loads the lobby. Go offline in the loaded lobby: the lobby stays, and equip, upgrade, dismantle and Start run are refused with "Connection required" (spec Clarifications). Start a run, go offline: the run pauses with "Reconnecting…". Go back online: it continues, and the queued loot arrives. Stop the server: the "server unavailable" wording appears.
7. **Fresh start (Story 6):** in a profile with a pre-007 `gem-survivor.save.v1` key, open the game. The notice appears once. After dismissing it, the key is gone and the notice never returns.
8. **Account switch on one device (FR-023):** sign out of the email account. A new guest is created with the starting state, and nothing from the email account is visible.

## Deploy (manual steps for the user)

1. **Railway service settings:**
   - Root directory → *(repository root)*.
   - Install: `npm --prefix server ci` (so Railway doesn't run a root `npm ci`, which would pull Cypress and Phaser).
   - Variable `CYPRESS_INSTALL_BINARY=0` as a safety net.
   - Build: `npm --prefix server run build`.
   - Start: `npm --prefix server run start:prod`.
   - Watch paths: `server/**`, `src/types/**`, `src/data/**`.
2. Do **not** set `DEV_TOOLS` or `RATE_LIMIT_PROFILE` in production; the server refuses to start with either there.
3. Deploy. Migrations run on start. Check `GET /health`, then open the Netlify build. Existing testers see the fresh-start notice.
