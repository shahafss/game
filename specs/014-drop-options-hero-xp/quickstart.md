# Quickstart: validating feature 014

## Gates

```bash
npm run lint && npm run build && npm test
npm run verify:server
npm run typecheck:tests && npm run typecheck:cypress
npm run test:e2e:ci   # server with DEV_TOOLS=1, RATE_LIMIT_PROFILE=test, NODE_ENV=development (README.md#e2e-tests)
```

Apply migrations 0005–0007 to the local Postgres before starting the server (0006 resets hero progression and skill trees).

## Scenarios

| # | What | How | Expected |
|---|---|---|---|
| 1 | Drop option chance (SC-001) | unit simulation over many chest seeds with gear | 3% ± 0.3 points of enhanceable chest items have drop options; split 65/27/8 ± 2; amulets/rings never |
| 2 | Chest golden (R2) | 013's chest golden seeds | gold, diamonds, materials, gear base and rarity unchanged |
| 3 | Stone on an item with drop options (US1) | dev grant an item with 2 drop options; Blacksmith → Enhance | enhance allowed; new stone options don't repeat the drop kinds; Reset then removes only stone options |
| 4 | Option caps (FR-007) | equip items whose drop + stone Attack % exceed 30 | Character stats show Attack % capped at 30 |
| 5 | Dismantle confirm (FR-008) | dismantle an item with only drop options | confirmation lists the drop options |
| 6 | Points per level (US2, SC-003) | dev grant 3 levels of XP to the Archer | Archer +3 points, Warrior and Mage unchanged; a run grants no points by itself |
| 7 | Exclusive forks (FR-012) | rank the root to 4, then rank Strength; then try Toughness | Toughness refused (`NODE_FORK_LOCKED`), shown locked; the Mage can still take Guard |
| 8 | XP curve (SC-004) | unit test | levels 10/25/50 at 0.68/11.7/60.0 h in the model (±15% of 40 min/12 h/60 h); cost per level strictly rising |
| 9 | Replay factor (SC-005) | Warrior clears stage 12; open the stage-8 card | Warrior ✓ "XP 56%", Archer "XP 100%"; a stage-8 run with the Warrior gives 56% XP |
| 10 | Balance (SC-006) | `hitsToKill` unit test | mean hits 3 (stage 1) and 6 (stage 20) for a wave-1 grunt; per-class table printed |
| 11 | Play-test (Phase D, user) | play stages 1, 10, 11, 20 with each class | regular enemies no longer die in one hit; difficulty feels right; boss fight length acceptable |
