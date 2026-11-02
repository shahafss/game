# Contract: Obstacle rules (pure, `src/data`)

Two new pure modules; they import only `src/types`, `src/data` (incl. `rng.ts`, `world.config.ts`,
`stageLooks.config.ts`) and no Phaser, Vue, DOM or npm package (Principles I, IX). The server
receives them through `sync-shared.mjs`; `npm run verify:server` proves they compile there.
Types and constants: [data-model.md](../data-model.md).

## `src/data/obstacleLayout.rules.ts`

```ts
export interface ObstaclePlacement { x: number; y: number; pieceIndex: number; flipX: boolean }
export const buildObstacleLayout: (stageNumber: number, lookId: LookId, art: LookArt) => ObstaclePlacement[]
export const obstacleShapeCentre: (
  placement: ObstaclePlacement, piece: ObstaclePiece, out: { x: number; y: number }
) => void
```

- Deterministic in `(stageNumber, lookId, art)` (seed `obstacles:${lookId}:${stageNumber}`).
- Exactly `art.obstacleCount` placements; throws `Error("Obstacle layout of <look> <stage>: grid
  ran out of cells")` if the rejection exhausts the grid (data error, caught by the unit test).
- Every shape (rounded rectangle at `obstacleShapeCentre`): ≥ `OBSTACLE_MIN_GAP_PX` from each field
  edge and from every other shape; no point of it within `art.startClearRadiusPx` of (0, 0).
- `[]` when `obstacleCount === 0` or `obstacles.length === 0`.

## `src/data/obstacleCollision.rules.ts`

```ts
export interface ObstacleField { /* data-model.md */ }
export const createObstacleField: (
  layout: readonly ObstaclePlacement[], pieces: readonly ObstaclePiece[]
) => ObstacleField
export const pushOutOfObstacles: (
  field: ObstacleField, x: number, y: number, radius: number, out: { x: number; y: number }
) => boolean
export const resolveMove: (
  field: ObstacleField, fromX: number, fromY: number, toX: number, toY: number, radius: number,
  out: { x: number; y: number }
) => boolean
export const isInsideObstacle: (field: ObstacleField, x: number, y: number, radius: number) => boolean
export const firstObstacleHit: (
  field: ObstacleField, x0: number, y0: number, x1: number, y1: number, radius: number,
  out: { x: number; y: number }
) => boolean
export const resolveDropPoint: (
  field: ObstacleField, x: number, y: number, out: { x: number; y: number }
) => boolean
export const setArenaState: (
  field: ObstacleField, closed: boolean, cx: number, cy: number, radius: number
) => number
export const obstacleOverlapsCircle: (
  field: ObstacleField, index: number, cx: number, cy: number, radius: number
) => boolean
```

- `createObstacleField` allocates every array once; the grid covers the field
  (`WORLD_MIN_PX..WORLD_MAX_PX`, `OBSTACLE_GRID_CELL_PX` cells); each obstacle is listed in every
  cell its bounds grown by `OBSTACLE_QUERY_MARGIN_PX` touch. All obstacles start active.
- `pushOutOfObstacles`: reads only the cell of `(x, y)` (a point outside the field reads nothing);
  for each active obstacle there, if the circle `(x, y, radius)` overlaps the rounded rectangle it
  is moved along the normal to exactly `cornerRadius + radius` from the inner rectangle (a centre
  inside the inner rectangle leaves through the nearest side); repeats once if moved. `out` = the
  result (equal to the input when nothing moved). Returns true when moved. No allocation.
  `radius` must be ≤ `OBSTACLE_QUERY_MARGIN_PX` (asserted in tests, not at run time).
- `resolveMove`: a step `from → to` of at most `OBSTACLE_MIN_HALF_THICKNESS_PX` is resolved with
  `pushOutOfObstacles` from `to`. A longer step is cut into equal parts of at most that length, each
  part pushed out from where the previous one ended, so no part can cross a shape's centre and an
  angled move keeps sliding at any frame rate (review fix, Phase C). Returns true when the result
  differs from `to`. Never runs the segment walk.
- `isInsideObstacle`: true when the circle overlaps an active obstacle by more than 0.01 px.
- `firstObstacleHit`: walks the grid cells the segment crosses (Amanatides–Woo), each obstacle
  tested at most once per call (stamp); exact segment test against the rectangle grown by
  `radius + cornerRadius` on one axis at a time and the four corner circles of radius `radius +
  cornerRadius`; returns the smallest entry parameter's point in `out`. A segment that starts
  inside an active obstacle hits at its start. Zero-length segment = `isInsideObstacle`.
