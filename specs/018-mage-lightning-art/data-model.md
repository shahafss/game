# Data Model: Lightning Art for the Staff's Basic Attack (feature 018)

No persisted data. The entities are build inputs, committed assets, tuning values and pooled
run-time visuals.

## EffectDefinition (build input, `scripts/effect-art/config.ts`)

| Field | Type | Rule |
|-------|------|------|
| `key` | string | Unique; the frame name prefix in the atlas (`lightning`) |
| `packFolder` | string | Pack folder name under the packs dir (`craftpix-net-840730-free-animated-explosion-sprite-pack`) |
| `frameDir` | string | Folder inside the pack (`PNG/Explosion_7/3`) |
| `frames` | string[] | Ordered file names (`Explosion_2_1.png` … `Explosion_2_6.png`); ≥ 1 |
| `scale` | number | Uniform build scale, > 0 (0.7) |

Frame `i` of effect `key` is named `${key}/${i}` (0-based) in the atlas.

## Effects atlas (committed, `src/assets/effects/`)

- `effects-atlas.webp`: one page ≤ 2048 px, WebP with the hero atlases' settings.
- `effects-atlas.json`: Phaser JSON hash (`toPhaserJsonHash`): trimmed frames with source size.
- `SOURCES.md`: pack name, CraftPix id 840730, frames used, licence link.
- Validation: total (WebP bytes + gzipped JSON) ≤ 262,144 bytes; no other `.webp`/`.json` files
  in the folder; frames `lightning/0` … `lightning/5` present.

## Tuning values (`src/data/effectArt.config.ts`, `src/data/heroArt.config.ts`)

| Name | Start value | Meaning |
|------|-------------|---------|
| `BEAM_WIDTH_PX` | 24 | On-screen width of a beam's source frame |
| `BEAM_FPS` | 30 | Frames per second (6 frames → 200 ms) |
| `BEAM_FRAME_COUNT` | 6 | Frames in the lightning effect |
| `BEAM_MIN_LENGTH_PX` | 8 | Shorter beams are not drawn |
| `BEAM_DEPTH` | 12 | Above enemies (6) and the hero (10) |
| `BEAM_BLEND_ADD` | false | Additive blending switch (by eye) |
| `HALO_TINT` | 0x6fd6ff | Halo outer colour (was 0xb37bff) |
| `HALO_RADIUS_PX` | 22 | Unchanged |
| `HALO_CORE_RATIO` | 0.45 | White core radius / halo radius (unchanged) |
| `HALO_OUTER_ALPHA` / `HALO_CORE_ALPHA` | 0.8 / 1 | Raised from 0.45 / 0.7 (play-test T021, halo too faint) |
| `HALO_DURATION_MS` | 180 | Unchanged fade |
| `HALO_DEPTH` | 11 | Under the beams |
| `BEAM_POOL_SIZE` / `HALO_POOL_SIZE` | 16 / 16 | Fixed pool sizes |
| `WEAPON_ART.staff.beamStart` (heroArt.config) | { x: 0.604, y: 0.309 } | Crystal centre in the staff PNG (0–1, y down); optional field of `WeaponArt`, one per weapon image |

## BeamEntry (pooled, run-time)

| Field | Type | Notes |
|-------|------|-------|
| `sprite` | Sprite from `EFFECTS_ATLAS_KEY` | Created once, origin (0.5, 0), depth `BEAM_DEPTH` |
| `elapsedMs` | number | Since `playBeam` |
| `frameIndex` | number | Last frame set (avoid redundant `setFrame`) |
| `anchor` | `BeamAnchor` or null | Reference to the moving start source (T020); null for a fixed beam; dropped on release and `clear()` |
| `endX`, `endY` | number | Fixed end point (the target's position at the hit) |
| `startX`, `startY` | number | Last start point; kept when the anchor fails |

States: **free** (hidden, inactive) → `playBeam` → **playing** (visible; frame =
`floor(elapsedMs × BEAM_FPS / 1000)`; alpha falls to 0 during the last frame) → after 6 frames
→ **free**. An anchored beam re-reads its start on every update; while the followed length is
below `BEAM_MIN_LENGTH_PX` it is hidden for that frame only (still playing). `clear()` → **free**
from any state.

## HaloEntry (pooled, run-time)

| Field | Type | Notes |
|-------|------|-------|
| `image` | Image of texture `lightning_halo` | Created once, depth `HALO_DEPTH` |
| `elapsedMs` | number | Since `playHalo` |

States: **free** → `playHalo` → **playing** (alpha = 1 − Power2.Out(t) = (1 − t)^3, t = elapsed / 180) → **free**.

## Beam start point (config + run-time scratch)

- Config: `WeaponArt.beamStart?: { x: number; y: number }` (0–1 in the weapon image, y down);
  rule: inside the image's `opaque` box. Set for the staff; absent → beam from the hero position.
- Run time: `{ x: number, y: number }` member objects reused per call:
  `weaponImagePointToParts(transform, art, u, v, out)` → parts space; `HeroRig.writeBeamStart`
  → relative to the container (facing ±1); `Player.writeBeamStart` → world (+ container).
