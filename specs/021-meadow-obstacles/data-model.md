# Data Model: Stage Art, Slice B — Blocking Obstacles (feature 021)

All shapes are TypeScript in the pure layer (`src/types`, `src/data`), so the server receives them
through `sync-shared.mjs` (Principle I, IX). Nothing here is saved or sent: the layout and the
field are rebuilt from the stage every time (FR-015).

## BlockShape (`src/types/stageLooks.ts`, new)

A rounded rectangle in drawn px, relative to the obstacle frame's centre (research R1).

| Field | Type | Rule |
|-------|------|------|
| `offsetX` | number | shape centre minus frame centre, x (mirrored for a flipped placement) |
| `offsetY` | number | the same, y (positive = lower: the footprint is the picture's lower part) |
| `halfWidth` | number > 0 | |
| `halfHeight` | number > 0 | |
| `cornerRadius` | number | `0 < cornerRadius ≤ min(halfWidth, halfHeight)`; equal to both = a circle |

The whole shape lies inside the frame (`|offsetX| + halfWidth ≤ frameWidth / 2`, same for y;
checked against the shipped atlas JSON).

## ObstaclePiece (`src/types/stageLooks.ts`, new)

| Field | Type | Rule |
|-------|------|------|
| `frame` | string | a frame of the look's props atlas; one of `stones_2`–`stones_7`, `decor_10`, `tree_13`–`tree_15` (FR-001) |
| `weight` | number > 0 | relative pick weight |
| `shape` | `BlockShape` | set by eye per piece (FR-003) |

## LookArt (changed, `src/types/stageLooks.ts`)

| Field | Change |
|-------|--------|
| `props` | the meadow loses `stones_2`–`stones_7`, `tree_13`–`tree_15` (FR-010): `greenery_1`–`greenery_10`, `decor_5`–`decor_7` remain |
| `obstacles: readonly ObstaclePiece[]` | **new**; empty for a look with art but no obstacles |
| `obstacleCount: number` | **new**; the same on every stage and tier of the look (FR-017); meadow start 32 |
| `startClearRadiusPx: number` | **new**; no obstacle shape within this distance of the start point (0, 0) (FR-013); meadow start 240 |

Meadow obstacle start data (by eye; weights 1 for boulders and stumps, 0.6 for the rock pile and
the barrel):

| frame | weight | shape (offsetX, offsetY, halfWidth, halfHeight, cornerRadius) — start values |
|-------|--------|------|
| `stones_2` | 0.6 | 0, 4, 28, 11, 11 (wide pill) |
| `stones_3`–`stones_7` | 1 | per piece: about 0, 3, w/2 − 2, max(10, h/2 − 6), min of the halves (round) |
| `decor_10` | 0.6 | 0, 5, 12, 10, 4 (box) |
| `tree_13`–`tree_15` | 1 | per piece: about 0, 5, w/2 − 3, max(10, h/2 − 6), 5 (box) |

Exact values are written in `stageLooks.config.ts` after the build reports the frame sizes, and
tuned with the user with the DEV obstacle outline (contract `obstacles-in-run.md`).

## Constants (`src/data/stageLooks.config.ts`, new)

| Name | Start | Rule |
|------|-------|------|
| `OBSTACLE_MIN_HALF_THICKNESS_PX` | 10 | every shape: `min(halfWidth, halfHeight) ≥` it (no tunnelling, research R4). With frames ≤ 32 px, a shape covers at least 20 px of the height, a little more than a 3/4 rock's ground footprint; accepted, and T020 must not tune below it |
| `OBSTACLE_MAX_HEIGHT_PX` | 32 | every obstacle frame's height ≤ it (FR-002) |
| `OBSTACLE_FIELD_MARGIN_PX` | 96 | grid inset from the field edge |
| `OBSTACLE_JITTER_SHARE` | 0.3 | as the props |
| `OBSTACLE_CELL_SPARE` | 2 | grid cells per obstacle (room for rejected cells) |
| `OBSTACLE_MIN_GAP_PX` | 96 | ≥ 2 × the largest regular enemy body radius + 8 (test); between shapes and from shape to field edge (FR-016, FR-004) |
| `OBSTACLE_GRID_CELL_PX` | 128 | collision lookup cell |
| `OBSTACLE_QUERY_MARGIN_PX` | 48 | ≥ the largest collider radius that queries the field (elite body, hero, drop clearance; test) |
| `DROP_CLEARANCE_PX` | 16 | a drop's centre stays this far outside a shape; ≥ `HERO_BODY_RADIUS` (13), so the hero can stand on every drop (test) |
| `PROP_CELL_SPARE` | 2 | prop grid cells per prop |
| `PROP_OBSTACLE_CLEARANCE_PX` | 8 | extra room between a prop's frame and an obstacle's frame (FR-018) |
| `OBSTACLE_SHADOW_DEPTH` | −75 | |
| `OBSTACLE_DEPTH` | −70 | over props (−90) and edge (−80), under drops (4) (FR-009) |
| `OBSTACLE_SHADOW_COLOR` | 0x1a2008 | |
| `OBSTACLE_SHADOW_ALPHA` | 0.45 | clearly stronger than the props' baked shadows (FR-010) |
| `OBSTACLE_SHADOW_WIDTH_SHARE` | 1.25 | shadow width / shape width |
| `OBSTACLE_SHADOW_HEIGHT_SHARE` | 0.45 | shadow height / shape width (a flat ellipse) |
| `OBSTACLE_FADE_MS` | 400 | arena fade out/in (FR-012) |
| ~~`OBSTACLE_IMPACT_TINT`~~ | removed 2026-11-02 | no impact effect (FR-008 reversed) |

## ObstaclePlacement (`src/data/obstacleLayout.rules.ts`, new)

```ts
interface ObstaclePlacement { x: number; y: number; pieceIndex: number; flipX: boolean }  // frame centre
buildObstacleLayout(stageNumber: number, lookId: LookId, art: LookArt): ObstaclePlacement[]
obstacleShapeCentre(placement, piece, out: { x: number; y: number }): void
```

Rules (research R2): seed `deriveSeed(LAYOUT_BASE_SEED, \`obstacles:${lookId}:${stageNumber}\`)`;
exactly `art.obstacleCount` placements (throws when the grid runs out); every shape ≥
`OBSTACLE_MIN_GAP_PX` from the field edge and from every other shape; no shape within
`art.startClearRadiusPx` of (0, 0); same inputs → deep-equal output; stages 1 and 6 differ; `[]`
when `obstacleCount` is 0 or `obstacles` is empty.

## Prop layout (changed, `src/data/stageLayout.rules.ts`)

```ts
buildPropLayout(
  stageNumber, lookId, art,
  obstacles: readonly ObstaclePlacement[],
  frameSizes: Readonly<Record<string, { w: number; h: number }>>  // atlas frame sizes, read by the caller
): PropPlacement[]
```

`columns = ceil(sqrt(art.propCount × PROP_CELL_SPARE))`; a candidate whose frame box (grown by
`PROP_OBSTACLE_CLEARANCE_PX`) overlaps an obstacle's frame box is skipped; exactly `propCount` props
(50) on every meadow stage; the 020 rules (inside the margin, spacing `(1 − 2 × jitter) × cellSize`,
determinism, stage 1 ≠ 6) still hold.

## ObstacleField (`src/data/obstacleCollision.rules.ts`, new)

```ts
interface ObstacleField {
  count: number
  centreX: Float32Array; centreY: Float32Array      // shape centre, world px
  innerHalfWidth: Float32Array; innerHalfHeight: Float32Array  // half sizes minus corner radius
  cornerRadius: Float32Array
  active: Uint8Array                                 // 1 = blocks; 0 = faded out in a closed arena
  cellStart: Int32Array; cellItems: Int16Array       // static grid (research R3)
  stamp: Uint32Array; stampValue: number             // once-per-query dedupe for segment walks
}
createObstacleField(layout: readonly ObstaclePlacement[], pieces: readonly ObstaclePiece[]): ObstacleField
pushOutOfObstacles(field, x, y, radius, out: { x: number; y: number }): boolean
resolveMove(field, fromX, fromY, toX, toY, radius, out): boolean   // long steps cut into ≤ 10 px sub-steps
isInsideObstacle(field, x, y, radius): boolean
firstObstacleHit(field, x0, y0, x1, y1, radius, out: { x: number; y: number }): boolean
resolveDropPoint(field, x, y, out): boolean          // pushOut with DROP_CLEARANCE_PX
setArenaState(field, closed: boolean, cx, cy, radius): number   // obstacles changed
obstacleOverlapsCircle(field, index, cx, cy, radius): boolean
```

All query functions are allocation-free and skip inactive obstacles. `stamp`/`stampValue` are the
only fields a query writes besides `out`.

## Enemy bolt buffers (changed, `src/data/enemyBolts.rules.ts`) — REVERTED 2026-11-02 (bolts are not blocked; T024)

`BoltBuffers` gains `impact: Uint8Array`, `impactX`, `impactY: Float32Array`.
`stepBolts(buffers, deltaMs, heroX, heroY, hitRadius, obstacles: ObstacleField | null = null)`:
a bolt whose step segment meets an active obstacle dies with `impact = 1` at the entry point.

## Enemy (changed, `src/game/entities/Enemy.ts`) — added 2026-11-02

`steerSide: -1 | 0 | 1` (research R14): the side an enemy in contact with an obstacle steers
to; 0 at spawn and whenever it is not in contact.

## State transitions

Per stage: `create` → layout + field + images (art path only) → per frame: hero resolve in
`Player.move`; `POST_UPDATE` pass resolves and steers enemies (projectiles, bolts and the lightning are not
blocked since 2026-11-02) → arena close: overlapping obstacles `active = 0` at once, fade out → arena
open: `active = 1` at once, fade in, loot resolved → `shutdown`: images destroyed, listener
removed, consumers set to `null`. Resume into a fight: `restore` deactivates them with no fade.
