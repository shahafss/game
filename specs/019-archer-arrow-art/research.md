# Research: Arrow Art for the Bow's Attack and Arrow Storm (feature 019)

Facts checked on 2026-11-01 against the code on `018-mage-lightning-art` (commit 396c316) and the
packs in `~/Downloads`.

## R1. The source images (verified)

- **Arrow**: `craftpix-341176-archer-chibi-2d-game-sprites/Archer_3/PNG/Vector Parts/Arrow.png`,
  320×128 RGBA. Opaque box x 8–313, y 33–94 (306×62 px); its centre (160.5, 63.5) is the image
  centre within 0.5 px, so origin (0.5, 0.5) centres the drawn arrow. Head to the right (spec
  assumption confirmed by eye), gold fletching on the left.
- **Blood splash**: `craftpix-net-538115-blood-splash-sprite-effects-asset-pack/PNG/9/1.png` …
  `8.png`, each 496×496 RGBA. Frame 1's opaque box is x 218–279, y 226–289 (the burst, centre
  (248.5, 257.5) = (0.501, 0.519) of the frame); later frames grow toward −x and a little toward
  −y (frame 8 box x 109–253, y 137–317; the opaque centroid moves from (246, 259) to (172, 211)).
  So the spray points at about atan2(−48, −74) ≈ −2.57 rad in the source. `TXT/license.txt` holds
  only `https://craftpix.net/file-licenses/` (the CraftPix file licence, as the other packs);
  `TXT/readme.txt` credits the font "Moon Get!", which the game does not use.
- Pack 341176 is the hero art's pack (feature 017; same licence, already in the hero SOURCES).

## R2. Today's projectile (verified)

- `Projectile` (`src/game/entities/Projectile.ts`) is one Arcade sprite with the generated 10×10
  texture `proj_bolt` and a circle body of radius 5 (offset 0, 0), depth 8. `fire()` sets
  position, rotation `atan2(dirY, dirX)`, scale `opts.scale ?? (crit ? 1.35 : 1)`, tint, velocity.
  `ProjectilePool` pre-allocates `PROJECTILE_POOL_CAPACITY` (≥ 1,024) of them in `create()`.
- The bow (`ProjectileAttack.release`) passes `scale: PROJECTILE_SCALE` (1) and
  `tint: 0xfff1a8`, so **today a crit bow shot is not drawn larger** (the 1.35 default never
  applies to it). Arrow Storm passes no scale, `crit: false` (scale 1) and `tint: 0x4ec84e`.
  Skill-card shots (`CombatSystem.fireWeapon`) pass `cfg.scale` and `cfg.tint`.
- Hits are resolved in `RunScene.wireOverlaps` (projectile group vs. enemy group and vs. boss
  group): alive checks → `hitSprites` (once per target) → shield block (enemies only) → damage,
  damage number, pierce/release, kill. Enemy bodies are circles (≈ 18 px world radius); boss
  bodies are circles.

## R3. Arrow look on the pooled projectile (FR-001 – FR-004)

- **Decision**: `ProjectileFireOptions.look?: "dot" | "arrow"` (default `"dot"`). `"arrow"`:
  texture `EFFECTS_ATLAS_KEY`, frame `arrow/0`, origin (0.5, 0.5), no tint (any `tint` /
  `scale` option is ignored), scale `ARROW_LENGTH_PX / sourceWidth` (crit or not),
  rotation `atan2(dirY, dirX)` (head right in the source). `"dot"`: today's texture, scale, tint
  and body, unchanged. The texture is switched only when the look differs from the projectile's
  current one (no work for repeated looks). The bow and Arrow Storm pass `look: "arrow"`; their
  tint/scale constants (`PROJECTILE_TINT`, `PROJECTILE_SCALE`, `STORM_TINT`) are deleted.
- **Rationale**: a look on the same pooled entity keeps every lifetime, pierce, overlap, Void
  Blink slow-down and release rule identical (FR-010) and creates nothing per shot (FR-011).
