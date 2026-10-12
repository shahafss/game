# Quickstart: validating feature 005

**Feature**: 005-run-loot-fixes | Contracts: [contracts/bridge-and-save.md](contracts/bridge-and-save.md) | Data: [data-model.md](data-model.md)

## Prerequisites

```bash
npm install
npx cypress install
```

## Automated gate

```bash
npm run lint && npm run build && npm test
```

```bash
npm run typecheck:tests && npm run typecheck:cypress
```

```bash
npm run test:e2e:ci
```

Expected: all green. New/changed unit specs cover the ledger, heartbeat chests and
`collectedLoot`, save normalization, `run:loot-collected` atomicity, gear magnet and spill,
chest proximity opening, the victory collector, the pause/resume item lists, and the locked-stage
guard. New Cypress specs cover the user flows below that need the real Vue↔Phaser seam.

## Manual scenarios (`npm run dev`, phone-size viewport)

Dev-only helpers (browser console, dev build): the bridge is reachable the same way the Cypress
helpers reach it; `cmd:debug-spawn-loot { kind, dx, dy }` and `cmd:debug-trigger-victory {}` are
described in the contract.

1. **Chest survives a reload (US1).** Spawn a chest ~200 px from the hero, wait > 3 s, reload,
   resume. Expected: the chest is at the same spot; walking within the pickup radius opens it.
2. **Chest mid-open reload (edge).** Walk into a chest's radius and reload immediately. Expected:
   either the chest is back closed (rewards not granted) or it is gone with its items on the ground
   and its gold/diamonds credited — never both, never neither.
3. **Pickup magnet (US5).** Spawn gear 60 px away: it flies to the hero and is collected. Spawn gear
   150 px away and stand still: it stays.
4. **Chest spill (US5).** Approach a chest: it opens in place, 2–3 items scatter around it; those
   inside the radius fly to the hero, the rest stay on the ground.
5. **Reload right after a pickup (SC-006).** Pick up a drop and reload within a second. Expected:
   the item is in the inventory and in the resume screen's item list, and the drop is not on the
   ground after resuming. Never both, never neither.
6. **Pause and resume lists (US3).** Collect two items and pick a level-up skill, pause: both items
   and the skill are listed. Reload: the resume screen lists them. Resume, pause: still listed.
7. **Victory auto-collect (US2).** Leave gear and a chest on the ground far away, trigger victory.
   Expected: the chest opens, everything flies to the hero, the result screen appears within
   3 s and lists the items, with chest gold/diamonds in the totals; no level-up offer appears.
8. **Whole-run result after reload (FR-014a, FR-020).** Collect an item and open a chest, reload,
   resume, collect another item, surrender from the pause screen. Expected: the result lists all
   items, and gold/diamonds include the pre-reload chest.
9. **Locked stage (US4).** With only stage 1 unlocked, swipe to stage 2: START is disabled and
   tapping it does nothing. Swipe back: START starts stage 1.
10. **Hero position (FR-026).** Walk far from the centre, wait > 3 s, reload, resume: the hero is
    where they were, next to the same loot.
11. **Old save (SC-005).** Load a save with an `activeRun` from before this feature (no
    `collectedLoot`, no chests): the resume screen shows an empty item list and the run resumes.
