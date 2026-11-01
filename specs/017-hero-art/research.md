# Research: Hero Art for the Warrior, Archer and Mage (feature 017)

All facts below were checked on 2026-10-31 against the raw packs in `~/Downloads` and the code on
branch `017-hero-art` (base: `dev` at 926e4ac). The design decisions themselves were agreed with
the user before Phase A (spec Input); this file records how they are built and the facts the
build depends on.

> **Art source change (Phase C, 2026-10-31; spec Clarifications "Phase C, art source change")**:
> the CraftPix 4-Direction packs are replaced by three CraftPix chibi packs in a 3/4 view facing
> right (research **R19**). R19 supersedes, where they conflict: R1 (pack facts), R4 (slots and
> derived clothes), R5 (clip set and lengths; the encoding and 15 fps stay), R6 (holding hand per
> direction), R7 (looks), R9's atlas contents and scales (format, page size and stop rule stay),
> R10's direction rule (sprites placed on frame change, hit flash and units stay), R11's armor
> parts (the knockout copy design stays), R12's "Front" (the lobby draws the right-facing view),
> R13's clip length (Dying 500 ms; the flow stays), R14's comparison targets, R15's face maps,
> R17's per-direction overrides and layers. **R18 was never approved and is rejected** (kept only
> as history); its facing rule and the hitbox fix are taken over by R19. R2, R3, R8 and R16 are
> unchanged.

## R1. Pack layout and rig facts (verified)

- Each pack: `<Hero>_animations/<Dir>/Vector Parts/Animations.scml` (Spriter r11, one entity per
  file), `<Hero>_animations/<Dir>/PNG Sequences/<Hero>_clothes_1|2|empty/<Anim>/*.png` (the
  pack's own 1100×1100 renders at 30 fps), `<Hero>_clothes_1|2/PNG/<Dir>/*.png` (the real outfit
  parts), `<Hero>_base/PNG/<Dir>/*.png` (base body). `<Hero>` is `Warrior`, `Archer`, `Wizard`.
- Directions: `Front`, `Back`, `Left_Side`, `Right_Side`. Back has 7 animations (no
  `Idle Blinking`, no `Communication`); the others have 9.
- Animation lengths (ms): Idle 1000, Idle Blinking 1000, Walk 1000, Run 500, Died 1000,
  Attack_1 500. `interval="33"` (30 fps). No `looping="false"` attribute: the bake decides looping
  (Died plays once).
- Base parts (`Body`, `Head`, `Face_01`…`Face_10`, `Left/Right_Arm`, `Left/Right_Hand`,
  `Left/Right_Leg`) are byte-identical across the three packs (md5 checked for Front Face_01,
  Face_02, Head, Body). Faces are 10 shared expressions, not per-hero faces.
- Front/Back object slots: Body, Head, Face, Left/Right Arm, Hand, Leg, HairMustacheBeard,
  Body_clothes, Left/Right_Arm_clothes, Left/Right_Hand_clothes, Left/Right_Shoes, Hat, Shiled,
  plus Sword, Slash in attacks and Ghost in Died. Side views have one arm and one hand
  (`Left_Arm`, `Left_Hand`) with `Arm_clothes` and `Hand_clothes`.
- Every clothes part has the same canvas size and centre pivot as its base partner (Hat and
  HairMustacheBeard 500×500 like Head; Body_clothes 400×400 like Body; arm, hand and shoe
  clothes 200×200 like Arm, Hand, Leg). `Sword.png` is 400×128 with pivot (0, 1) in the Warrior
  rig; the pivot is read per pack from the scml `<file>` entry, never assumed.
- Rig gaps the bake must fill: Front/Back `Idle`, `Hurt` and `Died` have no hand-clothes
  timelines; Front `Died` has no `Body` and no `Body_clothes` timeline (Back `Died` has both);
  no locomotion animation has a Sword timeline. Side-view base images are named `Left_Arm.png`
  and `Left_Hand.png` (slots `Arm` and `Hand`). The Wizard pack has no `HairMustacheBeard` in
  `Back` (the beard is not seen from behind). `Attack_1` on `Left_Side` has a second arm
  (`Left_Arm_000`, `Left_Hand_000`) that is not the base hand.
- The base body is about 545 rig units tall in the 1100 px frame (about 620 with a hat); the
  rig's origin is near the feet (leg bones at y ≈ 115, Body about 140 units above the origin).
- Face expressions are swapped by the rig through the Face timeline's file per key (Warrior
  Front: Idle Face_01; Idle Blinking Face_01→Face_02 at 900 ms; Walk Face_01, Face_02 at 900 ms;
  Run Face_08; Died Face_03).
- Spriter features used: bone hierarchy (8–9 bones), `spin` 0/−1 (and the default 1), object
  alpha `a` (0, 0.3, 0.8: the Ghost and fades), `gline` editor guides (ignored). All 18
  `curve_type` attributes (`cubic`, `bezier` c1–c4) sit on **mainline** keys, none on timeline
  keys (plan review round 2): the mainline key's curve remaps time between it and the next
  mainline key before the timeline keys are looked up (as Spriter runtimes do). Baked clips that
  use one: Died `Front` and `Left_Side` in all three packs (keys at 700 and 1000 ms, the Ghost's
  rise and fade). Looping clips wrap: Idle has mainline keys at 0 and 500 and interpolates back
  to key 0 at 1000. No events, sounds, variables, tags or character maps.
- `Archer_clothes_2/PNG/*/Hat.png` is fully transparent (the empty hat).
- Sizes: the Warrior pack alone is 494 MB; the three packs about 1.4 GB.

## R2. Bake = Spriter sampler written in TypeScript, run by Node directly

- **Decision**: `scripts/hero-art/` holds the build: `scml.ts` (a ~60-line XML reader for
  Spriter's attribute-only elements), `spriter.ts` (pure sampler: mainline key lookup, timeline
  key interpolation with Spriter's curve and spin rules, bone hierarchy composition, world
  transforms and z order), `atlas.ts` (trim + shelf packer, Phaser JSON-hash writer),
  `build.ts` (entry: reads the packs with `sharp`, writes outputs). Run with
  `node scripts/hero-art/build.ts` (Node 22.23 strips types natively; the repo pins Node 22
  through `.nvmrc`). An npm script `hero-art:build` wraps it.
- **Rationale**: the sampler is the riskiest code (interpolation maths); as plain TS it is unit
  tested by Vitest and type-checked by `vue-tsc -b` through `tsconfig.node.json`
  (`erasableSyntaxOnly`, `allowImportingTsExtensions` already set there; this feature adds
  `"strict": true`). No XML package is needed for a format this regular; no packer package for
  ~350 small rectangles.
- Node's type stripping cannot resolve `@/…` aliases or Vite `?url` imports, so `scripts/` uses
  only relative `import type` from `src/types/heroArt.ts` and relative `.ts` imports inside
  `scripts/hero-art/`. It keeps its own list of the images the looks need in
  `scripts/hero-art/config.ts`; the unit test "every look frame exists in both atlases" (T018)
  is the cross-check against `src/heroArt/looks.ts`.
- The input check (FR-004) is a pure function `checkPackInputs(env, exists)` in
  `scripts/hero-art/config.ts`, unit tested; `build.ts` calls it before any read or write.
- **Alternatives rejected**: `fast-xml-parser` / `maxrects-packer` (new dependencies without
  need, Principle VI); a runtime Spriter player in the game (parses XML on phones, larger, needs
  per-frame interpolation work; the spec fixes a baked table).

## R3. Image processing: `sharp` as a dev dependency

- **Decision**: add `sharp` to `devDependencies`. Used only by `scripts/hero-art/` (resize, trim,
  composite, PNG encode) and by the local comparison test.
- **Rationale**: Node has no image decoder or resampler; `sharp` is the standard, fast, prebuilt
  choice and ships its own types. It never reaches the client bundle (nothing under `src/`
  imports it). CI's `npm ci` installs its prebuilt binary; nothing in CI runs it.
- **Alternatives rejected**: `jimp` (pure JS, much slower on 1.4 GB of 1100 px PNGs, weaker
  resampling); external tools (ImageMagick, TexturePacker) the user would have to install.

## R4. Which parts the table holds: slots, with derived clothes

- **Decision**: the table is per **slot** (Body, Head, Face, Hair, Left/Right_Arm, Hand, Leg,
  Body_clothes, Left/Right_Arm_clothes, Left/Right_Hand_clothes, Left/Right_Shoes, Hat, Ghost;
  side views: Arm, Hand, Arm_clothes, Hand_clothes), not per image. The image a slot shows is
  chosen at run time from the look (R7). `HairMustacheBeard` is the `Hair` slot. `Shiled`,
  `Slash`, `Slash_2` are dropped. The weapon is not a slot of the table (R6).
