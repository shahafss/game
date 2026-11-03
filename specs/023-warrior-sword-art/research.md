# Research: Fire Slash Art for the Sword's Basic Attack (feature 023)

Facts checked on 2026-11-02 against the code on `023-warrior-sword-art` (base commit f7002be, the
merge of feature 019) and the pack in `~/Downloads`.

## R1. The source frames (verified)

- `craftpix-net-837255-free-magic-slash-effects-asset-pack/Fire Slash/PNG/Fire Slash_Frame_01.png`
  … `_12.png`: 12 RGBA images, all 800×600, one shared canvas (the frames line up; no per-frame
  offsets needed, spec assumption confirmed). `license.txt` at the pack root holds only
  `https://craftpix.net/file-licenses/` (the CraftPix file licence, as the other packs). The pack
  has no readme or font credit.
- Opaque boxes (alpha > 0), x/y in source px:

  | Frame | Box x | Box y | Note |
  |-------|-------|-------|------|
  | 1 | 530–707 | 65–176 | thin streak, top right |
  | 2 | 358–703 | 65–187 | streak along the top |
  | 3 | 137–696 | 65–379 | curls down the left side |
  | 4 | 123–647 | 62–555 | peak: full crescent |
  | 5 | 123–508 | 76–555 | body, the top trail thins |
  | 6 | 123–464 | 87–555 | |
  | 7 | 105–435 | 101–564 | breaking into embers |
  | 8 | 98–430 | 117–562 | |
  | 9 | 100–416 | 143–537 | one ember streak left |
  | 10 | 299–397 | 429–521 | |
  | 11 | 317–380 | 447–505 | |
  | 12 | 328–369 | 457–496 | last ember |

- **Shape**: a crescent whose outer edge bulges left (−x). Its curvature centre (circle fit to the
  outer edge of frames 2–8) is about (431, 335); the outer edge lies 230–330 px from it. Seen from
  there the art covers about 200° (it is a hook, not a 90° arc); the alpha mass of frames 3–6 is
  centred on −x (mean direction 180°).
- **Sweep direction**: the frames run top right → along the top → down the left → bottom
  (frames 1 → 4 → 9). Around the centre the angle (y down) decreases: the art sweeps
  **counter-clockwise on screen**. The sweep starts on the upper side of the forward direction and
  ends on the lower side.
