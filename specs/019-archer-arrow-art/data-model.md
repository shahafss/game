# Data Model: Arrow Art for the Bow's Attack and Arrow Storm (feature 019)

No persisted data. The entities are build inputs, committed assets, tuning values, a weapon art
field and pooled run-time state.

## EffectDefinition entries (build input, `scripts/effect-art/config.ts`)

Shape unchanged from feature 018 ([018 data-model](../018-mage-lightning-art/data-model.md)).
`EFFECTS` after this feature:

| key | packFolder | frameDir | frames | scale |
|-----|-----------|----------|--------|-------|
| `lightning` | `craftpix-net-840730-free-animated-explosion-sprite-pack` | `PNG/Explosion_7/3` | `Explosion_2_1.png` … `Explosion_2_6.png` | 0.7 (unchanged) |
| `arrow` | `craftpix-341176-archer-chibi-2d-game-sprites` | `Archer_3/PNG/Vector Parts` | `Arrow.png` | 0.3 |
| `blood` | `craftpix-net-538115-blood-splash-sprite-effects-asset-pack` | `PNG/9` | `1.png` … `8.png` | 0.35 |

Rules: keys unique; ≥ 1 frame; scale > 0; scales may differ per effect (the shared-scale rule of
018 is removed, research R9). Frame `i` of `key` is `${key}/${i}`.

## Effects atlas (committed, `src/assets/effects/`)

- `effects-atlas.webp` (one page ≤ 2048 px) and `effects-atlas.json` (Phaser JSON hash,
  `meta.scale` = 1).
- Frames: `lightning/0` … `lightning/5`, `arrow/0`, `blood/0` … `blood/7` (15), nothing else.
- Total (WebP bytes + gzipped JSON) ≤ 262,144 bytes.
- `SOURCES.md` names the three packs, files, frames, scales and the CraftPix licence.

## Tuning values (`src/data/effectArt.config.ts`)

| Name | Start value | Meaning |
|------|-------------|---------|
| `ARROW_LENGTH_PX` | 36 | On-screen length of the arrow frame's source width (every arrow, crit or not), game px |
| `SPARK_SIZE_PX` | 40 (start value 80, halved after the play test, T020) | On-screen size of a splash frame's 496-px source square, game px |
| `SPARK_FPS` | 30 | Playback speed (8 frames → 267 ms) |
| `SPARK_FRAME_COUNT` | 8 | Frames of the splash (`blood/0` … `blood/7`) |
| `SPARK_ORIGIN_X` / `SPARK_ORIGIN_Y` | 0.5 / 0.52 | The burst point in the frame (sprite origin) |
| `SPARK_SPRAY_ANGLE_RAD` | −2.57 | Direction the splash sprays in the source image |
| `SPARK_POOL_SIZE` | 32 | Fixed pool size |
| `SPARK_DEPTH` | 9 | Above enemies (6) and arrows (8), under the hero (10) |

## Weapon art field (`src/types/heroArt.ts`, `src/data/heroArt.config.ts`)

- `WeaponArt.arrowStart?: { x: number; y: number }` (0–1 in the weapon image, y down). Rule:
  inside the image's `opaque` box. Set only for the bow:
  `WEAPON_ART.bow.arrowStart = { x: 0.525, y: 0.438 }` (between the string and the grip at
  mid-string, research R5). Absent → today's start.

## Projectile (pooled, run-time; `src/game/entities/Projectile.ts`)

New and changed fields:

| Field | Type | Notes |
|-------|------|-------|
| `look` | `"dot" \| "arrow"` | Current look; texture/body switched only when a fire asks for another |
| `dirX`, `dirY` | number | Unit flight direction set at `fire` (the narrow phase and the spark read them) |
| `hitHalfLength`, `hitHalfWidth` | number | Arrow hit rectangle in world px (0 for the dot) |

Constructor input: `ArrowFrameSize { sourceWidth, sourceHeight, opaqueWidth, opaqueHeight }`
(texture px of `arrow/0`), read once by `ProjectilePool` and shared by every projectile.

`ProjectileFireOptions.look?: "dot" | "arrow"` (default `"dot"`). With `"arrow"`, `scale` and
`tint` are ignored.

States: unchanged (free → `fire` → alive → hit/pierce/lifetime → `reset` → free). `reset` keeps
the look (switched again on the next fire if needed).

Arrow look on `fire` (s = sprite scale):

- `s = ARROW_LENGTH_PX / sourceWidth` (crit or not)
- `hitHalfLength = opaqueWidth × s / 2`
- `hitHalfWidth = opaqueHeight × s / 2` (exactly the drawn width)
- body circle (texture px): `r = ceil(sqrt(hitHalfLength² + hitHalfWidth²)) / s` (the world radius rounded up to whole px, so Arcade's `floor(width / 2)` keeps the body centred on the arrow), offset
  `(sourceWidth / 2 − r, sourceHeight / 2 − r)`

## Arrow hit rule (`src/data/arrowHitbox.rules.ts`, pure)

Input: arrow centre, unit direction, half length, half width; circle centre and radius; an `out`
point. Output: true when the oriented rectangle and the circle overlap; `out` = the rectangle's
point closest to the circle centre (the contact point). Written only when true.

## SparkEntry (pooled, run-time; `HitSparkSystem`)

| Field | Type | Notes |
|-------|------|-------|
| `sprite` | Sprite of `EFFECTS_ATLAS_KEY` | Created once, origin `SPARK_ORIGIN_*`, depth `SPARK_DEPTH` |
| `elapsedMs` | number | Since `play` |
| `frameIndex` | number | Last frame set (no redundant `setFrame`) |

States: **free** (hidden, inactive) → `play` → **playing** (frame =
`floor(elapsedMs × SPARK_FPS / 1000)`; alpha falls to 0 over the last frame) → after 8 frames →
**free**. `clear()` → **free** from any state.
