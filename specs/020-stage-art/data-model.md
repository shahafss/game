# Data Model: Stage Art, Slice A (feature 020)

All shapes are TypeScript in the pure layer (`src/types`, `src/data`), so the server receives them
through `sync-shared.mjs` (Principle I). Nothing here is saved or sent: a layout is rebuilt from
the stage every time (spec Edge Cases).

## LookId (`src/types/stageLooks.ts`)

```ts
type LookId = "sunlitMeadow" | "autumnForest" | "emeraldJungle" | "frostpeakPass" | "darkCrypt"
```

`LOOK_IDS` (the five, in theme order) is exported from `stageLooks.config.ts`.

## Stage (changed, `src/types/stages.ts`)

| Field | Change |
|-------|--------|
| `background: string` | **removed** (unused, FR-002) |
| `lookId: LookId` | **new**: the look the stage is drawn with (FR-001) |
| `name`, `description` | new theme arc (FR-003); `id`, `stageNumber`, `stageLengthMs` unchanged |

Themes (`STAGE_THEMES` in `stages.config.ts`), in order; tier numerals II–X as today:

| # | name | lookId | description (working text, data only) |
|---|------|--------|-------------|
| 1 | Sunlit Meadow | `sunlitMeadow` | A bright, quiet meadow. A good place to begin your legend. |
| 2 | Autumn Forest | `autumnForest` | Falling leaves hide what stalks between the trees. |
| 3 | Emerald Jungle | `emeraldJungle` | A steaming jungle where every vine might bite. |
| 4 | Frostpeak Pass | `frostpeakPass` | A frozen mountain pass only the hardy cross. |
| 5 | Dark Crypt | `darkCrypt` | The dark halls below, home of the true evil. |

`stageTierIndex(stageNumber): number` (new export): `floor((stageNumber − 1) / 5)`, 0..9; used by
`buildStage` for the numeral and by the look for the tier.

## Look (`StageLook`, `src/types/stageLooks.ts`; values in `stageLooks.config.ts`)

| Field | Type | Rule |
|-------|------|------|
| `id` | `LookId` | unique |
| `tierEnds` | `{ first: LookTier; last: LookTier }` | tier I and tier X; the table interpolates (R2) |
| `art` | `LookArt \| null` | `null` → fallback look (FR-004); only `sunlitMeadow` has art in this slice |

`LOOKS: Readonly<Record<LookId, StageLook>>`.

### LookTier

| Field | Type | Rule (FR-015) |
|-------|------|------|
| `tint` | number (0xRRGGBB) | multiplies ground and props; tier X clearly duskier (each channel of `last` ≥ 0.65 × `first`; Phase D feedback 2026-11-02) |
| `vignetteAlpha` | number 0..1 | tier X ≥ tier I; `last − first` ≤ 0.25 |

`buildTierTable(first, last): readonly LookTier[]` (10 entries): entry `i` = linear interpolation
at `i / 9` (colours per channel, rounded). Entry 0 equals `first`, entry 9 equals `last`; every
field is monotonic.

Start values (tuned by eye with the user): meadow `first` = `{ tint: 0xffffff, vignetteAlpha: 0.4,
}`, `last` = `{ tint: 0xd8c4a8, vignetteAlpha: 0.55 }` (`particleDensity` removed in round 2: the pollen count never grows with the tier) (`propDensity` removed: the prop count never grows with the tier) (Phase D feedback 2026-11-02: stronger vignette and tint shift, no extra props). Looks without art copy the meadow's endpoints until
slice C sets their own.

### LookArt (only for looks with built art)

| Field | Type | Rule |
|-------|------|------|
| `groundTint` | number | mutes the grass for readability (FR-005, FR-011); start 0xe2e8d4 |
| `propTint` | number | start 0xffffff |
| `edgeWidthPx` | number | the strip outside the field and the camera margin (FR-006); start 64 |
| `props` | `readonly PropPiece[]` | at least one; weights > 0 |
| `propCount` | number | props on every stage of the look; start 50 (round 2 of the Phase D feedback, 2026-11-02; was 420, then 210) |
| `particleCount` | number | pollen specks on every stage of the look; start 24 |
| `vignetteColor` | number | start 0x2a3a10 (dark olive) |
| `pollenColor` | number | start 0xfff3b0 |

### PropPiece

