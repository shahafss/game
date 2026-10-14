# Quickstart: validating Hero Level Stat Growth

**Feature**: [spec.md](spec.md) | **Contracts**: [hero-level-api.md](contracts/hero-level-api.md),
[ui-test-ids.md](contracts/ui-test-ids.md)

## Automated checks

```bash
npm run lint && npm run build && npm test
```

```bash
npm run typecheck:tests && npm run typecheck:cypress
```

```bash
npm run test:e2e:ci
```

Expected: all green. The new E2E spec `cypress/e2e/hero-leveling.cy.ts` covers the in-run stats
seam and the level-up message (research R8).

## Manual scenarios (`npm run dev`, 390×844 viewport)

Seed a save before loading the app: in DevTools, set the `localStorage` key
`CapacitorStorage.gem-survivor.save.v1` to a V1 save whose `heroProgression` holds the XP below
(see `buildSeedSave` in `cypress/support/storage.ts` for the shape), then reload.

| # | Seed | Do | Expect | Covers |
| --- | --- | --- | --- | --- |
| 1 | empty save | open the lobby | every card shows `Lv.1`, an empty XP bar and the special skill row, and no stat chips | US2-1, SC-002 |
| 2 | warrior `xp: 3000` | open the lobby, then the Character tab | card shows `Lv.4` and no stat chips; the stats panel shows HP 184 with `+24 Lv` and DEF 6.5 with `+1.5 Lv` | US2, FR-007, FR-013, SC-005 |
| 3 | warrior `xp: 3000` | start a run | max HP 184 (100 + 60 + 24) | US1-2, FR-005 |
| 4 | warrior `xp: 2400, level: 2` (old 0-based save) | open the lobby | `Lv.3`, XP bar 40% full; after any save, the stored level is 3 and XP is still 2400 | FR-010, SC-003 |
| 5 | warrior `xp: 999` | start a run, pause, surrender | results screen shows `Level up!` and `Lv.2`; back in the lobby the card shows `Lv.2` without a reload | US3-1, FR-008, FR-014 |
| 6 | warrior `xp: 100` | surrender at wave 1 | no level-up message | US3-3 |
| 7 | mage `xp: 60000` | open the lobby, then the character stats panel | `Lv.50`, full bar with `MAX`; panel shows level contributions `+98` HP, `+49` ATK, `+49%` crit | FR-009, FR-013 |
| 8 | archer `xp: 3000`, select Warrior | start a run | Warrior stats show no Archer level bonus | US1-5, FR-006 |
| 9 | mage `xp: 49000` | open the lobby at 390×844 | the Mage card shows `Lv.50`, a full XP bar with `MAX`, and the special skill row, with nothing overflowing; START BATTLE is visible without scrolling | US2-4, FR-007 |

FR-012 (reset) has no UI entry point today (`resetProgress` is not wired to any component), so
it is covered by the `useGameState` unit test only.