- Where a clothes slot has no timeline in an animation (R1 gaps), the bake takes its partner's
  transform (Hat/Hair → Head, Body_clothes → Body, Arm_clothes → Arm, Hand_clothes → Hand,
  Shoes → Leg) and draws it directly above the partner. Where both exist the rig's own clothes
  timeline is used (they differ from the partner in most clips, e.g. side `Hand_clothes` is a
  constant 19.9° off `Hand`), and the bake prints one summary line per clip (count and largest
  offset), not one line per mismatch. A slot whose
  partner is also missing (Body_clothes in Front Died) stays hidden, as in the pack.
- **Rationale**: identical canvases and pivots (R1) make a clothes part an overlay of its
  partner; filling the gaps is what makes gloves visible in Idle and armor follow every frame.

## R5. Sampling, clip set and table encoding

- **Decision**: sample at 15 fps: Idle 15 frames, Walk 15, Run 8 (500 ms), Died 15 (plays once,
  ~1 s, holds the last frame), and Idle Blinking 15 for `Front` only (lobby). Per frame and slot:
  x, y (rig units, y down after conversion), angle (radians, clockwise-positive for Canvas and
  Phaser), scaleX, scaleY, alpha, draw order (0 = back; −1 = hidden), and the face expression
  index for the Face slot. Numbers rounded to 2 decimals (angles 3). Columnar flat arrays per
  clip (`x: number[]` of length frames × slots) to keep JSON small and lookups allocation-free.
  Each clip stores its own `durationMs` (the pack's length: Run is 500 ms for 8 frames, so the
  frame index is `floor(t / durationMs × frames)`, never `frames ÷ fps`).
- Each file carries, in rig units:
  - `anchor`: the Body slot's pivot at Idle Front frame 0 (the hero's chest). The run places every
    part at `(rig − anchor) × pxPerUnit`, so the container origin, the hitbox and the aura stay
    on the chest as today (the 13 px "chest/belt" hitbox of `Player.ts`).
  - Three boxes, relative to `anchor`, from **trimmed** image extents (each slot's largest
    trimmed image across looks):
    - `bounds`: everything (all clips, directions, slots, the Ghost included);
    - `armorBounds`: Body_clothes and the arm clothes over all clips and directions (sizes the
      armor glow copy, R11);
    - `frontIdleBounds`: `Front` Idle and Idle Blinking, all slots (the lobby fit and the
      portrait fit, R12/R17).
  - `heroHeight`: the height of the alpha-trimmed Idle Front frame 0 with base parts only (no
    gear), so the atlas scale does not depend on gear (≈ 545 units).
- **Rationale**: 15 fps halves the data against the pack's 30 fps and is plenty at 48 px;
  columnar arrays gzip well (estimate ≈ 30–40 KB gzipped per hero, inside the ~100 KB total).
- **Alternatives rejected**: storing every image's transform (repeats data per look);
  interpolating between baked frames at run time (extra work per frame for no visible gain).

## R6. The weapon: placed from the hand with a grip from Attack_1

> **Superseded in part by R17 (T017 check, 2026-10-31; the grip offsets, pivot, nudges and
> weapon-pack grip below no longer apply)**: the held image is the game's weapon art
> per weapon type, not the pack's `Sword`; the grip's position, angle and scale come from
> `WEAPON_ART`, and the bake keeps only the holding hand and `aboveHand`. The holding hand per
> direction, the swing and the bare-hands rule below still hold.

- **Decision**: the holding hand is fixed per direction in `scripts/hero-art/config.ts`
  (plan review C1, checked in all three packs' `Attack_1` mainline key 0): `Front` →
  `Right_Hand` (the Sword's bone is a sibling of the hand's bone under the same arm bone),
  `Back` → `Left_Hand` (the Sword's bone is a child of the hand's bone), `Left_Side` and
  `Right_Side` → `Hand` (the base `Left_Hand` timeline, never `Left_Hand_000`). The bake checks
  that the Sword's bone chain reaches the holding hand's bone or that bone's parent and fails
  with a message naming pack and direction if not. For each pack and direction it reads the
  Sword object in `Attack_1` at time 0 and stores its transform relative to the holding hand's
  world transform (`grip`: dx, dy, dAngle, scale, pivot, and whether it draws above or below the
  hand). Pivots are stored in screen convention (y from the top): Spriter's `pivot_y` counts from
  the bottom, so the bake stores `1 − pivot_y` (the Front/Back `Sword.png` pivot (0, 1) becomes
  (0, 0), the top-left corner; side views stay (0.5, 0.5)). At run
  time the weapon sprite = hand world transform ∘ grip ∘ swing offset. The grip comes from the
  **weapon's** pack (a bow always uses the Archer pack's grip), the hand from the **wearer's**
  rig. The grip can be nudged per pack and direction in `src/heroArt/config.ts` (prototype).
- Today's attack tweens (`PlayerAnimator.playWeaponAttack`: sword slash, bow kick, staff
  thrust, fist bump, 220 ms) move to a small `WeaponSwing` that tweens a plain offset object
  `{ x, y, rotation, scaleMul }` instead of the sprite; the offset's x is mirrored for
  `Left_Side`. The idle sway tween is dropped: the hand already moves with the Idle animation.
- With no weapon equipped nothing is drawn (bare hands); the fist swing still runs its timer.

## R7. Looks: gear → part images, in one pure module

- **Decision**: `src/heroArt/looks.ts`:
  - `PackId = "warrior" | "archer" | "wizard"`, `Outfit = 1 | 2`, `LookId = \`${PackId}${Outfit}\``.
  - `lookForItem(baseId, rarity)`: weapon → pack by `weaponType` (sword → warrior, bow → archer,
    staff → wizard; `none` → null; **superseded by R17**: weapon → `WeaponArtId` by `weaponType`); helmet/armor/gloves/boots → pack by catalog `theme` (plate →
    warrior, leather → archer, cloth → wizard); outfit 1 for common/uncommon/rare, 2 for
    epic/legendary; `leather_cap` → `archer1` always; amulet, ring, unknown base id → null.
  - `heroLooks(inventory, equipped)` → `{ weapon, helmet, armor, gloves, boots }` of
    `LookId | null` (the looks do not depend on the hero).
  - `SLOT_IMAGES`: which table slots each equip slot fills and which pack image each slot shows
    (helmet → Hat; armor → Body_clothes + Left/Right_Arm_clothes or Arm_clothes; gloves →
    Left/Right_Hand_clothes or Hand_clothes; boots → Left/Right_Shoes; weapon → not a slot image since R17).
  - `HERO_IDENTITY`: warrior → hair `warrior1`, archer → hair `archer2`, mage → hair `wizard1`
    (beard); a face map per hero (`Face_01` → chosen expression; identity by default) and each
    hero's rig file (warrior → Warrior pack, archer → Archer pack, mage → Wizard pack). Ghost
    image: the hero's own pack, outfit 1.
  - Atlas frame names: `${dir}/${group}/${image}` where `image` is the pack's file name without
    `.png`; groups `base`, `face`, `hair-<look>`, `<look>` (e.g. `Front/warrior2/Hat`,
    `Left_Side/base/Left_Hand`, `Front/face/Face_08`). Side-view slots map to images `Arm` →
    `Left_Arm`, `Hand` → `Left_Hand`, `Arm_clothes` → `Arm_clothes`, `Hand_clothes` →
    `Hand_clothes`; `Hair` → `HairMustacheBeard`. A hair image a direction lacks (Wizard
    `Back`) means the slot is hidden there.
- A look is data: adding a pack or recolour = new atlas frames + a `LookId` entry, no code
  change in Phaser or Vue (FR-017).
- **Rationale**: one module used by both sides (FR-023) keeps the run and the lobby identical
  and makes the 75 mapping cases one unit test.

## R8. Where the shared module lives: `src/heroArt/`, with its own guard

- **Decision**: a new folder `src/heroArt/` (looks, frame lookup, direction rule, placement
  maths, asset URLs); its tuning values live in `src/data/heroArt.config.ts` (R15). Types in `src/types/heroArt.ts`. It may import
  `@/types`, `@/data` and Vite asset URLs; it MUST NOT import `vue`, `@vue/*`, `phaser`,
  `@/game`, `@/components`, `@/composables`, `@/api`, or use browser globals. A new ESLint block
  enforces it and `tests/unit/ci/boundaryGuard.spec.ts` gets a case for it.
