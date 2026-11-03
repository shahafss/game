# Data Model: Fire Slash Art for the Sword's Basic Attack (feature 023)

No persisted data. The entities are a build input, committed assets, tuning values, a pure
placement rule and pooled run-time state.

## EffectDefinition entries (build input, `scripts/effect-art/config.ts`)

Shape unchanged from feature 018. `EFFECTS` after this feature:

| key | packFolder | frameDir | frames | scale |
|-----|-----------|----------|--------|-------|
| `lightning` | `craftpix-net-840730-free-animated-explosion-sprite-pack` | `PNG/Explosion_7/3` | `Explosion_2_1.png` … `Explosion_2_6.png` | 0.7 (unchanged) |
| `arrow` | `craftpix-341176-archer-chibi-2d-game-sprites` | `Archer_3/PNG/Vector Parts` | `Arrow.png` | 0.3 (unchanged) |
| `blood` | `craftpix-net-538115-blood-splash-sprite-effects-asset-pack` | `PNG/9` | `1.png` … `8.png` | 0.35 (unchanged) |
| `slash` | `craftpix-net-837255-free-magic-slash-effects-asset-pack` | `Fire Slash/PNG` | `Fire Slash_Frame_01.png` … `Fire Slash_Frame_12.png` | 0.5 |

Rules (unchanged): keys unique; ≥ 1 frame; scale > 0. Frame `i` of `key` is `${key}/${i}`.

## Effects atlas (committed, `src/assets/effects/`)

- `effects-atlas.webp` (one page ≤ 2048 px) and `effects-atlas.json` (Phaser JSON hash).
- Frames: `lightning/0` … `lightning/5`, `arrow/0`, `blood/0` … `blood/7`, `slash/0` …
  `slash/11` (27), nothing else.
- Total (WebP bytes + gzipped JSON) ≤ 262,144 bytes.
- `SOURCES.md` names the four packs, files, frames, scales and the CraftPix licence.

## Tuning values (`src/data/effectArt.config.ts`)

| Name | Start value | Meaning |
|------|-------------|---------|
| `SLASH_FPS` | 40 | Playback speed (12 frames → 300 ms) |
| `SLASH_FRAME_COUNT` | 12 | Frames of the slash (`slash/0` … `slash/11`) |
| `SLASH_ORIGIN_X` / `SLASH_ORIGIN_Y` | 0.6625 / 0.558 | The wedge apex (the hero) inside the frame (sprite origin, 0–1) |
| `SLASH_FORWARD_ANGLE_RAD` | 3.37 | Direction from the apex to the middle of the art's body in the source, radians, y down (left and 13° up) |
| `SLASH_REACH_FRACTION` | 0.4525 | Distance from the apex to the art's outer reach (90 % of its mass), as a share of the frame width; drawn at the attack's range |
| `SLASH_ART_ARC_DEG` | 90 | Angle the art's body spans from the apex; drawn at the attack's arc |
| `SLASH_POOL_SIZE` | 4 | Fixed pool size |
| `SLASH_DEPTH` | 12 | Above the enemies (6) and the hero (10), below the damage numbers (22); today's wedge depth |

Measurements behind the start values: research R1. All are checked by eye with the user.

## Slash placement (`src/data/swordSlash.rules.ts`, pure)

```text
SlashPlacement { rotation: number; scaleX: number; scaleY: number }
writeSlashPlacement(aimX, aimY, facing: 1 | -1, range, arcDeg, sourceWidth, out): void
```

- α = atan2(aimY, aimX); s = range / (SLASH_REACH_FRACTION × sourceWidth);
  k = arcDeg / SLASH_ART_ARC_DEG.
- facing 1 (right; the sword sweeps clockwise): rotation = α + SLASH_FORWARD_ANGLE_RAD,
  scaleX = s, scaleY = −s × k (mirrored across the art's forward axis).
- facing −1 (left; the sword sweeps counter-clockwise like the art): rotation =
  α − SLASH_FORWARD_ANGLE_RAD, scaleX = s, scaleY = s × k.
- Writes only into `out`; no allocation; no Phaser import.

## Facing (`HeroRig`, `Player`)

- `HeroRig.getFacing(): Facing` returns the rig's current facing (1 = as drawn, facing right;
  −1 = mirrored). `Player.getFacing(): Facing` returns the rig's. No new state.

## SlashEntry (pooled, run-time; `SwordSlashSystem`)

| Field | Type | Notes |
|-------|------|-------|
| `sprite` | Sprite of `EFFECTS_ATLAS_KEY` | Created once; origin `SLASH_ORIGIN_*`, depth `SLASH_DEPTH` |
| `anchor` | `{ readonly x: number; readonly y: number } \| null` | The hero's container; its position is copied on each update; null when free |
| `elapsedMs` | number | Starts at −`SWORD_SLASH_TIMING.windUpMs`; < 0 = waiting (hidden) |
| `frameIndex` | number | Last frame set (no redundant `setFrame`); −1 while waiting |

States: **free** (hidden, inactive) → `play` → **waiting** (hidden, elapsed < 0) → elapsed ≥ 0 →
**playing** (visible, frame = floor(elapsedMs × SLASH_FPS / 1000)) → elapsed ≥ 12 × 1000 /
SLASH_FPS → **free**. `clear()` → **free** from any state.

## Attack context seams (`src/game/systems/attacks/AttackStrategy.ts`)

```text
SwordSlashEffects { play(anchor, aimX, aimY, facing, range, arcDeg): boolean }
HitSplashEffects  { play(x, y, dirX, dirY): boolean }
AttackContext.slashes?: SwordSlashEffects      // RunScene's SwordSlashSystem
AttackContext.hitSparks?: HitSplashEffects     // RunScene's HitSparkSystem (feature 019)
```

Absent: no visuals; damage unaffected. `BasicAttackContext` gains the same two optional fields.