- `resolveDropPoint` = `pushOutOfObstacles(field, x, y, DROP_CLEARANCE_PX, out)`.
- `setArenaState(closed = true)`: every obstacle with `obstacleOverlapsCircle` → `active = 0`;
  `closed = false`: those obstacles → `active = 1` (the other ones never change). Returns the
  number changed.

### `steerAroundObstacles` (added 2026-11-02, research R14)

```ts
export const steerAroundObstacles: (
  field: ObstacleField,
  fromX: number, fromY: number,         // the step's start (for the step budget, R14 step 6)
  resolvedX: number, resolvedY: number, // the point resolveMove returned (in contact)
  toX: number, toY: number,             // the step's wanted end
  radius: number,
  targetX: number, targetY: number,     // the hero
  side: number,                         // -1 | 0 | 1, the enemy's kept side
  out: ObstacleOut
) => number                             // the side used (0 when nothing to steer)
```

- No contact within `cornerRadius + radius + 1` px: `out` = resolved, returns 0. `lost < 0.01` px
  (nothing blocked): `out` = resolved, returns the kept side (the pool calls the rule only after a
  contact).
- Otherwise `out` = the result of `resolveMove(from → from + t × side × |to − from|)` (R14 step
  6: full step along the edge, the slide is dropped), with `side` chosen as in R14 when it is 0 and
  re-picked when the hero is clearly on the other side; returns the side. In contact with nothing
  lost, returns the kept side unchanged (so the pool does not reset it). Pure, no allocation.

## `src/data/stageLayout.rules.ts` (changed)

`buildPropLayout(stageNumber, lookId, art, obstacles, frameSizes)`: see data-model "Prop layout". `frameSizes` (frame name → trimmed `w`, `h`) is passed in because `src/data` must not read the atlas; `StageLookSystem` reads it from the loaded texture frames, tests from the shipped JSON. RunScene
never calls it; `StageLookSystem` builds the obstacle layout first and passes it.

## `src/data/enemyBolts.rules.ts` (changed) — REVERTED 2026-11-02 (T024: bolts are not blocked)

`stepBolts(..., obstacles: ObstacleField | null = null)`: after moving a bolt, when `obstacles` is
set, `firstObstacleHit(old → new, ENEMY_BOLT_RADIUS_PX)`; on a hit the bolt dies (`alive = 0`)
with `impact = 1` and the entry point; it cannot hit the hero in that step. The hero test runs only
for bolts still alive. `fireBolt` clears `impact`.

## Checks (Vitest)

- `tests/unit/data/obstacleLayout.spec.ts`: count on all ten meadow stages; determinism (10 runs
  equal, SC-003); stage 1 ≠ stage 6; gaps between shapes and to the edge (SC-004); start clearance;
  `OBSTACLE_MIN_GAP_PX ≥ 2 × max regular enemy body radius + 8` from `enemies.config.ts` and
  `crowd.config.ts`; empty for looks without obstacles.
- `tests/unit/data/obstacleCollision.spec.ts`: push-out from every side of a circle-, pill- and
  box-shaped obstacle; slide (a move at 45° keeps its tangential part); SC-002 walker simulation:
  10,000 steps of the hero radius and the largest elite radius driven into obstacles from 64
  directions at the hero's and the fastest enemy's speed with frame deltas up to 200 ms (Phaser's cap), each step resolved with `resolveMove` (the runtime rule), the centre's path from the previous to the resolved position never crossing a shape (`firstObstacleHit` with radius 0),
  never ending a step inside; with `resolveMove`, steps of 40 and 60 px (a 200 ms hitch) straight
  through the thinnest shape never end on the far side or inside; inactive obstacles ignored; `firstObstacleHit` on straight, grazing,
  corner, starting-inside, long (lightning across many cells) and inactive cases (SC-008); a point
  far from every obstacle reads one empty cell (FR-022: the function touches no obstacle; checked
  with a field of 200 obstacles); `setArenaState` changes only the overlapping ones and restores
  them; `resolveDropPoint` lands ≥ `DROP_CLEARANCE_PX` outside; `DROP_CLEARANCE_PX ≥
  HERO_BODY_RADIUS`; `OBSTACLE_QUERY_MARGIN_PX` ≥ every collider radius that queries the field.
- `tests/unit/data/stageLayout.spec.ts` (updated, with the reason: FR-010/FR-018 change the prop
  set and the layout): 50 props on every meadow stage, none overlapping an obstacle's frame box,
  spacing from the new cell size, prop set without stones and stumps.
- `tests/unit/data/enemyBolts.spec.ts` (extended): a bolt into a rock dies with an impact and does
  not reach the hero behind it; without a field, unchanged behaviour.