- **Rationale**: `src/data` is copied to the server by `server/scripts/sync-shared.mjs` and must
  have no asset imports; `src/heroArt` is client-only but shared by Phaser and Vue, the same
  standing as `src/styles/tokens` in Constitution I ("pure helpers with no Vue or Phaser
  dependency").

## R9. Atlases: trimmed WebP q90, Phaser JSON-hash, ≤ 2048 px

- **Decision** (user, plan review round 1): two atlases, each one page ≤ 2048×2048, **WebP at
  quality 90** (`sharp().webp({ quality: 90, alphaQuality: 100, effort: 6 })`), frames trimmed of
  transparent borders with `spriteSourceSize` / `sourceSize` so the pivot stays exact.
  - Run atlas: all 4 directions, parts at `RUN_SOURCE_SCALE` = 2 × `HERO_SCREEN_HEIGHT_PX` ÷
    `heroHeight` ≈ 2 × 48 ÷ 545 ≈ 0.18; the game draws them at `RUN_DRAW_SCALE` 0.5, so
    `pxPerUnit` = `RUN_SOURCE_SCALE` × 0.5 ≈ 0.09.
  - Lobby atlas: `Front` only, at `LOBBY_SOURCE_SCALE` = 2 × `LOBBY_HERO_HEIGHT_CSS_PX` ÷
    `heroHeight` ≈ 2 × 240 ÷ 545 ≈ 0.88.
  - Both scales are written into the atlas `meta.scale` and read by the run and the lobby (never
    hard-coded on either side).
  - Only images some look uses go in (the empty Archer 2 hat, shields, slashes, the placeholder
    `Vector Parts/clothes` images are left out). The script fails with a clear message if an
    atlas does not fit one page.
- **Measured** (2026-10-31, the real parts, Pillow, a simple shelf pack): lobby at 0.85 → PNG
  1,216 KB, WebP q90 319 KB; run at 0.17 → PNG 395 KB, WebP q90 148 KB. With ~100 KB of
  gzipped tables the total is ≈ 0.57 MB as WebP (≈ 1.7 MB as PNG, over budget).
- **Rationale**: one texture per side keeps the hero to one WebGL batch; JSON-hash is what
  `this.load.atlas` reads (the browser decodes WebP; iOS 14+ and every current browser support
  it) and is easy to read in Canvas 2D.
- **If the budget is still exceeded** after the first build: report the per-file sizes to the
  coordinator and stop; do not change quality or scale on your own (the user decides).
- Files (all generated, committed): `src/assets/heroes/run-atlas.webp|json`,
  `lobby-atlas.webp|json`, `warrior.rig.json`, `archer.rig.json`, `mage.rig.json`, plus the
  hand-written `src/assets/heroes/SOURCES.md` (packs and licence, FR-003).

## R10. Run rendering: one container, ~24 sprites, placed on frame change

- **Decision**: `src/game/entities/player/HeroRig.ts` creates one sprite per slot in the union of
  the four directions' slot lists, plus the weapon sprite, all from the run atlas, inside a
  child container `parts` of the Player container. The Player container's children are, bottom
  to top: the aura (feature 010, `addAt(0)`), the armor glow copy (R11), `parts`. Only `parts`
  is ever reordered, so the aura and the glow copy stay at the bottom. `update(deltaMs)` advances
  the clip time; only when the frame index, clip, direction or looks change does it write x, y,
  rotation, scale, alpha, visibility and the order of `parts` (through a preallocated index
  array; no `sort` allocation per frame). Hidden slots, slots the direction lacks and empty looks
  are `setVisible(false)`. The weapon is placed every frame (the swing tween moves it).
- Units: the rig file is in rig units; `HeroRig` converts with `pxPerUnit` = atlas
  `meta.scale` × `RUN_DRAW_SCALE` and the rig's `anchor`: screen = (rig − anchor) × pxPerUnit.
- No allocation on frame or direction changes: `HeroRig` holds precomputed frame-name tables,
  per direction × slot (rebuilt in `setLooks`) and per direction × face (built once); `update`
  never calls `frameNameFor` or builds a string.
  Sprite scale = rig scale × `RUN_DRAW_SCALE` (the atlas frame is already at the source scale).
  The swing offset (`WeaponSwing`) is in screen pixels and is applied after the conversion.
- A new run, and a resumed run, start `Front`, `Idle`.
- Direction (`pickDirection` in `src/heroArt/frames.ts`): side when |vx| > 1.2·|vy|,
  front/back when |vy| > 1.2·|vx|, otherwise keep the previous direction (a ±~6° dead zone on each
  side of 45°); a new run starts `Front`. Gameplay aim (`getAimDirection`, starts right) and the
  body offset (`heroBodyOffsetX`, follows horizontal facing) are untouched; the container is no
  longer flipped with `scaleX` (sides have their own art).
- Hit flash: the hero's sprites get `setTint(0xffffff).setTintMode(FILL)` for 100 ms and the
  container alpha 0.55 for 90 ms, as today (Phaser 4: `setTintFill` is deprecated). The glow
  copy is not tinted.
- **Rationale**: 15 fps data means at most 15 transform writes per second per sprite; at 60 fps
  three of four frames do no writes. All sprites share one texture and batch.

## R11. Glow on the new parts (run)

- **Decision**: `HeroItemGlow` keeps its contract (2 filters, rebuilt only when the step key
  changes, same colours, strengths, quality 6, distance 10, pulse tween) with new targets:
  - Weapon: the weapon sprite; Glow `scale` = 1 ÷ the weapon's **base** scale (the constant
    scale `HeroRig` gives the weapon before any swing; since R17 the weapon type's `heightPx` ÷ 256), never the
    live `scaleX`, which the staff pulse changes.
  - Armor: `armorGlowCopy`, a container of 3 copy sprites (body clothes + the two arm clothes;
    sides: body clothes + arm clothes) placed by `HeroRig` in the same call that places the
    hero's armor sprites. It sits behind all hero parts (just above the aura; since R19.11 directly below Head/Face) and its Glow uses
    `knockout = true`, so only the glow ring is drawn and no edge is drawn twice. A Container's
    filter area is centred on its origin, and the armor's box is lopsided around the anchor,
    so it is sized symmetrically from `armorBounds` in its constructor, before any filter is
    enabled: width `2 · max(|minX|, |maxX|) · pxPerUnit + 2 · glow distance`, height
    `2 · max(|minY|, |maxY|) · pxPerUnit + 2 · glow distance`. Empty armor or Died frames
    without body clothes hide copy sprites. The copy container is **visible only while an armor
    Glow is active** (`HeroItemGlow.apply` toggles it), so below +6 nothing extra is drawn and
    the hit flash's container alpha never shows an untinted copy.
- The Cypress probe (`upgrades.cy.ts` T020) keeps reading `player.weaponSprite` and
  `player.armorContainer`; both of its uses of the old `WEAPON_SPRITE_SCALE = 0.3` (the padding
  and the on-screen area check) read the weapon's base scale instead (exposed by `Player` as
  `weaponBaseScale`).

## R12. Lobby: Canvas 2D with the same table

- **Decision**:
  - `src/composables/useHeroArt.ts` loads the lobby atlas (Image) and its JSON plus the three
    rig files once per app (module-level promise), exposing `status` (`loading` | `ready` |
    `failed`) and the loaded data. Components never fetch directly.
  - `src/components/meta/heroCanvasDraw.ts`: pure drawing helpers taking a
    `CanvasRenderingContext2D`: draw one frame of a hero with looks (uses `src/heroArt` placement
    maths and the atlas trim data), and draw the glow layer.
  - `HeroRigCanvas.tsx` (Character screen): a canvas sized to its box × `devicePixelRatio`
    (capped at 3); a `requestAnimationFrame` loop that redraws only when the 15 fps frame index
    changes; plays `Front` Idle and every 3–6 s one Idle Blinking cycle (`Math.random` marked
    `// visual-only random`); stops the loop on unmount and while `document.hidden`. Root element
    data attributes: `data-hero`, `data-look-weapon|helmet|armor|gloves|boots` (look id or
    `none`), `data-glow-weapon`, `data-glow-armor` (glow step or absent). The CSS aura div (with
    `data-aura-step`) stays in `PaperDollView` behind the canvas.
  - Glow: an offscreen canvas per glowing item: draw the item's parts with
    `shadowColor = step.color`, `shadowBlur = step.outlineRem × rootFontPx × dpr`, then erase the
    parts' own pixels (`destination-out`), and draw this ring behind the hero (since R19.11: right below Head/Face). Its opacity pulses
    from `step.alphaMin` to 1 over `step.cssPulseSeconds` (static when null), same as the CSS
    outline of feature 010.
  - `HeroPortrait.tsx` (carousel): one canvas per hero card; draws `Front` Idle frame 0, the whole
    hero (`frontIdleBounds`, no crop since R17) when the hero's look key changes; no
    loop. Replaces the glyph `portrait` of `HERO_THEMES`. While loading, and after a failed load,
    the card keeps its portrait box size and shows the empty themed background (no glyph, no
    error).
  - The lobby converts rig units with the lobby atlas `meta.scale` and the rig's `anchor`, then
    fits `frontIdleBounds` into the canvas box. The portrait fits the whole
    `frontIdleBounds` too (R17: no crop); the Character screen box ends above the name label. The lobby atlas holds no
    Ghost (the lobby never plays Died).
