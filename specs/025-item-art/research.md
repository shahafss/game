# Research: Real Item Art in the Inventory and on the Ground (feature 025)

Every design question the user decided is in the spec's Clarifications section. This file records
how the plan carries those decisions out, what was read in the code, and the choices that were
left to the plan. The user's answers at the Phase B gate (2026-11-04) are recorded in the spec's
Clarifications and below.

## R1. One art key per picture

**Decision**: Every picture has one string key, the **art key**, shared by the build, the lobby
and the run:

| Picture | Art key | Count |
|---|---|---|
| Armor-like gear, per look and slot | `<look>-<slot>`, e.g. `knight2-helmet`, `archer1-armor` | 36 (9 looks × 4 slots) |
| Weapons | the base id: `dex_sword`, `dex_bow`, `dex_staff` | 3 |
| Rings and amulets | the base id: `dex_ring`, `might_ring`, `reach_ring`, `dex_amulet`, `vitality_amulet`, `fury_amulet` | 6 |
| Materials | the material id: `enhancement_stone`, `purity_stone`, `scroll_low`, `scroll_medium`, `scroll_high`, `scroll_highest` | 6 |
| Fallback | `fallback` | 1 |

52 pictures in all. An armor-like item's key is `lookForItem(baseId, rarity)` (feature 017's
mapping, `src/heroArt/looks.ts`) joined with its equip slot, so the icon of a base and rarity is,
by construction, the look the hero shows with it equipped (FR-002, FR-003, SC-002). The 12
armor-like bases are exactly one per theme × slot (plate, leather, cloth × helmet, armor, gloves,
boots; `src/data/items.catalog.ts`), so look × slot names a picture with no base id in it.

**Rationale**: one key means one lookup rule (`src/itemArt/art.ts`) used by the lobby `<img>`, the
run atlas frame name and the tests. The scroll ranks are four keys whatever the user decides for
the scroll art (R6): a single picture tinted per rank is tinted at build time, so nothing after
the build depends on that choice.

**Alternatives**: keys per base id and rank (`plate_helm@2`): 36 keys that duplicate the look
mapping and could drift from it. Rejected.

## R2. Composing the 36 armor-like icons from the hero parts

**Decision**: a new build script `scripts/item-art/` (run by hand, never in CI, as the hero, effect
and stage builds) composes each icon from the full-resolution part PNGs of the CraftPix chibi packs
(the same folders `scripts/hero-art/config.ts` reads from `HERO_PACKS_DIR`), posed as on the hero:

- **Pose**: frame 0 of the `Idle` clip of the theme's own hero rig (plate → `warrior.rig.json`,
  leather → `archer.rig.json`, cloth → `mage.rig.json`; `GEAR_THEME_HERO`), read from the committed
  build output in `src/assets/heroes/` together with `parts.json`. Each part's transform is
  `composePart(bone, placement, out)` (`src/heroArt/compose.ts`, already importable under Node
  type stripping), so an icon's parts sit exactly where the hero draws them. Draw order is the clip's
  `order` at frame 0 (back to front).
- **Parts per slot** (`ICON_RIG_SLOTS`, one table in `src/itemArt/art.ts` mirrored in the build
  config and cross-checked by a test):
  - armor → `Body`, `Left_Arm`, `Right_Arm` of the look;
  - helmet → `Head` of the look plus `Face` = `Face_01` of the theme hero's face look
    (`HERO_FACE_LOOK`: barbarian, archerGuy, magician2), hidden under a helmet without a face
    opening (`knight3`, `LOOKS_WITHOUT_FACE`, which `looks.ts` exports for this);
  - gloves → `Left_Hand`, `Right_Hand`;
  - boots → `Left_Leg`, `Right_Leg`.
