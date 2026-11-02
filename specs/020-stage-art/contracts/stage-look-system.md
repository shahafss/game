# Contract: Stage look in the run (`src/game`)

## `src/game/stageArt/stageArtAssets.ts` (Phaser side, like `effectAssets.ts`)

```ts
interface StageArtUrls { ground: string; edge: string; propsImage: string; propsJson: string }
export const STAGE_ART_URLS: Partial<Record<LookId, StageArtUrls>>   // sunlitMeadow only
export const stageGroundKey = (lookId: LookId) => `stage_${lookId}_ground`
export const stageEdgeKey   = (lookId: LookId) => `stage_${lookId}_edge`
export const stagePropsKey  = (lookId: LookId) => `stage_${lookId}_props`
```

The JSON is imported with `?url`; `vite.config.ts` never inlines `src/assets/stages/**`
(`build.assetsInlineLimit: stageArtInlineLimit`, a pure function in `scripts/stage-art/inlineLimit.ts`
that returns `false` for paths under `src/assets/stages/` and `undefined` otherwise, so Vite's
default rule still applies elsewhere), so no stage art reaches the main bundle (FR-018).

A test checks that every look whose `LOOKS[id].art` is not null has an entry, and vice versa.

## `RunScene` wiring

- `preload()`: `const look = resolveStageLook(this.stageNumber)` only when `currentStageId` is set;
  when `look.art` and `STAGE_ART_URLS[look.lookId]` exist, load `image` ground, `image` edge and
  `atlas` props, each only if its key is not in the texture cache. Nothing else is loaded for stage
  art; a stage of a look without art and the cold boot load nothing (SC-004).
- `create()`: `buildTileTexture`, `buildBackground`, `buildWorldBorder` move into
  `StageLookSystem` (the fallback branch, unchanged drawing). The look setup is one private method
  `setupStageLook()` (resolve the look, build the system, set the camera bounds) called from
  `create()` where the three calls were, so tests reach it with a prototype probe. `this.stageLook = new
  StageLookSystem(this, look, this.stageNumber)` replaces the three calls, with `look =
  resolveStageLook(this.stageNumber)` when a stage is set and `FALLBACK_LOOK` (art null) on the cold
  boot; the camera bounds use
  `this.stageLook.cameraMargin` (0 for the fallback). Built in `create()` for the cold boot too
  (fallback, as today).
- The member is `private stageLook: StageLookSystem | null = null` and every call is
  `this.stageLook?.…` (the pattern of `lightning?.`/`hitSparks?.`), so the existing prototype-probe
  tests that call `update`/`updateVictoryCollect` without a stage look keep passing.
- `update()`: in the normal play path and the victory-collect path,
  `this.stageLook?.update(effectiveDelta)` (victory: `delta`) after the movement. Not in the dying
  phase, not while waiting for start (update returns early), not while paused (Phaser does not call
  update): the pollen freezes.
- `shutdown()`: `this.stageLook?.destroy()`.
- World constants come from `src/data/world.config.ts`.

## `StageLookSystem` (`src/game/systems/StageLookSystem.ts`)

```ts
class StageLookSystem {
  constructor(scene: Phaser.Scene, look: ResolvedStageLook, stageNumber: number)
  readonly cameraMargin: number        // art ? art.edgeWidthPx : 0
  readonly usesArt: boolean            // false → fallback drawn
  update(deltaMs: number): void        // pollen step + vignette refit; allocation-free
  destroy(): void                      // idempotent; destroys every object it made
}
```