- Removed: `HeroComposite`'s SVG body, `PaperDollPart.tsx` and its spec, and
  `getHeroItemGlowStyle` in tokens if nothing else uses it (Principle VI).
- **Rationale**: one hero on screen; Canvas 2D is cheap, crisp at any pixel ratio and needs no
  Phaser in Vue (Constitution I). Data attributes keep tests pixel-free (FR-026).

## R13. Death: fixed result, then the animation, then the screen

- **Decision**: at HP 0 `RunScene` calls `endRun(false)` as today (result, heartbeat stop,
  physics pause, `run:ended` emitted at once, so the end report and the "no resume after death"
  rule are exactly today's, FR-031). New: `run:ended` gains `deathAnimMs` (the Died clip length,
  1000; 0 for victory and quit; **500 since R19.7**). For a death, the queued `scene.pause()` is replaced by a dying
  phase: `update()` only advances the hero's Died clip (no input, no systems, `anims.pauseAll()`
  for the enemies' sprite cycles, resumed in `create`/`shutdown`), then pauses the scene.
  `RunResultModal` shows itself `deathAnimMs` after a `lastRunResult` with a new `seq` (the
  saving → saved change keeps its `seq` and must not restart the delay; a timer cleared on
  unmount). The Died clip advances on the raw frame `delta`, not `effectiveDelta` (a Blink's
  `timeScale` survives `specialSkills.disable()`). `useRunSync` stores `deathAnimMs` in `lastRunResult` (`revealDelayMs`).
- Dev command `cmd:debug-kill-hero` (DEV-gated) sets the hero's HP to 0 so E2E can test it.
- **Rationale**: the result is reported at the moment of death (no new loss window); the delay
  lives where the screen is. A hidden tab may let the timer run ahead of the animation; the
  screen then simply appears over a hero that is still falling.
- **Alternatives rejected**: delaying `run:ended` by 1 s (a reload in that second would resume
  the run from the last heartbeat with the hero alive, breaking FR-031); a second "death done"
  event (the screen could hang if the scene stops early).

## R14. Size budget and comparison checks

- Size: `tests/unit/heroArt/heroAssetsBudget.spec.ts` (default happy-dom environment; `tests/setup.ts` needs `window`) sums the WebP
  file sizes and the gzipped sizes (`node:zlib`) of the JSON files in `src/assets/heroes/` and
  fails above 1 MB (1,048,576 bytes); it also prints each file's share.
- Comparison: `tests/unit/heroArt/packComparison.spec.ts` runs only when `HERO_PACKS_DIR` is set
  (`describe.skipIf`), so CI skips it. Two checks, frames at 0, ⅓ and ⅔ of each clip, rendered
  at 256 px with `sharp`, compared with the pack's own frame at the same time (alpha-mask IoU ≥
  0.95, mean colour difference inside the mask ≤ 12/255):
  1. **Shipped tables**: the base slots (Body, Head, Face, arms, hands, legs) drawn from the
     committed `*.rig.json` with the raw base images, against the pack's
     `PNG Sequences/<Hero>_clothes_empty/` frames (base body only). This checks what ships:
     sampling, 15 fps frame choice, rounding, order, anchor.
  2. **Sampler with all objects**: the full rig (shield and the rig's own clothes timelines
     included) with the raw outfit-1 parts, against `PNG Sequences/<Hero>_clothes_1/`.
  Side-by-side PNGs of any failure go to an `os.tmpdir()` folder printed in the output.

## R15. Prototype values (decided by eye, then recorded)

