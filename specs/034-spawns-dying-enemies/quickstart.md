# Quickstart: validating 034

## Automated

```bash
npm run lint && npm run build && npm test
npm run verify:server
npm run typecheck:tests
```

- Spawn rules: `tests/unit/data/eventShapes.spec.ts`, `tests/unit/data/spawnPoints.spec.ts` (corners,
  edges, golden values for the middle of the map, draw counts) — SC-001, SC-002.
- Spawn sequence: the StageDirector sequence test (fixed seed, stages 1 and 50, both difficulties, up to the first boss,
  fixture `tests/unit/systems/fixtures/stageDirectorSpawns034.json`) — SC-002; the director border test — SC-001.
- Corpses and the slot: `tests/unit/pools/CorpsePool.spec.ts`, `tests/unit/pools/EnemyPool.spec.ts` (including the
  at-capacity case), `tests/unit/entities/Enemy.spec.ts` — SC-003.
- Kill rewards and order: `tests/unit/game/RunSceneCapture.spec.ts` (existing kill tests + T006) — SC-005.
- Regression E2E (API server on port 3000 with the E2E env from README.md#e2e-tests):

```bash
npx start-server-and-test dev http://localhost:5173 "cypress run --spec cypress/e2e/run-end-flow.cy.ts,cypress/e2e/run-loot.cy.ts"
```

## By hand (DEV build)

1. Start a stage, open the DEV panel, spawn 50 grunts several times and kill them with a skill while pressing "spawn 50"
   again: every killed enemy finishes its fall where it died; none jumps away.
2. Walk the hero into the top-left corner and jump the clock to a rush and a swarm event (Stage 1 normal: rush at 2:15,
   swarm at 1:15): every enemy appears inside the map's border.
3. Kill a splitter against a border: its copies appear inside.
4. Kill enemies just before a boss minute: the bodies vanish when the arena closes.
5. Pause (or reach a level-up) while bodies are falling: they stop and continue with the run.
6. Die while bodies are falling: they freeze with the scene, as before.
7. Phone (SC-004): a late-stage crowded run keeps its frame rate; Start Battle and Return to Camp feel as fast as before.
