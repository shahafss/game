# Performance and robustness checks (T060)

Run 2026-10-18 on a developer Mac: local server (built, `NODE_ENV=development`, `DEV_TOOLS=1`, `RATE_LIMIT_PROFILE=test`, Postgres.app), Vite dev server, Cypress headless (Electron).

## SC-004 — lobby action latency (target: 95% within 1 s)

- **Method:** a temporary Cypress spec (not committed) toggled the stage difficulty (Normal/Hard) 50 times through the UI. A `cy.intercept` on `POST /player/actions` added 300 ms to every response (`setDelay(300)`), and recorded the time from the request reaching the proxy to the response head coming back from the server. The 300 ms is added to those numbers below. The tap-to-request leg (local, a few ms) is not measured, and no real mobile radio was involved.
- **Server time (no added delay), n = 50:** median 18 ms, p95 97 ms, max 1448 ms (one outlier).
- **With 300 ms added round trip:** p95 about 397 ms, median about 318 ms, max about 1748 ms (the one outlier).
- **What the player sees:** selections and equips are applied optimistically, so the tap shows its result at once; the figures above are the time until the server's answer is applied.
- **Result:** PASS (p95 about 0.4 s against a 1 s target). One outlier was above 1 s (1 of 50 = 2%, inside the 5% allowance).

## SC-005 — connection cut and restore during a run (target: 20 of 20)

- **Method:** a temporary copy of the cut-and-restore case of `cypress/e2e/connection.cy.ts`, run 20 times in one spec run (each trial with a fresh guest). Each trial checks: the reconnecting overlay shows, one `cmd:connection-lost`, no claim answered while down, the overlay clears, one `cmd:connection-restored`, the chest claim answered exactly once (`repeat: false`) and the gold granted exactly once on the server.
- **Result:** 20 passing, 0 failing (1 m 19 s). PASS.

## SC-007 — run frame rate with claims and pings (target: within 5%)

- **Desktop browser:** measured by the user 2026-10-18: FPS steady at 58–60 during a run with claims and pings on (PASS against the 60 FPS cap). The procedure below the list (server unreachable) does not work since 007 pauses a run without a connection; compare with the pre-007 `master` build instead.
- **Mid-range phone:** open manual check for the user (decision 2026-10-15).
- **Manual procedure:** open the run on stage 1 with the `PerformanceOverlay` (the Stats corner), note the FPS after 60 s, then repeat with the server unreachable and reporting disabled (for example a build with `src/composables/useRunSync.ts` claims and pings stubbed out). The two must be within 5%.

## Open manual checks

- [x] SC-007 desktop FPS comparison: 58–60 FPS (user, 2026-10-18).
- [ ] SC-007 mid-range phone FPS comparison.

## Quickstart scenarios 1-8: automated coverage (T061)

| # | Scenario | Covered by | Manual only |
|---|---|---|---|
| 1 | First launch creates a guest | `accounts.cy.ts` "creates one guest by itself on first launch"; server `guest.spec.ts`, `playerState.spec.ts` | Look of the account screen on a cleared profile |
| 2 | Server-owned actions | `playerActions.spec.ts`, `ledger.spec.ts`, `idempotency.spec.ts`; `lobby-only.cy.ts`, `multi-device.cy.ts` (state equal across sessions, SC-001) | Reload-after-each-action by hand; the database ledger check (`assertLedgerBalanced` runs in tests) |
| 3 | Two devices | `multi-device.cy.ts` (view-only, abandon, `RUN_NOT_ACTIVE` for A); `runs.spec.ts` | The 15 s refresh in a visible second browser profile; A's "ended on another device" wording on a real second profile |
| 4 | Run rewards | `happy-path.cy.ts`, `run-end-flow.cy.ts`, `run-loot.cy.ts`, `boss-resume.cy.ts`; `runEnd.spec.ts`, `runClaims.spec.ts` | "Same amounts as before the feature" for a full stage 1 by a human |
| 5 | Tampering | `runEnd.spec.ts` (capped, `review_flags`), `runClaims.spec.ts` (double claim), SC-003 property test | none (run through the API in tests) |
| 6 | Connection | `connection.cy.ts` (connection-required screen, Retry, mid-run pause and recovery, claims once; 20 of 20) | Real DevTools offline mode in the loaded lobby (refused actions wording); the "server unavailable" wording after stopping the real server |
| 7 | Fresh start | `fresh-start.cy.ts` (notice once, key removed) | none |
| 8 | Account switch | `accounts.cy.ts` "signs an email account out and gives the device a new guest"; `logout.spec.ts` | none |
