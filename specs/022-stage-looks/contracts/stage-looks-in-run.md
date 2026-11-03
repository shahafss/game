# Contract: The four looks in the run (`src/data`, `src/game`)

Extends [020 contracts/stage-look-system.md](../../020-stage-art/contracts/stage-look-system.md)
and [021 contracts/obstacles-in-run.md](../../021-meadow-obstacles/contracts/obstacles-in-run.md);
everything not named here is unchanged (RunScene wiring, obstacles, collision, steering, arena,
drops, DEV outlines). Types: [data-model.md](../data-model.md).

## Pure rules (`src/data`)

```ts
// stageLayout.rules.ts (new export)
export interface EdgeTorchPlacement { x: number; y: number }
export const buildEdgeTorchLayout: (edgeWidthPx: number, spacingPx: number) => EdgeTorchPlacement[]
```

- Rules: data-model "Edge torch layout". Pure, deterministic, no allocation concerns (built once).
- `stageLooks.config.ts`: `PARTICLE_TUNING`, the four looks' `LookArt` and `tierEnds`,
  `TORCH_DEPTH = -78`; `OBSTACLE_SHADOW_COLOR` removed (its value moves to `MEADOW_ART.obstacleShadowColor`);
  `lookWithoutArt` removed.
- Checks: `tests/unit/data/stageLayout.spec.ts` (torch layout: 32 placements at spacing 375, all
  outside the field and inside the strip, 8 per side, each at least `spacingPx / 2` from its strip's corner end,
  deterministic); `tests/unit/data/stageLooks.spec.ts` (every look has art; per-look rules of the
  data-model; `PARTICLE_TUNING` ranges and the `pollen` entry equal to the `POLLEN_*` constants;
  the meadow's values unchanged).

## `stageArtAssets.ts`

`STAGE_ART_URLS` gains `autumnForest`, `emeraldJungle`, `frostpeakPass`, `darkCrypt` (four URLs
each, JSON with `?url`). The existing test "an entry exactly for the looks that have art" now
expects all five. No other change: `RunScene.preload` already loads only the starting stage's look.

## `AmbientParticles` (changed)

```ts
constructor(scene: Phaser.Scene, count: number, color: number, seed: string, tuning: ParticleTuning)
update(deltaMs: number, camera: Phaser.Cameras.Scene2D.Camera): void   // unchanged signature
```

- Constructor: texture `stage_pollen` (dot, as today) or `stage_particle_leaf` (a code-drawn
  ellipse, created once per game when missing); per speck the five draws of today in the same
  order, using `tuning` for speed, heading (`headingRad − spread / 2 + r × spread`) and alpha; a
  sixth draw (phase, 0..2π) only when `swayAmplitudePx > 0` or `pulsePeriodMs > 0`. Dot scale
  `tuning.sizePx / POLLEN_SIZE_PX` set once when it is not 1. Images created hidden, as today.
- `update`: as today (first non-empty view places the specks; then move by velocity × delta and
  wrap into the view plus `POLLEN_VIEW_MARGIN_PX`), plus one clock: with a sway the drawn x is
  `worldX + swayAmplitudePx × sin(phase + 2π × clock / swayPeriodMs)` (the wrap uses `worldX`) and
  a leaf's rotation is `tiltRad × cos(same angle)`; with a pulse the alpha is `baseAlpha × (0.3 +
  0.35 × (1 + sin(phase + 2π × clock / pulsePeriodMs)))`. No allocation; the pollen tuning takes no
  sway or pulse branch, so the meadow's specks move exactly as before.
- `StageLookSystem.buildPollen` passes `PARTICLE_TUNING[art.particleKind]` and `art.particleColor`
  (the member stays `pollen`, or is renamed `particles`).
- Checks (`tests/unit/systems/AmbientParticles.spec.ts`, extended): pollen tuning gives exactly the
  positions and alphas of today for a fixed seed (golden from the current code, recorded before the
  change); leaves/snow move down on average and wrap from the bottom of the view to the top; sway
  stays within the amplitude; fireflies' alpha stays within `[0.3, 1] × base` and changes over time;
  dust moves at most `speedMax × delta`; leaf texture built once; no `scene.add` or `scene.make`
  call in `update`.

## `EdgeTorches` (new, `src/game/systems/EdgeTorches.ts`)

```ts
class EdgeTorches {
  constructor(scene: Phaser.Scene, propsKey: string, art: LookArt, torches: EdgeTorchArt, tint: number)
  update(deltaMs: number): void   // allocation-free
  destroy(): void                 // idempotent
}
```

- Constructor: `buildEdgeTorchLayout(art.edgeWidthPx, torches.spacingPx)`; per placement one handle
  image (`torches.handleFrame`, origin 0.5/1) and one fire image (`torches.fireFrames[phase]`,
  origin 0.5/1, standing on top of the handle). The whole torch (handle height `h` + the fire
  frames' shared source height `f`, `h + f ≤ edgeWidthPx`, checked by the asset test; both read
  once in the constructor from `scene.textures.getFrame(propsKey, frame).realHeight`) is centred
  on the placement: the handle's bottom at `y + (h + f) / 2`, the fire's bottom at
  `y + (h + f) / 2 − h`. So every torch lies inside its strip and outside the field on all four
  sides (FR-006). Both at `TORCH_DEPTH`, never rotated, tinted with
  `tint` (`mulColor(art.propTint, tier.tint)`, so the tier dusk applies). Phase per torch
  `(index × 3) mod fireFrames.length`.
- `update`: `clock += deltaMs`; per torch the frame index `(floor(clock / frameMs) + phase) mod n`;
  `setFrame(fireFrames[index])` only when the torch's index changed (kept in a `Uint8Array`).
- No light, no glow, no physics body; the torches sit outside the field and never block (FR-006).
- Checks (`tests/unit/systems/EdgeTorches.spec.ts`, Phaser stub): 32 handles + 32 fires at the
  layout positions and depth; neighbours start on different frames; after `frameMs` each fire is on
  its next frame, after `n × frameMs` back on its start frame; `setFrame` not called when no frame
  boundary passed; no `scene.add` in `update`; destroy idempotent.

## `StageLookSystem` (changed)

- Art path: after the edge, when `art.edgeTorches` is set, `new EdgeTorches(scene,
  stagePropsKey(lookId), art, art.edgeTorches, mulColor(art.propTint, tier.tint))`; `update` steps it
  (before the pollen early return); `destroy` destroys it. Fallback path: never.
- `readFrameSizes` also asserts the torch frames exist (a missing frame throws, as for props).
- Checks (`tests/unit/systems/StageLookSystem.spec.ts`): each new look draws ground, four edge
  strips, props, obstacles (when textures exist), particles of its kind and colour, and the
  vignette; the crypt also builds torches, the other looks do not; a look whose textures are
  missing draws the fallback with no obstacles and no torches (FR-016); the fallback describe block
  no longer uses stage 2 as "a look without art" (research R11).

## `StageObstacles` (changed)

The shadow tint is `art.obstacleShadowColor` instead of the removed constant. Check: the existing
test reads the colour from the look's art.

## RunScene

No change. Checks (`tests/unit/game/runSceneStageLook.spec.ts`, updated with the reason, research
R11): stage 2 preloads the autumn ground, edge and atlas (and nothing of the other looks); stages
3, 4, 5 load their own look; camera bounds on stage 2 include the 64 px margin when the textures
exist; a stage whose look textures failed to load gets the field-sized bounds and the fallback.

## Obstacle rules on every look (tests only, research R12)

- `tests/unit/data/obstacleLayout.spec.ts`: exactly `obstacleCount` placements, gaps and start
  clearance on all ten stages of each look; determinism per look; resume point (400, 300) and the
  E2E loot points clear on stages 1–5.
- `tests/unit/data/obstacleCollision.spec.ts`: SC-002 walker simulation and SC-009 lone-enemy test
  on the first stage of each look; `steerAroundObstacles` "never moves further than the chase step"
  on every obstacle of each look's first stage.
- `tests/unit/data/stageLayout.spec.ts`: 50 props on every stage of each look, none overlapping an
  obstacle frame box; meadow golden layouts unchanged.