- **Alternatives**: a second pool and physics group for arrows (two more overlap pairs in
  `wireOverlaps`, duplicated rules); an image child following the dot (two objects per shot).
  Rejected.
- **Crit size** (FR-003; user decision, Phase B gate 2026-11-01): every arrow is drawn at the
  same size, crit or not, as today's bow shots (R2). No crit size constant.
- **Starting length**: `ARROW_LENGTH_PX = 36` (the frame's source width on screen; the drawn
  arrow is 36 × 306/320 ≈ 34 px long and ≈ 7 px wide). The hero is ≈ 48 px tall
  and the bow 42 px. Chosen by eye at the check with the user.
- **Depth**: today's projectile depth 8 (above enemies at 6, under the hero at 10) is kept. An
  arrow leaving the bow may be partly under the hero for its first frame; checked by eye, and the
  arrow depth can move to 11 (under the lightning at 12) if needed.

## R4. The arrow hitbox with axis-aligned Arcade bodies (FR-010a, SC-002a)

Arcade bodies never rotate (`Body.updateBounds` uses the sprite's scale only), so a thin,
rotated arrow cannot be its own body. **Decision: broad phase + exact narrow phase.**

- **Hit shape**: an oriented rectangle centred on the projectile position, along `(dirX, dirY)`,
  with half length = the arrow frame's opaque (trimmed) width × sprite scale / 2 and half width =
  opaque height × sprite scale / 2 (≈ 18 and ≈ 4.5 px with the committed 96×24 trim). The opaque
  size is read from the atlas frame (`cutWidth`/`cutHeight` vs. `realWidth`/`realHeight`), not
  hard-coded. The build trims at alpha > 0, so the resize fringe makes the trim about 1 px wider
  per side than the solid arrow (≈ 92×19); accepted by the user after batch A (2026-11-01). Exactly the drawn
  width (user decision, Phase B gate 2026-11-01): the arrow is thinner than today's 10 px dot, so
  a few side grazes the dot makes today miss, while hits along the flight reach farther (spec
  SC-002 as revised).
- **Broad phase**: the Arcade circle body encloses the rectangle at every angle: world radius
  `ceil(sqrt(halfLength² + halfWidth²))` (19 px with the accepted 96×24 trim), rounded up to whole px because Arcade
  floors `halfWidth` (`Body.setCircle`) and would otherwise shift the centre ≈ 1 px; centred on the sprite. Arcade scales
  a body by the sprite's scale, so the texture-space radius is `worldRadius / spriteScale` and the
  offset is `(realWidth / 2 − r, realHeight / 2 − r)` (Arcade places the body at
  `x + scale × (offset − displayOrigin)`; verified in Phaser 4.0.0 `Body.updateFromGameObject`).
  `setCircle` is called on every arrow fire (cheap, keeps `fire` simple) and once when switching back
  to the dot (`setCircle(5, 0, 0)`, today's body). It allocates nothing.
- **Narrow phase**: pure `arrowTouchesCircle(...)` in `src/data/arrowHitbox.rules.ts` (Principle
  IX): transform the circle centre into the arrow's frame (`along = d·dir`,
  `across = d·perp`), clamp to `±halfLength`, `±halfWidth`, hit when the squared distance to the
  clamped point ≤ radius². It also writes the clamped point back in world space (the contact
  point, R7). Exact for rectangle vs. circle at every angle (SC-002a).
- **Where**: in the projectile → enemy and projectile → boss handlers, right after the
  `hitSprites` check and before the shield block (an arrow whose broad circle only grazes a
  shieldbearer is neither blocked nor a hit). The enemy circle is the Arcade body's `center` and
  `halfWidth` (what Arcade itself uses for circle tests). The arrow's centre is the projectile's
  **own body** `center`, not `sprite.x/y`: Arcade moves every body and then runs the overlap
  callbacks inside `World.step`, and copies the movement back to the sprite only in
  `Body.postUpdate`, after the callbacks; during a callback the sprite still holds the frame's
  start position (9 px behind at one 60 Hz step, 18 px at two). The broad-phase circle is
  centred on the arrow, so its `center` is the arrow's current position (within ≈ 1 px of
  Arcade's `halfWidth` rounding). The contact point (R7) is therefore where the arrow is now. A miss returns without touching
  `hitSprites`, so the same pair is tested again next frame as the arrow moves on. Dot
  projectiles skip the narrow phase (today's behaviour).
- **Tunnelling**: at 540 px/s an arrow moves ≈ 9 px per 60 Hz step (18 px at 30 Hz), less than an
  enemy's 36 px diameter plus the arrow's length; no swept test needed (same as today's dot).
- **Alternatives**: a polygon or rotated-rectangle body (Arcade has none; Matter physics would be
  a new engine); a fixed square body sized to the arrow's length (hits far to the side of a
  diagonal arrow, violating FR-010a); several small circles along the shaft (several bodies per
  arrow). Rejected.

## R5. The bow's arrow start point (FR-005 – FR-007, SC-003)

- **Decision**: `WeaponArt` gets `arrowStart?: { x: number; y: number }` (0–1 of the weapon
  image, y down), beside 018's `beamStart`. `WEAPON_ART.bow.arrowStart = { x: 0.525, y: 0.438 }`
  measured on `src/assets/items/dex_bow.png`: at mid-string height (y ≈ 112 px of 256) the string
  is at x ≈ 121 px and the bow's belly (the grip's inner edge) at x ≈ 148 px; the point is midway,
  where the centre of a nocked arrow lies. Inside the bow's opaque box (x 0.292–0.704, y
  0.097–0.911). Chosen by eye at the check with the user.
