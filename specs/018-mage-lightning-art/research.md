# Research: Lightning Art for the Staff's Basic Attack (feature 018)

Facts checked on 2026-11-01 against the code on `017-hero-art` and the pack in `~/Downloads`.

## R1. The source frames (verified)

- Pack: `craftpix-net-840730-free-animated-explosion-sprite-pack`. `TXT/license.txt` holds only
  the link `https://craftpix.net/file-licenses/` (the CraftPix file licence, as the hero packs);
  `TXT/readme.txt` credits the font "Moon Get!" (dafont), which the game does not use.
- `PNG/Explosion_7/3/Explosion_2_1.png` … `Explosion_2_6.png`: 6 frames, each 110×613 RGBA.
  Each frame's opaque area spans the full height (y 0–613) and 58–108 px of the width (frame 4
  is the widest). Cyan body, white core, dark-blue outline; no tip, no impact.
- The other variants (`/1` sky strike with impact, `/2` thin flicker, `/4` 150×150 ground splash)
  are not used (spec FR-006).

## R2. Where the beam is drawn and how it is shaped

- **Decision**: one sprite per beam, origin (0.5, 0) (top centre of the frame's source size),
  placed at the start point, rotated so the frame's vertical axis points at the target
  (`rotation = atan2(dy, dx) − π/2`), `scaleY = distance / sourceHeight`,
  `scaleX = BEAM_WIDTH_PX / sourceWidth` (constant on screen, spec FR-002). Phaser trimmed atlas
  frames keep their source size, so the origin stays the column's centre for every frame even
  though each frame's trimmed width differs.
- **Rationale**: the art is a column with no tip or impact, so a non-uniform stretch along the
  line keeps both ends on the start point and the target; lightning reads well stretched
  (checked by eye in the pre-Phase A mock: 60–480 px).
- **Alternatives**: cropping a uniformly scaled frame (no distortion, but a beam longer than the
  frame needs tiling: more sprites per beam); a TileSprite per beam (atlas frames and rotation
  work, but a re-tile per frame and more setup for a 200 ms effect). Rejected for simplicity.
- Beams shorter than `BEAM_MIN_LENGTH_PX` (8 px) are not drawn (the halo still is): spec edge
  case "target is very close".

## R3. Frame playback, clock and lifetime

- **Decision**: the effect system steps frames itself: each active beam keeps `elapsedMs`; frame
  index = `floor(elapsedMs / BEAM_FRAME_MS)` with `BEAM_FRAME_MS = 1000 / 30`; after 6 frames
  (200 ms) the beam is released. During the last frame its alpha falls linearly to 0. The halo
  keeps today's look over time: alpha 1 → 0 over 180 ms with the `Power2.Out` curve
  (`1 − (1 − t)^3` is Phaser's Power2 out; computed inline, no tween).
- **Clock**: RunScene calls `update(deltaMs)` with the same `effectiveDelta` the basic attack
  gets (debug speed × Void Blink time scale), so the effects pause with the scene (no update
  while paused) and slow down with the game (spec FR-015). In the dying and victory-collect
  branches of `RunScene.update`, which return before the systems run, the effect system is still
  ticked with the raw delta so beams in flight finish instead of freezing on screen.
- **Run end**: `clear()` releases every entry; called in `shutdown()` and in `endRun` on every
  path except death (a quit from the pause overlay ends the run while the scene is paused, so a
  beam would stay frozen behind the result screen). Each run restarts the scene, so `create()`
  builds a fresh system; no clear at set-up is needed.
- **Alternatives**: Phaser animations (`anims.create` + `sprite.play`) run on the scene's
  animation clock, not on `effectiveDelta`, and are global across scenes; tweens allocate per
  call (today's problem). Rejected.

## R4. The beam start point on the staff (spec FR-007, FR-008)

- **Decision** (user, Phase B gate 2026-11-01): the beam starts at the centre of the staff's
  crystal. The point is a field of the weapon art, next to the handle point: `WeaponArt` (in
  `src/types/heroArt.ts`) gets an optional `beamStart?: { x: number; y: number }` (0–1, y from
  the top), and `WEAPON_ART.staff.beamStart = { x: 0.604, y: 0.309 }` in
  `src/data/heroArt.config.ts`, measured from `src/assets/items/dex_staff.png` (the light-blue
  crystal's pixel centroid; its box is x 0.570–0.641, y 0.262–0.359). The topmost opaque pixel of
  the hook (0.559, 0.090) was the alternative; the user chose the crystal.
- **Per asset**: today the weapon look depends on the weapon type only (017), so every staff
  uses `dex_staff.png` and one value. When staffs get their own images, each image gets its own
  `WeaponArt` entry (handle point, angle, size) and with it its own `beamStart`: adding a staff
  means measuring one more point in the same entry. A staff without a crystal sets it to its
  top or its head. A weapon art without `beamStart` makes the beam start at the hero's position
  (the fallback below), so nothing breaks while a value is missing. A config test checks that
  every `beamStart` lies inside its image's opaque box and that the staff has one.
- **How it is placed**: a pure helper `weaponImagePointToParts(transform, art, u, v, out)` in
  `src/heroArt/frames.ts` maps an image point through the weapon's drawn transform: local offset
  `((u − handleX) × WEAPON_IMAGE_PX × scaleX, (v − handleY) × WEAPON_IMAGE_PX × scaleY)` rotated by
  `angle`, plus the transform's position (the sprite origin is the handle). `HeroRig` exposes
  `writeWeaponPoint(u, v, out): boolean` that reads the weapon sprite's current x, y, rotation and
  scale (exactly what is on screen, including the staff pulse and the arm pose), applies the
  facing (`parts.scaleX`, ±1) and adds the Player container's position (the `parts` container
  sits at (0, 0) with scale 1 inside it). Returns false when no weapon is shown.
  `HeroRig.writeBeamStart(out)` calls it with the held weapon art's `beamStart` (false when the
  art has none); `Player.writeBeamStart(out)` forwards it and adds the container position.
- **Rationale**: reading the drawn sprite guarantees the beam starts where the staff is drawn on
  that frame (SC-003); the maths stays pure and unit-tested (Principle IX for the geometry).
- **Fallback**: if `writeBeamStart` returns false (no weapon shown, or its art has no
  `beamStart`), the beam starts at the hero's position, as today.
- **Targeting is unchanged**: range and the nearest-target search still use the hero's position
  (spec FR-011); only the first beam's visual start moves.

## R5. Pools (spec FR-013, FR-014)

- **Decision**: `LightningEffectSystem` (`src/game/systems/LightningEffectSystem.ts`) creates
  `BEAM_POOL_SIZE = 16` beam sprites and `HALO_POOL_SIZE = 16` halo images once in its
  constructor (RunScene `create`, next to `ShieldArcPool`), all hidden and inactive. Active
  entries are tracked in fixed arrays with an active count (swap-remove on release), as
  `ShieldArcPool` does with its free stack. `playBeam` / `playHalo` take a free entry or return
  false (visual skipped; the caller ignores it, damage already applied).
- **Size reasoning**: at most `count` bolts per attack (1, or 2 with the Mage + staff synergy; no
  in-run card changes it), each lives 200 ms, and the fastest attack interval is 1100 ms ÷ attack
  speed; even at 5× attack speed fewer than 2 attacks overlap, i.e. at most 4 beams and 4 halos.
  16 leaves room for a later +count card.
- **Halo texture**: drawn once with a Graphics into texture `lightning_halo` (outer disc radius
  22, `HALO_TINT` at alpha 0.45; inner white disc radius 22 × 0.45 at alpha 0.7), as
  `ShieldArcPool` makes its arc texture; created only if missing.

## R6. Colours (spec FR-004, FR-010)

- Beam: no tint, normal blending at first; additive (`BlendModes.ADD`) is a one-line switch tried
  at the check with the user (spec assumption). Beam width starting value `BEAM_WIDTH_PX = 24`.
- Halo: `HALO_TINT = 0x6fd6ff` (a cyan sampled between the frames' body and core colours) with the
  white centre kept; final shade chosen by eye. Purple `0xb37bff` is removed.
- Depth: beams at 12 (today's bolt depth: above enemies at 6 and the hero container at 10, below
  the damage numbers at 22); halos at 11, just under the beams.

## R7. Removing per-attack allocation in `HitscanLightning` (spec FR-013)

Today each `execute` allocates a `Set`, two arrays, an origin object (`getWorldPosition()`), a
`from` object per hop, and a Graphics + tween per bolt. **Decision**: the strategy keeps a member
`Set` and two member arrays (cleared at the start of each call), reads the hero position from
`player.container.x/y`, keeps `from` as two numbers, keeps a member scratch point for the staff
tip, and calls the effect system for visuals. Damage, crit roll order, target order and the
`onDamageDealt` / kill callbacks keep their order (spec FR-011; existing tests stay green).

## R8. Wiring the effect system into the attack

- **Decision**: `AttackContext` and `BasicAttackContext` get an optional
  `lightning?: LightningEffects`, where `LightningEffects` is a narrow interface
  (`playBeam(x1, y1, x2, y2): boolean`, `playHalo(x, y): boolean`) declared in
  `AttackStrategy.ts`; RunScene passes its `LightningEffectSystem`. Without it (tests that do not
  care) no visual plays.
- **Rationale**: keeps strategies testable with a stub and avoids the strategy reaching into the
  scene (Principle VI: the narrow interface has a stated need, the test seam).

## R9. The effects art build (spec FR-017 – FR-023)

- **Decision**: `scripts/effect-art/` with `config.ts` (the declarative `EFFECTS` list, paths,
  `checkEffectInputs(env, exists)`, pure) and `build.ts` (sharp IO), run by hand as
  `npm run effect-art:build` (`node scripts/effect-art/build.ts`, like `hero-art:build`).
  The packs folder is `EFFECT_PACKS_DIR`, defaulting to `$HOME/Downloads`.
- **Reuse**: `packAtlas` and `toPhaserJsonHash` from `scripts/hero-art/atlas.ts` (generic; only
  `atlasFrameName` is hero-specific and is not used), and `WEBP_OPTIONS` / `ATLAS_MAX_SIZE` from
  `scripts/hero-art/config.ts`. The trimming helpers `RawImage`, `alphaBox` and `readRaw` move unchanged
  from `scripts/hero-art/build.ts` into a new `scripts/hero-art/raw.ts` that both builds import
  (no change to the hero output).
- **Scale**: one uniform scale per effect. A beam is stretched in one direction only, so no single
  scale gives "2× the drawn size" on both axes: across the beam it is drawn at 24 / 110 ≈ 0.22
  (2× = 0.44), along it at up to 480 / 613 ≈ 0.78. **0.7** is the compromise: about 77×429 px
  per frame, never upscaled by more than ~1.12× along the beam and 3× sharper than needed across
  it; the budget allows it (six frames, expected well under 100 KB).
  Frame names `lightning/0` … `lightning/5`.
- **Output**: `src/assets/effects/effects-atlas.webp` + `effects-atlas.json` + hand-written
  `SOURCES.md`. Budget 256 KB (WebP bytes + gzipped JSON, as the hero budget counts); expected
  well under 100 KB (6 small frames), measured at implementation. Over budget, a missing pack
  folder or frame → message, exit code ≠ 0, nothing written.
- **Loading**: `src/game/effects/effectAssets.ts` (Vite-resolved URLs, like `src/heroArt/assets.ts`; Phaser-only, so it lives under `src/game/`, guarded by the existing boundary rules) and
  `EFFECTS_ATLAS_KEY`; `RunScene.preload` loads the atlas when it is not cached.

## R10. Tests (Principle III)

- `tests/unit/effectArt/effectAssetsBudget.spec.ts`: expected files present, nothing else, total
  ≤ 256 KB; the atlas JSON has frames `lightning/0` … `lightning/5`.
- `tests/unit/effectArt/buildConfig.spec.ts`: `checkEffectInputs` (default folder, missing pack,
  missing frame) and frame naming.
- `tests/unit/heroArt/weaponPoint.spec.ts`: `weaponImagePointToParts` (identity, rotation,
  scale, flipX, handle offset) and the world point for both facings (SC-003).
- `tests/unit/systems/LightningEffectSystem.spec.ts`: objects created only in the constructor
  (1,000 plays add none, SC-004), skip when full, frame stepping and fade, zero delta freezes,
  `clear()` frees all, beam geometry (rotation, scale, origin, min length).
- `tests/unit/systems/attacks/HitscanLightning.spec.ts` (extended): first beam from the staff tip,
  chain beams from the previous enemy, one halo per struck target, damage/targets unchanged,
  no `scene.add.graphics` / `scene.tweens.add` calls, fallback to the hero position.
- The existing RunScene, BasicAttackSystem and hero art tests stay green; the RunScene stub gets
  the effects atlas key where it lists preloaded assets.