- `src/data/heroArt.config.ts` holds the tuning values (Constitution VI: configuration lives in
  `src/data`; the file is pure numbers and strings with `import type` from `@/types` only):
  `LOCOMOTION_CLIP` (`"Walk"` or `"Run"`), `HERO_FACE_MAPS` (each hero's face map),
  `WEAPON_ART` (per weapon type, R17; replaced `GRIP_NUDGES`), `BLINK_INTERVAL_MS`, `RUN_DRAW_SCALE`.
  `src/heroArt/looks.ts` reads the face maps from it. The build config (`scripts/hero-art/config.ts`) holds
  `HERO_SCREEN_HEIGHT_PX` (default 48) and `LOBBY_HERO_HEIGHT_CSS_PX` (default 240). The
  implementer builds with the defaults; the coordinator shows the user the hero in a dev run and
  on the Character screen at a checkpoint task, and the chosen values are written back into these
  files and this research entry.
- **Chosen 2026-10-31 (T017 check)**: `LOCOMOTION_CLIP = "Walk"`, `HERO_SCREEN_HEIGHT_PX = 48`,
  `HERO_FACE_MAPS` empty for all heroes (the pack's own face kept). Grips: replaced by R17's
  `WEAPON_ART`, values to be chosen at T039. Portrait crop: none (whole hero, R17).

## R16. Files this feature removes or empties

- `src/game/entities/player/PlayerLayers.ts` (shape layers, `tintForRarity`), the body part of
  `PlayerAnimator.ts` (becomes `WeaponSwing.ts`), the weapon PNG preload (`wpn_sword|bow|staff`;
  **restored by R17** for the held weapon) in `RunScene` and `WEAPON_TYPE_TEXTURE` in `Player.ts`, `PaperDollPart.tsx` and
  `tests/unit/components/PaperDollPart.spec.ts`, the glyph portraits in `HeroSelectCarousel`, the
  `console.log("[PaperDoll] …")` line. `src/assets/items/dex_*.png` stay (inventory tiles use
  them through `ITEM_IMAGES`).

## R17. Weapon art from the game, held in the hand (T017 check, 2026-10-31)

- **Decision** (user, spec Clarifications "Phase C, T017"): the hero holds the game's existing
  weapon PNGs (`src/assets/items/dex_sword.png`, `dex_bow.png`, `dex_staff.png`, 256×256, the
  pre-017 run weapons) instead of the packs' `Sword` images. The weapon look depends on the
  weapon type only: `WeaponArtId = "sword" | "bow" | "staff"`; rarity and theme do not change it.
- **Placement**: per weapon type a `WeaponArt` in `src/data/heroArt.config.ts` (`WEAPON_ART`,
  replaces `GRIP_NUDGES`): `handleX`, `handleY` (the handle point in the PNG, 0–1, used as the
  sprite origin), `angle` (radians added to the holding hand's world angle), `heightPx` (the
  weapon's on-screen height in the run, in game px; the lobby scales it with the hero), `dx`, `dy`
  (offset from the hand's pivot in game px, in the hand's frame). Optional per-direction
  overrides `byDirection[dir]`: `angle`, `dx`, `dy`, `aboveHand` (overrides the rig's), `flipX`
  (mirror the image, e.g. for Front). On `Left_Side` the weapon is mirrored (`scaleX` −1; the
  angle, `dx`, the swing's x **and the swing's rotation** negated), as the pre-017 container flip
  did. Defaults from the images: sword handle
  (0.29, 0.86), bow (0.48, 0.55), staff (0.27, 0.8); `angle` so the weapon points up and out;
  `heightPx` about 0.6 × the hero height. Values are re-judged by eye at a checkpoint (T039).
- `placeWeapon(rigFile, dir, direction, clip, frame, art, swing, mirror, pxPerUnit, out)`: hand
  world position and angle (as `placeSlot`) ∘ art ∘ swing. Units: `dx`, `dy`, `heightPx` and the
  swing are game px (run screen px); they are multiplied by `heroScale = pxPerUnit ÷
  rigFile.runPxPerUnit` (1 in the run; the fit ratio on the Character screen and in the
  portrait). `runPxPerUnit` is a new rig-file field the bake writes (`HERO_SCREEN_HEIGHT_PX ÷
  heroHeight`, the run's game px per rig unit), so client code needs no build constant.
  Sprite scale = `heightPx` ÷ 256 (the PNG height) × `heroScale` × `swing.scaleMul` (x × −1 when
  mirrored or `flipX`; both together cancel). No `drawScale` (the PNG is not a 2× atlas frame). No allocation.
- **Bake**: writes `runPxPerUnit` into each rig file; `WeaponGrip` keeps only `hand` and `aboveHand` (the z relation of the pack's Sword to
  the holding hand in `Attack_1` at time 0, still a good layering rule); `dx`, `dy`, `dAngle`,
  `scale`, `pivotX`, `pivotY` and the bone-chain check that served them are removed (dead data,
  Principle VI). The `Sword` images leave both atlases.
- **Run**: the weapon sprite uses the textures `wpn_sword|wpn_bow|wpn_staff` (RunScene preloads
  the three PNGs again, each only when not cached); `setLooks` switches the texture and origin.
  `aboveHand` comes from the **wearer's** rig (`grips[dir].aboveHand`) unless `byDirection`
  overrides it. `weaponBaseScale` becomes a getter on `HeroRig` and `Player`: the current weapon
  type's base scale (`heightPx ÷ 256`; changes with the weapon, never during a swing).
  `heroItemGlowKey` includes the weapon type while the weapon glows (`w:<type>:<step>|a:<step>`;
  still `""` when nothing glows; user answer: a type change rebuilds the outline), and `HeroItemGlow` reads `weaponBaseScale` through a getter at
  each rebuild (`Glow.scale = 1 ÷ weaponBaseScale`), never at construction. `Player` calls
  `setLooks` before the glow is applied, so the first glow already uses the right scale. The three PNGs (~85 KB)
  are outside `src/assets/heroes/` and the 1 MB budget, as before this feature.
- **Lobby**: `useHeroArt` also loads the three PNGs (`weaponImages`); `drawHeroFrame` draws the
  weapon image with `placeWeapon`. `HERO_ART_URLS.weapons` reuses `ITEM_IMAGES` from
  `src/assets/items/index.ts` (one list). The Character screen and the carousel portrait fit the
  union of `frontIdleBounds` and the held weapon's extent over the Front Idle frames (from
  `WEAPON_ART`), plus one fixed glow margin (the largest step's `outlineRem`; computed once per
  look change) (user answer: include the weapon; no crop; `PORTRAIT_CROP`
  and `box.cropRatio` removed). The Character screen's hero box ends above the name banner: the
  composite's bottom inset equals the banner height through one shared constant (today the
  banner is `position: absolute; bottom: 0` over the frame).
- **Data attributes**: `data-look-weapon` is `sword`, `bow`, `staff` or `none`.
- **Comparison (R14)**: the weapon is not compared; check 2 (sampler with raw pack parts) is
  unchanged because it draws from the raw packs.
- Confirmed at the same check (R15): `LOCOMOTION_CLIP = "Walk"`, `HERO_SCREEN_HEIGHT_PX = 48`,
  `HERO_FACE_MAPS` empty for all three heroes.
- **T039 weapon check (2026-10-31, spec Clarifications "Phase C, T039")**: the user rejected the
  first values. Changes (task T040):
  - Layer: `WeaponArt` (and `byDirection`) gains `layer?: "front" | "hand" | "back"`: `front` draws
    the weapon above every hero part, `back` below every part, `hand` (default) uses `aboveHand`
    against the holding hand. All three weapons use `front` in the `Front` view.
  - Size: `heightPx` ≈ 38 for sword and bow (0.8 × 48), ≈ 48 for the staff.
  - Hold: sword and bow diagonally across the front of the body, head up and out to the side
    (the reference image); staff upright next to the hero (its `angle` turns the PNG's diagonal
    to vertical, `dx` puts it beside the body). Exact values by eye with the user.
  - Swing (`WeaponSwing`, replaces the values moved from `PlayerAnimator`): sword = rotation only
    (wind-up and slash about the handle; x, y stay 0); bow = x 0 → about −4 px and back (no
    rotation, no y); staff = `scaleMul` 1 → about 1.15 and back (no x, no y); fist unchanged. The
    vertical aim lunge applies to the fist only.
  - Lobby fit: `WeaponArt` gains `opaque: { x0, y0, x1, y1 }` (0–1, the PNG's non-transparent box,
    measured once from the images); the fit uses those corners instead of the full square, so the
    hero is not shrunk by transparent padding (B7b review W1).

## R18. Front view only, mirrored to face the movement (T039 second check, 2026-10-31)

> **Rejected (2026-10-31, before approval)**: the user rejected the Front-only view and the
> 4-Direction packs; see R19. Not implemented (T041–T044 were never started and are withdrawn).

- **Decision** (user, spec Clarifications "Phase C, T039 second check"): like Survivor.io the hero is
  only ever drawn in the pack's `Front` view, in the run and the lobby. This supersedes the
  4-direction parts of R5, R6, R9, R10, R14 and R17 (`pickDirection`, the Back/side rigs and
  frames, the per-direction weapon overrides).
- **Facing**: `pickFacing(previous: 1 | -1, vx, vy): 1 | -1` in `src/heroArt/frames.ts` (pure):
  keeps `previous` unless `|vx| ≥ FACING_DEAD_ZONE × hypot(vx, vy)` (`FACING_DEAD_ZONE = 0.2`), then
  returns the sign of `vx` × `FACING_RIGHT_SIGN`; `FACING_RIGHT_SIGN` (1 or −1, in
  `src/data/heroArt.config.ts`) says whether the unmirrored art faces right, chosen by eye at
  T039. A new or resumed hero starts at 1 (unmirrored). Moving straight up or down and standing
  still keep the facing. `DIRECTION_DEAD_ZONE_RATIO` and `pickDirection` are removed.
- **Run**: `HeroRig` mirrors by setting `scaleX = facing` on its `parts` container and on
  `armorGlowCopy` (never on the Player container: the aura, hitbox and aim stay unchanged), so
  hero parts, weapon, swing and glow copy mirror together. Facing changes write only that one
  value. The weapon sprite is always the **last** child of `parts` (topmost; user answer); the
  `layer`, `aboveHand`, `byDirection` and `mirror` machinery is removed (dead code, Principle VI);
  `flipX` stays as a per-weapon field (not per direction): it mirrors the PNG and the swing, so at
  facing 1 the weapons look and swing as the user saw at the second check (all three `true`).
  **Hitbox fix (plan review C1)**: since T015 the Player container no longer flips, but
  `Player.move` still set `body.offset.x = heroBodyOffsetX(R, −1)` (26 px) when facing left, which
  moved the hitbox 26 px right; T043 stops changing the offset so the body stays centred. `placeWeapon(rigFile, dir, clip, frame, art, swing, pxPerUnit, out)` loses its
  `direction` and `mirror` parameters. Died plays with the current facing.
- **Bake and build**: only the `Front` rig is read and baked (the `Animations.scml` check and
  image list cover `Front` only); the rig file keeps `directions.Front` (`HeroDirection` narrows to
  `"Front"`), `grips.Front = { hand: "Right_Hand" }` (no `aboveHand`). The run atlas holds `Front`
  frames only, so it shrinks; the lobby atlas is unchanged. `armorBounds` and `bounds` are over
  `Front` only. The pack comparison (R14) runs on `Front` only. Rebuild with the same stop rule.
- **Weapon size**: `heightPx` about 1.3× the second prototype (sword and bow ≈ 50, staff ≈ 75),
  scaled evenly; final values by eye at T039. With the art unmirrored in the lobby and the run's
  facing-mirror coming from the container, the per-weapon `flipX` and `angle` set the look at
  facing 1; `FACING_RIGHT_SIGN`, the angles, sizes and `flipX` are judged at T039. The rig file
  `version` becomes 2 (format change).


## R19. Chibi 3/4 packs: art source change (Phase C, 2026-10-31)

Decision by the user (spec Clarifications "Phase C, art source change"). Facts checked on
2026-10-31 against the packs in `~/Downloads` with a Python XML scan and `sharp`.

### R19.1 Pack facts (verified)

- Packs (CraftPix file licence, as R1's): `craftpix-789901-armored-knight-chibi-2d-game-sprites`
  (characters `Medieval Knight`, `White Armored Knight`, `Templar Knight`),
  `craftpix-341176-archer-chibi-2d-game-sprites` (`Archer_1`, `Archer_2`, `Archer_3`),
  `craftpix-net-444508-shaman-chibi-character-sprites` (`Shaman_1`, `Shaman_2`, `Shaman_3`);
  about 100 MB each. Per character: `<pack>/<character>/PNG/Vector Parts/Animations.scml` plus
  its part PNGs, and `<pack>/<character>/PNG/PNG Sequences/<Animation>/*.png` (the pack's own
  900×900 renders at 30 fps, e.g. Dying = 15 frames for 500 ms).
- One view: a 3/4 view facing right. Spriter r11, one entity per file, 18 animations (Templar
  Knight: 17, **no `Idle Blinking`** in its rig or its `PNG Sequences`; plan review C2). Used:
  `Idle` 600 ms, `Idle Blinking` 600, `Walking` 800, `Running` 400, `Dying` 500. No `looping`
  attribute, **no `curve_type`** anywhere, `spin` 0 and −1 only, 8 bones, no character maps.
- Objects (timeline names): `Body`, `Head`, `Face 01` (the key's file switches between
  `Face 01|02|03.png`), `Left Arm`, `Right Arm`, `Left Hand`, `Right Hand`, `Left Leg`,
  `Right Leg`, plus the weapon objects (`Sword` + `SlashFX`; White Armored Knight `Weapon` +
  `SlashFX`; Archers `Bow` + `Arrow`), which are at alpha 0 in all five used clips. The bake maps
  slots from a **whitelist** of the 9 part timeline names and ignores every other timeline. `Left` is the far side (behind the body), `Right` the near side.
- **Every part's transform relative to its parent bone (x, y, angle, scale, pivot) is constant**
  across every key of the used clips each rig has (five; Templar four), in all nine rigs: all
  motion is in the bones.
- Each used clip has **one draw order** for all its mainline keys, the same in all five clips.
  Knight/Shaman, back to front: weapon/FX, Left Hand, Left Arm, Left Leg, Right Leg, Body, Head,
  Face, Right Hand, Right Arm. Archer: …, Body, Head, Arrow, Right Hand, Right Arm, Face.
- Files: pivot (0, 1) (Spriter: top-left), no object pivot overrides except on `Sword`. So
  every part is placed by its **top-left corner** (screen pivot (0, 0)), unlike the 4-Direction
  parts (centre): the run sprites and the lobby `drawImage` must use the placement's pivot as the
  origin (plan review C1).
  Canvases: Body 320², Arm/Hand/Leg 128² (Archer `Left Hand` 129×128), Face 320×240, Head 480²
  (Medieval, Templar, all Shamans) or 600² (White Armored, all Archers). Templar Knight has **no
  Face images and no Face timeline** (closed visor).
- Bone ids differ by pack (Head is on `bone_007` in Knight/Shaman, `bone_001` in Archer); a
  slot's bone is found through the object it carries, never by bone id.
- Within a pack the rigs are identical for Archer 1–3 and Shaman 1–3 (bone difference 0.00), except
  Templar Knight (no Face timeline). **Corrected at T047 (2026-10-31)**: White Armored Knight's
  animations are *not* the Medieval Knight's (largest bone difference Idle 4.6 units / 0.02 rad,
  Walking 14 / 0.24, Running 12 / 0.26, Dying 48 / 0.51); placements still match at Idle frame 0.
  User decision: keep one animation per hero; knight2 parts follow the warrior's (Medieval)
  animation and are judged by eye at T052. Across packs the layout is the
  same, with small differences (Archer `Body` local x 216 vs 224; head offsets follow the head
  canvas: 480 → (405, 258), 600 → (492, 321) Knight / (483, 343) Archer).
- Face numbering is the same in all eight face-bearing characters: 01 neutral (Idle, Walking,
  Running), 02 blink (Idle Blinking from 450 ms), 03 pain (Dying).
- 1 rig unit = 1 px of the 900 px render; every animation's box is `l="-475" t="-731"`, but the
  measured rig origin in the render is (475, 731) for the Knight pack and **(450, 750) for the
  Archer and Shaman packs** (best-fit on Idle frame 0, IoU ≥ 0.998; corrected at T047, user
  decision 2026-10-31: the comparison uses the measured origin per pack, R19.8).
- The Archer rig's rest pose differs a little from the Knight and Shaman rigs (Idle key 0: head
  bone 88.0° vs 90.7°, arm bones 255.5° vs 260.0°, Body x 216 vs 224), so a cross-pack part is
  drawn with that pose difference (e.g. an Archer head on the Knight tilts ≈ 2.7°). This follows
  from FR-011a and is judged by eye at T052; if rejected, the fallback is a per-pack rest-pose
  correction stored in `parts.json` (plan review W2). Trimmed height of Idle frame 0: Medieval Knight 542,
  Archer 1 536, Shaman 3 574 (the other characters 529–617).

### R19.2 Placing a part from any character: bone frames + per-image placement

- **Decision**: the part table stores, per slot and frame, the **bone frame** (the world
  transform of the slot's parent bone: x, y, angle, scaleX, scaleY) plus the object's alpha,
  order and face, sampled from the hero's own rig. A new generated file `parts.json` stores, per
  character and slot, the image's **placement** in its bone (local x, y, angle, scaleX, scaleY,
  pivot in screen convention, canvas w and h), read from that character's own rig at Idle key 0.
  A part is drawn at `composePart(boneFrame, placement)`, so a 600 px head or an Archer arm on the
  Knight rig sits exactly where its own rig puts it (FR-011a).
- `composePart` is one pure function in `src/heroArt/compose.ts` (Spriter's object composition,
  the same maths as `spriter.ts`: position = bone position + rotate(bone angle)(bone scale ⊙
  local position); angle = bone angle + local angle, mirrored when the bone scale's sign product
  is negative; scale = bone scale ⊙ local scale). It has only `import type` from
  `../types/heroArt.ts`, so the build script imports it by relative path (Node type stripping)
  and the client imports it normally: one formula, no drift (the only value import from `src/`
  into `scripts/`, an exception to R2 for this reason).
- The bake asserts the placement is constant across all keys of the clips the character's rig
  has (fails naming character and slot otherwise), and self-checks `composePart(boneFrame,
  ownPlacement)` against the sampler's object transform for every frame of the hero's own rig
  **on the unrounded bone frames** (within 0.01 rig units and 0.001 rad). The stored (rounded)
  frames are checked separately with a tolerance derived from the rounding: angles and scales
  are stored at **4 decimals** (positions 2), so with part offsets up to ~600 units the stored
  composition stays within 0.1 rig units and 0.0002 rad (plan review C3).
- `placeSlot` writes the transform of the part's **pivot point** (the placement's pivot, the
  top-left corner for these packs); the run sets each slot sprite's and armor-copy sprite's
  origin to `placement.pivotX, pivotY` in `setLooks`, and the lobby draws each image at its
  pivot, trim offsets included (plan review C1).
- **Alternatives rejected**: one baked table per character × hero (9 tables per hero, ~3× the
  data); a per-(hero, image) delta on the old per-part table (the same composition at run time,
  but the data then depends on the wearer and grows with heroes × images).

### R19.3 Identifiers and looks

- `PackId = "knight" | "archer" | "shaman"`; `Rank = 1 | 2 | 3`; `CharacterId = LookId =
  \`${PackId}${Rank}\``. Ranks follow the user's order, not the pack folder numbers:
  knight1 = Medieval Knight, knight2 = White Armored Knight, knight3 = Templar Knight;
  archer1–3 = Archer_1–3; shaman1 = Shaman_3, shaman2 = Shaman_1, shaman3 = Shaman_2 (the folder
  map lives in `scripts/hero-art/config.ts`).
- `lookForItem(baseId, rarity)`: weapons → `WeaponArtId` by weapon type (R17, unchanged);
  helmet/armor/gloves/boots → pack by theme (plate → knight, leather → archer, cloth → shaman),
  rank by rarity (common, uncommon → 1; rare → 2; epic, legendary → 3); amulet, ring, unknown →
  null. The `leather_cap` exception is gone (no empty hat in these packs).
- `RigSlot = Body | Head | Face | Left_Arm | Right_Arm | Left_Hand | Right_Hand | Left_Leg |
  Right_Leg` (9). Since a look list is code (`CHARACTER_IDS`, the folder map), a new look needs
  its id added there plus data and images, but no Phaser or Vue change (spec FR-017). Equip slot → rig slots: helmet → Head, Face; armor → Body, Left_Arm, Right_Arm;
  gloves → both hands; boots → both legs.
- `HERO_BASE_LOOK`: warrior → knight1, archer → archer1, mage → shaman1. An empty slot draws the
  base look's parts (not hidden). `heroLooks` still reports `null` for an empty slot, so
  `data-look-*` stays `none` for it.
- Face: the image of the **head's** look (`${look}/Face_0${n}`, n = the clip's face index 1–3);
  hidden when that look has no faces (knight3). `HERO_FACE_MAPS` and `FaceId` are removed.