- **Art path** (when `look.art` is set and the ground, edge and props textures all exist):
  - Ground: `tileSprite(0, 0, WORLD_SIZE_PX, WORLD_SIZE_PX, groundKey)`, origin 0.5, depth −100,
    tint `mul(art.groundTint, tier.tint)`.
  - Edge: four `tileSprite`s at depth `EDGE_DEPTH` (−80) in the strip `[WORLD_MIN − w, WORLD_MIN]`
    etc. (w = `edgeWidthPx`), each built as length × w and then rotated so the band's lip side (the
    image's top edge) faces the field: bottom 0, top π, left π/2, right −π/2; top/bottom length
    `WORLD_SIZE + 2w`, left/right length `WORLD_SIZE`; one uniform tile scale `w / edgeImageHeight`
    on both axes (`setTileScale(k, k)`) so the cobbles keep their proportions; tint
    `mul(art.groundTint, tier.tint)` (the same as the ground, so the lip's grass matches the muted
    field).
  - Props: `buildPropLayout(stageNumber, lookId, art)`; one
    `spriteGPULayer(propsKey, placements.length)` at depth `PROP_DEPTH` (−90); one reused member
    object filled per placement (`frame` = `art.props[pieceIndex].frame`, x, y, `scaleX` = −1 when
    `flipX`, `scaleY` 1, origin 0.5/0.5, `tintTopLeft`/`tintTopRight`/`tintBottomLeft`/
    `tintBottomRight` all `mul(art.propTint, tier.tint)` and `tintBlend` 1 — Phaser 4.0.0's
    member has no single `tint` field). Never edited afterwards.
  - Pollen: `new AmbientParticles(scene, count, art.pollenColor, seed)` with `count =
    min(PARTICLE_POOL_MAX, art.particleCount)`.
  - Vignette: the `stage_vignette` canvas texture (created once per game, 256×256 radial gradient,
    alpha 0 in the centre to 1 at the corners, white); one image, `scrollFactor 0`, origin 0, depth
    `VIGNETTE_DEPTH` (21), tint `art.vignetteColor`, alpha `tier.vignetteAlpha`, display size =
    camera size; `update` refits it only when the camera width or height changed.
- **Fallback path** (`look.art` is null, or a texture is missing because loading failed): today's
  `tile_stone` ground at −100 and the 32 px border graphics at −50, unchanged; no props, pollen or
  vignette; `cameraMargin = 0` (stages of themes 2–5 look as today, SC-001; FR-004).
- `mul(a, b)`: per-channel multiply of two 0xRRGGBB colours (pure helper in
  `stageLayout.rules.ts`).
- Nothing is created after the constructor (FR-020).

## `AmbientParticles` (`src/game/systems/AmbientParticles.ts`)

```ts
class AmbientParticles {
  constructor(scene: Phaser.Scene, count: number, color: number, seed: string)
  update(deltaMs: number, camera: Phaser.Cameras.Scene2D.Camera): void
  destroy(): void
}
```

- `count` images on the `stage_pollen` texture (a soft dot drawn once by graphics, created only if
  missing), `scrollFactor 1` (world space; Phase D feedback 2026-11-02), depth `POLLEN_DEPTH`, tint `color`, alpha and drift velocity per speck
  from `createRng(seed)` (no `Math.random`); the constructor stores seeded start offsets (0..1 per
  axis) only, because `camera.worldView` is empty until Phaser's first `preRender`; the images are
  created hidden and shown when first placed.
- `update`: while `camera.worldView` has zero width or height, nothing is placed or wrapped. The
  first update with a non-empty view places each speck at `view.x + offsetX × view.width` (same
  for y). From then on: world position += velocity × delta, and each coordinate is wrapped with a
  modulo (the existing `wrapInto`) into `camera.worldView` grown by `POLLEN_VIEW_MARGIN_PX` on each
  side (read every step, so camera movement, a large jump, a resize or a rotation keeps the specks
  filling the view while each speck stays put in the world). No allocation.

## `StageDirector` (changed)

- New constructor option is not needed: it already has `worldMin`/`worldMax`. Both reads of
  `cameras.main.worldView` (`pickEdgeSpawnPoint`, and the single read before the branch in
  `fireEvent`, used by rushes and swarms) go through
  `fitViewInsideWorld(view, worldMin, worldMax, this.spawnView)` with a member scratch rect.
  With today's camera bounds the fitted view equals the camera view, so behaviour is unchanged
  for the fallback look and for any view not near an edge.