- **Gloves layout**: in the idle pose the two hands are a body width apart, so a square icon would
  show two specks. The hands keep their rig angle, scale and front/back order but are moved side
  by side: the back hand (`Left_Hand`) left, the front hand (`Right_Hand`) right, overlapping by
  `GLOVES_OVERLAP` (15 % of the narrower hand's width). The other three slots keep the rig pose
  unchanged (the legs, body with arms, and head with face are already compact).
- **Rasterising**: each part is drawn with its full 2×3 affine (rotation, scale, mirror) through
  sharp's `affine()` on its own canvas, then composited at its pivot into a working canvas at the
  pack's own resolution. The working image is trimmed to its alpha box and fitted, aspect kept,
  into the square of each output (R3, R4) with `ICON_PADDING` (6 %) of empty margin, downscaled
  with lanczos3.
- **Preview**: `--preview` also writes one contact sheet of all 52 pictures (with their keys) to
  the OS temp folder and prints its path, so the user can check the look by eye. It is never
  committed.

**Rationale**: reusing the rig, the placements and `composePart` is the only way to guarantee the
icon "is made from the same character parts the hero shows" (FR-002): the parts come from the
same files and the same formula. Working at the pack's resolution keeps the icon sharp before the
one downscale.

**Alternatives**: screenshots of the lobby hero (cannot isolate a slot; depends on the browser);
cropping the packs' rendered PNG sequences (parts overlap, no per-slot crop); drawing icons by
hand (not repeatable, FR-008).

## R3. Lobby icons: size, format and loading

**Decision**: one WebP file per art key, `src/assets/items/icons/<key>.webp`, **128 × 128 px**,
the picture centred, `WEBP_OPTIONS` of the hero build (quality 90, alpha quality 100), lowered to
quality 82 only if the total goes over budget. The lobby imports them with
`import.meta.glob("./icons/*.webp", { eager: true, query: "?url", import: "default" })` in
`src/assets/items/index.ts`, which exposes `ITEM_ICON_URLS: Readonly<Partial<Record<ItemArtKey, string>>>`
(partial: a glob result is not known to the type checker; `itemIconUrl` falls back).

**Rationale**: an inventory tile is at least 4.5–5 rem wide (`ItemTile` `minWidth: 4.5rem`, grid
`minmax(5rem, 1fr)`), and the picture fills 85 % of it: about 68 CSS px, so 128 px is close to 2×
(sharp on a DPR 2 phone, still clean on DPR 3). 52 files × about 5–8 KB ≈ 260–420 KB, inside the
600 KB lobby budget (FR-024). Separate files keep `<img>` and its error fallback as today
(`ItemTile` already handles `onError`), with no sprite-sheet CSS maths.

**Alternatives**: one lobby atlas with CSS `background-position` (one request, but every tile
needs the frame rectangle and its scaling; the error fallback is lost); 256 px icons (about
4× the bytes, over budget with 52 pictures).

## R4. Run loot atlas: resolution and budget

**Decision**: one atlas `src/assets/items/loot-atlas.webp|json` (Phaser JSON hash, packed by the
hero build's `packAtlas`/`toPhaserJsonHash` in `scripts/hero-art/atlas.ts`), one frame per art key
(52 frames), each picture fitted into a **56 × 56 px** square (2× the 28 game px ground size)
with **no padding**, so its longest side is 28 game px on the ground (the lobby icons keep 6 %), the
frames trimmed with their source size kept square so the sprite's centre is the square's centre.
The drop sprite is drawn at scale `LOOT_DISPLAY_PX / LOOT_TEXTURE_PX` = 28 / 56 = 0.5.

**Rationale**: the hero run atlas is baked at 2× the hero's on-screen height (`runScale` in
`scripts/hero-art/build.ts`), and the game uses `Scale.RESIZE` with no camera zoom, so one game px
is one CSS px; 2× keeps the drops as crisp as the hero on a DPR 2 phone. 52 frames of at most
56 × 56 fit in a page of about 512 × 448; expected about 50–90 KB of WebP plus a gzipped JSON of
about 2 KB, inside the 150 KB run budget (FR-024). The build counts WebP bytes plus gzipped JSON
bytes (the hero build's rule) and writes nothing when either budget is exceeded.

**Alternatives**: 1× (28 px) textures (blurry on every phone); 3× (84 px) (about 2.2× the bytes for
no visible gain at 28 CSS px on DPR 2–3).

## R5. Rings, amulets, stones and scrolls: source pictures

**Facts**: the three CraftPix packs (50 RPG Jewelry Icons, RPG Gems Icons Pack, Scroll RPG Icons)
are **not** in `~/Downloads` yet (checked 2026-11-04). The build reads them from the same
`HERO_PACKS_DIR`, under folder names recorded in the build config once downloaded.

**Decision**: the build config holds one source entry per picture (`JEWELRY_SOURCES` for the six
bases, `GEM_SOURCES` for the two stones, `SCROLL_SOURCES` for the four ranks), each a pack folder
and a file path inside it. Which file becomes which item is the user's choice: task T005 is a user
step that downloads the packs and fills the table. The build refuses to run while an entry is
missing (named error), so a half-filled table can never ship.

**User's choice (2026-11-04, recorded in T005)**: from
`craftpix-net-991553-50-rpg-jewelry-icons/PNG/without background/`: `dex_ring` 6.png,
`might_ring` 10.png, `reach_ring` 11.png, `dex_amulet` 21.png, `vitality_amulet` 27.png,
`fury_amulet` 32.png (rings and amulets mapped in catalog order); from
`craftpix-net-668473-rpg-gems-icons-pack/PNG/`: `enhancement_stone` 16.png, `purity_stone` 27.png;
the scrolls are one picture, `craftpix-net-435936-scroll-rpg-icons/PNG/shadow/10.png`, tinted per
rank (R6). All nine files exist (PNG, 256–512 px). The packs carry the CraftPix licence (a
`license.txt` in the jewelry and gems packs, `TXT/` in the scroll pack).

## R6. Scrolls: one picture tinted per rank

**Decision** (user, 2026-11-04): one picture tinted per rank. `SCROLL_SOURCE` names the one file
and `SCROLL_RANK_TINT` gives each rank its colour: Low none (the plain parchment, as a common
item), Medium, High and Highest their rank's rarity colour (`#5b92c4`, `#a876d8`, `#e8a23a`). The
tint is applied by sharp at build time (`tint()` on the light parchment), and the output is still
the four art keys of R1, so nothing after the build changes. The four ranks are told apart by
colour (FR-007).

## R7. The live aura: Phaser 4 Glow filter

**Decision**: each pooled `GearDrop` gets one Glow filter, created once in its constructor
(`sprite.enableFilters()`, `filters.internal.addGlow(color, strength, 0, scale, false, quality,
distance)`, `setPaddingOverride(null)` so the glow is not clipped at the frame's bounds, as
`HeroItemGlow` does). On every spawn the filter's `color` is set to the drop's aura colour and its
`active` flag is set to `false` for a drop with no aura (common items, Low scrolls). Nothing is
tweened: the aura never pulses (FR-013). No allocation at spawn.

- **Thickness**: the filter works in the sprite's texture space (`HeroItemGlow` scales its weapon
  outline by 1 / the weapon's base scale for the same reason), so 1.5 game px on a sprite drawn at
  0.5 scale is 3 texture px. `AURA_DISTANCE` = 4 (fixed at creation) with `AURA_SCALE` = 0.75 gives
  3 texture px; `AURA_STRENGTH` (outer strength) starts at 2. All three live in
  `src/data/groundLoot.config.ts` and are checked by eye in the play-test task (T025). Tuned there
  on 2026-11-04 to `AURA_SCALE` 4 and `AURA_STRENGTH` 4 (16 texture px = 8 game px of reach; the
  shader fades linearly, so about 5–6 game px is visible); see data-model.md "Config".
- **Colours** (FR-013): `rarityPalette[r].fg` for uncommon to legendary, the rank's rarity for a
  scroll (`scrollRankRarity`), `#7dd3fc` for the Enhancement Stone and `#c4b5fd` for the Purity
  Stone. The two stone colours move from local constants in `MaterialTile.tsx` and
  `MaterialTooltip.tsx` into a shared `materialPalette` in `src/styles/tokens.ts`, so the lobby
  tile, the tooltip, the aura and the name label all read one value.
- **Cost**: `RunScene.buildGlowMaskTexture`'s comment records about 1 ms per filtered object per
  frame on older measurements. The user chose the live filter with no fallback (Clarifications).
  To keep normal play unaffected (FR-025), a drop outside the camera's view (plus a 32 px margin)
  is hidden in `GearDropSystem.update`, so its filter never runs (a hidden drop is shown again the
  moment a magnet or victory pull starts on it, so it is seen flying in); a handful of drops on screen is
  the normal case, and the end-of-round pull is exempt. SC-008 is the user's check on the
  iPhone 11 (T025): with about 10 drops on screen (rare) a drop of up to about 10 fps is
  acceptable (user, 2026-11-04); the live glow stays, with no fallback.

**Alternatives**: a baked outline in the art (rejected by the user); `preFX`/`postFX` (Phaser 3
API, not in Phaser 4).

## R8. Scroll rank at spawn, with the server unchanged

**Facts**: today a scroll drop has no rank until pickup: `GearDropSystem.materialOf` draws it from
`createRng(deriveSeed(runSeed, "scroll:" + dropIndex)).next` with `rollScrollRank(rng,
stageNumber)`. The server grants a scroll claim with the same seed derivation
(`claims.service.ts`: `deriveSeed(run.seed, \`${claim.kind}:${claim.index}\`)` then
`rollScrollRank(rng, stageNumberOf(run.stageId))`). The rank depends only on the run seed, the
drop index and the stage number, all known at spawn.

**Decision**: a pure helper `scrollRankOfDrop(runSeed, dropIndex, stageNumber): ScrollRank` in
`src/data/materialDrops.rules.ts` wraps exactly that formula. `GearDropSystem` calls it once when
a scroll drop is spawned (a kill, a restored snapshot, the dev hook) and stores the material
(`scroll_<rank>`) on the drop; `materialOf` returns the stored material. The claim sent on pickup
is unchanged (`{ kind: "scroll", index, stageTimeMs }`), so the server is unchanged (FR-012,
SC-004, SC-009). A unit test pins that the helper equals the old pickup roll for many indices and
stages. A resumed scroll recomputes its rank from its saved index, so the snapshot needs no new
field for regular scrolls.

**Alternatives**: rolling the rank in a separate stream (would change the rank the server grants:
rejected by FR-012); saving the rank in the snapshot (redundant: it is derivable).

## R9. Chest stones and scrolls spill as visual-only drops

**Facts**: `BossDirector.grantChestRewards` spawns a `chestSpill` drop per chest item, then reports
one `onLootCollected` with the chest claim, the refused items, the gold, diamonds and
`chestMaterials(rewards)`: the materials are granted and recorded in the ledger at once. A
`chestSpill` drop was pulled to the hero as soon as it landed (since feature 007; changed by the
T025 play-test decision 2026-11-04: it now rests on the ground until the pickup radius, the magnet
or the end-of-round pull takes it, spec FR-015) and, on pickup, reports its item with no claim. The report builds the heartbeat snapshot, so every drop spawned before it is in that
snapshot.

**Decision**:
- `grantChestRewards` also spills one `chestSpill` drop per material unit of `chestMaterials`
  (the scroll of its rank, each stone), through a new option `spawnSpilledMaterial(x, y,
  material, identity): boolean`, **before** the report (as the items), so the snapshot holds them.
  A refused spill (pool full) is simply not shown: the material is already granted by the chest
  report (spec edge case "whatever cannot be shown is granted at once").
- The report is unchanged: same claim, same `materials`. The ledger and the server see exactly
  what they see today (FR-015, FR-016, SC-009).
- A `chestSpill` drop that holds a material reports **nothing** when picked up (no claim, no item,
  no material; `onLootCollected` is not called), and `collectAllNow` releases it without counting
  it (so `countAlive()` still reaches zero for the victory collector). It only plays the
  pickup flash. This is what makes "the player receives each material exactly once" hold.
- Snapshot: a new loot variant `SpilledMaterialLootSnapshot { type: "spilledMaterial"; material;
  chestIndex; stageTimeMs; x; y }` (saved at its landing point while flying, like spilled items).
  `hydrateRunLoot` restores it as a `chestSpill` material drop, which rests on the ground like any
  chest spill (FR-015 as changed 2026-11-04) and reports nothing, so a resume never grants it twice. Player data may be wiped (memory
  note `project_sole_player_data_wipe`), so no snapshot migration: an older snapshot simply has no
  such entry.
- `forEachAliveStoneDrop` and `forEachAliveScrollDrop` already filter by `dropKind`, so they skip
  `chestSpill` drops (tests pin it); a new
  `forEachAliveSpilledMaterial` iterator feeds the new snapshot variant (allocation-free, as the
  others).

**Alternatives**: granting chest materials on pickup instead (changes the reward path and the
claim's contents: rejected by FR-015); not saving spilled materials (a resume would lose the
visuals but not the grant; rejected by the edge case "restores drops on the ground").

## R10. Mouse clicks only; touches never open a tooltip

**Facts**: on touch screens `JoystickOverlay` turns every touch that does not start on a button
into hero movement. Phaser 4.0.0 follows one touch at a time (the game config sets no
`input.activePointers`), so a movement finger would have to lift before a tap on a drop. Phaser
reads `touch*` and `mouse*` events on the canvas (`input/touch/TouchManager.js`,
`input/mouse/MouseManager.js`), and each `Phaser.Input.Pointer` says whether its last event was a
touch (`pointer.wasTouch`). The Mage's Void Blink aims with `scene.input.once("pointerdown")`
(`SpecialSkillSystem.ts`).

**Decision** (user, 2026-11-04): tooltips are for the mouse only. On a computer the hero moves
with the keyboard and the mouse opens tooltips; on a touch screen every touch stays movement and
never opens a tooltip (FR-017, FR-018). `GroundTooltipSystem` listens to the scene's
`pointerdown` and acts only when the pointer is a mouse (`!pointer.wasTouch`) and the left button
is pressed; any touch is ignored, so the joystick and Phaser's single touch work exactly as today.
A click needs no tap-versus-drag rule: the mouse never moves the hero. A press while the Void
Blink is aiming, or the press that aimed it, is ignored: `SpecialSkillSystem` exposes
`isAimingBlink` and the `downTime` of the pointer that aimed the last Blink (`blinkAimDownTime`),
and the tooltip system checks both, so the result does not depend on which `pointerdown` handler
runs first (FR-017, acceptance US3-3). The joystick is unchanged.

**Alternatives**: tooltips on touch with a tap rule and per-finger tracking
(`input.activePointers: 2`); rejected by the user: on a phone a touch is only movement.

## R11. Click area and picking

**Decision**: on a mouse click, the point is turned into world coordinates
(`pointer.worldX/worldY`), and the pure `pickGroundDrop(drops, x, y, radius)` (in
`src/game/util/groundPick.ts`) picks the drop whose centre is nearest the point within
`CLICK_HIT_RADIUS_PX` = 18 px (the drawn picture is about 28 px, so 14 px to its edge plus a few
px of slack, FR-019). On equal distances the drop later in the pool's order wins: the pool
creates every sprite at construction at the same depth (4), so a later sprite is drawn on top
(spec edge case "the one drawn on top"). `GearDropSystem` exposes its pool's array read-only
(`drops: readonly GearDrop[]`) and `pickGroundDrop` takes it. Only drops that are alive, visible
(not culled) and not `spilling` or `collected` are candidates (a flying chest spill cannot be
clicked, spec edge case). A click that hits nothing closes the tooltip and does nothing else.

## R12. The tooltip: bridge events, placing, following and closing

**Decision**:
- **Who draws it**: Vue (spec Assumption), a new `GroundTooltip` component in
  `src/components/game/`, mounted in `Battlefield` next to the HUD. Phaser decides which drop is
  selected and where it is; Vue only shows the label (FR-023).
- **Events** (declared in `BridgeEventMap`, contract `contracts/bridge-events.md`):
  - `run:ground-tooltip-opened { art: GroundDropArt; x; y }`: a drop was clicked (or another drop
    while one is open: the same event replaces it). `art` says what it is (an item's base and
    rarity, or a material id); Vue looks up the name (`getItemBase(...).displayName` or the
    material's `name`) and the colour (`groundLabelColor(art)` from `src/itemArt/aura.ts`).
  - `run:ground-tooltip-moved { x; y }`: the drop's screen position (CSS px within the game
    canvas), emitted once per frame while a tooltip is open and the position changed by at least
    0.5 px. One payload object is reused (allocation-free hot path, Constitution V); the Vue
    handler reads it synchronously and writes `transform: translate3d(...)` straight to the DOM
    element, as `JoystickOverlay` does, without touching reactive state. This is the first bridge event sent
    every frame (the stage clock is sent once a second); the system itself allocates nothing, and
    `PhaserBridge.emit` is left as it is (its `Set` iteration is the existing bridge design, cheap
    for the one Vue handler). T021's test checks that the system builds no new payload per frame.
  - `run:ground-tooltip-closed {}`.
- **Placing** (FR-022): the label's bottom centre sits `TOOLTIP_OFFSET_PX` (22 px) above the
  drop's centre. Vue clamps the label inside the game container with an 8 px margin (it measures
  its own width once per open); above the top edge it flips below the drop.
- **Following**: the camera applies its follow in its pre-render step, after the scene's
  `update`, so `camera.worldView` read in `update()` is one frame old. The system therefore emits
  `moved` from the scene's `render` event (`Phaser.Scenes.Events.RENDER`, emitted by
  `Systems.render` after `cameras.render`), computing `x = sprite.x - camera.worldView.x`, `y =
  sprite.y - camera.worldView.y`, so the label matches the frame that was drawn. The close checks
  stay in `update()`.
