# Contracts: pure rules (feature 043)

Every function here lives in `src/data/`, imports only `@/types` and `@/data`, is deterministic, and allocates nothing
when it writes into a caller-owned `out`. Tests in `tests/unit/data/`.

## `healing.rules.ts`

```ts
/** True when every entry is at or after 2:00, not in [boss - 20 s, boss] for any boss, sorted by atMs, below the
 *  stage length, and holds at most MAX_SCHEDULED_ELIXIRS elixirs. */
healScheduleIsValid(schedule: readonly HealEntry[], bossTimesMs: readonly number[], stageLengthMs: number): boolean

/** HP to add for a pickup: meat = maxHp * MEAT_HEAL_SHARE, elixir = maxHp; never more than maxHp - hp (0 at full). */
healAmount(kind: HealKind, maxHp: number, hp: number): number

/** The entry at `cursor` when stageTimeMs >= its atMs, else null. */
nextDueEntry(schedule: readonly HealEntry[], cursor: number, stageTimeMs: number): HealEntry | null

/** Cursor after a resume at stageTimeMs: the count of entries with atMs <= stageTimeMs. */
healCursorAt(schedule: readonly HealEntry[], stageTimeMs: number): number

/** Cursor after a dev jump to targetMs: the count of entries with atMs < targetMs. */
healCursorAfterJump(schedule: readonly HealEntry[], targetMs: number): number

/** Whether a due entry drops: an elixir always; a meat only while fewer than MAX_WAITING_MEAT meats wait. */
entryDrops(kind: HealKind, waitingMeat: number): boolean

/** Touch test: hero centre within HERO_BODY_RADIUS + HEAL_TOUCH_RADIUS_PX of the pickup. */
touchesPickup(heroX: number, heroY: number, pickupX: number, pickupY: number): boolean
```

## `healPlacement.rules.ts`

```ts
interface HealPlacementInput {
  heroX: number; heroY: number
  worldMin: number; worldMax: number
  /** Obstacle test; true when a circle at (x, y, radius) overlaps any obstacle (active flag ignored). */
  overlapsObstacle: (x: number, y: number, radius: number) => boolean
  /** Prop boxes as [cx, cy, halfW, halfH] quadruples, from buildPropBoxes (stageLayout.rules.ts). */
  propBoxes: Float32Array | readonly number[]
  /** Objects on the ground as [x, y] pairs: chests, skill chests, gear, coin piles, healing pickups. */
  objects: Float32Array | readonly number[]
  objectCount: number
}

/** Seeded spot anywhere on the field (R2). Draws 2 per try, at most HEAL_PLACEMENT_TRIES tries. Returns the
 *  number of tries used (for tests). Same rng state + same input = same spot. */
pickHealSpot(rng: Rng, input: HealPlacementInput, out: { x: number; y: number }): number

/** The rng of schedule entry `entryIndex`: createRng(deriveSeed(runSeed, "heal:" + entryIndex)).next, as
 *  loot.rules.ts derives per-index rngs. */
healEntryRng(runSeed: string, entryIndex: number): Rng
```

## `healArrow.rules.ts` (Revision 3)

```ts
interface HealArrowPlacement { x: number; y: number; angle: number; iconX: number; iconY: number }

/** Screen-space edge arrow for a pickup at screen point (targetX, targetY) seen from the hero at screen point
 *  (originX, originY), on a screen of width x height. Returns false (out untouched) when the target lies inside the
 *  screen (edges inclusive, the same test as isInView). Otherwise writes into `out`: the point where the ray from
 *  origin to target crosses the inner rectangle [HEAL_ARROW_SIDE_MARGIN_PX, width - HEAL_ARROW_SIDE_MARGIN_PX] x
 *  [HEAL_ARROW_TOP_MARGIN_PX, height - HEAL_ARROW_BOTTOM_MARGIN_PX]. An origin outside the inner rectangle is
 *  first clamped into it, and `angle` = atan2(targetY - startY, targetX - startX) in radians from that clamped start,
 *  so the arrow points along the line it sits on; the icon centre HEAL_ARROW_ICON_GAP_PX back from the arrow towards
 *  the start. A screen smaller than the margins collapses the
 *  rectangle to its centre. Returns true. */
healArrowPlacement(originX, originY, targetX, targetY, width, height, out: HealArrowPlacement): boolean
```

Constants (`healing.config.ts`): `HEAL_ARROW_SIDE_MARGIN_PX = 28`, `HEAL_ARROW_BOTTOM_MARGIN_PX = 28`,
`HEAL_ARROW_TOP_MARGIN_PX = 120` (below the top HUD bar on a 390 x 844 phone; check against `HudLayer.tsx`),
`HEAL_ARROW_ICON_GAP_PX = 26`, `HEAL_ARROW_ICON_PX = 28` (icon display size), `HEAL_ARROW_SIZE_PX = 18`.

## `visibleView.rules.ts`

```ts
interface ViewRect { left: number; top: number; right: number; bottom: number }
/** Edges inclusive. */
isInView(x: number, y: number, view: ViewRect): boolean
```

## Targeting (`basicAttackTargeting.rules.ts`, `src/game/util/math.ts`)

`nearestTargetsInto(..., view: ViewRect, ...)`, `nextChainTarget(..., view: ViewRect)`, `nearestTarget(..., view)`,
`nearestUnhitTarget(..., view)`, the new `nearestUnchosenInto(originX, originY, enemies, bosses, rangeSq, view, isChosen)`
(Toxic Pool, moved out of `ToxicPool.ts`) and `densestCells(xs, ys, weights, ..., view)`: a candidate is skipped when
`!isInView(x, y, view)`; range rules unchanged; `view` sits after the required arguments and before any optional
`exclude`. Callers pass `scene.cameras.main.worldView`.