- Atlas frame names: `${CharacterId}/${image}`, images `Body`, `Head`, `Left_Arm`, `Right_Arm`,
  `Left_Hand`, `Right_Hand`, `Left_Leg`, `Right_Leg`, `Face_01`–`Face_03` (spaces → `_`).

### R19.4 Clips, frames and facing

- `HeroClip` names stay (`Idle`, `Walk`, `Run`, `Died`, `IdleBlinking`); `config.ts` maps them to
  `Idle`, `Walking`, `Running`, `Dying`, `Idle Blinking`. At 15 fps: Idle 9 frames / 600 ms,
  IdleBlinking 9 / 600, Walk 12 / 800, Run 6 / 400. Looping clips sample frame i at
  `i × durationMs ÷ frames` (as R5). **Died** (non-looping) has 9 frames sampled at
  `i × 500 ÷ 8`, so its last frame is the pack's end pose; `frameAt` for a non-looping clip is
  `min(frames − 1, floor(t ÷ durationMs × (frames − 1)))`. `deathAnimMs` = 500.
- Facing (takes over R18's rule, without `FACING_RIGHT_SIGN` since the art faces right):
  `pickFacing(previous, vx, vy)` keeps `previous` unless `|vx| ≥ FACING_DEAD_ZONE × hypot(vx, vy)`
  (`FACING_DEAD_ZONE = 0.2`), then returns `sign(vx)`. Start = 1. The run sets `scaleX = facing`
  on `parts` and on `armorGlowCopy`, never on the Player container (aura, hitbox and aim stay).
  `HeroDirection`, `DirectionRig`, `pickDirection` and `DIRECTION_DEAD_ZONE_RATIO` are removed;
  the rig file holds `slots` and `clips` directly (`version: 3`).
- **Hitbox fix** (live since T015): `Player.move` stops changing `body.offset.x`;
  `configureHeroBody` sets offset 0 (centred, the value `heroBodyOffsetX(R, 1)` gave) and never
  changes it. `heroBodyOffsetX` is then removed from `src/data/crowdSeparation.rules.ts` with its
  tests (`crowdSeparation.spec.ts`; the server's shared copy follows through `sync-shared`), and
  `Player.facingX` goes too (plan review W5).

### R19.5 Atlases, scales and bounds

- Contents: for each of the 9 characters its Body, Head, both arms, hands and legs and its
  faces (none for knight3): about 95 images (was ~350). The packs' `Sword`, `Weapon`, `SlashFX`,
  `Bow`, `Arrow` are left out.
- One reference height for all heroes: `referenceHeight` = the largest of the three base
  characters' trimmed Idle frame-0 heights (Shaman 3, 574), so no hero is upscaled; the heroes'
  own art keeps their relative sizes (≈ 45–48 px). Run atlas source scale = 2 ×
  `HERO_SCREEN_HEIGHT_PX` ÷ `referenceHeight` ≈ 0.17; lobby = 2 × `LOBBY_HERO_HEIGHT_CSS_PX` ÷
  `referenceHeight` ≈ 0.84; `runPxPerUnit` = `HERO_SCREEN_HEIGHT_PX` ÷ `referenceHeight`, the
  same in all three rig files.
- Format (WebP q90, one page ≤ 2048, `meta.scale`) and the stop rule (over 1 MB or a page
  overflow → stop and report) are R9's. Expected well under 1 MB (fewer images than the measured
  0.57 MB set), not yet measured.
- Rig-file boxes, relative to `anchor` (the centre of the Body image's **full canvas** at Idle
  frame 0 of the hero's own look, not of its trimmed extent), from **trimmed** extents composed with `composePart`, over **all nine characters'**
  images for each slot (any look can be worn): `bounds` (all clips), `armorBounds` (Body and both
  arms, all clips), `idleBounds` (Idle and Idle Blinking; replaces `frontIdleBounds`, used by the
  lobby and portrait fit, so the framing does not jump between looks). `heroHeight` = the hero's
  own look's trimmed Idle frame-0 height.

### R19.6 The weapon

- Held from the **bone frame of the holding hand** (`WEAPON_HAND` in
  `src/data/heroArt.config.ts`, default `Right_Hand`, the near hand; chosen by eye), so the
  glove look does not move it. `placeWeapon(rig, clip, frame, art, swing, pxPerUnit, out)`:
  hand bone frame ∘ art (`dx`, `dy`, `angle`, `heightPx`, `flipX`) ∘ swing. `WeaponGrip`,
  `grips`, `aboveHand`, `layer` and `byDirection` are removed; `flipX` stays per weapon. The
  weapon sprite is always the last child of `parts` (topmost, spec FR-012), in the lobby too
  (drawn last). Starting values: R17's handle points, `heightPx` about 50 / 50 / 75 (sword, bow,
  staff; the T039 "larger still" answer), angles and offsets for a diagonal sword and bow across
  the front of the body and an upright staff, then tuned by eye (T052).
- The swing (`WeaponSwing`, T040 values) is unchanged; mirrored with `parts`.

### R19.7 Glow, lobby, death

- Armor glow copy (R11's design): 3 copy sprites for `Body`, `Left_Arm`, `Right_Arm` of the armor
  look, placed with `composePart` in the same update as the parts, sized symmetrically from
  `armorBounds` (so the mirror keeps it centred), mirrored with the facing.
- Lobby (R12's design): `useHeroArt` also loads `parts.json`; `drawHeroFrame` composes each slot
  with its look's placement and pivot, draws in `order`, hides Face for knight3, draws the weapon
  last; facing 1 always. The lobby armor glow ring draws `Body`, `Left_Arm`, `Right_Arm`
  (`ARMOR_SLOTS`; plan review W1). The fit is `idleBounds` ∪ the weapon's extent + the glow margin (R17).
- Death (R13's flow): `playDied` returns the Died clip's `durationMs` (500); no Ghost.

### R19.8 Local comparison (replaces R14's two checks; thresholds and sample points stay)

1. **Shipped tables**: each hero's base character drawn from the committed rig file +
   `parts.json` + raw part images, against that character's `PNG Sequences/<Animation>/` for the
   five clips.
2. **Swapped parts**: the base hero's shipped table drawn with another character's images and
   placements of the **same pack** (White Armored Knight on the knight table; Archer 2 and 3;
   Shaman 1 and 2 folders on the shaman table), against that character's own renders. This proves
   the placement (a 600 px head on a 480 px-head rig). Templar Knight and White Armored Knight are
   skipped (their animations differ from the Medieval Knight's, R19.1; user decision 2026-10-31).
   Cross-pack swaps have no reference render; they are checked by eye (T052).
- The pack frame is 900 px with the rig origin per pack: (475, 731) Knight, (450, 750) Archer and
  Shaman (measured, R19.1), so no box matching is needed.
- Died (`loop: false`, 9 baked frames every 62.5 ms vs the pack's frames every 33.3 ms) lines up
  only at 0 and 500 ms, so for Died the rig is sampled at the pack frame's own time, not taken
  from the nearest baked frame (user decision 2026-10-31); the other clips compare baked frames. The sequence file names differ per pack (`Idle_000.png`,
  `0_Archer_Idle_000.png`, `0_Shaman_…`): list each folder in sorted order. IdleBlinking is not
  compared for knight3 (it has none; knight3 is skipped in check 2 anyway).

- **Accepted miss** (Phase D gate, 2026-11-01): Archer 1 Died@0.67, colour 14.1 against 12 (IoU 0.964 passes); the user accepted it, no fix.

### R19.8b Files

Generated: `src/assets/heroes/{warrior,archer,mage}.rig.json`, `parts.json`,
`run-atlas.webp|json`, `lobby-atlas.webp|json` (8 files; the budget test expects them).
Hand-written: `SOURCES.md` (rewritten for the three chibi packs, ids 789901, 341176, 444508).
The 4-Direction packs are no longer read; they can be deleted from `~/Downloads` by the user.

### R19.10 T052 check (2026-10-31): bare bodies, weapon retune, lobby idle

- **Bare body when the armor slot is empty** (spec Clarifications "Phase C, T052"): a per-hero
  `HERO_BARE_ARMOR_LOOK` (warrior → `barbarian`, archer → `archer3`, mage → `shaman1`) is used for
  Body, Left_Arm and Right_Arm when no armor is equipped; every other empty slot keeps the base
  look. `barbarian` = "Barbarian Warrior" from `craftpix-661390-archer-barbarian-mage-chibi-2d-game-sprites`
  (same Vector Parts layout and `Animations.scml` as the other packs; Body 320²). It is a
  `CharacterId` but no gear maps to it (not in `PACK_IDS`' rank table); the bake reads only its
  placements (Idle key 0) and the build packs only its Body, Left Arm and Right Arm images.
  `checkPackInputs` requires its folder and `.scml`; SOURCES.md lists the pack (id 661390).
  The atlas stop rule (T047) still applies.
- **Weapon retune** (values by eye, then recorded here): all `heightPx` smaller (start ≈ −15 %);
  sword `angle` more horizontal; `handleX/handleY`/`dx/dy` so the weapon covers the hand image
  (the palm); staff `dy` (or handle) so the staff's bottom is never below the feet at Idle; the
  sword swing's timing matched to the warrior's slash effect; the bow's attack kick goes forward
  (toward the facing), not backward; the item glow (weapon glow and the armor outline copy) is
  drawn above every hero part, in the run and in the lobby.
- **Lobby idle**: slower than the run (a lobby-only playback rate in `src/data/heroArt.config.ts`)
  and seamless: no pop at the Idle loop seam and the blink starts only at an Idle loop boundary.

### R19.11 T056 re-check (2026-10-31): feet line, glow layers, smooth lobby idle, still weapon arm, death delay

- **Feet line**: the staff's lowest opaque point is exactly at the hero's bottom (the base look's
  feet at Idle frame 0, within 1 px in the run), and the bow's lowest opaque point is no lower
  than it. Kept by `weaponPlacement.spec.ts` per hero.
- **Glow layers**: the weapon glow stays topmost (weapon last). The armor outline copy is drawn
  directly **below the Head (and Face)** and above every other part, in the run (its place in the
  display list follows the frame's slot order, without allocation) and in the lobby (draw order).
  Supersedes R19.10's "item glow above every part" for the armor outline.
- **Lobby idle**: the lobby interpolates between the two baked frames around the clip time
  (positions, scales and alpha linearly, angles along the shortest arc; written into scratch, no
  allocation) and redraws every animation frame while visible (not at 15 fps); the playback rate
  starts at 0.75 (a little faster than 0.5), tuned by eye. The run is unchanged.
- **Weapon arm while moving**: during the locomotion clips (Walk/Run) the `WEAPON_HAND` slot and its
  arm (`Right_Arm` for `Right_Hand`, `Left_Arm` for `Left_Hand`) take their Idle-frame-0 pose
  relative to the `Body` bone, moved with the current frame's Body bone (so they follow the body's
  bob but not the arm swing); the weapon is placed from that hand, so it does not swing with the
  walk. `WeaponSwing` plays on every attack, moving or not.
- **Bow sync**: like the sword (R19.10), the bow's kick is timed to the moment the arrow leaves, through one shared timing value in `src/data/heroArt.config.ts` used by `WeaponSwing` and the archer's attack; the projectile's damage, speed and fire rate do not change.
- **Death delay**: `DEATH_SCREEN_DELAY_MS = 1500` in `src/data/heroArt.config.ts`. `run:ended.deathAnimMs`
  carries this delay (time from death to the result screen), not the clip length; the Died clip
  plays 500 ms and holds its end pose; the scene pauses once the clip has ended (R13 otherwise
  unchanged). T027–T029 use 1500.

### R19.12 T056 second re-check (2026-11-01): upright bow, palm cover, still arm at Idle, arm pose

- **Bow angle**: the bow turns towards the staff's upright angle (about −2.15 to −2.25 rad in the
  hand bone's frame) so it no longer crosses the face. The feet-line rule of R19.11 (bow bottom not
  below the hero's bottom) still holds.
- **Palm cover**: the bow's handle point lies on its opaque limb, chosen so that the bow's opaque
  pixels cover the holding hand's visible pixels at Idle frame 0 for each Archer look (the hand
  must not show); measured from the images, not judged at the centre of the bow.
- **Palm cover result** (measured 2026-11-01 against the archer looks' `Right_Hand`, 166 opaque px):
  full cover with the bottom above the feet needs `heightPx` ≈ 74–76; 60 gives 94.6 %; 42 about
  82 %. The user kept `heightPx` 42 (Clarifications "Phase C, T056 second re-check"): the handle
  is chosen for the best cover at 42 within the angle and feet-line limits, and the test asserts
  that measured cover (rounded down) as its floor.
- **Still arm at Idle**: the `WEAPON_HAND` slot and its arm keep their Idle-frame-0 pose relative to
  the `Body` bone in the Idle clip too (as in Walk/Run, R19.11), for every hero, in the run, on the
  Character screen and in the carousel. The blink clip (IdleBlinking) holds it still like Idle; only Died
  keeps the clip's own motion of the arm.
- **Arm pose**: `WEAPON_ARM_POSE` in `src/data/heroArt.config.ts`, per weapon art id, `{ dx, dy,
  angle }` (game px, radians): the arm is rotated by `angle` about its own bone origin (the
  shoulder) and moved by (dx, dy) in the Body bone's frame, and the hand (with the weapon) follows
  it rigidly. Applied wherever the still pose is used (Idle, Walk, Run), never to Died. All zero at
  first, so nothing changes on screen until the user asks for a value.

### R19.13 Faces and bare heads (2026-11-01)

- **Pack facts**: in every pack `Head.png` is the skull with its hair or headgear and a bare skin
  face area; `Face 01`–`Face 03` (320×240) are overlays with only the eyes, brows and mouth
  (Face 01 open, 02/03 the blink and expressions). So the face can come from another character
  than the head.
- **Face**: the Face slot shows the hero's **face character** (`HERO_FACE_LOOK`: warrior →
  `barbarian`, archer → `archerGuy`, mage → `magician2`), whatever helmet is equipped; it is placed
  with that character's own Face placement on the Face bone. The blink and every clip's face index
  use the same character. Exception: a helmet look without face images (`knight3`, Templar) still
  hides the face. Replaces "Face follows the head" of R19.3.
- **Bare head**: with no helmet, the Head slot shows `HERO_BARE_HEAD_LOOK` (the same three
  characters as the face); with a helmet, the helmet's look as before. Base look otherwise
  unchanged; the rig (animations) is still the base character's.
- **Sources**: `barbarian` adds Head + Face 01–03 (pack 661390, `Barbarian Warrior`); `archerGuy`
  Head + Face 01–03 (pack 661390, `Archer Guy`); `magician2` Head + Face 01–03 (pack 781165
  `craftpix-781165-magician-chibi-2d-game-sprites`, `Magician_2`). Each `Animations.scml` gives the
  placements. The stop rule of T047 (assets over 1 MB, an atlas over one 2048 page) applies.
- **Atlas**: since T065 the gear characters' `Face_0n` images are no longer packed (no look draws
  them): 87 frames per atlas. Their Face placements stay in `parts.json` for the bake's own-look
  self-check only.
- **Bow values accepted** (R19.12): handle (0.42, 0.715), angle −2.3, `heightPx` 42, dx 2, dy 0;
  palm cover 77.7 %, test floor 77 %. `WEAPON_ARM_POSE`: sword and staff zero, bow
  `{ dx: 0, dy: -1, angle: 0 }` (set by the user by eye, 2026-11-01).

### R19.9 What carries over

Unchanged: `scml.ts`, `spriter.ts` (its curve code stays tested, unused by these rigs),
`atlas.ts`'s packing (its `atlasFrameName` changes to `(character, image)`, since it imports the
removed `HeroDirection`; plan review C4), the 15 fps encoding, WebP and budget, `WeaponSwing` (retimed in R19.10/R19.11), `HeroItemGlow`'s filter rules,
the lobby components' structure and data attributes, the bridge and death design (R13), the
weapon PNGs (R17). Rewritten: `scripts/hero-art/config.ts`, `bake.ts`, `build.ts`'s inputs,
`src/types/heroArt.ts`, `src/heroArt/looks.ts`, `frames.ts` (+ new `compose.ts`), `assets.ts`
(+ `parts.json`), `src/data/heroArt.config.ts`, `HeroRig.ts`, `Player.ts` (facing, hitbox),
`heroCanvasDraw.ts`, `useHeroArt.ts`, `RunScene.ts` (preload `parts.json`), and the tests and
fixtures of all of these (reason "feature 017: art source change, R19").