- `HeroRig.writeArrowStart(out)` maps it through `writeWeaponPoint` (as `writeBeamStart` does);
  `Player.writeArrowStart(out)` adds the container position. Both return false (out untouched)
  when no weapon is shown or the held art has no `arrowStart`.
- **Why a second field, not reusing `beamStart`**: the names say which attack reads them; one
  extra optional field is cheaper than renaming 018's field, interface and tests.
- **In `ProjectileAttack.release`**: with a start point, every arrow of the volley starts there and
  the volley's base angle is from the start point to the target point fixed at the attack (so the
  centre arrow still flies through that point, as today's arrow from the hero did); if the start
  point is within 1 px of the target point, or without a start point (`writeArrowStart` false),
  today's start (`hero + dir × 18`) and base angle from the hero are kept (one fallback rule). Target
  selection, range, crit, damage, count, spread and the release time are unchanged (FR-010).
- **Release timing**: the release runs on the scene clock, before this frame's `Player.update`;
  the weapon sprite therefore holds last frame's drawn transform, i.e. the bow as currently on
  screen. The placement test checks the computed point against the drawn weapon transform
  (SC-003, both facings).
- **Arrow Storm** keeps `x: px, y: py` from the hero (FR-007).

## R6. Performance (FR-011, SC-004, SC-005)

- Nothing new is created per shot, hit or frame: the look switch, `setCircle`, the narrow phase
  (numbers and one member scratch point) and `HitSparkSystem.play/update` allocate nothing;
  `ProjectileAttack` keeps a member scratch point for the start.
- The broad-phase circle grows from 5 px to 18 px for bow and storm arrows only, so
  Arcade's tree query returns more candidate pairs; each extra pair costs one early-out narrow
  test (a dozen multiplications). Measured with the dev timings panel and the dev crowd spawn
  (3,000) against the previous build (SC-005, quickstart §4). If over 2%, the first lever is a
  smaller `ARROW_LENGTH_PX`.
- Existing per-cast allocation in Arrow Storm (three `delayedCall`s with closures per skill use,
  seconds apart) is not per shot, hit or frame and is out of scope; not changed.

## R7. Hit sparks (FR-008, FR-009, FR-012, FR-013)

- **Decision**: a new `HitSparkSystem` (`src/game/systems/HitSparkSystem.ts`), built like 018's
  halo pool: `SPARK_POOL_SIZE = 32` sprites of frame `blood/0` created once in the constructor
  (RunScene `create`, after the lightning system), hidden; playing entries kept in the first
  `count` slots of the array with swap-remove on release.