## Spawns

```ts
/** spawnPoints.rules.ts. Replaces edgeSpawnPoint (research R8). 1 draw picks screen (ON_SCREEN_SPAWN_SHARE) or band;
 *  then up to SPAWN_AREA_TRIES tries of 2 draws; a try wins at >= MIN_SPAWN_DIST_PX + keepOut from the hero and, in
 *  the band, <= SPAWN_OUTER_MARGIN_PX - keepOut beyond the view; else the last try is pushed out and clamped.
 *  keepOut = 0 for one enemy, SWARMER_GROUP_RADIUS_PX for a swarmer group. */
areaSpawnPoint(view, rng, heroX, heroY, minCoordinate, maxCoordinate, keepOut, out): void

/** eventShapes.rules.ts. Oval around the hero following the view; 0 draws. */
ringPositions(count, heroX, heroY, view, minCoordinate, maxCoordinate, outX, outY): void

rushPositions(count, heroX, heroY, view, rng, outX, outY, heading, minCoordinate, maxCoordinate): void   // unchanged signature
swarmPositions(count, view, rng, heroX, heroY, outX, outY, minCoordinate, maxCoordinate): void         // gains heroX, heroY

/** Unchanged draw counts (2 and 3). Rush: one row at RUSH_SPACING_PX when it fits the grown edge, else rows at
 *  RUSH_PACKED_SPACING_PX from the outer limit inwards. Swarm: centre 20 px outside, slid along the edge to >= 300 px
 *  from the hero. Both end with a guard pushing any point closer than MIN_SPAWN_DIST_PX out radially. */
rushPositions(...) / swarmPositions(...)
```

Guarantee (tests over phone 390 x 844 and desktop 1920 x 1080 views, hero away from the border, at the real event
counts from `stageTimeline` for stage 1 normal and stage 50 hard): every spawned point, swarmer group members included,
is inside the grown view and at least `MIN_SPAWN_DIST_PX` from the hero.

## Boss (`arena.rules.ts`)

```ts
/** 280 px from the hero; the first of [today's direction, up, down, left] whose point lies in the view shrunk by
 *  BOSS_VIEW_INSET_PX and within radius - margin of the arena centre; else today's point clamped into the shrunk view;
 *  a view with no size (camera not rendered yet) is first replaced by standInView (390 x 844 on the hero); today's
 *  point is kept unchanged only when the shrunk view is still empty or inverted. */
bossSpawnPoint(heroX, heroY, centreX, centreY, radius, view: ViewRect, out): void
```

## Spawn details (fixed so the implementer decides nothing)

- **Constant homes**: `spawnPoints.rules.ts`: `SPAWN_OUTER_MARGIN_PX`, `SPAWN_AREA_TRIES`, `ON_SCREEN_SPAWN_SHARE`,
  `MIN_SPAWN_DIST_PX`, `FALLBACK_VIEW_WIDTH_PX`, `FALLBACK_VIEW_HEIGHT_PX` and a pure `standInView(view, heroX, heroY,
  out)` (returns `view` unchanged when it has a size, else writes the 390 x 844 view centred on the hero into `out`).
  `eventShapes.rules.ts`: `RING_VIEW_MARGIN_PX`, `RUSH_PACKED_SPACING_PX`, `SWARM_CENTRE_OUTSIDE_PX`. `arena.rules.ts`:
  `BOSS_VIEW_INSET_PX`.
- **`areaSpawnPoint` draws**: draw 1 = `u0`; screen when `u0 < ON_SCREEN_SPAWN_SHARE`, else band. Each try draws `a`
  then `b`. Screen: `x = left + a * width`, `y = top + b * height`. Band: the four strips are top (full grown width x
  100), bottom (same), left (100 x view height), right (same), in that order; `a` times the total band area picks the
  strip by cumulative area, and the remainder of `a` inside that strip, scaled to 0..1, gives the depth across the strip;
  `b` gives the position along it.
- **Win test and clamp order**: the win test (distance from the hero >= `MIN_SPAWN_DIST_PX + keepOut`; for the band,
  depth <= `SPAWN_OUTER_MARGIN_PX - keepOut`) runs on the unclamped try; the winning point is then clamped to
  `[minCoordinate, maxCoordinate]`. If no try wins, the last try is pushed out radially to `MIN_SPAWN_DIST_PX + keepOut`
  and clamped. Decided in Phase C (2026-12-04): if that point is still more than `SPAWN_OUTER_MARGIN_PX - keepOut`
  beyond the view (possible only for a swarmer group), it is replaced by the point `MIN_SPAWN_DIST_PX + keepOut` from
  the hero along the view's longer axis, on the last try's side, then clamped, so every group member starts inside the
  view grown by 100 px. "Beyond the view" is measured on both axes (it differs from the strip depth only for a group in
  a corner of the top or bottom strip). The stream draws the enemy type before the spawn point, so a group's keepOut is
  known when its point is drawn.
- **Rush rows**: per row `n = floor(span / RUSH_PACKED_SPACING_PX) + 1` where span is the grown edge length; rows are
  filled in order and every row, the partial last one included, is centred on the line centre (the drawn shift, clamped
  so the row stays inside the grown span; a full row spans the whole span, so the shift has no effect on it). Row k sits
  `100 - k * RUSH_PACKED_SPACING_PX` px beyond the edge (negative = inside the view).