- **Payload of `opened`**: a fresh copy of the drop's art (clicks are rare), never the pool's
  object, so Vue never wraps a pooled object in a ref.
- **Both update paths**: `RunScene` updates the drops on two paths, the normal `update` and
  `updateVictoryCollect` (the end-of-round pull). The tooltip's close checks run after the drops'
  update on both, so a pickup during the pull closes the label too (SC-006).
- **The run keeps going** (FR-020): opening a tooltip sets no pause reason and changes no time
  scale.
- **Closing** (FR-021): Phaser closes (and emits `closed`) when the selected drop is collected,
  released or re-used by the pool (checked each frame by the drop's `spawnSerial`, so a pickup
  closes the label within one frame, SC-006), when the drop leaves the screen and is hidden by the
  culling of R7 (the label would otherwise point at nothing), when a click hits nothing, when the scene enters any
  pause reason (`PauseReasons` `onTransition`: player pause, level-up offer, lost connection),
  when the run ends or the hero dies (`endRun`, **before** it emits `run:ended`, so no tooltip event
  follows `run:ended`; clicks during the dying phase are ignored), and on teardown. Vue also hides the label on
  `run:paused`, `run:levelup-offer` and `run:ended` as a guard, and on unmount.

## R13. Fallback picture

**Decision**: the build draws one neutral picture, `fallback` (a grey cloth pouch drawn from an
inline SVG by sharp; no pack needed), into both outputs. `itemArtKey` returns `fallback` for an
unknown base id, and the lobby uses the `fallback` URL when a key has no file or an image fails to
load (`ItemTile`'s existing `onError`). The run uses the `fallback` frame when the atlas has no
frame of that key. The old fallbacks become dead code and are removed (Constitution VI): the SVG
item components in `src/components/icons/items/` (`ITEM_ICONS`) and `SlotIcon` where it is only a
tile fallback; `SlotIcon` stays only if another place still uses it (checked at T011).

## R14. Places in the lobby that show pictures

**Facts** (read 2026-11-04): pictures are shown today by `ItemTile` (inventory grid and the paper
doll's equipped slots), the equip picker in `PaperDollView`, `MaterialTile` (emoji) and
`MaterialTooltip` (emoji in its title). `RunResultModal` lists items as text and materials with
emoji (`📜` scrolls, `⬢` stones), and `AdminView` lists both as text rows.

**Decision**: the four places that show a picture switch to the new art. `RunResultModal` and
`AdminView` are left as they are (FR-001 and US1-8 were reworded to match; the user confirmed
no pictures there, 2026-11-04).

## R15. Weapons, the old vest and the source record

**Decision**: `dex_sword.png`, `dex_bow.png` and `dex_staff.png` stay in `src/assets/items/` and
still give the hero's held weapon (`HERO_ART_URLS.weapons`, FR-006). The build also resizes them
into the lobby icons and the loot atlas (the same pictures, R1). `dex_vest.png` is deleted
(FR-004): its only user is `ITEM_IMAGES`. `src/assets/items/SOURCES.md` is written by hand (as
the hero one) and lists every pack, folder, CraftPix id or URL, which file became which picture,
the licence, and the weapons as "source unknown, to be replaced" (FR-009).

## R16. Dev-tool drops

`spawnDebugItemAt`, `spawnNextRegularDropAt`, `spawnNextStoneDropAt` and `spawnNextScrollDropAt`
all end in `GearDrop.spawn`, which now sets the picture and the aura from the drop's art, so a dev
drop looks like a real one (spec edge case). The dev scroll hook gets its rank from
`scrollRankOfDrop` like a kill drop.