- `play(x, y, dirX, dirY)`: no free sprite → false (skipped). Otherwise position (x, y), origin
  `SPARK_ORIGIN` (0.5, 0.52: the burst point, R1), rotation `atan2(dirY, dirX) −
  SPARK_SPRAY_ANGLE_RAD` (−2.57 rad, R1) so the spray points along the flight, scale
  `SPARK_SIZE_PX / sourceWidth` (`SPARK_SIZE_PX = 80` at the start, halved to 40 after the play test (T020); the 496-px source square on screen; the
  final burst is then ≈ 23×29 px), frame 0, alpha 1, visible.
- `update(deltaMs)`: frame = `floor(elapsedMs × SPARK_FPS / 1000)`, `SPARK_FPS = 30` → 8 frames
  in 267 ms (FR-008: 250–300 ms); alpha falls linearly to 0 over the last frame; then released.
  Zero delta changes nothing. `clear()` frees all.
- **Hit point**: the contact point from the narrow phase (the point of the drawn arrow closest
  to the enemy's centre: the arrow's head when it enters an enemy head-on).
- **Clock**: same as 018's lightning: `update(effectiveDelta)` in the normal branch,
  `update(delta)` in the dying and victory-collect branches, `clear()` in `shutdown()` and in
  `endRun` on every path except death (where the dying branch lets sparks finish).
- **Who sparks**: only projectiles with look `"arrow"`, only on a counted hit of an enemy or a
  boss (not on a shield block, which keeps its own block spark; not on a broad-phase-only
  overlap). Played after the damage is applied and before nothing else depends on it, so a
  skipped spark changes nothing (FR-012).
- **Depth**: `SPARK_DEPTH = 9` (above enemies and arrows, under the hero at 10 and the damage
  numbers at 22).

## R8. One more effect system, no generic pool

`HitSparkSystem` repeats the halo pool's 30-line pattern (fixed array, active count,
swap-remove, elapsed stepping). A shared generic "frame effect pool" would serve two users with
different per-entry state (anchored beams vs. rotated one-shot sprites); per 018's rule ("no
generic effect framework until a second effect needs it") this is the second user, but the shared
part is too small to earn an abstraction (Principle VI). Revisit when a third effect arrives.

## R9. The effects build (FR-014 – FR-016)

- **Decision**: two new `EFFECTS` entries in `scripts/effect-art/config.ts`:
  - `{ key: "arrow", packFolder: "craftpix-341176-archer-chibi-2d-game-sprites", frameDir:
    "Archer_3/PNG/Vector Parts", frames: ["Arrow.png"], scale: 0.3 }` → frame `arrow/0`
    (96×38 source, trimmed to 96×24 at alpha > 0, ≈ 92×19 solid; ≈ 2.7× the on-screen length).
  - `{ key: "blood", packFolder: "craftpix-net-538115-blood-splash-sprite-effects-asset-pack",
    frameDir: "PNG/9", frames: ["1.png", …, "8.png"], scale: 0.35 }` → `blood/0` … `blood/7`
    (174×174 source, ≈ 2.2× the on-screen size).
  - `lightning` unchanged (0.7).
- **Per-effect scale**: `build.ts` today refuses effects with different scales because it writes
  one informational `meta.scale`. Phaser's JSON-hash parser does not read `meta.scale` (verified:
  `textures/parsers/JSONHash.js` only reads frames and `scale9Borders`), and the game sizes every
  effect from its own tuning values. The rule is dropped and the meta scale is written as 1
  (frames carry their own build scale). Lightning frames are resized exactly as before; the page
  is repacked, so the committed WebP/JSON change.
- **Budget**: today ≈ 55.5 KB (54,394 B WebP + the gzipped JSON). Expected after: well under 100 KB (9 small frames
  added); the page may grow from 512×512 to 1024×512 (≤ 2048 limit). Measured at
  implementation; over budget → lower the arrow/blood scales.
- **SOURCES.md**: adds both packs (names, CraftPix ids 341176 and 538115, files used, frames,
  scales, the font note for 538115, licence link and terms as today).