| Field | Type | Rule |
|-------|------|------|
| `frame` | string | a frame name in the look's props atlas (`<piece key>`, e.g. `"greenery_3"`); a test checks it exists in the shipped JSON |
| `weight` | number > 0 | relative pick weight |

Drawn size = the atlas frame size (build scale applied at build time; drawn at scale 1).

## Layout (`src/data/stageLayout.rules.ts`)

```ts
interface PropPlacement { x: number; y: number; pieceIndex: number; flipX: boolean }
buildPropLayout(stageNumber: number, lookId: LookId, art: LookArt): PropPlacement[]
```

Rules: seed `deriveSeed(LAYOUT_BASE_SEED, \`layout:${lookId}:${stageNumber}\`)` (R3);
`count = art.propCount` (Phase D feedback 2026-11-02; was `× tier.propDensity`); every placement inside
`[WORLD_MIN_PX + PROP_FIELD_MARGIN_PX, WORLD_MAX_PX − PROP_FIELD_MARGIN_PX]` on both axes (FR-014);
any two placements at least `(1 − 2 × PROP_JITTER_SHARE) × cellSize` apart (no clumps, FR-014);
same inputs → deep-equal output (FR-012); stages 1 and 6 differ (FR-013).

Constants (`stageLooks.config.ts`): `LAYOUT_BASE_SEED` (32 hex), `PROP_JITTER_SHARE = 0.3`,
`PROP_FIELD_MARGIN_PX = 64` (≥ half the widest prop frame, checked by the budget test), `PROP_MAX_HEIGHT_PX = 24` (half of the hero's 48 px, FR-007),
`PROP_DEPTH = -90`, `EDGE_DEPTH = -80`, `POLLEN_DEPTH = 20`, `VIGNETTE_DEPTH = 21`,
`PARTICLE_POOL_MAX = 48`, `POLLEN_VIEW_MARGIN_PX` (how far past the view a speck may drift before it wraps), `POLLEN_SIZE_PX`, `POLLEN_SPEED_MIN_PX_PER_S`/`POLLEN_SPEED_MAX_PX_PER_S`, `POLLEN_ALPHA_MIN`/`POLLEN_ALPHA_MAX`.

## Resolved look (`resolveStageLook`, `src/data/stageLayout.rules.ts`)

```ts
interface ResolvedStageLook { lookId: LookId; tier: LookTier; art: LookArt | null }
resolveStageLook(stageNumber: number): ResolvedStageLook
```

Reads the stage's `lookId` and `stageTierIndex`, and the look's interpolated tier.
`FALLBACK_LOOK: ResolvedStageLook` (`art: null`, the meadow's tier entry 0, `lookId`
`"sunlitMeadow"` as a placeholder that nothing reads when `art` is null) is used when no stage is set
(the idle cold boot).

## Spawn view (`src/data/spawnView.rules.ts`)

```ts
// ViewRect: the existing type from src/data/eventShapes.rules.ts (left, top, right, bottom)
fitViewInsideWorld(view: ViewRect, worldMin: number, worldMax: number, out: ViewRect): ViewRect
```

Moves (never resizes) the view so it lies inside `[worldMin, worldMax]` on each axis; a view wider
than the world is centred on it. Writes into `out` (no allocation, called from spawn paths).

## World (`src/data/world.config.ts`, moved from RunScene)

`WORLD_HALF_PX = 1500`, `WORLD_MIN_PX = −1500`, `WORLD_MAX_PX = 1500`, `WORLD_SIZE_PX = 3000`.

## Built assets (`src/assets/stages/<lookId>/`)

| File | Content |
|------|---------|
| `ground.webp` | the tileable ground at the build's ground scale |
| `edge.webp` | the edge band, repeating along x, fully opaque (lip on the field side = the image's top edge) |
| `props-atlas.webp` / `.json` | one page ≤ 2048 px, frames named by piece key, trimmed |

Budget per look: WebP bytes + gzipped JSON ≤ 524,288 (FR-017). `src/assets/stages/SOURCES.md`
documents packs, files, scales and the licence.

## State transitions

None persisted. Per run: `preload` (load the look's files if it has art and they are not cached)
→ `create` (resolve the look; build art or fallback; set camera bounds) → `update` (pollen and
vignette size only) → `shutdown` (destroy every object the look made). A restart repeats from
`preload`.