- **Fit point (the wedge apex = the hero)**: the further right the apex is put inside the crescent,
  the narrower the art looks from it. Alpha mass of frames 3–6 measured from candidate apexes on
  y = 335 (angles relative to −x, positive = toward the top, i.e. the sweep's start side):

  | Apex (source px) | 10–90 % of the mass | 5–95 % | Radius holding 90 % of the mass |
  |------------------|---------------------|--------|---------------------------------|
  | (431, 335) | −49° … +82° | −55° … +102° | 278 |
  | (480, 335) | −39° … +69° | −43° … +90° | 315 |
  | (530, 335) | −32° … +58° (90°) | −35° … +78° | 362 |
  | (580, 335) | −27° … +49° | −30° … +67° | 410 |

  **Decision (start values)**: apex (530, 335), i.e. sprite origin (0.6625, 0.558); the 10–90 %
  mass span there is exactly 90° and is centred 13° toward the start side, so the art's forward
  direction is 180° + 13° = 193° (3.37 rad, y down: left and slightly up); the radius that holds
  90 % of the mass, 362 px = 0.4525 of the frame width, is mapped to the attack's reach. The
  per-frame spread is uneven (plan review, re-measured per frame): frame 1 lies 83°–112° toward
  the start side (38°–67° past the wedge's start edge, about beside the hero) and frame 2's median
  is at +67°, so for the first 50 ms the build-up streak is drawn mostly outside the hit wedge;
  frames 7–12 sit at about −50° (just past the end edge) and frames 7–9 reach up to 417 source px
  (about 15 % past the reach). Frames 3–6, the peak, lie over the wedge. This is more than "a
  slight overhang" at the very start. **User decision Q2 (Phase B gate, 2026-11-02): keep all 12
  frames; frames 1–2 read as the swing's build-up; the fit is tuned by eye in the game
  (quickstart §3).** All four numbers are tuning values.
- **Alternatives**: the curvature centre as apex (simplest, but the art spans about 130° of mass,
  far wider than the 90° wedge, so what is drawn would not match what is hit, FR-003); a
  non-uniform squash to force the span (distorts the art). Rejected.

## R2. Today's sword effect (verified)

- `MeleeCleave.execute` (`src/game/systems/attacks/MeleeCleave.ts`) resolves every hit at once
  (enemies, then bosses), then calls `playSweepVfx`, then `player.playAttack(aim.y)`, then the
  kill callbacks. `playSweepVfx` creates a `Graphics` (slice fill + arc stroke, depth 12) and a
  tween per attack: for the sword, hidden for `SWORD_SLASH_TIMING.windUpMs` (40 ms), then fades
  and grows over `slashMs + recoverMs` (180 ms), destroyed on complete; for the fist at once,
  220 ms. That per-attack object and tween is what FR-011 removes for the sword.
- The swing (`WeaponSwing`) rotates the sword `0 → −0.3 → +1.1 → 0` rad over
  `SWORD_SLASH_TIMING` (40 / 60 / 120 ms). In the art as drawn (facing right) a positive rotation
  is **clockwise on screen**; facing left, `HeroRig` mirrors the parts container
  (`parts.scaleX = −1`), so the sword then sweeps **counter-clockwise**.
- The facing (`HeroRig.facing`, private, `1 | −1`) is picked from the movement with a dead zone
  (`pickFacing`, `FACING_DEAD_ZONE = 0.2`); the aim (`Player.getAimDirection`) is the exact last
  movement direction. An aim mostly up or down keeps the previous facing.
- `BASIC_ATTACK_CONFIG.sword`: range 90, arc 90°, cooldown 700 ms (÷ attack speed), knockback
  24 px. The Warrior + sword synergy (`HeroWeaponSynergy.ts`) multiplies the range by 1.3, so the
  Warrior, the normal sword holder, attacks at **117 px**; the slash fit reads `stats.range`, so it
  follows. Hits are gated on the target's sprite centre; one at distance² < 1 is hit without the
  angle check.

## R3. The slash system (FR-001 – FR-006, FR-011 – FR-013)

- **Decision**: a new `SwordSlashSystem` (`src/game/systems/SwordSlashSystem.ts`), built like 019's
  `HitSparkSystem`: `SLASH_POOL_SIZE = 4` sprites of `EFFECTS_ATLAS_KEY` / `SLASH_FRAMES[0]`
  created once in the constructor (RunScene `create`, right after `HitSparkSystem`), origin
  `SLASH_ORIGIN_X/Y`, depth `SLASH_DEPTH`, hidden and inactive; playing entries in the first
  `count` slots with swap-remove on release; frames stepped on the delta RunScene passes (no
  Phaser animations, no tweens), so slashes freeze when paused and follow the game speed.
- `play(anchor, aimX, aimY, facing, range, arcDeg)`: no free entry → false (skipped). Otherwise
  the placement (R4) is written into the sprite (rotation, scale x/y), frame 0, the anchor kept,
  `elapsedMs = −SWORD_SLASH_TIMING.windUpMs`, the sprite **hidden** until the elapsed time reaches
  0 (FR-006: it first shows when the sword starts to slash).
- `update(deltaMs)`: `elapsedMs += deltaMs`; while < 0 nothing shows; at ≥ 0 visible, frame =
  `floor(elapsedMs × SLASH_FPS / 1000)` (set only when it changes); at ≥ `SLASH_FRAME_COUNT ×
  1000 / SLASH_FPS` (12 at 40 fps = 300 ms) released. No alpha fade: the art fades itself
  (frames 10–12 are tiny embers). Zero delta changes nothing. `clear()` frees all.
- **Pool size**: a slash lives 40 + 300 = 340 ms of game time. Even at an attack speed of 4
  (cooldown 700 / 4 = 175 ms, beyond what hero levels and run bonuses reach today) at most 2
  overlap; 4 leaves room. A new slash never
  cuts an old one short (spec edge case); a full pool skips the new one (FR-012).
- **Anchor**: the slash follows the hero while it plays: the entry keeps a reference to the
  hero's container (`{ readonly x: number; readonly y: number }`, `Player.container`) and copies
  its position on every update (no allocation). The aim, facing, range and arc are fixed at the
  attack. A slash fixed at the attack point would trail behind a hero that keeps walking during
  its 340 ms, detached from the swinging sword.
- **Clock (open question for the user)**: the slash is stepped on the game delta as spec FR-013
  and US2 scenario 3 require, but the sword swing (`WeaponSwing`) runs on scene tweens. Tweens do
  follow the dev game speed (`applyDebugSpeed` sets `tweens.timeScale`), so there both stay in
  step; they do not follow Void Blink's slow motion (`specialSkills.timeScale` 0.2, applied only
  to `effectiveDelta`). So only a hero holding a sword while using Void Blink (the Mage's skill)
  would see the slash start later (200 ms instead of 40) and last 1.5 s instead of 300 ms while
  the swing still takes 220 ms (today's wedge, a scene tween too, never drifts). **User decision
  Q1 (Phase B gate, 2026-11-02): the slash follows the game clock as specified (accepted drift
  from the swing during Void Blink).**
- **Alternatives**: one sprite per attack with a Phaser animation (creates objects and timers per
  attack, FR-011); a generic effect pool shared with `HitSparkSystem` (different per-entry state:
  anchor, delayed start, two-axis scale; 019 R8's rule: revisit at the third effect, but the shared
  part is still about 30 lines; Principle VI). Rejected.

## R4. Placement: turn, mirror and fit (FR-003, FR-004, SC-003)

- **Decision**: a pure helper `writeSlashPlacement(aimX, aimY, facing, range, arcDeg,
  sourceWidth, out)` in `src/data/swordSlash.rules.ts` (Principle IX: the placement is a rule the
  test can check without Phaser). It writes `out.rotation`, `out.scaleX`, `out.scaleY`.
- Let α = `atan2(aimY, aimX)`, F = `SLASH_FORWARD_ANGLE_RAD` (3.37, R1),
  s = `range / (SLASH_REACH_FRACTION × sourceWidth)` (`sourceWidth` = the atlas frame's
  `realWidth`, so the build scale never matters), k = `arcDeg / SLASH_ART_ARC_DEG` (90 / 90 = 1
  today; the across-axis factor that lets a later arc change widen or narrow the art; spec edge
  case "fit follows the attack's reach and arc").
  - **Facing right (1)**: the sword sweeps clockwise, the art counter-clockwise, so the art is
    mirrored across its forward axis: `scaleY = −s × k`, `rotation = α + F`.
  - **Facing left (−1)**: the sword sweeps counter-clockwise, as the art: `scaleY = s × k`,
    `rotation = α − F`.
  - `scaleX = s` in both.
  - Check: a source direction β becomes `rotation + β` unmirrored and `rotation − β` mirrored, so
    the forward F lands on α in both, and the sweep's sense flips only when mirrored.
- **Mirroring with a negative `scaleY`**, not `flipY`: a negative scale mirrors about the sprite's
  origin (the apex) in every Phaser renderer, which is what the fit needs; the trimmed atlas frame
  keeps the origin in source-frame terms (as 019's splash origin).
- **Why the facing and not the aim's x sign**: the held sword's sweep sense follows the rig's
  facing (R2); with an aim straight up or down the facing is whatever it was, and so is the sword's
  sweep. `HeroRig.getFacing()` and `Player.getFacing()` expose it (read-only, allocation-free).
- **Start values**: origin (0.6625, 0.558), F = 3.37 rad, reach fraction 0.4525, art arc 90°.
  For the Warrior (range 117 px with the synergy, R2) the 800-px source frame is drawn
  117 / 0.4525 ≈ 259 px wide and the peak frame (4) about 169×159 px; at the base range 90 it is
  199 px and about 130×123 px. Tuned by eye with the user (quickstart §3).

## R5. Timing (FR-006, FR-007, SC-004)

- `SLASH_FPS = 40` (tuning value), `SLASH_FRAME_COUNT = 12` → 300 ms. The start delay is
  `SWORD_SLASH_TIMING.windUpMs`, the same value `WeaponSwing` uses, imported by
  `SwordSlashSystem` (it moves there from `MeleeCleave`). The whole slash ends 340 ms after the
  attack, 120 ms after the swing (220 ms), well before the next attack at the base cooldown.
- Damage, crits, knockback and the swing stay exactly where and when they are today (at once in
  `execute`).

## R6. Hit splash for sword hits (FR-008, FR-009, FR-012)

- **Decision**: `MeleeCleave` gets the scene's `HitSparkSystem` through the attack context (a
  narrow `HitSplashEffects` seam with `play(x, y, dirX, dirY): boolean`, as 018's
  `LightningEffects`), and plays one splash for each enemy and boss it damages, **after** that
  target's damage is applied, at the target's sprite position (where its damage number shows),
  spraying along the unit vector from the hero to it (`dx × invLen, dy × invLen`, already
  computed for the angle gate). A target at distance² < 1 uses the aim direction. The result is
  ignored, so a full pool changes nothing else (FR-012). Only for the sword: the fist plays none
  (FR-009).
- `HitSparkSystem` itself is unchanged (same art, size, speed, pool of 32).
- **Pool**: one hero holds one weapon, so sword hits cannot starve the bow's splashes. A swing into
  a dense crowd can hit more than 32 at once; the extra splashes are skipped (spec US3
  scenario 3). No pool change (spec assumption).

## R7. The effects build (FR-014 – FR-016, SC-007)

- **Decision**: one new `EFFECTS` entry: `{ key: "slash", packFolder:
  "craftpix-net-837255-free-magic-slash-effects-asset-pack", frameDir: "Fire Slash/PNG", frames:
  ["Fire Slash_Frame_01.png", …, "Fire Slash_Frame_12.png"], scale: 0.5 }` → `slash/0` …
  `slash/11`. File and folder names contain spaces and are used as is (019 did the same with
  `Vector Parts`). The build code (per-effect scale, trim, pack, budget) is unchanged.
- **Scale**: 0.5 gives 400×300 source frames, about 1.55× the Warrior's drawn size (259 px,
  R4; 2× at the base range), close to the arrow (2.7×) and the splash (2.2×). The plan review's
  rough per-frame WebP estimate: about 103 KB for the 12 frames at 0.5 (about 178 KB in total),
  about 76 KB at 0.4. Trimmed area at 0.5 ≈ 321,000 px² for the 12 frames (sum of
  the R1 boxes × 0.25), so the page grows from 512×512 to about 1024×1024 (≤ 2048 limit).
- **Budget**: today 74,034 B WebP + ≈ 0.9 KB gzipped JSON ≈ 75 KB of 256 KB. The 12 soft-edged
  frames are expected to add well under 150 KB; measured at implementation. Over budget → lower
  the slash scale to 0.4 (then about 1.6× the drawn size).
- **SOURCES.md**: adds the pack (name, CraftPix id 837255, `Fire Slash/PNG/Fire Slash_Frame_01.png`
  … `_12.png`, 12 frames, scale 0.5, licence link and terms as today; no font credit in this pack).

## R8. Frame names in the game

`src/game/effects/effectAssets.ts` gains `SLASH_FRAMES = ["slash/0", …, "slash/11"]`, built once
from `SLASH_FRAME_COUNT`, beside `BLOOD_FRAMES`. `SwordSlashSystem` reads `realWidth` of
`SLASH_FRAMES[0]` once in its constructor.

## R9. Performance (FR-011, SC-005, SC-006)

- Nothing new is created per attack, hit or frame: the slash pool and the splash pool are built in
  `create()`; `play`, `update`, `clear` and `writeSlashPlacement` allocate nothing (the placement
  writes into a member scratch object). The sword's per-attack `Graphics` and tween are gone.
- `MeleeCleave.execute` keeps today's small per-attack JS values that are not game objects
  (`getWorldPosition()` / `getAimDirection()` results and the two kill lists); they are not
  touched by this feature (SC-005 counts game objects, tweens and textures; same reading as 019
  R6 for Arrow Storm's timers).
- Up to 2–4 extra sprites drawn at once (about 130 px) and up to 32 splashes: negligible against
  3,000 enemies; measured with the dev timings panel (SC-006, quickstart §4). If over 2 %, lower
  the slash build scale first (smaller texture reads).

## R10. RunScene wiring

- Field `private swordSlashes: SwordSlashSystem | null = null`, always called as
  `this.swordSlashes?.`; built in `create()` right after `this.hitSparks`.
- `BasicAttackSystem` gets `slashes` and `hitSparks` in its context and forwards both into the
  `AttackContext` (as `lightning`).
- `update(effectiveDelta)` in the normal branch next to `hitSparks`; `update(delta)` in
  `updateDying` and `updateVictoryCollect`; `clear()` wherever `hitSparks?.clear()` is called
  (`endRun` on every path except a death with a Died clip, `shutdown()`), so nothing carries into
  the next run (FR-013).

## R11. What does not change

Targeting (reach, arc, aim along the last movement), the crit roll, damage, knockback, the boss
rules, cooldown, damage numbers, the sword swing (`WeaponSwing`, `SWORD_SLASH_TIMING` values), the
fist's drawn arc and its timing, Titan's Cleave's ring, `HitSparkSystem`, other weapons.

## R12. Tests (Principle III)

- `tests/unit/data/swordSlash.rules.spec.ts`: for aims 0°, 45°, 90°, 180°, −135°, 20° in both
  facings: the art's forward (F) maps onto the aim; the sweep sense (sign of the cross product of
  the mapped start-side and end-side directions F + 60° and F − 40°) is clockwise when facing
  right and counter-clockwise when facing left; `|scaleX|` is `range / (fraction × width)`;
  `scaleY` is `∓ scaleX × arcDeg / SLASH_ART_ARC_DEG` (negative facing right); doubling the range
  doubles both scales; a 120° arc widens only `scaleY`.
- `tests/unit/systems/SwordSlashSystem.spec.ts`: objects created only in the constructor (1,000
  plays and updates add none, SC-005); origin, depth, frame 0, hidden at set-up; a play stays
  hidden until `windUpMs` has passed, then shows frame 0, steps the 12 frames at 40 fps and is
  freed 300 ms (± one frame) after showing (SC-004); zero delta freezes; position follows the
  anchor; placement from the rule (rotation, signed scale) in both facings; skip when full (4 at
  once); a new play does not cut an old one; `clear()` frees all.
- `tests/unit/systems/attacks/MeleeCleave.spec.ts`: sword → `slashes.play(player.container,
  aimX, aimY, facing, range, arcDeg)` once (with a synergy-raised `stats.range` of 117 passed
  through) and no `scene.add.graphics` / no tween; the fist keeps
  its graphics and 220 ms tween and plays no slash and no splash; one splash per damaged enemy and
  boss at its position along the unit vector from the hero; an enemy on the hero's position
  sprays along the aim; no hit → no splash; `play` returning false changes no damage, kill or
  number; no `slashes`/`hitSparks` in the context → no error; damage/knockback/crit/aim tests
  stay green. The T054 test that encodes the sword's drawn arc tween is replaced (reason "feature
  023: the sword's drawn arc is replaced by the pooled fire slash"); the fist's T054 test stays.
- `BasicAttackSystem.spec.ts`: `slashes` and `hitSparks` are forwarded into the attack context.
- `heroRig.spec.ts` / `playerHero.spec.ts`: `getFacing()` is 1 at start, −1 after moving left,
  kept for a vertical move.
- RunScene clock/clear: `RunSceneCapture.spec.ts` (slashes ticked with the effective delta),
  `runSceneDeath.spec.ts` (dying/victory ticks, clear on run end except death, clear in
  shutdown).
- Effects: `buildConfig.spec.ts` (four entries, the slash entry), `effectAssetsBudget.spec.ts`
  (frames `slash/0..11` added; budget), `tests/unit/game/effectAssets.spec.ts` (`SLASH_FRAMES`),
  `tests/unit/data/effectArtConfig.spec.ts` (12 frames at `SLASH_FPS` last 250–350 ms; pool ≥ 2).

## Decisions at the Phase B gate (user, 2026-11-02)

- **Q1 – clock**: the slash follows the game clock (spec FR-013, US2 scenario 3 unchanged); with a
  sword held during Void Blink it slows with the world while the swing does not (R3). The dev
  game speed scales both (tweens follow `applyDebugSpeed`), so no drift there.
- **Q2 – frames 1–2**: all 12 frames play (FR-001 unchanged); the build-up streak beside the hero
  is accepted, judged again by eye with the start values (R1; preview
  `specs/023-warrior-sword-art/fit-preview.png`).
