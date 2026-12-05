# 05 — Stages and visuals (50 stages, stage looks, layout/obstacles, particles, torches, hero art + rig, item art, effect + skill art, art build scripts, asset budgets)

## Overview

This area covers everything the player sees that is not UI: the list of 50 stages and the five
"looks" they are drawn with (tiled ground, edge band, seeded decoration props, blocking obstacles
with shadows, ambient particles, a vignette, and wall torches in the crypt), the pure seeded layout
rules that place props and obstacles identically on every device, and the obstacle collision rules.
It also covers the hero art: a Spriter-style bone rig baked to 15 fps tables (one rig file per
hero), a 9-slot part system where equipped gear swaps the parts of other characters in, the held
weapon placed on the hand bone, the weapon swing, the item outline glow and hero aura, and the lobby
canvas renderer that uses the same maths. Finally it covers the attack effect art (lightning beam,
impact halo, blood splash, fire slash, arrow), the skill atlas constants, item art keys, the card
icon sheet, where every built asset lives, how the client loads it, and the offline art build
scripts under `scripts/` with their size budgets.

Everything in the run is drawn by Phaser 4 (`^4.0.0`, WebGL, `pixelArt: false`, `antialias: true`,
`roundPixels: false`, background `#14100a`, `Scale.RESIZE`, no camera zoom: 1 world px = 1 canvas
px; added in verification: RunScene's camera then clears to `0x000000` and fades in over 250 ms from black, src/game/PhaserBridge.ts:109-123, src/game/scenes/RunScene.ts:465-466). World coordinates are centred on (0, 0), y down, the playable field is −1500..+1500 on both axes.

## Behaviours

### A. Stages

1. 50 stages are generated from 5 themes (`STAGE_COUNT = 50`, `THEME_COUNT = 5`). Stage n (1-based) uses theme `(n − 1) % 5` and tier `floor((n − 1) / 5)` (0..9). Name = the theme name at tier 0, else `"<theme name> <ROMAN[tier]>"` with ROMAN = ["I","II",…,"X"] (tier 1 → "II"; tier 0 has no numeral). id = `stage_<n>`; description = the theme's text; `stageLengthMs` = 900,000; `lookId` = the theme's look. — src/data/stages.config.ts:9-102
2. Theme order (index 0..4): Sunlit Meadow (`sunlitMeadow`), Autumn Forest (`autumnForest`), Emerald Jungle (`emeraldJungle`), Frostpeak Pass (`frostpeakPass`), Dark Crypt (`darkCrypt`). So stage 1 = Sunlit Meadow, 5 = Dark Crypt, 6 = Sunlit Meadow II, 50 = Dark Crypt X: consecutive stages cycle the looks, the tier rises every 5 stages. — src/data/stages.config.ts:22-48
3. Every stage lasts 900,000 ms (`stageLengthMs(n)` ignores n). Boss times are L/3, 2L/3, L (300,000 / 600,000 / 900,000 ms), cached as one frozen tuple per stage; `bossesReachedBy` counts boss times ≤ stage time. Boss and clock behaviour: see 01-run-loop and 03-enemies. — src/data/stages.config.ts:12-81
4. Lookups: `STAGES_BY_ID` is a Map (ids like "constructor" are unknown); `getStageById` returns undefined for an unknown id; `stageNumberOf` throws. — src/data/stages.config.ts:104-116
5. Unlock rule: clearing stage n returns stage n+1's id, or null when n is the last stage, the id is unknown, or n+1 is already unlocked (pure; the caller stores it). Server enforcement: see 08-server-contract. — src/data/stages.rules.ts:11-19
6. RunScene's `stageNumber` is `stageNumberOf(currentStageId)`, or 1 when no stage is set. — src/game/scenes/RunScene.ts:292-294

### B. Stage look resolution

7. `resolveStageLook(n)` returns { lookId of stage n, the look's tier-table entry `stageTierIndex(n)`, `LOOKS[lookId].art` }; throws for a stage number outside 1..50. — src/data/stageLayout.rules.ts:87-95
8. Tier tables: per look, 10 entries; entry i = lerp(first, last, i / 9). Colours lerp per 8-bit channel (R, G, B), each channel `Math.round`ed; `vignetteAlpha` lerps unrounded; `lerp` returns `to` exactly when amount ≥ 1. Built once at module load. — src/data/stageLayout.rules.ts:41-66,79-84
9. `FALLBACK_LOOK` = { lookId "sunlitMeadow" (placeholder, unread), tier = meadow entry 0, art = null }: the cold boot (no stage) draws it. — src/data/stageLayout.rules.ts:101-105; src/game/scenes/RunScene.ts:2250
10. `mulColor(a, b)` = per channel `round(a_c × b_c / 255)`. Ground and edge tint = `mulColor(groundTint, tier.tint)`; props, obstacles and torches tint = `mulColor(propTint, tier.tint)`. — src/data/stageLayout.rules.ts:69-77

### C. Stage art loading

11. `RunScene.preload` loads only the starting stage's look art, and only when a stage is set and the look has art: `load.image("stage_<look>_ground")`, `load.image("stage_<look>_edge")`, `load.atlas("stage_<look>_props", webp, json)`, each skipped when the texture is already cached (a scene restart downloads nothing again). The cold boot loads no stage art. — src/game/scenes/RunScene.ts:346-362
12. `StageLookSystem` takes the art path only when `look.art !== null` AND all three textures exist; a failed load silently gives the fallback drawing. — src/game/systems/StageLookSystem.ts:86, 405-409
13. Camera bounds = the field plus `cameraMargin` on every side: `setBounds(−1500 − m, −1500 − m, 3000 + 2m, 3000 + 2m)`, m = `edgeWidthPx` (64) on the art path, 0 on the fallback. The camera follows the hero with lerp 0.15 (see 01-run-loop). — src/game/scenes/RunScene.ts:2249-2259; src/game/systems/StageLookSystem.ts:88

### D. Art path drawing (StageLookSystem)

14. Constructor order on the art path: ground + 4 edge strips → torches (crypt only) → obstacle layout → props (kept clear of the obstacles) → StageObstacles (only when the layout is non-empty) → ambient particles → vignette. Nothing is created after the constructor; `destroy()` destroys everything and is safe to call twice. — src/game/systems/StageLookSystem.ts:84-105, 131-141
15. Ground: one TileSprite 3000×3000 at (0, 0), origin 0.5, depth −100, texture `stage_<look>_ground` tiled 1:1, tinted with the ground tint. — src/game/systems/StageLookSystem.ts:145-158
16. Edge band: 4 TileSprites of `stage_<look>_edge`, depth −80, ground tint, tile scale `edgeWidthPx / edgeTextureRealHeight` on both axes (all shipped edge textures are 64 px tall → scale 1). Each strip is built length × 64 and rotated about its centre so the image's top edge (the lip) faces the field: bottom strip centre (0, +1532), length 3128, rotation 0; top (0, −1532), length 3128, rotation π; left (−1532, 0), length 3000, rotation +π/2; right (+1532, 0), length 3000, rotation −π/2. Top and bottom strips cover the corners. — src/game/systems/StageLookSystem.ts:160-191
17. Props: one Phaser 4 `SpriteGPULayer` of `stage_<look>_props`, depth −90, capacity = placement count. Each member: x/y of the placement, frame = piece frame, origin 0.5/0.5, rotation 0, scaleX = −1 if flipped else 1, scaleY 1, alpha 1, tint mode MULTIPLY, tintBlend 1, all four corner tints = prop tint, scroll factor 1. Props never change after creation and have no physics body. — src/game/systems/StageLookSystem.ts:212-255
18. Frame sizes for the layouts are read from the loaded props atlas (`realWidth` × `realHeight`) for every prop, obstacle and torch frame; a missing frame throws. — src/game/systems/StageLookSystem.ts:258-279
19. Vignette: canvas texture `stage_vignette` 256×256 (built once per game), radial gradient centred, radius hypot(128, 128): `rgba(255,255,255,0)` at 0 and at 0.45, `rgba(255,255,255,1)` at 1. Drawn as one image with scroll factor 0, origin (0, 0), depth 21, tint `vignetteColor`, alpha `tier.vignetteAlpha`, display size = camera width × height; refitted in `update` whenever the camera size changed. — src/game/systems/StageLookSystem.ts:293-336, 117-122
20. `update(delta)` order: obstacle fades → torch flicker → particles (if any; returns otherwise) → vignette refit. — src/game/systems/StageLookSystem.ts:111-123
21. DEV `setShapeOutlines(visible)` forwards to StageObstacles; no-op without obstacles. — src/game/systems/StageLookSystem.ts:126-128

### E. Fallback path (cold boot / look without art / failed load)

22. Texture `tile_stone` 64×64, built once: fill 0x2a1d10; top half (64×32) 0x3a2a18; 20 specks 2×2 of 0x4e5b2c at `Phaser.Math.Between(0, 62)` per axis; 8 specks 1×1 of 0x6e7a3a at `Between(0, 63)` (unseeded); stroke rect 1 px 0x0f0a06 α0.75; centre cross 1 px 0x0f0a06 α0.4. — src/game/systems/StageLookSystem.ts:340-370
23. Ground TileSprite 3000×3000 at (0, 0), depth −100, untinted. Border Graphics depth −50: four 32 px rects of 0x6b5e4b outside the field (top/bottom 3064 wide incl. corners, left/right 3000 tall) and a 4 px stroke 0xe0b45a α0.95 on the field edge. No props, obstacles, particles, vignette or torches; camera margin 0; `obstacles` and `arenaLink` are null. — src/game/systems/StageLookSystem.ts:372-402, 103-104

### F. Prop layout (pure, seeded)

24. `buildPropLayout(stageNumber, lookId, art, obstacles, frameSizes)`: returns [] if `propCount ≤ 0` or no props. RNG = `createRng(deriveSeed(LAYOUT_BASE_SEED, "layout:<lookId>:<stageNumber>"))`. columns = `ceil(sqrt(propCount × 2))`; cell = (3000 − 2 × 64) / columns; field start = −1500 + 64. Fisher–Yates over all cells (i from cellCount−1 down to 1: j = floor(r × (i+1)); swap). Then per shuffled cell, in this fixed order: jitterX = (r × 2 − 1) × 0.3 × cell; jitterY likewise; roll = r × totalWeight (pick: start at piece 0 with reached = weight0, advance while `reached <= roll` and not on the last piece); flipX = r < 0.5. Position = cell centre + jitter. — src/data/stageLayout.rules.ts:121-177
25. A candidate whose frame box (centred on the placement, unflipped) grown by 8 px overlaps any obstacle's frame box is skipped — test `|px − ox| < (wp + wo)/2 + 8 && |py − oy| < (hp + ho)/2 + 8` — its 4 draws are already consumed. Cells are tried until `propCount` props stand; running out of cells throws. Props have no start-point clearance. — src/data/stageLayout.rules.ts:169-203
26. With propCount 50: columns 10, cell 287.2 px, max jitter 86.16 px. — computed from src/data/stageLooks.config.ts:29-31,56

### G. Obstacle layout (pure, seeded)

27. `buildObstacleLayout(stageNumber, lookId, art)`: [] if `obstacleCount ≤ 0` or no pieces. RNG = `createRng(deriveSeed(LAYOUT_BASE_SEED, "obstacles:<lookId>:<stageNumber>"))`. columns = `ceil(sqrt(count × 2))`; cell = (3000 − 2 × 96) / columns; start = −1500 + 96. Same Fisher–Yates, then per cell draws in order jitterX, jitterY, roll, flip (same formulas, share 0.3). — src/data/obstacleLayout.rules.ts:49-104
28. Shape centre = placement + (flipX ? −offsetX : offsetX, offsetY). A candidate is kept only if: (1) each side of the shape's half box is ≥ 96 px inside the field edge; (2) the rounded-rect distance from (0, 0) — `max(0, hypot(max(0,|cx| − (hw − r)), max(0,|cy| − (hh − r))) − r)` — is ≥ `startClearRadiusPx` (240); (3) the gap to every kept shape — `hypot(max(0, |dx| − ihwA − ihwB), max(0, |dy| − ihhA − ihhB)) − rA − rB` with ihw = halfWidth − cornerRadius — is ≥ 96. Draws happen whether kept or not; running out of cells throws. — src/data/obstacleLayout.rules.ts:106-153
29. With obstacleCount 32: columns 8, cell 351 px, max jitter 105.3 px. — computed
30. Both layouts depend only on (lookId, stageNumber) and the fixed base seed: a stage looks the same on every run and device, nothing is saved. The obstacle layout is built once per run and shared by props and obstacles. — src/data/stageLooks.config.ts:25-26; src/game/systems/StageLookSystem.ts:92-95

### H. Obstacles in the run (StageObstacles)

31. Builds the collision field (`createObstacleField`), then, if the shadow texture exists, one shadow per placement (layout order), then one piece image per placement. Shadow: `stage_obstacle_shadow` at the shape centre (offset not mirrored by the image, but the centre is computed with the flip), depth −75, tint `obstacleShadowColor`, alpha 0.45, display size (2·halfWidth·1.25) × (2·halfWidth·0.45). Piece: props-atlas frame at the placement (frame centre), origin 0.5, `setFlipX(flipX)`, prop tint, depth −70. — src/game/systems/StageObstacles.ts:70-116
32. Shadow texture (once per game): 64×64 canvas, radial gradient centre → radius 32: opaque white from 0 to 0.35, transparent white at 1. If the canvas cannot be made, no shadows are drawn. — src/game/systems/StageObstacles.ts:255-272
33. `closeArena(cx, cy, radius, instant)`: `setArenaState(field, true, …)` sets `active = 0` for every active obstacle whose shape overlaps the arena circle (strict `<` on reach²); for each inactive obstacle that is SHOWN or FADING_IN: start FADING_OUT, or with `instant` (a resumed boss fight) alpha 0 and hidden at once. Obstacles outside the circle never change. — src/game/systems/StageObstacles.ts:144-160; src/data/obstacleCollision.rules.ts:524-563
34. `openArena()`: every inactive obstacle becomes active (blocks at once); a HIDDEN one becomes visible; all go FADING_IN (a running fade-out continues upward from its current alpha). Returns true when any came back; ArenaSystem then calls RunScene's `pushLootOutOfObstacles` (XP gems, boss chests, gear drops, skill chests). — src/game/systems/StageObstacles.ts:166-182; src/game/scenes/RunScene.ts:2203, 2221-2226
35. Fades step in `update(delta)` (no tweens, so they pause and slow with the game): level ∓ delta / 400, clamped to [0, 1]; piece alpha = level, shadow alpha = level × 0.45; at 0 → HIDDEN (both invisible), at 1 → SHOWN. Does nothing while no fade runs. — src/game/systems/StageObstacles.ts:122-137, 235-251
36. DEV outlines: a Graphics made on first `setShapeOutlines(true)`, depth −69, line 2 px 0xff2bd6 α0.9, `strokeRoundedRect` of every active shape; redrawn on arena close/open while shown; hiding keeps the Graphics. Toggled by a bridge command in RunScene. — src/game/systems/StageObstacles.ts:188-232; src/game/scenes/RunScene.ts:1098

### I. Obstacle collision rules (used by hero, enemies, drops, blink)

37. `createObstacleField(layout, pieces)`: per obstacle typed arrays — shape centre (Float32), inner half width/height = half − cornerRadius, cornerRadius, `active` (Uint8, all 1) — plus a static grid of 128 px cells over the field, columns = rows = `ceil(3000 / 128)` = 24 (covers −1500..+1572). Each obstacle is listed in every cell its shape box grown by 48 px touches (cell indices clamped). Lists are compressed (`cellStart` prefix sums, `cellItems` Int16). — src/data/obstacleCollision.rules.ts:64-148
38. `pushOutOfObstacles(field, x, y, radius, out)`: reads only the point's own cell (outside the grid: nothing), at most 2 passes (a second only if the first moved). For each active obstacle the circle overlaps by more than 0.001 px (`dist² < (r_corner + radius − 0.001)²`), the centre moves along the normal to exactly `cornerRadius + radius` from the inner rectangle; a centre inside the inner rectangle (dist² ≤ 1e−12) leaves through the nearest side (ties resolved left, right, top, bottom). Returns whether it moved. Radius must be ≤ 48. — src/data/obstacleCollision.rules.ts:168-224
39. `resolveMove(field, from, to, radius, out)`: a step ≤ 10 px is one push-out of `to`; a longer step is cut into `ceil(len / 10)` equal parts, each pushed out in turn; until the first deflection the parts stay on the exact line and the last part ends exactly at `to`; after a deflection each part continues from the pushed point. Returns true when the result differs from `to` by > 0.001 px on an axis. Used by `Player.move` (hero radius) and `EnemyPool` (with `steerAroundObstacles`, see 03-enemies). — src/data/obstacleCollision.rules.ts:481-513; src/game/entities/Player.ts:249-263
40. `resolveDropPoint` = push-out with radius 16 (`DROP_CLEARANCE_PX`). Used by XpSystem, GearDropSystem, BossDirector (chests) and SkillChestSystem when a drop lands and when obstacles return. — src/data/obstacleCollision.rules.ts:516-521
41. A hero resumed inside an obstacle is pushed out (hero body radius) before being placed; the Void Blink landing is pushed out too. — src/game/scenes/RunScene.ts:707-719; src/game/systems/skills/VoidBlink.ts:455
42. `wireObstacles` (once in create, after the systems exist, before the run begins) hands the field to special skills, XP, bosses, gear drops and skill chests and links the arena; with a field it adds one POST_UPDATE listener that pushes every alive enemy out of the obstacles after the physics step (skipped before start, after run end and while dying). Teardown is pushed to `unsubs`. — src/game/scenes/RunScene.ts:2194-2241
43. `firstObstacleHit` (grid walk along a segment, Amanatides–Woo) and `isInsideObstacle` exist but no game code calls them (projectiles are not blocked by obstacles). — src/data/obstacleCollision.rules.ts:230-253, 256-471

### J. Ambient particles

44. One pool per run of `min(48, particleCount)` images, seed `deriveSeed(LAYOUT_BASE_SEED, "pollen:<lookId>:<stageNumber>")`. Per speck, draws in order: offsetX (0..1), offsetY (0..1), speed = min + r × (max − min) px/s, heading = headingRad − spread/2 + r × spread, alpha = alphaMin + r × (alphaMax − alphaMin), and a 6th draw phase = r × 2π only for kinds that sway or pulse. Velocity = (cos h, sin h) × speed / 1000 px/ms. — src/game/systems/AmbientParticles.ts:58-112; src/game/systems/StageLookSystem.ts:281-291
45. Specks are world-space (scroll factor 1), depth 20, tinted `particleColor`, alpha = base alpha, hidden until the first `update` with a non-empty camera `worldView`. That update places each at (view.x + offsetX × view.width, view.y + offsetY × view.height), shows it and applies the cycle, without drifting. — src/game/systems/AmbientParticles.ts:103-133
46. Later updates: x = wrapLeft + wrapInto(x + vx·dt − wrapLeft, wrapWidth) with wrapLeft = view.x − 32, wrapWidth = view.width + 64 (y the same); `wrapInto(v, s) = v − floor(v / s) × s` (0 for s ≤ 0). Specks always fill the view plus a 32 px margin whatever the camera does (scroll, jump, resize, rotation). — src/game/systems/AmbientParticles.ts:35-37, 135-151
47. Cycle on one clock (`clock += delta` on every non-empty update, including the placing one): sway → drawn x = worldX + swayAmplitude × sin(phase + 2π·clock / swayPeriod) (the wrap keeps using the un-swayed worldX); a leaf also gets rotation = tiltRad × cos(same angle); pulse → alpha = baseAlpha × (0.3 + 0.35 × (1 + sin(phase + 2π·clock / pulsePeriod))) (0.3..1.0 × base). — src/game/systems/AmbientParticles.ts:157-168
48. Textures (once per game, cached by key): `stage_pollen` 8×8 = three white discs centred at (4, 4): radius 4 α0.2, radius 8/3 α0.45, radius 4/3 α0.9; dot kinds are scaled by sizePx / 4 (pollen 1, fireflies 1, snow 0.75, dust 0.75). `stage_particle_leaf` = white filled ellipse in a (2 × sizePx) × sizePx texture (10×5 for leaves), unscaled. — src/game/systems/AmbientParticles.ts:27-33, 74-75, 104, 176-194

### K. Edge torches (Dark Crypt only)

49. `buildEdgeTorchLayout(edgeWidth, spacing)`: centre line = 1500 + edgeWidth/2 = 1532; along-strip positions = −1500 + spacing/2 + i × spacing while < 1500 → for spacing 375: −1312.5, −937.5, −562.5, −187.5, 187.5, 562.5, 937.5, 1312.5. Strips in order bottom (x = p, y = +1532), top (y = −1532), left (x = −1532, y = p), right (x = +1532): 32 torches, no random draw, none in a corner. — src/data/stageLayout.rules.ts:218-234
50. Per torch: handle image (frame `torch`) at (x, y + halfExtent), origin (0.5, 1); fire image at (x, handleBottom − handleHeight), origin (0.5, 1); halfExtent = (handleRealHeight + fire0RealHeight) / 2 = (28 + 21) / 2 = 24.5. Both depth −78, prop tint. Always upright (also on the left/right strips). No light, glow or body. — src/game/systems/EdgeTorches.ts:31-73, 99-108
51. Flicker: torch i starts at frame (i × 3) % 7; clock = (clock + delta) % 350; shown frame = (floor(clock / 50) + start) % 7; `setFrame` only when the index changed. — src/game/systems/EdgeTorches.ts:17, 51-53, 76-87

### L. Hero art: gear → look mapping

52. Packs and characters: packs `knight`, `archer`, `shaman`, each with ranks 1..3 → 9 gear characters `knight1..3`, `archer1..3`, `shaman1..3`; plus 3 bare characters `barbarian`, `archerGuy`, `magician2` that no item shows. — src/heroArt/looks.ts:19-24; src/types/heroArt.ts:18-32
53. Hero base look (empty non-armor, non-head slot): warrior `knight1`, archer `archer1`, mage `shaman1`. Bare head (no helmet): warrior `barbarian`, archer `archerGuy`, mage `magician2`. Face (always, whatever the helmet): the same three. Bare armor (Body + both arms with no armor): warrior `barbarian`, archer `archer3`, mage `shaman1`. — src/heroArt/looks.ts:28-62
54. Item → look: a weapon with `weaponType` sword/bow/staff → weapon art `sword`/`bow`/`staff` (same at every rarity). Helmet/armor/gloves/boots with a `theme` → `<pack><rank>` with pack = plate→knight, leather→archer, cloth→shaman and rank = common 1, uncommon 1, rare 2, epic 3, legendary 3. Rings, amulets, unknown ids, themeless gear → null. — src/heroArt/looks.ts:64-130
55. `heroLooks(inventory, equipped)` → {weapon, helmet, armor, gloves, boots}; an equipped id missing from the inventory counts as empty. — src/heroArt/looks.ts:132-168
56. Rig slot → character (`lookForSlot`): Face → the hero's face look; else the equipped look of the gear slot that fills it (Head ← helmet; Body, Left_Arm, Right_Arm ← armor; hands ← gloves; legs ← boots); else Head → bare head; Body/arms → bare armor look; other → base look. — src/heroArt/looks.ts:90-101, 197-203
57. Atlas frame name (`frameNameFor`): non-Face slot → `"<character>/<slot>"`; Face → `"<faceLook>/Face_0<n>"` for the clip's face index n ∈ 1..3, or null (hidden) when the helmet look is in `LOOKS_WITHOUT_FACE` (`knight3`, closed visor) or n is not an integer in 1..3. — src/heroArt/looks.ts:103-104, 209-220
58. `lookKey(looks)` = `"weapon|helmet|armor|gloves|boots"` with "none" for null (dirty key). — src/heroArt/looks.ts:231-236

### M. Hero art: rig maths (shared by the run and the lobby)

59. `composePart(bone, placement)` (Spriter composition, y down, clockwise angles): x = bone.x + (p.x·bone.scaleX)·cos(bone.angle) − (p.y·bone.scaleY)·sin(bone.angle); y = bone.y + (p.x·bone.scaleX)·sin + (p.y·bone.scaleY)·cos; angle = bone.angle + p.angle, or bone.angle − p.angle when bone.scaleX × bone.scaleY < 0; scaleX/Y = bone scale × placement scale. Alpha is left to the caller. The bake script imports the same file. — src/heroArt/compose.ts:16-27
60. `frameAt(clip, t)`: looping → floor(t × frames / duration) mod frames (always non-negative); non-looping → clamp(floor(t × (frames − 1) / duration), 0, frames − 1) (the last frame is reached exactly at the duration). — src/heroArt/frames.ts:34-41
61. `framePositionAt(clip, t)`: the same without flooring (fractional position), used only by the lobby. Fractional positions blend the two baked frames: x, y, scales, alpha linearly; angle along the shortest arc (`turn −= 2π·round(turn / 2π)`); the next frame of a looping clip's last frame is frame 0, of a non-looping clip its last frame. — src/heroArt/frames.ts:55-104
62. Facing (`pickFacing(prev, vx, vy)`): keeps `prev` if vx = 0; else returns sign(vx) when |vx| ≥ 0.2 × hypot(vx, vy); else keeps `prev`. Art faces right (1); −1 mirrors. — src/heroArt/frames.ts:21-29
63. Still poses: the holding hand (`Right_Hand`) and its arm (`Right_Arm`) keep their Idle-frame-0 pose expressed in the Body bone's frame (offset rotated by −bodyAngle and divided by the body scale; angle relative to the body, sign-flipped if the body is mirrored); at draw time this local pose is composed with the current Body bone, so the hand moves with the body bob but not with the arm swing. — src/heroArt/frames.ts:110-145, 211-229
64. Arm pose per weapon (`setArmPose`): with pose (dx, dy, angle) all 0 the still poses equal the base; otherwise shift = (dx / runPxPerUnit / bodyScaleX, dy / runPxPerUnit / bodyScaleY); arm = armBase + shift, angle + pose.angle; hand = armBase + rotate(pose.angle)(handBase − armBase) + shift, angle + pose.angle. Written in place when the weapon type changes. — src/heroArt/frames.ts:163-207
65. `placeSlot`: compose(bone, placement) then position = (rig − anchor) × pxPerUnit, scale × drawScale, alpha from the clip. The position is the placement's pivot (0, 0 = the image's top-left for these packs), used as the sprite origin. — src/heroArt/frames.ts:238-256
66. `placeWeapon`: from the holding hand's bone frame (or its still pose): heroScale = pxPerUnit / runPxPerUnit; x = (bone.x − anchor.x) × pxPerUnit + (dx·hs)·cos(boneAngle) − (dy·hs)·sin(boneAngle) + swing.x × swingSign × hs; y = (bone.y − anchor.y) × pxPerUnit + (dx·hs)·sin + (dy·hs)·cos + swing.y × hs; angle = boneAngle + art.angle + swing.rotation × swingSign; scale = (heightPx / 256) × hs × swing.scaleMul, scaleX negated when `flipX`; swingSign = −1 when flipX else 1. No facing here: the facing mirror is the parts container's scaleX. — src/heroArt/frames.ts:266-301
67. `weaponImagePointToParts(transform, art, u, v)`: local = ((u − handleX) × 256 × scaleX, (v − handleY) × 256 × scaleY), rotated by the transform angle and added to its position (used for the staff's beam start and the bow's arrow start). — src/heroArt/frames.ts:307-320

### N. Run hero rig (HeroRig)

68. Structure: inside the Player container (never flipped; it carries the physics body) a child container `parts` holds one sprite per rig slot (run atlas `hero_run`), the armor glow copy container (3 sprites mirroring Body, Left_Arm, Right_Arm) and the weapon sprite (texture `wpn_<type>`, origin = handle point) as the last child. The hero aura sprite is added by Player at container index 0 (behind everything). — src/game/entities/player/HeroRig.ts:185-221; src/game/entities/Player.ts:456-462
69. pxPerUnit = atlas `meta.scale` (run atlas 0.1672) × `RUN_DRAW_SCALE` 0.5 = 0.0836; drawScale = 0.5. `drawnCentreOffsetY` = ((idleBounds.minY + idleBounds.maxY) / 2) × pxPerUnit (Golden Ward orbit centre). A run atlas without a positive `meta.scale` throws. — src/game/entities/player/HeroRig.ts:66-73, 167-169
70. The armor glow copy container is sized symmetrically before any filter: width = 2 × max(|armorBounds.minX|, |armorBounds.maxX|) × pxPerUnit + 2 × 10, height likewise with Y. — src/game/entities/player/HeroRig.ts:195-204
71. `setLooks(looks)` (only when `lookKey` changes): rebuilds per slot the frame name (null for Face) and the placement (`parts.json[character][slot]`), sets each slot sprite's and copy sprite's origin to the placement pivot, rebuilds the face table (index 0 null, 1..3), records whether an armor look is equipped, and on a weapon-type change swaps the weapon texture/origin and rewrites the arm pose (`WEAPON_ARM_POSE[type]` or none). Bumps a looks version. — src/game/entities/player/HeroRig.ts:242-283; src/game/entities/Player.ts:422-428
72. `setMovement(vx, vy)` (the input vector, every Player.move): ignored while dying; updates facing (sets `parts.scaleX` = facing only when it changes); locomotion clip = `Walk` when the vector is non-zero, else `Idle`; switches clip (time 0) only if no skill clip runs. — src/game/entities/player/HeroRig.ts:289-303; src/game/entities/Player.ts:266-267
73. `update(delta)`: clipTime += delta; a finished non-looping skill clip moves to its follow-up (if the rig has it) or back to locomotion; frame = `frameAt`; then clipTime is wrapped (looping: mod duration; non-looping: min(t, duration)). Slots are rewritten only when the frame, clip or looks version changed; the weapon is placed every update (the swing moves it). — src/game/entities/player/HeroRig.ts:360-383, 552-564
74. Slot write: for each slot, order = clip.order[frame × 9 + slot]; hidden when order < 0, no frame name (Face hidden) or no placement; else `placeSlot` (with still pose for hand/arm when held), set position, rotation, scale, alpha, visible. The armor copy sprites copy their source slot's frame and transform, visible only with an armor look and a shown source. Then `reorder`. — src/game/entities/player/HeroRig.ts:449-514
75. Draw order (`reorder`): insertion sort of the slots by `order` (stable); the armor glow copy is inserted directly before the first Head or Face whose frame `order` is ≥ 0 (that sprite may still be hidden, e.g. the Face under knight3; else after all slots); the weapon sprite is always last. The container's child list is rewritten in place. — src/game/entities/player/HeroRig.ts:590-617
76. Arm held still: in every clip but `Died`; during a skill clip per `SKILL_CLIP_HOLDS_WEAPON_ARM` (Throwing false, JumpStart true, JumpLoop true). — src/game/entities/player/HeroRig.ts:546-549; src/data/heroArt.config.ts:16-20
77. Skill clips (feature 027): `playSkillClip(first, then)` starts `first` from 0 (ignored while dying or if the rig lacks the clip, with a one-time DEV warning); a looping clip plays until `endSkillClip()`. Warrior rig has JumpStart (4 frames, 200 ms, once) and JumpLoop (3 frames, 200 ms, loop); archer has Throwing (7 frames, 400 ms, once); mage none. Which skill plays what: see 02-hero-combat. — src/game/entities/player/HeroRig.ts:311-327, 567-575
78. `playDied()`: once, sets dying, drops any skill clip, plays `Died` from 0; returns the clip duration (500 ms). Movement and skill clips are ignored from then on; Died holds its last frame. — src/game/entities/player/HeroRig.ts:349-358
79. Weapon point getters (`writeWeaponPoint`, `writeBeamStart`, `writeArrowStart`): false when no weapon art, weapon hidden or sprite invisible, or the art lacks the point; else the image point in Player-container space with x multiplied by the facing. — src/game/entities/player/HeroRig.ts:391-425
80. `setWeaponHidden(true)` hides the weapon (Arrow Storm's thrown bow); `setLift(px)` sets `parts.y = −px` (the body stays); `setFlash(on)` sets every slot sprite and the weapon to tint 0xffffff in FILL mode (not the glow copy), off = `clearTint`. Player flashes for 100 ms per hit (timer restarted by a new hit). — src/game/entities/player/HeroRig.ts:333-341, 428-441; src/game/entities/Player.ts:499-512

### O. Weapon swing

81. `WeaponSwing.trigger(weaponType, aimY)` stops any running swing, resets the offset {x 0, y 0, rotation 0, scaleMul 1}, then tweens the offset object (never a sprite): sword → rotation 0 → −0.3 (40 ms, Quad.Out) → 1.1 (60 ms, Quad.Out) → 0 (120 ms, Quad.InOut), chained, each from the last end; bow → x 0 → 4 (80 ms, Quad.Out) → 0 (140 ms, Quad.InOut); staff → scaleMul 1 → 1.15 over 110 ms (Quad.Out) yoyo; anything else (fist) → x 0 → 4 and y 0 → aimY × 6 over 110 ms yoyo. On completion the offset is reset. — src/game/entities/player/WeaponSwing.ts:20-130
82. The offset is applied only in `placeWeapon` (see 66); the bow's kick peak (80 ms) is the arrow release moment used by ProjectileAttack (see 02-hero-combat). — src/data/heroArt.config.ts:109-118

### P. Item outline glow and hero aura (run)

83. Outline dirty key (`heroItemGlowKey`): "" when neither weapon nor armor has a glow step (level < 6); else `w:<weaponLook>:<step>|a:<armorStep>` (weapon part `<step>` alone when the weapon has no step). Only weapon and armor glow on the run hero. — src/game/entities/playerAppearance.ts:37-53; src/game/entities/Player.ts:437-442
84. `HeroItemGlow.apply(weaponLevel, armorLevel)` tears down the old filters, then for each item with a glow step adds a Phaser 4 Glow filter (`filters.internal.addGlow(color = step.phaserColor, outerStrength = step.outlineStrengthMin, innerStrength 0, scale, knockout, quality 6, distance 10)`, `setPaddingOverride(null)`) and a tween of `outerStrength` to `step.outlineStrengthMax` over `step.durationMs`, Sine.InOut, yoyo, repeat −1. Weapon: scale = 1 / weaponBaseScale (= 256 / heightPx), not knockout; the archer's thrown bow gets the same step with scale 1 / (42 / 256). Armor: on the glow copy container, scale 1, knockout (only the outline shows). The copy container is visible only while an armor glow is active. — src/game/entities/player/HeroItemGlow.ts:12-151; src/game/entities/Player.ts:190-208
85. Glow step lookup: null below +6; levels above +15 clamp to +15; step table in src/styles/tokens.ts (fields used here: `phaserColor`, `outlineStrengthMin/Max`, `durationMs`). — src/styles/tokens.ts:245-263
86. Hero aura: step = the lowest level over the 5 class slots (weapon, armor, helmet, gloves, boots), null when any is empty or the lowest is < 11 (rings and amulets never count). Dirty key `u:<step>`. When set: one sprite `glow_mask` at (0, −4), blend ADD, tint `aura.phaserColor`, scale base × 0.9 with base = (44 / 64) × `aura.runScale`, alpha `runAlphaMin`, added at container index 0, tween to scale base and alpha `runAlphaMax` over `runPulseMs`, Sine.InOut, yoyo, repeat −1. — src/data/heroAura.rules.ts:7-36; src/game/entities/playerAppearance.ts:59-62; src/game/entities/Player.ts:430-485
87. `glow_mask` texture (RunScene, once): 64×64, 32 concentric white circles at α0.06 with radius 32 × i/32 for i = 32..1 (alpha accumulates toward the centre). Also used by the Golden Ward sparks. `fx_particle` (4×4 white square) is built next to it for the enemy death emitter (see 03-enemies). — src/game/scenes/RunScene.ts:1920-1957

### Q. Lobby hero drawing (canvas 2D)

88. `useHeroArt()` loads once per app (shared state): the lobby atlas image + JSON, parts.json, the three weapon PNGs and the three rig files, all in parallel (`Promise.all`); any failure sets status "failed" once (console warning, never retried); status "loading" → "ready". — src/composables/useHeroArt.ts:30-90
89. Fit: the box fitted is the rig's `idleBounds` united with the held weapon's opaque box corners over every frame of Idle and IdleBlinking (no swing, with the still hand), cached per rig and weapon type; pxPerUnit = max(0, min((W − 2m) / boundsW, (H − 2m) / boundsH)); origin = box centre − bounds centre × pxPerUnit; m = largest glow `outlineRem` × px-per-rem (device px). — src/components/meta/heroCanvasDraw.ts:172-308
90. `layoutHeroFrame`: drawScale = pxPerUnit / lobby atlas `meta.scale` (0.8361); per slot (draw order and face from the baked frame floor(frame), transforms blended at the fractional frame) place with `placeSlot` + still pose (not in Died), dest = spriteSourceSize offset − pivot × sourceSize; stable insertion sort by order; the weapon (whole 256×256 PNG, dest = −handle × 256) is always drawn last. Look tables are cached per parts file, hero and look key (at most 200, then cleared). — src/components/meta/heroCanvasDraw.ts:111-170, 323-417
91. Glow rings in the lobby: drawn on an offscreen canvas with `shadowColor = step.color`, `shadowBlur = step.outlineRem × pxPerRem`, then the parts' own pixels erased (`destination-out`), blitted with alpha = 1 if `cssPulseSeconds` is null else alphaMin + (1 − alphaMin) × (0.5 − 0.5·cos(2π·t / cssPulseSeconds)). Armor ring (Body + arms) goes directly below the first Head/Face/Weapon in the draw order; the weapon ring after everything. — src/components/meta/heroCanvasDraw.ts:458-556
92. `HeroRigCanvas` (Character screen): rAF loop while the document is visible and the art not failed; backing store = CSS size × min(devicePixelRatio, 3); play clock = elapsed × 0.75 (`LOBBY_PLAYBACK_RATE`); a blink is scheduled 3000–6000 ms (real time, `Math.random`, unseeded) after start/after the last blink and starts only at the next Idle loop boundary at or after its due time; after the blink the Idle restarts at frame 0. The clock resumes where it stopped after a hidden spell. — src/components/meta/HeroRigCanvas.tsx:24-261
93. `HeroPortrait` (carousel card): draws Idle frame 0 once when the art is ready and again only when the look key, art status or loaded files change or the canvas is resized; no glow options are passed (so no rings). — src/components/meta/HeroPortrait.tsx:1-134

### R. Attack effect art (effects atlas)

94. Lightning beam (staff): pool of 16 sprites (`effects_atlas`, frames `lightning/0..5`), origin (0.5, 0), depth 12, normal blend (`BEAM_BLEND_ADD = false`). `playBeam(x1, y1, x2, y2, anchor?)`: refused when the distance < 8 px or the pool is full; rotation = atan2(dy, dx) − π/2; scale = (24 / sourceWidth, distance / sourceHeight) (source 77×429). Frame = floor(elapsed × 30 / 1000); in the last frame alpha = 1 − (position − 5); released at 200 ms. An anchored beam re-reads its start each update from the staff crystal (`writeBeamStart`), keeps the end fixed, hides for that frame if shorter than 8 px. Only the first bolt of a chain is anchored. — src/game/systems/LightningEffectSystem.ts:87-234; src/game/systems/attacks/HitscanLightning.ts:73-100
95. Impact halo: pool of 16 images of texture `lightning_halo` (44×44: disc radius 22 0x6fd6ff α0.8, white core radius 9.9 α1), depth 11, unscaled; alpha = (1 − t/180)³; released at 180 ms. Void Blink builds its own LightningEffectSystem with its own beam pool and 0 halos. — src/game/systems/LightningEffectSystem.ts:55-64, 149-199; src/game/systems/skills/VoidBlink.ts:174
96. Blood splash (`HitSparkSystem`): pool 32, frames `blood/0..7`, origin (0.5, 0.52), depth 9, scale 40 / 174; `play(x, y, dirX, dirY)` rotation = atan2(dirY, dirX) + 2.57; 30 fps, last frame fades linearly, released at 8 × 1000 / 30 = 800/3 ms (≈ 266.67); pool full → skipped. Played on arrow hits (flight direction) and sword melee hits only (direction hero → target, or the aim when on top; the fist splashes nothing). — src/game/systems/HitSparkSystem.ts:35-109; src/game/scenes/RunScene.ts:1448,1485; src/game/systems/attacks/MeleeCleave.ts:73-115
97. Fire slash (`SwordSlashSystem`, sword only): pool 4, frames `slash/0..11`, origin (0.6625, 0.558), depth 12. `play(anchor, aimX, aimY, facing, range, arcDeg)`: placement per `writeSlashPlacement`; elapsed starts at −40 ms (hidden during the wind-up), then follows the hero container each update, frame = floor(elapsed × 40 / 1000), released at elapsed ≥ 300 ms (340 ms after play). Pool full → skipped. — src/game/systems/SwordSlashSystem.ts:23-132
98. `writeSlashPlacement`: aimAngle = atan2(aimY, aimX); reachScale = range / (0.4525 × sourceWidth) (source 400); acrossScale = reachScale × arcDeg / 90; scaleX = reachScale; facing right → rotation = aim + 3.37, scaleY = −acrossScale; facing left → rotation = aim − 3.37, scaleY = +acrossScale. — src/data/swordSlash.rules.ts:26-46
99. Arrow look: effects frame `arrow/0`, origin 0.5, untinted, scale = 36 / sourceWidth (96) for every arrow (crit or not), rotation = atan2(dir), depth 8; hit box from the trimmed size (see 02-hero-combat). — src/game/entities/Projectile.ts:340, 365-385; src/game/pools/ProjectilePool.ts:23-33
100. All effect systems step frames on the delta RunScene passes (no Phaser animations/tweens), so they pause with the game, slow with the Void Blink time scale and the dev speed, and keep running (raw delta) in the dying and victory-collect loops; `update(0)` changes nothing; `clear()` releases everything (run end, shutdown). Swap-remove pools: slots [0, count) play. — src/game/systems/LightningEffectSystem.ts:163-261; src/game/scenes/RunScene.ts:1233-1236, 1288-1296, 1306-1316, 2324-2326

### S. Skill art (skills atlas)

101. `skills_atlas` frame names: single frames `dagger/0`, `daggerMega/0`, `shuriken/0`, `shurikenMega/0`, `toxic/0`, `toxicMega/0`; sequences `fireball/0..7`, `meteor/0..11`, `wind/0..17`, `haloOrb/0..11`, `fireExplosion/0..11`, `fireballBurst/0..13`, `typhoon/0..11` (94 frames). How each skill draws them (sizes, fps, depths, body radii in src/data/skillArt.config.ts) is documented with the skills in 02-hero-combat. — src/game/effects/skillAssets.ts:17-46; src/data/skillArt.config.ts:8-125
102. Effects atlas extra frames for special skills (`voidBlast/0..9`, `groundHit/0..7`, `earthSpike/0..11`, `manaShield/0..11`): names built in effectAssets; drawing in 02-hero-combat. — src/game/effects/effectAssets.ts:52-74; src/data/effectArt.config.ts:104-111

### T. Item art keys and ground-drop aura

103. 52 item art keys in a fixed order: the 36 armor-like `<look>-<slot>` (looks knight1..3, archer1..3, shaman1..3 × helmet, armor, gloves, boots), `dex_sword`, `dex_bow`, `dex_staff`, `dex_ring`, `might_ring`, `reach_ring`, `dex_amulet`, `vitality_amulet`, `fury_amulet`, the 6 material ids, `fallback`. — src/itemArt/art.ts:25-45
104. `itemArtKey(baseId, rarity)`: unknown base → fallback; weapon/ring/amulet → the base id if it is one of the 9 known keys, else fallback; armor-like → `<lookForItem>-<slot>` if known, else fallback. `materialArtKey(m)` = m. — src/itemArt/art.ts:56-70
105. Ground-drop aura colour: item → rarity colour (common none, uncommon #6ea74a, rare #5b92c4, epic #a876d8, legendary #e8a23a); scroll materials → the rarity colour of their rank (`scrollRankRarity`); enhancement stone #7dd3fc; purity stone #c4b5fd; numbers are the hex parsed. Label colour = aura colour, or common #b5a992. Label name = item display name (+ " +N" when level > 0) or material name. Drawing of the drop and its glow: see 04-loot-items. — src/itemArt/aura.ts:13-80; src/styles/tokens.ts:42-95
106. Lobby icons: `itemIconUrl(key)` = the URL of `src/assets/items/icons/<key>.webp`, else the fallback icon URL, else "". Run: GearDrop shows the loot-atlas frame of the key, or `fallback` when the atlas lacks it. — src/assets/items/index.ts:11-36; src/game/entities/GearDrop.ts:181-182

### U. Card icon sheet

107. `card-icons.webp` is one sheet of 21 icons, 7 columns × 3 rows, 128 px cells, 4 px gutters between cells only (920×392). Cell i = column i % 7, row floor(i / 7), in `CARD_ICON_KEYS` order (6 actives, 6 megas, 7 passives, 2 fallback rewards). The level-up UI draws it as a CSS background scaled to `--icon-size` (see 06-in-run-ui). — src/assets/cardIcons/layout.ts:5-40; src/assets/cardIcons/index.ts:4-6; src/components/game/levelUp/cardIcon.ts:15-39

### V. HitEffects (not a visual)

108. Despite its name, `HitEffects` is gameplay: on every enemy/boss hit, lifesteal heal accumulates `lifestealHeal(damage, lifesteal)` into a carry and heals whole points (floor(carry + 1e−9)), calling `onHealed` when HP changed; then, for a freezable target, `rollFreeze(effectsRng, freezeChance)` freezes it (a boss draws no roll). Effects are set from the hero's `RunEffects`. Rules: see 04-loot-items (item options) and 02-hero-combat. — src/game/systems/HitEffects.ts:28-67

### W. Asset files and loading (what the port re-imports)

109. All game art is under `src/assets/` and is imported through Vite (hashed URLs; JSON imported with `?url` so it is fetched, not bundled). Stage art and item icons are never inlined as data URLs (`assetsInlineLimit` returns false for `/src/assets/stages/` and `/src/assets/items/icons/`; other files keep Vite's 4 KB rule). — vite.config.ts:18-22; scripts/stage-art/inlineLimit.ts:4-15
110. Phaser loads in `RunScene.preload` (each only if not cached; the orc sheets are queued on every preload without a check and rely on Phaser's loader skipping keys already in the texture cache): run hero atlas `hero_run`, rig JSONs `hero_rig_<hero>` (all three), `hero_parts`, `effects_atlas`, `skills_atlas`, `item_loot` (loot atlas), the starting look's stage art, weapon images `wpn_sword|bow|staff` (the 256×256 dex_*.png item art), and the orc spritesheets (480×480 frames, see 03-enemies). There is no separate boot/loader scene. — src/game/scenes/RunScene.ts:317-380
111. Vue loads the lobby hero art through `useHeroArt` (fetch/Image), item icons through `<img src>` URLs, the card sheet as a CSS background (pre-decoded once by `warmCardIconSheet`). — src/composables/useHeroArt.ts:37-81; src/assets/items/index.ts:33-36; src/components/game/levelUp/cardIcon.ts:47-55
112. `public/` holds `favicon.svg` (used by index.html), `icons.svg` and `assets/items/dex_vest.png`, the last two unreferenced by code. `src/assets/vite.svg` and `vue.svg` are also unreferenced. — index.html:5

### X. Art build scripts (offline, run by hand, never in CI)

113. Common: Node runs TypeScript directly (`node scripts/<x>/build.ts`); images processed with `sharp` (lanczos3 resize, `fit: "fill"`); WebP options `{ quality: 90, alphaQuality: 100, effort: 6 }` (card sheet: quality 80); shelf packer into one power-of-two page ≤ 2048 (padding 2 px, rows by height desc then width desc then name; smallest page area first, then squarer, then wider), frames trimmed to alpha > 0, Phaser JSON-hash output sorted by name. Every build measures "WebP bytes + gzipped JSON bytes" (Node `gzipSync` defaults), and an over-budget output writes nothing (exit code 2). Exception, the card sheet: resize `fit: "cover"` (position centre), it measures the WebP bytes only (no JSON) and an over-budget sheet exits with code 1 (the previous sheet is kept). Raw CraftPix packs live outside the repo (`HERO_PACKS_DIR`, required, for hero and item art; `EFFECT_PACKS_DIR` for effects, skills and card art and `STAGE_PACKS_DIR` for stage art, both defaulting to `$HOME/Downloads`). — scripts/hero-art/atlas.ts:6-134; scripts/hero-art/raw.ts:15-36; scripts/hero-art/config.ts:214-221, 256-271; scripts/card-art/build.ts:52-58, 88-93; scripts/card-art/config.ts:11-12, 70; scripts/effect-art/config.ts:336; scripts/stage-art/config.ts:434
114. `hero-art:build`: parses each base character's Spriter `.scml`, samples the 9 part timelines at 15 fps into `HeroRigFile` v3 tables (one per hero: warrior/knight1, archer/archer1, mage/shaman1; clips Idle, IdleBlinking, Walk, Run, Died + the hero's skill clips), reads every character's part placements at Idle key 0 (`parts.json`), computes anchor/bounds/heights; runPxPerUnit = 48 / (largest heroHeight) rounded to 6 decimals; run atlas scale = round(2 × 48 / ref, 4), lobby atlas scale = round(2 × 240 / ref, 4); budget 1,048,576 bytes. The `.scml` reader is a small XML parser (`scml.ts`); the sampler (`spriter.ts`) follows the Spriter runtime rules: the mainline key curve remaps time first, timeline keys are interpolated with the key curve (instant = hold, linear, quadratic, cubic, bezier solved by 60 bisection steps), angles follow the key `spin` direction (spin 0 = hold), children compose into parents (position scaled then rotated, angles add or subtract when mirrored, scales and alpha multiply), and Spriter y-up degrees are turned into screen y-down radians (y and angle negated). Died and the skill clips JumpStart and Throwing are sampled as non-looping (JumpLoop loops). Frames per clip = ceil(durationMs × 15 / 1000 − 1e−9), plus one for a non-looping clip (its end pose); looping frame i is sampled at i × duration / frames, non-looping at i × duration / (frames − 1) (added in verification; scripts/hero-art/bake.ts:97-106). — scripts/hero-art/build.ts:38-300; scripts/hero-art/bake.ts:588-631; scripts/hero-art/config.ts:101-221; scripts/hero-art/spriter.ts:62-240; scripts/hero-art/scml.ts:1-360
115. `item-art:build`: 36 armor icons composed from the hero part images posed by the theme hero's Idle frame 0 (helmet adds the hero's Face_01 unless knight3; gloves are moved side by side with 15% overlap); weapons from `src/assets/items/dex_*.png`; jewelry, gems and one scroll picture from CraftPix packs (scroll ranks tinted: low none, medium #5b92c4, high #a876d8, highest #e8a23a); fallback = a grey pouch from inline SVG. Each picture is fitted (aspect kept, longest side = cell × (1 − 2 × padding), centred) into 128 px lobby icons (padding 0.06) and 56 px run frames (padding 0); budgets lobby 614,400, run 153,600. — scripts/item-art/config.ts:22-166; scripts/item-art/fit.ts:15-27; scripts/item-art/build.ts:76-300; scripts/item-art/layout.ts:82-142
116. `effect-art:build` / `skill-art:build` (`--atlas skills`, `--dry-run`): each effect's frames resized by its scale and trimmed; skills may cut a painted checkerboard to alpha (flood fill: light ≥ 150, chroma ≤ 24), rotate hue, mask radially, add an outer glow; budgets 524,288 each. — scripts/effect-art/build.ts:1-178; scripts/effect-art/config.ts:8-371; scripts/effect-art/cutout.ts:1-387
117. `stage-art:build [lookIds…]`: per look, ground = pack bg resized ×0.5 (alpha removed, optional `modulate`: jungle brightness 1.1 saturation 0.7, crypt brightness 1.35); edge = lip rows (bottom 48 rows of land_18) over fill rows (237 opaque rows of land_17), ×0.225 → 64 px tall (crypt: wall_1 rows 11..240, ×64/230, no lip); props/obstacles/torch handle resized by per-piece scales (props ≤ 24 px, obstacles ≤ 32 px tall), crypt bone icons cropped to alpha first, fire frames aligned bottom-centred on one shared canvas; budget 524,288 per look. All selected looks are built in memory first; one over budget writes nothing. — scripts/stage-art/build.ts:42-313; scripts/stage-art/config.ts:9-399
118. `card-art:build`: 21 icons resized to 128 px cells with 2 px edge extrusion into the gutters, one WebP (quality 80), budget 102,400 (over budget keeps the previous sheet). — scripts/card-art/build.ts:29-106; scripts/card-art/config.ts:9-97
119. `dev:phone`: finds the Mac's LAN IPv4 (en0, en1, then any non-internal), requires `server/.env`, fails if port 3000 or 5173 is busy, starts `npm --prefix server run start:dev` with `ALLOWED_ORIGINS` + `http://<ip>:5173` and `npx vite` with `VITE_API_BASE_URL=http://<ip>:3000`; Ctrl+C or either exit stops both. Dev tooling only. — scripts/dev-phone.mjs:15-95

## Formulas and constants

### World and depths

| Constant | Value | Source |
|---|---|---|
| WORLD_HALF_PX / MIN / MAX / SIZE | 1500 / −1500 / 1500 / 3000 px | src/data/world.config.ts:4-7 |
| Ground depth (art and fallback) | −100 | src/game/systems/StageLookSystem.ts:42 |
| PROP_DEPTH | −90 | src/data/stageLooks.config.ts:70 |
| EDGE_DEPTH | −80 | src/data/stageLooks.config.ts:71 |
| TORCH_DEPTH | −78 | src/data/stageLooks.config.ts:75 |
| OBSTACLE_SHADOW_DEPTH | −75 | src/data/stageLooks.config.ts:73 |
| OBSTACLE_DEPTH / DEV outline | −70 / −69 | src/data/stageLooks.config.ts:76; src/game/systems/StageObstacles.ts:41 |
| Fallback border depth | −50 | src/game/systems/StageLookSystem.ts:61 |
| Gear drop / enemy / boss / hero container (for context) | 4 / 6 / 7 / 10 | src/game/entities/GearDrop.ts:92; src/game/entities/Enemy.ts:267; src/game/entities/Boss.ts:107; src/game/entities/Player.ts:185 |
| Arrow / blood splash | 8 / 9 | src/game/entities/Projectile.ts:291; src/data/effectArt.config.ts:72 |
| Halo / beam / slash | 11 / 12 / 12 | src/data/effectArt.config.ts:39,17,102 |
| POLLEN_DEPTH / VIGNETTE_DEPTH | 20 / 21 | src/data/stageLooks.config.ts:77-78 |

### Stage looks and layout

| Constant | Value | Source |
|---|---|---|
| STAGE_COUNT / themes / tiers per theme | 50 / 5 / 10 | src/data/stages.config.ts:9-10; src/data/stageLayout.rules.ts:20 |
| STAGE_LENGTH_MS | 900,000 ms | src/data/stages.config.ts:12 |
| LAYOUT_BASE_SEED | `"b6d928c32c649c6f625f0543c045e305"` | src/data/stageLooks.config.ts:26 |
| Seed labels | `layout:<lookId>:<n>`, `obstacles:<lookId>:<n>`, `pollen:<lookId>:<n>` | src/data/stageLayout.rules.ts:131; src/data/obstacleLayout.rules.ts:59; src/game/systems/StageLookSystem.ts:283 |
| PROP_JITTER_SHARE / OBSTACLE_JITTER_SHARE | 0.3 / 0.3 of a cell per axis | src/data/stageLooks.config.ts:29,44 |
| PROP_FIELD_MARGIN_PX / OBSTACLE_FIELD_MARGIN_PX | 64 / 96 px | src/data/stageLooks.config.ts:31,42 |
| PROP_CELL_SPARE / OBSTACLE_CELL_SPARE | 2 / 2 cells per item | src/data/stageLooks.config.ts:56,46 |
| PROP_MAX_HEIGHT_PX / OBSTACLE_MAX_HEIGHT_PX | 24 / 32 px (build-time caps, checked by tests) | src/data/stageLooks.config.ts:33,40 |
| OBSTACLE_MIN_HALF_THICKNESS_PX | 10 px (also the `resolveMove` sub-step) | src/data/stageLooks.config.ts:38 |
| OBSTACLE_MIN_GAP_PX | 96 px (shape–shape and shape–edge) | src/data/stageLooks.config.ts:48 |
| OBSTACLE_GRID_CELL_PX / OBSTACLE_QUERY_MARGIN_PX | 128 / 48 px | src/data/stageLooks.config.ts:50,52 |
| DROP_CLEARANCE_PX | 16 px | src/data/stageLooks.config.ts:54 |
| PROP_OBSTACLE_CLEARANCE_PX | 8 px | src/data/stageLooks.config.ts:58 |
| OBSTACLE_SHADOW_ALPHA / WIDTH_SHARE / HEIGHT_SHARE | 0.45 / 1.25 / 0.45 (both shares × shape width) | src/data/stageLooks.config.ts:61-65 |
| OBSTACLE_FADE_MS | 400 ms (full 0↔1) | src/data/stageLooks.config.ts:67 |
| Push epsilon / surface epsilon / tiny² / passes | 0.001 px / 0.01 px / 1e−12 / 2 | src/data/obstacleCollision.rules.ts:47-53 |
| PARTICLE_POOL_MAX / POLLEN_VIEW_MARGIN_PX | 48 / 32 px | src/data/stageLooks.config.ts:81,83 |
| Pulse floor / span | 0.3 / 0.35 (alpha 0.3..1.0 × base) | src/game/systems/AmbientParticles.ts:23-24 |
| Vignette texture / clear share | 256 px / 0.45 | src/game/systems/StageLookSystem.ts:46-48 |
| Shadow texture / solid share | 64 px / 0.35 | src/game/systems/StageObstacles.ts:33-35 |
| Torch PHASE_STEP / origin | 3 frames / (0.5, 1) | src/game/systems/EdgeTorches.ts:13-17 |
| Fallback tile / border | 64 px / 32 px, colours in Behaviour 22-23 | src/game/systems/StageLookSystem.ts:40,58-61 |

Particle tuning (`PARTICLE_TUNING`, src/data/stageLooks.config.ts:95-166):

| Kind | texture | size px | speed px/s | heading rad ± spread/2 | alpha | sway px / period ms | tilt rad | pulse ms |
|---|---|---|---|---|---|---|---|---|
| pollen (meadow) | dot | 4 | 6–18 | π, spread 2π | 0.2–0.45 | 0 / 0 | 0 | 0 |
| leaves (autumn) | leaf | 5 | 16–30 | π/2, spread 0.6 | 0.35–0.6 | 10 / 2400 | 0.5 | 0 |
| fireflies (jungle) | dot | 4 | 4–10 | π, spread 2π | 0.15–0.5 | 0 / 0 | 0 | 2000 |
| snow (frost) | dot | 3 | 20–40 | π/2, spread 0.4 | 0.15–0.35 | 4 / 3000 | 0 | 0 |
| dust (crypt) | dot | 3 | 1–4 | π, spread 2π | 0.12–0.3 | 0 / 0 | 0 | 0 |

Per-look art (`LookArt`, src/data/stageLooks.config.ts:217-430) and tier endpoints (436-483):

| Look | groundTint | propTint | edge px | props | obstacles | start clear | particles | vignette colour | particle colour | kind | shadow colour | torches | tier I tint / vig | tier X tint / vig |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| sunlitMeadow | 0xe2e8d4 | 0xffffff | 64 | 50 | 32 | 240 | 24 | 0x2a3a10 | 0xfff3b0 | pollen | 0x1a2008 | none | 0xffffff / 0.4 | 0xd8c4a8 / 0.55 |
| autumnForest | 0xe4dcc8 | 0xffffff | 64 | 50 | 32 | 240 | 24 | 0x3a2008 | 0xd9822b | leaves | 0x2a1a08 | none | 0xffffff / 0.4 | 0xd8c4a8 / 0.55 |
| emeraldJungle | 0xdce0d0 | 0xffffff | 64 | 50 | 32 | 240 | 20 | 0x0a2a10 | 0xfff0c8 | fireflies | 0x0a1a08 | none | 0xffffff / 0.4 | 0xd8c4a8 / 0.55 |
| frostpeakPass | 0xb4bccc | 0xffffff | 64 | 50 | 32 | 240 | 28 | 0x1a2a40 | 0xffffff | snow | 0x283850 | none | 0xffffff / 0.4 | 0xc4c8d8 / 0.55 |
| darkCrypt | 0xffffff | 0xffffff | 64 | 50 | 32 | 240 | 24 | 0x000000 | 0xb8b0a0 | dust | 0x000000 | handle `torch`, fire `fire_1..7`, 50 ms/frame, spacing 375 px | 0xffffff / 0.5 | 0xc8c0c8 / 0.7 |

Formulas:
- Tier entry i (0..9): channel_c = round(first_c + (last_c − first_c) × i/9); vignetteAlpha = first + (last − first) × i/9 (exact `last` at i = 9).
- Tint = per channel round(a_c × b_c / 255).
- Prop grid: columns = ceil(sqrt(propCount × 2)) = 10; cell = 2872 / 10 = 287.2 px; jitter ≤ 86.16 px.
- Obstacle grid: columns = ceil(sqrt(32 × 2)) = 8; cell = 2808 / 8 = 351 px; jitter ≤ 105.3 px.
- Collision grid: 24 × 24 cells of 128 px.
- Edge strips: centre ±(1500 + 64/2) = ±1532; top/bottom length 3000 + 2 × 64 = 3128.
- Torches: 8 per strip × 4 = 32; halfExtent 24.5 px; loop 350 ms.
- Obstacle shadow size: (2.5 × halfWidth) × (0.9 × halfWidth) px.

### RNG used by the layouts (shared with the whole game)

- `createRng(seed)`: seed must be 32 lowercase hex chars → 4 uint32 words (big-endian hex slices); sfc32 generator: t = a + b + d; d = d + 1; a = b ^ (b >>> 9); b = c + (c << 3); c = (c << 21) | (c >>> 11); c = c + t; return (t >>> 0) / 4294967296 (all with 32-bit wraparound); the first 12 draws are discarded. — src/data/rng.ts:56-80
- `deriveSeed(seed, label)`: state = FNV-1a 32 over the label's UTF-8 bytes (offset 0x811c9dc5, prime 0x01000193); for each of the 4 seed words: state = ((state ^ word) + 0x9e3779b9) >>> 0, word_out = fmix32(state) with `m = imul(s ^ (s >>> 16), 0x85ebca6b); m = imul(m ^ (m >>> 13), 0xc2b2ae35); m ^ (m >>> 16)`; output = 4 words as 8-hex each. — src/data/rng.ts:91-119 (the rest of the RNG, e.g. `fromState`, belongs to 01-run-loop / 09-state-persistence).

### Hero art

| Constant | Value | Source |
|---|---|---|
| LOCOMOTION_CLIP | "Walk" | src/data/heroArt.config.ts:12 |
| SKILL_CLIP_HOLDS_WEAPON_ARM | Throwing false, JumpStart true, JumpLoop true | src/data/heroArt.config.ts:16-20 |
| WEAPON_IMAGE_PX | 256 px | src/data/heroArt.config.ts:23 |
| WEAPON_HAND / WEAPON_ARM | Right_Hand / Right_Arm | src/data/heroArt.config.ts:27-31 |
| WEAPON_ART.sword | handle (0.3, 0.82), angle −1.18 rad, height 42 px, dx 2, dy 0, flipX false, opaque (0.175, 0.035)–(0.762, 0.997) | src/data/heroArt.config.ts:57-66 |
| WEAPON_ART.bow | handle (0.42, 0.715), angle −2.3 rad, height 42 px, dx 2, dy 0, opaque (0.292, 0.097)–(0.704, 0.911), arrowStart (0.525, 0.438) | src/data/heroArt.config.ts:67-79 |
| WEAPON_ART.staff | handle (0.28, 0.8), angle −2.25 rad, height 60 px, dx 4.8, dy 0, opaque (0.222, 0.089)–(0.774, 0.895), beamStart (0.604, 0.309) | src/data/heroArt.config.ts:80-92 |
| WEAPON_ARM_POSE | sword (0, 0, 0); bow (dx 0, dy −1, angle 0); staff (0, 0, 0) | src/data/heroArt.config.ts:100-104 |
| SWORD_SLASH_TIMING | windUp 40 ms, slash 60 ms, recover 120 ms | src/data/heroArt.config.ts:112 |
| BOW_KICK_TIMING | release 80 ms, recover 140 ms | src/data/heroArt.config.ts:118 |
| DEATH_SCREEN_DELAY_MS | 1500 ms (Died clip itself 500 ms) | src/data/heroArt.config.ts:124 |
| LOBBY_PLAYBACK_RATE | 0.75 | src/data/heroArt.config.ts:131 |
| BLINK_INTERVAL_MS | 3000–6000 ms | src/data/heroArt.config.ts:134 |
| RUN_DRAW_SCALE | 0.5 | src/data/heroArt.config.ts:137 |
| FACING_DEAD_ZONE | 0.2 | src/heroArt/frames.ts:21 |
| Run atlas meta.scale / lobby atlas meta.scale | 0.1672 / 0.8361 | src/assets/heroes/run-atlas.json; src/assets/heroes/lobby-atlas.json |
| runPxPerUnit (all three rigs) | 0.083606 | src/assets/heroes/*.rig.json |
| Run pxPerUnit actually used | 0.1672 × 0.5 = 0.0836 | src/game/entities/player/HeroRig.ts:167 |
| Hero heights (rig units) | warrior 542.12, archer 535.96, mage 574.12 → ≈ 45.3 / 44.8 / 48.0 px in the run | src/assets/heroes/*.rig.json |
| Swing: sword rotations | −0.3 rad wind-up, 1.1 rad slash | src/game/entities/player/WeaponSwing.ts:23-24 |
| Swing: bow kick / staff pulse / fist | +4 px (80 ms out, 140 ms back) / ×1.15 / +4 px x and aimY × 6 px y; staff and fist 110 ms each way (yoyo) | src/game/entities/player/WeaponSwing.ts:20-46 |
| ITEM_GLOW_QUALITY / ITEM_GLOW_DISTANCE | 6 / 10 | src/game/entities/player/HeroItemGlow.ts:13-14 |
| Aura: base size / texture / y | 44 px / 64 px / −4 px; start scale × 0.9 | src/game/entities/Player.ts:26-32, 460 |
| AURA_FIRST_LEVEL | 11 | src/data/heroAura.rules.ts:7 |
| Hit flash | 100 ms, tint 0xffffff FILL | src/game/entities/Player.ts:499; src/game/entities/player/HeroRig.ts:55 |
| Lobby canvas max pixel ratio / default root font | 3 / 16 px | src/components/meta/HeroRigCanvas.tsx:24-25 |

Run hero formulas:
- Slot sprite: position = (compose(bone, placement) − anchor) × 0.0836; rotation = composed angle; scale = composed scale × 0.5; origin = (pivotX, pivotY).
- Weapon sprite: see Behaviour 66 with pxPerUnit 0.0836, runPxPerUnit 0.083606 (heroScale = 0.0836 / 0.083606 ≈ 0.999928); base scale = heightPx / 256 (sword/bow 0.1640625, staff 0.234375).
- Weapon glow Filter scale = 256 / heightPx (sword/bow 6.0952…, staff 4.2666…); thrown-bow glow scale = 256 / 42.
- Aura sprite base scale = (44 / 64) × runScale.

### Effects

| Constant | Value | Source |
|---|---|---|
| BEAM_WIDTH_PX / BEAM_FPS / BEAM_FRAME_COUNT | 24 px / 30 fps / 6 → 200 ms | src/data/effectArt.config.ts:5-11 |
| BEAM_MIN_LENGTH_PX / BEAM_POOL_SIZE | 8 px / 16 | src/data/effectArt.config.ts:14,42 |
| HALO_TINT / RADIUS / CORE_RATIO | 0x6fd6ff / 22 px / 0.45 | src/data/effectArt.config.ts:23-29 |
| HALO_OUTER_ALPHA / CORE_ALPHA / DURATION / POOL | 0.8 / 1 / 180 ms / 16 | src/data/effectArt.config.ts:32-43 |
| ARROW_LENGTH_PX | 36 px | src/data/effectArt.config.ts:50 |
| SPARK_SIZE_PX / FPS / FRAMES / POOL | 40 px / 30 / 8 → 800/3 ms (≈ 266.67) / 32 | src/data/effectArt.config.ts:53-69 |
| SPARK_ORIGIN / SPRAY_ANGLE | (0.5, 0.52) / −2.57 rad | src/data/effectArt.config.ts:62-66 |
| SLASH_FPS / FRAMES / POOL | 40 / 12 → 300 ms / 4 | src/data/effectArt.config.ts:78-99 |
| SLASH_ORIGIN / FORWARD_ANGLE | (0.6625, 0.558) / 3.37 rad | src/data/effectArt.config.ts:84-89 |
| SLASH_REACH_FRACTION / SLASH_ART_ARC_DEG | 0.4525 of frame width / 90° | src/data/effectArt.config.ts:93-96 |
| Special-skill frame counts | voidBlast 10, groundHit 8, earthSpike 12, manaShield 12 | src/data/effectArt.config.ts:106-111 |

Effect formulas: beam rotation = atan2(dy, dx) − π/2, scale = (24 / 77, d / 429); halo alpha = (1 − t/180)³; spark/beam last-frame alpha = 1 − (pos − (frames − 1)); spark rotation = atan2(dir) + 2.57, scale = 40 / 174; slash per Behaviour 98 with sourceWidth 400 (reach scale = range / 181).

### Item art, cards, budgets

| Constant | Value | Source |
|---|---|---|
| LOBBY_ICON_PX / LOOT_TEXTURE_PX | 128 / 56 px | scripts/item-art/config.ts:158-159 |
| ICON_PADDING / RUN_ICON_PADDING / GLOVES_OVERLAP | 0.06 / 0 / 0.15 | scripts/item-art/config.ts:161-164 |
| CARD_ICON_CELL_PX / GUTTER / COLUMNS / ROWS | 128 / 4 px / 7 / 3 | src/assets/cardIcons/layout.ts:36-40 |
| ATLAS_MAX_SIZE / ATLAS_PADDING | 2048 / 2 px | scripts/hero-art/config.ts:217; scripts/hero-art/atlas.ts:6 |
| BAKE_FPS / HERO_SCREEN_HEIGHT_PX / LOBBY_HERO_HEIGHT_CSS_PX | 15 / 48 / 240 | scripts/hero-art/config.ts:214-216 |

Budgets (WebP bytes + gzipped JSON bytes; current use measured on the shipped files, JSON gzipped with Node 22's `zlib.gzipSync` defaults as the builds do; another zlib build can differ by a few bytes):

| Output | Budget bytes | Current bytes | Use |
|---|---|---|---|
| Hero (run + lobby atlases, 3 rigs, parts) | 1,048,576 | 424,462 | 40.5% |
| Effects atlas | 524,288 | 507,409 | 96.8% |
| Skills atlas | 524,288 | 435,614 | 83.1% |
| Stage look sunlitMeadow / autumnForest / emeraldJungle / frostpeakPass / darkCrypt | 524,288 each | 27,673 / 24,124 / 21,757 / 23,151 / 26,577 | 5.3 / 4.6 / 4.1 / 4.4 / 5.1% |
| Item lobby icons (52 WebP) | 614,400 | 220,964 | 36.0% |
| Item run loot atlas | 153,600 | 76,551 | 49.8% |
| Card icon sheet | 102,400 | 74,832 | 73.1% |

(Budgets: scripts/hero-art/build.ts:38; scripts/effect-art/config.ts:315,319; scripts/stage-art/config.ts:311; scripts/item-art/config.ts:165-166; scripts/card-art/config.ts:11.)

## Data

- **src/data/stages.config.ts** — generated, not a table: `STAGES: StageConfig[]` of 50 entries {id `stage_<n>`, stageNumber 1..50, name, description, stageLengthMs 900000, lookId}; theme table of 5 {name, lookId, description}. Port: generate the same way or bake the 50 rows.
- **src/types/stages.ts** — `StageConfig`, `Difficulty` ("normal" | "hard"), `StagePhase`, `DebugSpeed` (1|2|4), `ClockDisplay`, `StageClockState`, `StageBlock` (stage-jump chip; removed by 042 Revision 1, see 07-meta-ui).
- **src/data/stageLooks.config.ts** — `LOOK_IDS` (5), constants above, `PARTICLE_TUNING` (5 kinds), `LOOKS: Record<LookId, StageLook>` where `StageLook` = {id, tierEnds {first, last: LookTier {tint 0xRRGGBB, vignetteAlpha 0..1}}, art: LookArt | null}. `LookArt` fields: groundTint, propTint, edgeWidthPx, props: PropPiece[] {frame, weight > 0}, propCount, obstacles: ObstaclePiece[] {frame, weight, shape: BlockShape {offsetX, offsetY, halfWidth, halfHeight, cornerRadius ≤ min(halves)}}, obstacleCount, startClearRadiusPx, particleCount, vignetteColor, particleColor, particleKind, obstacleShadowColor, edgeTorches: EdgeTorchArt {handleFrame, fireFrames ≥ 2, frameMs, spacingPx} | null. Prop lists: meadow 13 pieces (greenery_1..10 weight 1, decor_5..7 weight 0.5), autumn 12, jungle 10 (decor_5 weight 0.3), frost 9, crypt 14 (greenery, decor_14/15/31, bone_1/3/15/17/21/41, all weight 1). Obstacle lists: meadow 10, autumn 9, jungle 10, frost 10, crypt 12 pieces, weights 1 or 0.6; shapes have offsetX 0, offsetY 3–5, halfHeight 10 or 11, cornerRadius 4, 5, 10 or 11. All frame names must exist in the look's props atlas. Order of pieces matters (weighted pick walks the list).
- **src/types/stageLooks.ts** — the types above.
- **src/data/world.config.ts** — 4 constants (above).
- **src/data/heroArt.config.ts** — weapon art table (3 entries, `WeaponArt` fields in src/types/heroArt.ts:168-189), arm poses (3), timings and rates.
- **src/types/heroArt.ts** — `HeroRigFile` v3: {version 3, heroId, pack, baseLook, fps 15, anchor {x, y}, bounds, armorBounds, idleBounds (RigBounds {minX, minY, maxX, maxY}, anchor-relative), heroHeight, runPxPerUnit, slots (9, order Body, Head, Face, Left_Arm, Right_Arm, Left_Hand, Right_Hand, Left_Leg, Right_Leg), clips: Record<clip, ClipData>}. `ClipData` = {frames, durationMs, loop, x[], y[], angle[] (rad, clockwise), scaleX[], scaleY[], alpha[], order[] (draw order, −1 hidden), face[] (per frame, 1..3 or 0)}; arrays are flat `frame × 9 + slot` except `face`. `PartsFile` = Record<CharacterId, Partial<Record<RigSlot, PartPlacement {x, y, angle, scaleX, scaleY, pivotX, pivotY, w, h}>>>. Atlas = Phaser JSON hash {frames: {name: {frame, rotated false, trimmed, spriteSourceSize, sourceSize}}, meta {image, size, scale}}.
- **src/assets/heroes/{warrior,archer,mage}.rig.json** — clips: all three have Idle (9 frames, 600 ms, loop), IdleBlinking (9, 600, loop), Walk (12, 800, loop), Run (6, 400, loop), Died (9, 500, once); warrior adds JumpStart (4, 200, once) and JumpLoop (3, 200, loop); archer adds Throwing (7, 400, once). Anchors ≈ (−14, −129).
- **src/assets/heroes/parts.json** — 12 characters; the 9 gear characters have all 9 slots (knight3 no Face), barbarian has Body, Head, Face, Left_Arm, Right_Arm; archerGuy and magician2 have Head and Face. Every placement in the shipped file has pivot (0, 0) (the image top-left); source canvases are 128×128, 129×128, 320×240, 320×320, 480×480 or 600×600.
- **src/assets/heroes/run-atlas.json / lobby-atlas.json** — the same 87 frames (`<character>/<image>`: 9 gear characters × 8 body images, barbarian Body/Head/Left_Arm/Right_Arm + Face_01..03, archerGuy and magician2 Head + Face_01..03); run page 512×512 scale 0.1672, lobby page 2048×2048 scale 0.8361.
- **src/data/effectArt.config.ts**, **src/data/skillArt.config.ts** — scalar tuning constants (tables above; skill constants documented with the skills in 02-hero-combat).
- **src/assets/effects/effects-atlas.json** — 1024×2048 page, 69 frames: lightning 6 (source 77×429), arrow 1 (96×38), blood 8 (174×174), slash 12 (400×300), voidBlast 10, groundHit 8, earthSpike 12, manaShield 12.
- **src/assets/skills/skills-atlas.json** — 2048×1024 page, 94 frames (Behaviour 101).
- **src/assets/items/loot-atlas.json** — 512×512 page, 52 frames named by item art key, each a 56×56 source with the trimmed picture.
- **src/assets/stages/<look>/props-atlas.json** — per look: meadow 512×64 (23 frames), autumn 256×128 (21), jungle 256×128 (20), frost 256×128 (19), crypt 128×256 (34 incl. `torch` 13×28 and `fire_1..7` 14×21). Pieces are trimmed to their alpha box at build time (so most frames say `trimmed: false` with frame = source size; the 7 fire frames share one aligned canvas); the game reads `realWidth`/`realHeight` (the source size). meta.scale 1 (informational only).
- **src/assets/cardIcons/layout.ts** — 21 keys in sheet order.
- **src/styles/tokens.ts** — `GLOW_STEPS` (10 rows, levels 6..15) and `AURA_STEPS` (5 rows, 11..15): owned by 07-meta-ui; this area reads `phaserColor`, `outlineStrengthMin/Max`, `durationMs`, `outlineRem`, `color`, `alphaMin`, `cssPulseSeconds`, `runScale`, `runAlphaMin/Max`, `runPulseMs`.

Shipped art files (port re-import list):

| Folder | Files | Format / size |
|---|---|---|
| src/assets/stages/<look>/ (5 looks) | ground.webp (128×128), edge.webp (58×64; crypt 71×64), props-atlas.webp + .json | WebP |
| src/assets/heroes/ | run-atlas.webp (512²) + .json, lobby-atlas.webp (2048²) + .json, warrior/archer/mage.rig.json, parts.json, SOURCES.md | WebP + JSON |
| src/assets/items/ | dex_sword.png, dex_bow.png, dex_staff.png (256×256, also the held weapons), loot-atlas.webp (512²) + .json, icons/*.webp (52 × 128²) | PNG / WebP |
| src/assets/effects/ | effects-atlas.webp (1024×2048) + .json | WebP |
| src/assets/skills/ | skills-atlas.webp (2048×1024) + .json | WebP |
| src/assets/cardIcons/ | card-icons.webp (920×392) | WebP |
| src/assets/enemies/orc/ | 9 spritesheet PNGs (480×480 frames) — see 03-enemies; `enemies/orcs/` is an unreferenced duplicate folder | PNG |
| public/ | favicon.svg (used), icons.svg, assets/items/dex_vest.png (unused) | SVG / PNG |

Each art folder except `enemies/` has a SOURCES.md (stages: one file for all five looks) with the CraftPix pack ids and licence notes (CraftPix licence; skills also use Lior's Fantasy RPG Icons Pack and three Gemini-generated images).

## Inputs and outputs

In (what drives this area):
- RunScene `init` data `stageId` → `stageNumber` → `resolveStageLook` (preload + create); none → fallback. (01-run-loop)
- RunScene per-frame `update`: `stageLook.update(effectiveDelta)` in the main loop, `update(delta)` in the victory-collect loop, nothing in the dying loop or before start. Effects: `lightning/hitSparks/swordSlashes.update(effectiveDelta)` (main) or `(delta)` (dying, victory). — src/game/scenes/RunScene.ts:1233-1246, 1288-1317
- ArenaSystem → `ArenaObstacleLink.closeArena(cx, cy, r, instant)` / `openArena()` (03-enemies).
- Bridge DEV command → `setShapeOutlines(visible)`. — src/game/scenes/RunScene.ts:1098
- Player: `move` → `rig.setMovement(vector)` + `rig.update(delta)`; `updateAppearance(snapshot)` on every game-state change (gear, levels) → looks / aura / outline rebuilds; `playAttack(aimY)` → `swing.trigger`; damage → `setFlash`; death → `playDied()`; special skills → `playSkillClip`, `endSkillClip`, `setWeaponHidden`, `setLift`. (02-hero-combat)
- Attack strategies: `lightning.playBeam/playHalo`, `hitSparks.play`, `swordSlashes.play`. (02-hero-combat)
- Lobby: `HeroRigCanvas` / `HeroPortrait` props (heroId, inventory, equipped) from `useGameState` (07-meta-ui).

Out (what this area provides):
- `StageLookSystem.obstacles: ObstacleField | null` → Player.move, EnemyPool (post-update push-out + steering), XpSystem, GearDropSystem, BossDirector, SkillChestSystem, SpecialSkillSystem/VoidBlink.
- `StageLookSystem.arenaLink` → ArenaSystem; `openArena` returning true → `pushLootOutOfObstacles`.
- `StageLookSystem.cameraMargin` → camera bounds.
- `HeroRig.drawnCentreOffsetY`, `weaponBaseScale`, `getFacing()`, weapon/beam/arrow points → skills and attacks.
- `HeroRig.playDied()` duration (500 ms) → RunScene dying phase; `DEATH_SCREEN_DELAY_MS` 1500 → `run:ended.deathAnimMs` (01-run-loop).
- Item art keys/URLs and aura colours → ItemTile, PaperDollView, MaterialTile, MaterialTooltip, GearDrop, ground tooltip (04/07).
- No PhaserBridge events are emitted by this area; no server calls. The server receives copies of the pure data files (stages, looks, layout and collision rules, rng) through sync-shared; what it enforces (stage unlocks) is in 08-server-contract.

## Timings and order

1. Scene start: `preload` (hero art, effects, skills, loot atlas, starting look's stage art, weapons, orcs) → `create`: particle and glow textures → orc animations → `setupStageLook` (StageLookSystem constructor, Behaviour 14; camera bounds) → Player (HeroRig constructor → `setLooks(EMPTY_LOOKS)` → `update(0)`) → `updateAppearance` → camera follow → systems (LightningEffectSystem, HitSparkSystem, SwordSlashSystem built with fixed pools) → `wireObstacles` (before `beginRun`, which may restore a resumed fight) → run begins. — src/game/scenes/RunScene.ts:317-475, 665-667, 2194-2259
2. Per main frame (effects-relevant order): player.move (resolveMove → rig update) → … → lightning → hit sparks → sword slashes → basic attack (may play new beams/slashes, first drawn next frame at frame 0) → … → stage director → `stageLook.update` (obstacle fades, torches, particles, vignette); POST_UPDATE: enemies pushed out of obstacles. — src/game/scenes/RunScene.ts:1209-1246, 2232-2241
3. Sword attack: t = 0 swing starts and slash is queued hidden; 40 ms wind-up ends → slash visible from frame 0 while the sword slashes (60 ms) → sword recovers (120 ms, total 220 ms); slash frames run until 340 ms after the attack.
4. Bow attack: kick forward 80 ms (arrow released at the peak, see 02) → back 140 ms.
5. Death: `playDied` → Died clip 500 ms then holds; result screen after 1500 ms; during the dying loop beams/sparks/slashes keep playing on raw delta, stage look (particles, torches, fades) does not update.
6. Arena: close → affected obstacles stop blocking at once, fade out over 400 ms (instant on resume); open → block at once, fade in over 400 ms, loot pushed out the same call.
7. Particles appear on the first running frame (not before the start), placed in the camera's current view.
8. Lobby: art loads once per app session; Character screen animates at 0.75× with a blink every 3–6 s (aligned to an Idle loop boundary); carousel portraits are still.
9. Teardown (`shutdown`): effect pools `clear()` → `stageLook.destroy()` (obstacles, torches, particles, all images). Cached textures (`stage_vignette`, `stage_obstacle_shadow`, `stage_pollen`, `stage_particle_leaf`, `tile_stone`, `lightning_halo`, `glow_mask`, `fx_particle`, loaded atlases) persist for the whole game. — src/game/scenes/RunScene.ts:2276-2334

## Edge cases

- Unknown stage number → `resolveStageLook` throws; unknown stage id → `stageNumberOf` throws (RunScene uses 1 when no stage is set).
- Look art texture failed to load → fallback stone ground with border, no obstacles (so no collision field: hero, enemies and drops behave as with no obstacles), camera margin 0.
- Layout grid out of cells (prop or obstacle) → throws (data error; the tests check all 50 stages build).
- Missing props-atlas frame for a prop, obstacle or torch → throws at run start.
- Prop candidate overlapping an obstacle → skipped but its 4 random draws are still consumed (keeps the sequence fixed).
- Obstacle push-out: a point outside the field reads no cell (no push); a centre exactly inside the inner rectangle exits through the nearest side; at most 2 passes, so a circle squeezed between two shapes may stay overlapping one (shapes are ≥ 96 px apart, wider than two elite bodies, so this should not occur).
- Hero saved inside a rock (layout changed between versions) → pushed out on resume.
- `closeArena` with `instant` while an obstacle is fading in → its fade count is fixed up and it is hidden at once.
- `openArena` during a fade-out → continues upward from the current alpha.
- Particle count above 48 → capped at 48. Camera view empty (before the first render) → particles not placed, stay hidden.
- Weapon art without beam/arrow start, weapon hidden, or bare hands → weapon point getters return false (the caller falls back to the hero position).
- Rig without a requested skill clip (stale build) → the skill clip is not played (one DEV warning per hero+clip).
- Face index outside 1..3 or a closed-visor helmet (knight3) → Face slot hidden.
- Equipped id not in the inventory → treated as empty (base/bare look).
- Unknown item base or a weapon/jewelry id without a picture → `fallback` art; the loot atlas lacking a key → `fallback` frame; a lobby icon `<img>` error → the fallback icon (ItemTile).
- Effect pools full → the new beam/halo/splash/slash is skipped (returns false), nothing else changes.
- Beam shorter than 8 px → not played (its halo still is); an anchored beam that becomes shorter than 8 px is hidden for that frame only.
- Lobby art load failure → status "failed" forever (no retry); canvases stay empty over their themed backgrounds.
- Lobby canvas of size 0 → nothing drawn; offscreen canvas of size 0 → glow ring skipped.

## Oddities

1. **Fist swing is invisible.** With no weapon, `WeaponSwing` tweens the offset x/y (the "fist bump"), but the offset is only applied to the weapon sprite, which is hidden with bare hands, so nothing moves on screen. `aimY` is also ignored for all weapon swings. — src/game/entities/player/WeaponSwing.ts:83-89; src/game/entities/player/HeroRig.ts:516-521
2. **Blink slow motion desyncs the slash from the sword.** The weapon swing, the item glow pulse and the hero aura run on Phaser tweens (scaled only by the dev speed), while the fire slash, beams, splashes, particles, torches and obstacle fades step on `effectiveDelta`, which also includes the Void Blink time scale. Under the blink slow motion the sword swing finishes at full speed while its slash plays slowed. — src/game/scenes/RunScene.ts:1120-1122, 1209-1210; src/game/entities/player/WeaponSwing.ts:79-110
   **Changed by 039:** fixed; the weapon swing, the item glow pulse, the hero aura and the other scene tweens and sprite animations follow the Blink scale (and the dev speed), so they slow with the slash.
3. **Stage look freezes while the hero dies.** The dying loop updates effects but not `stageLook` (particles, torch flames and obstacle fades stop), and before the run starts `stageLook.update` is not called at all (particles hidden). The victory-collect loop updates it with raw `delta`. — src/game/scenes/RunScene.ts:1192-1197, 1288-1298, 1317
   **Changed by 039:** fixed for the dying phase; `updateDying` calls `stageLook.update(delta)` until the result screen. Before the run starts, `stageLook.update` is still not called.
4. **Dead obstacle code.** `firstObstacleHit` (segment walk with a stamp array) and `isInsideObstacle` are only used by tests; projectiles never collide with obstacles (spec decision reversed). — src/data/obstacleCollision.rules.ts:230-253, 256-471
5. **Dead/unused art data.** The `Run` clip (6 frames) is baked into every rig but never played (`LOCOMOTION_CLIP = "Walk"`); `IdleBlinking` is only used in the lobby; the gear characters' own Face images are not packed. `src/assets/enemies/orcs/` duplicates `enemies/orc/` unreferenced; `public/assets/items/dex_vest.png`, `public/icons.svg`, `src/assets/vite.svg` and `vue.svg` are unreferenced. `BEAM_BLEND_ADD = false` makes the additive branch dead. — src/data/heroArt.config.ts:12; src/game/systems/LightningEffectSystem.ts:99
6. **heroScale is not exactly 1 in the run.** `placeWeapon` says heroScale = pxPerUnit / runPxPerUnit is "1 in the run", but the run uses 0.1672 × 0.5 = 0.0836 against runPxPerUnit 0.083606 (both rounded independently by the bake), so heroScale ≈ 0.999928 and the hero's parts are drawn at 0.0836 px/unit while the weapon offsets assume 0.083606. Negligible on screen but not identical. — src/heroArt/frames.ts:258-279; src/game/entities/player/HeroRig.ts:167
7. **Comments that disagree with the code.** `WEAPON_ARM_POSE` says "All zero at first" but the bow has dy −1. The `WEAPON_ART` comment describes angle −1.75 for all and "the staff 0.5 rad further back", but the values are sword −1.18, bow −2.3, staff −2.25. `effectAssets.ts` says the atlas JSON is "about 4.5 KB", it is 11,677 bytes now. `skillArt.config.ts` frame-count comment lists 88/92/106/94 frames over revisions (94 is current). — src/data/heroArt.config.ts:33-56, 95-104; src/game/effects/effectAssets.ts:1-5; src/data/skillArt.config.ts:6-7
8. **Unseeded visuals.** The fallback stone tile uses `Phaser.Math.Between` (differs per page load) and the lobby blink uses `Math.random`; everything else in the stage look is seeded. — src/game/systems/StageLookSystem.ts:350-360; src/components/meta/HeroRigCanvas.tsx:83-86
9. **Shared particle texture keys.** `stage_particle_leaf` is generated at the first leaf look's `sizePx` and then reused by key for the whole game (only one leaf kind exists today); the dot texture is always 8 px and rescaled. — src/game/systems/AmbientParticles.ts:69-75
10. **Torches are always upright.** On the left/right strips the torch (handle + flame) is drawn vertical like on the top/bottom strips, not rotated to face the field like the edge band. — src/game/systems/EdgeTorches.ts:49-72
11. **Obstacle shadow ignores halfHeight.** Shadow size is computed from `halfWidth` only (1.25 × and 0.45 × the shape width), centred on the shape centre. — src/game/systems/StageObstacles.ts:91-99
12. **`HitEffects.ts` is gameplay, not hit visuals** (lifesteal and freeze); the hit visuals are HitSparkSystem / LightningEffectSystem. — src/game/systems/HitEffects.ts:1-67
13. **Autumn and jungle share the meadow's tier endpoints**, so their tier X tint (0xd8c4a8, warm dusk) is the same as the meadow's. By design per the comment, but worth a look for the port. — src/data/stageLooks.config.ts:432-472
14. **Layouts only check frame boxes for props vs obstacles, not shapes**, and props have no start-point clearance (a prop can sit under the hero spawn). Props never block, so this is only visual. — src/data/stageLayout.rules.ts:185-203
15. **Glow rings differ between run and lobby.** The run uses a Phaser Glow filter (quality 6, distance 10, strength tween), the lobby a Canvas shadow blur (`outlineRem`) with a cosine opacity pulse; the carousel portrait draws no rings at all. — src/game/entities/player/HeroItemGlow.ts:104-135; src/components/meta/heroCanvasDraw.ts:458-497; src/components/meta/HeroPortrait.tsx:71-80
16. **Mage and warrior rigs have identical bounds.** `bounds`, `armorBounds` and `idleBounds` are the same numbers in warrior.rig.json and mage.rig.json (the knight and shaman packs share one skeleton); only the archer differs. Not a bug, but the lobby fit and the armor glow container size are therefore identical for those two. — src/assets/heroes/warrior.rig.json; src/assets/heroes/mage.rig.json

## Files covered

- src/data/stages.config.ts
- src/data/stages.rules.ts
- src/types/stages.ts
- src/data/world.config.ts
- src/data/stageLooks.config.ts
- src/types/stageLooks.ts
- src/data/stageLayout.rules.ts
- src/data/obstacleLayout.rules.ts
- src/data/obstacleCollision.rules.ts
- src/data/rng.ts
- src/game/systems/StageLookSystem.ts
- src/game/systems/StageObstacles.ts
- src/game/systems/AmbientParticles.ts
- src/game/systems/EdgeTorches.ts
- src/game/stageArt/stageArtAssets.ts
- src/data/heroArt.config.ts
- src/types/heroArt.ts
- src/heroArt/assets.ts
- src/heroArt/compose.ts
- src/heroArt/frames.ts
- src/heroArt/looks.ts
- src/game/entities/player/HeroRig.ts
- src/game/entities/player/WeaponSwing.ts
- src/game/entities/player/HeroItemGlow.ts
- src/game/entities/playerAppearance.ts
- src/data/heroAura.rules.ts
- src/composables/useHeroArt.ts
- src/components/meta/heroCanvasDraw.ts
- src/components/meta/HeroRigCanvas.tsx
- src/components/meta/HeroPortrait.tsx
- src/data/effectArt.config.ts
- src/data/skillArt.config.ts
- src/data/swordSlash.rules.ts
- src/game/effects/effectAssets.ts
- src/game/effects/skillAssets.ts
- src/game/systems/LightningEffectSystem.ts
- src/game/systems/HitSparkSystem.ts
- src/game/systems/SwordSlashSystem.ts
- src/game/systems/HitEffects.ts
- src/types/itemArt.ts
- src/itemArt/art.ts
- src/itemArt/aura.ts
- src/assets/items/index.ts
- src/assets/cardIcons/index.ts
- src/assets/cardIcons/layout.ts
- vite.config.ts
- scripts/stage-art/inlineLimit.ts
- scripts/stage-art/config.ts
- scripts/stage-art/build.ts
- scripts/hero-art/config.ts
- scripts/hero-art/build.ts
- scripts/hero-art/bake.ts
- scripts/hero-art/atlas.ts
- scripts/hero-art/raw.ts
- scripts/hero-art/scml.ts
- scripts/hero-art/spriter.ts
- scripts/item-art/config.ts
- scripts/item-art/build.ts
- scripts/item-art/budget.ts
- scripts/item-art/fit.ts
- scripts/item-art/layout.ts
- scripts/effect-art/config.ts
- scripts/effect-art/build.ts
- scripts/effect-art/cutout.ts
- scripts/card-art/config.ts
- scripts/card-art/build.ts
- scripts/dev-phone.mjs