## R10. Frame names in the game

`src/game/effects/effectAssets.ts` gains `ARROW_FRAME = "arrow/0"` and
`BLOOD_FRAMES = ["blood/0", …, "blood/7"]` (built once from `SPARK_FRAME_COUNT`), next to
`LIGHTNING_FRAMES`. `ProjectilePool` reads the arrow frame's source and trimmed sizes once in its
constructor (the atlas is preloaded before `create()`, and the pool is built after the lightning
system) and hands them to every `Projectile`.

## R11. What does not change

Targeting (`nearestTarget` from the hero), crit roll order, damage, count, spread (14°), speed,
range/lifetime, pierce budgets, release delay (`BOW_KICK_TIMING.releaseMs`), Arrow Storm volleys
(3 × 12, 160 ms apart, pierce 2, 0.55× damage), Void Blink slow-down of projectiles, shield
blocks, damage numbers, skill-card shots (dot, tint, body). Hit counts differ only through the
arrow hitbox (FR-010a).

## R12. Tests (Principle III)

- `tests/unit/data/arrowHitbox.rules.spec.ts`: touch/miss at 0°, 45°, 90°, 135°, 30° and
  −120°; head-on, side graze within half width, beyond the tip, corner cases; contact point
  (head-on → tip; centre inside the rectangle → the centre).
- `tests/unit/entities/Projectile.spec.ts`: arrow look (texture/frame, origin, rotation, scale
  the same for crit and non-crit, no tint even when a tint is passed, body circle radius and offset, hit
  half sizes, direction kept); dot look unchanged (texture, scale default 1.35 on crit, tint,
  `setCircle(5, 0, 0)` when switching back); no texture switch when the look repeats.
- `tests/unit/systems/HitSparkSystem.spec.ts`: objects created only in the constructor (1,000
  plays and updates add none, SC-004); skip when full; rotation/origin/scale; frame stepping and
  last-frame fade; zero delta freezes; `clear()` frees all.
- `tests/unit/game/RunSceneProjectileHit.spec.ts` (prototype probes): arrow broad-only overlap →
  no damage, `hitSprites` untouched; arrow touch → damage, one spark at the contact along the
  flight; boss hit sparks; dot hit → no narrow phase, no spark; shield block → no spark; pierce
  hits each enemy once with a spark each; spark pool full → damage, number, kill still happen.
- `ProjectileAttack.spec.ts`: `look: "arrow"`, no tint/scale; start at `writeArrowStart` and
  base angle from it to the target; fallback start and angle; multi-shot fan around it; release
  time, damage, crit unchanged. `SpecialSkillSystem.spec.ts`: storm arrows `look: "arrow"`, no
  tint, from the hero. `CombatSystem.spec.ts`: skill-card shots pass no `"arrow"` look.
- Hero: `weaponArtConfig.spec.ts` (bow has `arrowStart` inside its opaque box; sword/staff have
  none), `heroRig.spec.ts` / `playerHero.spec.ts` (`writeArrowStart` for both facings, false
  without the point or weapon).
- RunScene clock/clear: `RunSceneCapture.spec.ts` (sparks ticked with the effective delta),
  `runSceneDeath.spec.ts` (dying/victory ticks, clear on run end except death, clear in
  shutdown).
- Effects: `effectAssetsBudget.spec.ts` (frames `arrow/0`, `blood/0..7`, `lightning/0..5`;
  budget), `buildConfig.spec.ts` (three entries, unique keys, scales > 0, frame names).

## Decisions at the Phase B gate (user, 2026-11-01)

- **Q1 – crit arrow size**: all arrows are drawn at the same size (R3); spec FR-003 and US1
  scenario 3 updated.
- **Q2 – hit width**: exactly the drawn width (R4); spec FR-010a and SC-002 updated (SC-002 also
  names the bow start point as a reason hits may differ, plan review W3). After batch A the user
  accepted the atlas trim (96×24, about 1 px wider per side than the solid arrow) as the drawn width.
