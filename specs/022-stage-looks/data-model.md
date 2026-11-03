# Data Model: Stage Art, Slice C — The Other Four Stage Looks (feature 022)

All shapes are TypeScript in the pure layer (`src/types`, `src/data`), received by the server
through `sync-shared.mjs` (Principles I, IX). Nothing is saved or sent: layouts, the collision
field, particles and torches are rebuilt from the stage every time. Slice A
([020 data-model](../020-stage-art/data-model.md)) and slice B
([021 data-model](../021-meadow-obstacles/data-model.md)) still hold except where this file says
otherwise.

## ParticleKind (`src/types/stageLooks.ts`, new)

```ts
type ParticleKind = "pollen" | "leaves" | "fireflies" | "snow" | "dust"
```

| Kind | Look | Behaviour (research R6) |
|--------|------|------|
| `pollen` | Sunlit Meadow | today's drifting specks, unchanged |
| `leaves` | Autumn Forest | fall down with a sideways sway and tilt |
| `fireflies` | Emerald Jungle | slow drift, brightness pulses |
| `snow` | Frostpeak Pass | falls down with a small sway |
| `dust` | Dark Crypt | very slow drift, very faint |

## ParticleTuning (`src/types/stageLooks.ts`, new; values in `stageLooks.config.ts`)

| Field | Type | Rule |
|-------|------|------|
| `texture` | `"dot" \| "leaf"` | `dot` = the existing `stage_pollen` texture; `leaf` = a small code-drawn ellipse (`stage_particle_leaf`) |
| `sizePx` | number > 0 | a radius, ≤ 6 (FR-005: never read as a gem or a shot); the dot texture is `2 × POLLEN_SIZE_PX` wide, so its drawn scale is `sizePx / POLLEN_SIZE_PX`; the leaf ellipse is `2 × sizePx` by `sizePx` |
| `speedMinPxPerS`, `speedMaxPxPerS` | number | `0 < min ≤ max` |
| `headingRad`, `headingSpreadRad` | number | heading drawn in `headingRad ± headingSpreadRad / 2`; pollen, fireflies, dust: π and 2π (any direction); leaves, snow: π/2 (down) and a small spread |
| `alphaMin`, `alphaMax` | number | `0 < min ≤ max ≤ 0.6` |
| `swayAmplitudePx`, `swayPeriodMs` | number | 0 amplitude = no sway; period > 0 when amplitude > 0 |
| `tiltRad` | number | leaf tilt amplitude (0 for dots) |
| `pulsePeriodMs` | number | 0 = no pulse |

`PARTICLE_TUNING: Readonly<Record<ParticleKind, ParticleTuning>>`. The `pollen` entry is built from
the existing `POLLEN_*` constants (size 4, speed 6–18, heading π ± π, alpha 0.2–0.45, no sway, no
pulse), so the meadow's pollen is unchanged (FR-013).

### ParticleTuning start values (by eye, research R6; pinned by T005, tuned in T014)

| Kind | texture | sizePx | speed px/s | headingRad | headingSpreadRad | alpha | sway px / ms | tiltRad | pulsePeriodMs |
|------|---------|--------|-----------|-----------|------------------|-------|--------------|---------|---------------|
| `pollen` | dot | 4 (`POLLEN_SIZE_PX`) | 6–18 | π | 2π | 0.2–0.45 | 0 / 0 | 0 | 0 |
| `leaves` | leaf | 5 | 16–30 | π/2 | 0.6 | 0.35–0.6 | 10 / 2400 | 0.5 | 0 |
| `fireflies` | dot | 4 | 4–10 | π | 2π | 0.15–0.5 | 0 / 0 | 0 | 2000 |
| `snow` | dot | 3 | 20–40 | π/2 | 0.4 | 0.15–0.35 | 4 / 3000 | 0 | 0 |
| `dust` | dot | 3 | 1–4 | π | 2π | 0.12–0.3 | 0 / 0 | 0 | 0 |

Random draws per speck: `pollen` draws exactly today's five (offset x, offset y, speed, heading,
alpha); a kind with a sway or a pulse draws one more (its phase) after them.

