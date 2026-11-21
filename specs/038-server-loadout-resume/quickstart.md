# Quickstart: validating feature 038

## Prerequisites

- Server running locally with `DEV_TOOLS=1` on Postgres (README.md#server), client `npm run dev`, a signed-in account
  with a hero that has gear and at least one item with a gold bonus option. Admin panel access (feature 024) for the
  gear-change steps.
- Automated gates: `npm run lint && npm run build && npm test`; `npm run typecheck:tests`; `npm run typecheck:cypress`;
  the touched Cypress specs headless (`npm run test:e2e:ci` with the env of CLAUDE.md, or `--spec` for one file).
  No `server/` change, so `npm run verify:server` is not required (run it once at the end as a guard).

## Scenarios

1. **Run plays with the server's loadout (US1, SC-001)**: start a run; in the admin panel unequip the hero's weapon and
   gold bonus item. Expected: the hero keeps its weapon, look and stats; HUD stats unchanged; no redraw flicker.
2. **Chest gold pile = counter (US1-2, SC-002)**: with a gold bonus in the start loadout and none in the lobby (step 1),
   DEV "Spawn chest" at the hero, read the gold pile's label (ground tooltip), pick it up. Expected: the counter rises by
   exactly the label's amount.
3. **No re-push (US1-3, SC-006)**: in DEV tools watch `cmd:sync-loadout` (Cypress spy, or the bridge log) for 10 s of
   play with loot pickups. Expected: zero events while the run is active; events again on lobby gear changes after the
   run.
4. **Resume with the saved gear (US2, SC-003)**: start, wait ≥ 3 s (a save), change gear via admin (or delete an
   equipped item), reload, Continue. Expected: same stats, max HP, HP, weapon and look as before the reload.
5. **Skills keep their cooldowns (US3, SC-004)**: use the special skill, wait for a save, reload, Continue. Expected:
   the ring shows about the saved time left and the skill is not usable until it ends. Same with an active skill
   (Fireball): it does not cast at once after Continue unless it was due. Mage holding Void Blink at the save: full
   cooldown counting down after Continue.
6. **Enemies and drops as they were (US4, SC-005)**: play to 3:00+, note an early enemy's max HP (DEV combat overlay or
   test hook) and the drops' positions from the saved record, reload and Continue five times. Expected: identical max
   HP, damage, speed and drop positions each time.
7. **Same rolls (SC-007)**: the seeded unit tests for drops and chests pass unchanged.

## Automated coverage map

| Scenario | Tests |
|---|---|
| 1, 3 | `useRunSync.spec.ts`, `useGameplaySync.spec.ts`, `AppRunSync.spec.ts`, `runSceneLoadout.spec.ts` (new) |
| 2 | `runSceneLoadout.spec.ts`, `hydrateRunLoot.spec.ts` (by hand: scenario 2; no Cypress case, the lobby bonus cannot differ from the server's without the admin panel) |
| 4 | `useRunSync.spec.ts` (resume payload), `usePersistence` record tests, `runSceneLoadout.spec.ts` |
| 5 | `SkillCooldown.spec.ts`, `SpecialSkillSystem.spec.ts`, `activeCooldown.spec.ts` (new), `heartbeatSnapshot.spec.ts`, `special-cooldown.cy.ts` |
| 6 | `enemies.spec.ts` (`restoredEnemyStats`), `heartbeatSnapshot.spec.ts`, `GearDropSystem.*.spec.ts`, `boss-resume.cy.ts` |
| 7 | existing seeded drop/chest specs unchanged |
