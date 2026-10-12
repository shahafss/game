# Quickstart: validating the boundary cleanup

**Feature**: 004-bridge-cleanup. Contract: [contracts/bridge-and-sync.md](contracts/bridge-and-sync.md).

## Automated

```bash
npm run lint && npm run build && npm test
npm run typecheck:tests && npm run typecheck:cypress
npm run test:e2e:ci
```

Expected: all green; unit count = 320 + the new specs; 23 E2E (20 + 1 resumed-run case + 2 loadout cases).

Boundary checks (SC-001, SC-002), both expected to print nothing:

```bash
grep -rnE "@/(composables|components)/|from \"vue\"" src/game
grep -rnE "addHeroXp|addCurrency|grantLoot|setActiveRun|clearActiveRun|recordHighestWave" src/game
```

Guard check (US4): add `import { useGameState } from "@/composables/useGameState"` to any file
in `src/game/systems/`, run `npm run lint`: it fails and names the file. Revert.

## Manual (dev server, `npm run dev`)

1. **Run end (US1)**: note lobby gold, hero level/XP, best wave. Play to defeat. The result
   screen's gold equals the lobby gold increase; XP/level match; reload: values kept, no resume
   prompt. Seed a hero at 999 XP: "Level up!" shows Lv.2.
2. **Mid-run loot (US2)**: reach a boss, open the chest, close the tab before the run ends,
   reopen: chest items are in the inventory and the resume prompt appears. Surrender: gold and
   `wave × 50` XP awarded, prompt gone.
3. **Loadout (US3)**: in the lobby equip/unequip weapon and armor and switch hero, then start a
   run: the in-run hero shows the equipped gear and its stats match the hero sheet. Cold-reload
   into the lobby and start a run: same. During a run, pick a level-up card that raises a stat,
   then wait past a mid-run save (every 3 s) or pick up loot, which re-send the hero data: the
   run bonus is kept (FR-011). Gear itself cannot change during a run.
4. **Old save (SC-005)**: load a save made on `dev` before this branch (with and without
   `activeRun`): everything loads; resume and surrender both work.