## EdgeTorchArt (`src/types/stageLooks.ts`, new)

| Field | Type | Rule |
|-------|------|------|
| `handleFrame` | string | a frame of the look's props atlas (`"torch"`) |
| `fireFrames` | `readonly string[]` | at least 2 frames, in play order (`"fire_1"`–`"fire_7"`) |
| `frameMs` | number > 0 | per fire frame; start 50 (the pack's Spriter timing) |
| `spacingPx` | number > 0 | distance between torches along a strip; start 375 (8 per side, 32 in all) |

## LookArt (changed, `src/types/stageLooks.ts`)

| Field | Change |
|-------|--------|
| `pollenColor` | **renamed** `particleColor` (same value for the meadow, 0xfff3b0) |
| `particleKind: ParticleKind` | **new**; meadow `"pollen"` |
| `obstacleShadowColor: number` | **new**; replaces the constant `OBSTACLE_SHADOW_COLOR` (removed); meadow 0x1a2008 |
| `edgeTorches: EdgeTorchArt \| null` | **new**; null for every look but the crypt |

All other fields (`groundTint`, `propTint`, `edgeWidthPx`, `props`, `propCount`, `obstacles`,
`obstacleCount`, `startClearRadiusPx`, `particleCount`, `vignetteColor`) keep their meaning.

## Looks (`LOOKS` in `src/data/stageLooks.config.ts`)

Every look has art after this feature (`lookWithoutArt` is removed; `StageLook.art` keeps its
`LookArt | null` type, research R8). Start values, tuned by eye with the user (research R2, R6–R8):

| Field | Sunlit Meadow (unchanged) | Autumn Forest | Emerald Jungle | Frostpeak Pass | Dark Crypt |
|-------|------|------|------|------|------|
| `groundTint` | 0xe2e8d4 | 0xe4dcc8 | 0xdce0d0 | 0xb4bccc | 0xffffff |
| `propTint` | 0xffffff | 0xffffff | 0xffffff | 0xffffff | 0xffffff |
| `edgeWidthPx` | 64 | 64 | 64 | 64 | 64 |
| `propCount` | 50 | 50 | 50 | 50 | 50 |
| `obstacleCount` | 32 | 32 | 32 | 32 | 32 |
| `startClearRadiusPx` | 240 | 240 | 240 | 240 | 240 |
| `particleKind` | `pollen` | `leaves` | `fireflies` | `snow` | `dust` |
| `particleCount` | 24 | 24 | 20 | 28 | 24 |
| `particleColor` | 0xfff3b0 | 0xd9822b | 0xfff0c8 | 0xffffff | 0xb8b0a0 |
| `vignetteColor` | 0x2a3a10 | 0x3a2008 | 0x0a2a10 | 0x1a2a40 | 0x000000 |
| `obstacleShadowColor` | 0x1a2008 | 0x2a1a08 | 0x0a1a08 | 0x283850 | 0x000000 |
| `edgeTorches` | null | null | null | null | `{ "torch", fire_1–fire_7, 50, 375 }` |
| `tierEnds.first` | 0xffffff / 0.4 | 0xffffff / 0.4 | 0xffffff / 0.4 | 0xffffff / 0.4 | 0xffffff / 0.5 |
| `tierEnds.last` | 0xd8c4a8 / 0.55 | 0xd8c4a8 / 0.55 | 0xd8c4a8 / 0.55 | 0xc4c8d8 / 0.55 | 0xc8c0c8 / 0.7 |


Props, obstacles and their weights per look: research R2. Obstacle shapes: per piece from the 021
start rules on the built frame sizes, written after the build from the frame sizes it reports, tuned by eye.

Rules checked by `tests/unit/data/stageLooks.spec.ts` for every look: frames unique; weights > 0;
every shape valid (`0 < cornerRadius ≤ min(halves)`, `min(halves) ≥
OBSTACLE_MIN_HALF_THICKNESS_PX`); no prop frame is an obstacle frame; `particleCount ≤
PARTICLE_POOL_MAX`; tier rules of 020 (channel ≥ 0.65×, vignette rise ≤ 0.25); `edgeTorches` set
only on the crypt, its frames distinct.

## Edge torch layout (`src/data/stageLayout.rules.ts`, new)

```ts
interface EdgeTorchPlacement { x: number; y: number }
buildEdgeTorchLayout(edgeWidthPx: number, spacingPx: number): EdgeTorchPlacement[]
```

Per strip (bottom, top, left, right, in that order): the strip's centre line is at
`±(WORLD_MAX_PX + edgeWidthPx / 2)`; along it the torches sit at `WORLD_MIN_PX + spacingPx / 2 +
i × spacingPx` for every `i` with that value `< WORLD_MAX_PX`. Every placement lies outside the
field (`|x| > WORLD_MAX_PX` or `|y| > WORLD_MAX_PX`) and inside the edge strip; no corner torch;
deterministic (no random draw). Start: 375 px → 8 per side, 32 in all.

Torch extent: the handle's source height plus the fire frames' shared source height is at most
`edgeWidthPx`, and the torch is drawn centred on its placement, so it stays inside the strip.

## Build config (changed, `scripts/stage-art/config.ts`)

| Shape | Change |
|-------|--------|
| `StagePieceSource.sourceDir?: string` | **new**: folder relative to the packs dir to read `file` from (crypt bones, torch fire frames); default `<packFolder>/<pngDir>` |
| `StagePieceSource.cropToAlpha?: boolean` | **new** (added in T007 after the T004 review): crop the source to its opaque box before the resize, so a small picture on a large transparent canvas (the Skull and Bone icons, 256 px canvas) comes out as an untrimmed frame like the pack pieces; scale then follows the cropped height (`24 / height`, rounded down to 0.01). Bones only; not the torch handle or fire frames |
| `EdgeBandSource.fillTop?: number` | **new**: first source row kept from `fillFile` (default 0) |
| `EdgeBandSource.lipFile?`, `lipRows?` | **now optional**: absent → the band is the fill rows only (crypt) |
| `StageLookBuild.groundModulate?: { brightness: number; saturation: number }` | **new**: sharp `modulate` on ground and edge (readability, research R7) |
| `StageLookBuild.torch?: { handle: StagePieceSource; fireFrames: StagePieceSource[] }` | **new**: crypt only |
| `STAGE_LOOK_BUILDS` | five entries, in `LOOK_IDS` order |

Per-look build entries (folders, ground, edge): autumn `craftpix-611011-2d-rpg-autumn-tileset`,
jungle `craftpix-781551-2d-rpg-tropical-tileset`, frost `craftpix-891123-2d-rpg-winter-tileset`:
`PNG/bg.png` at 0.5, the meadow's edge recipe (`land_18` 48 lip rows over `land_17` 237 fill rows,
0.225). Crypt `craftpix-891134-2d-top-down-dungeon-tileset`: `PNG/land.png` at 0.5; edge `wall_1.png`
`fillTop` 11, `fillRows` 230, no lip, scale 64 / 230 (0.2783); bones from
`craftpix-net-101210-skull-and-bone-rpg-icons/PNG/without_shadow`; fire frames from
`craftpix-891134-2d-top-down-dungeon-tileset/Animations_fire/SCML/PNG`.

## Built assets (`src/assets/stages/<lookId>/`, new for the four looks)

The same four files as the meadow (`ground.webp`, `edge.webp`, `props-atlas.webp`/`.json`). The
crypt's atlas also holds `torch` and `fire_1`–`fire_7`; the fire frames share one source size
(bottom-centre aligned, research R5). `src/assets/stages/SOURCES.md` lists every pack, file, role
and scale and the CraftPix licence. The meadow's files are not rebuilt (research R9).

## State transitions

Per run, unchanged from slices A and B, plus: `create` → `EdgeTorches` built when
`art.edgeTorches` is set (art path only); `update` → the torch clock and frames step with the
particles; `shutdown` → torches destroyed with the rest of the look. Paused: nothing steps.
