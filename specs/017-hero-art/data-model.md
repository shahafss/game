# Data Model: Hero Art (feature 017)

No player state, server data or saved data changes. Everything here is client art data:
generated files under `src/assets/heroes/` and the types in `src/types/heroArt.ts`.

Since the art source change (research R19), this model describes the CraftPix chibi packs (one
3/4 view facing right). The 4-Direction model (directions, clothes overlays, grips, face maps)
is removed.

## Identifiers

| Name | Values | Notes |
|------|--------|-------|
| `Facing` | `1 \| -1` | 1 = the art as drawn (facing right); −1 = mirrored (R19.4). |
| `HeroClip` | `"Idle" \| "Walk" \| "Run" \| "Died" \| "IdleBlinking"` | From the pack's `Idle`, `Walking`, `Running`, `Dying`, `Idle Blinking`. |
| `PackId` | `"knight" \| "archer" \| "shaman"` | Armored Knight, Archer, Shaman chibi packs. |
| `Rank` | `1 \| 2 \| 3` | The character's place in the pack's order (common/uncommon, rare, epic/legendary). |
| `GearCharacterId` = `LookId` | `` `${PackId}${Rank}` `` | e.g. `knight2` = White Armored Knight (folder map: research R19.3). |
| `BareCharacterId` | `"barbarian" \| "archerGuy" \| "magician2"` | Barbarian Warrior and Archer Guy (pack 661390), Magician 2 (pack 781165). No gear maps to them (R19.10, R19.13). |
| `CharacterId` | `GearCharacterId \| BareCharacterId` | `barbarian` gives Body, both arms, Head and Face 01–03 (the Warrior's bare body, head and face); `archerGuy` and `magician2` give Head and Face 01–03 only (the Archer's and the Mage's bare head and face). |
| `WeaponArtId` | `"sword" \| "bow" \| "staff"` | The weapon look (research R17). |
| `RigSlot` | `Body, Head, Face, Left_Arm, Right_Arm, Left_Hand, Right_Hand, Left_Leg, Right_Leg` | One sprite per slot. `Left` = far side. |
| `HeroId` | `"warrior" \| "archer" \| "mage"` | |

## HeroRigFile (`src/assets/heroes/<heroId>.rig.json`, one per hero)

| Field | Type | Rule |
|-------|------|------|
| `version` | `3` | 3: chibi packs, one view, bone frames (R19). |
| `heroId` | `HeroId` | |
| `pack` | `PackId` | The hero's pack. |
| `baseLook` | `CharacterId` | warrior → `knight1`, archer → `archer1`, mage → `shaman1`; its rig gives the animations. |
| `fps` | `15` | |
| `anchor` | `{ x, y }` | The centre of the Body image's full canvas at Idle frame 0 (base look), rig units (1 unit = 1 px of the 900 px pack render), y down. Screen position = (rig − anchor) × pxPerUnit. |
| `bounds` | `RigBounds` | All clips, all slots, every character's trimmed image per slot; relative to `anchor`. |
| `armorBounds` | `RigBounds` | Body and both arms, all clips, every character (sizes the armor glow copy). |
| `idleBounds` | `RigBounds` | Idle and Idle Blinking, all slots, every character (lobby and portrait fit). |
| `heroHeight` | `number` | Trimmed Idle frame-0 height of the base look. |
| `runPxPerUnit` | `number` | `HERO_SCREEN_HEIGHT_PX ÷ referenceHeight` (the largest base `heroHeight`); equal in all three files. |
| `slots` | `RigSlot[]` | Slot order used by every clip's arrays. |
| `clips` | `Record<HeroClip, ClipData>` | All five clips. |

### ClipData

All arrays are flat, length `frames × slots.length`, index `frame * slots.length + slot`.

| Field | Type | Rule |
|-------|------|------|
| `frames` | `number` | Idle 9, IdleBlinking 9, Walk 12, Run 6, Died 9 (the hero rigs are knight1, archer1, shaman1, which all have IdleBlinking). |
| `durationMs` | `number` | Idle 600, IdleBlinking 600, Walk 800, Run 400, Died 500. Looping: frame = `floor(t / durationMs × frames)` mod frames; Died: `min(frames − 1, floor(t / durationMs × (frames − 1)))`, sampled at `i × durationMs ÷ (frames − 1)` so the last frame is the end pose. |
| `loop` | `boolean` | `false` only for `Died`. |
| `x`, `y` | `number[]` | The slot's **bone frame** position (parent bone world position), rig units, 2 decimals. |
| `angle` | `number[]` | Bone frame angle, radians, clockwise positive, 4 decimals (R19.2, plan review C3). |
| `scaleX`, `scaleY` | `number[]` | Bone frame scale, 4 decimals; negative = mirrored. |
| `alpha` | `number[]` | The object's alpha, 0–1, 2 decimals. |
| `order` | `number[]` | Draw order in the frame, 0 = back; `-1` = hidden. |
| `face` | `number[]` | Per frame (length `frames`): face index 1–3; 0 when the Face object is hidden. |

Validation (bake and unit tests): array lengths; unique `order` among visible slots per frame;
`Died` the only non-looping clip; no NaN; own-look composition equals the sampled object on unrounded frames, and within the rounding tolerance on stored frames (R19.2).

## PartsFile (`src/assets/heroes/parts.json`)

`Record<CharacterId, Partial<Record<RigSlot, PartPlacement>>>`: every character's placement per
slot (knight3 has no `Face`; `barbarian` has Body, Head, Face and both arms; `archerGuy` and
`magician2` only Head and Face). A hero's Face is drawn with its own face character's `Face`
placement (R19.13), never with the helmet's.

### PartPlacement

| Field | Type | Rule |
|-------|------|------|
| `x`, `y` | `number` | Position in the bone, rig units, y down, 2 decimals. |
| `angle` | `number` | Radians, clockwise positive, 4 decimals. |
| `scaleX`, `scaleY` | `number` | 4 decimals. |
| `pivotX`, `pivotY` | `number` | Screen convention (0–1 from the top-left of the source canvas; Spriter (0, 1) → (0, 0), the value for every part of these packs). The run uses it as the sprite origin, the lobby as the draw anchor (R19.2). |
| `w`, `h` | `number` | Source canvas size, px (e.g. Head 480 or 600). |

`composePart(boneFrame, placement, out)` (`src/heroArt/compose.ts`) gives the part's world
transform (research R19.2). The three Face images of a character share its `Face` placement.

## WeaponArt (`src/data/heroArt.config.ts`, `WEAPON_ART: Record<WeaponArtId, WeaponArt>`)

| Field | Type | Rule |
|-------|------|------|
| `handleX`, `handleY` | `number` | Handle point in the PNG, 0–1 (y from the top); the sprite origin. |
| `angle` | `number` | Radians added to the holding hand's bone angle. |
| `heightPx` | `number` | On-screen height in the run (game px). |
| `dx`, `dy` | `number` | Offset from the hand bone's position, game px, in the bone's frame. |
| `flipX` | `boolean` | Mirrors the PNG and the swing's x and rotation (per weapon). |
| `opaque` | `{ x0, y0, x1, y1 }` | The PNG's non-transparent box, 0–1 (lobby fit). |

Also in `src/data/heroArt.config.ts`: `WEAPON_HAND: "Right_Hand" | "Left_Hand"` (default
`Right_Hand`), `LOCOMOTION_CLIP: "Walk" | "Run"`, `BLINK_INTERVAL_MS`, `SWORD_SLASH_TIMING`,
`BOW_KICK_TIMING`, `LOBBY_PLAYBACK_RATE`, `DEATH_SCREEN_DELAY_MS` (R19.10, R19.11), `RUN_DRAW_SCALE`,
`WEAPON_IMAGE_PX`. Removed: `HERO_FACE_MAPS`, `byDirection`, `layer`.

`WeaponArtId` images: `src/assets/items/dex_<id>.png` (256×256).

## Atlas (`src/assets/heroes/run-atlas.json|webp`, `lobby-atlas.json|webp`)

Phaser JSON-hash format: `frames: Record<string, { frame: {x,y,w,h}, rotated: false, trimmed:
boolean, spriteSourceSize: {x,y,w,h}, sourceSize: {w,h} }>`, `meta: { image, size, scale }`.

- Frame names: `${CharacterId}/${image}`; images `Body`, `Head`, `Left_Arm`, `Right_Arm`,
  `Left_Hand`, `Right_Hand`, `Left_Leg`, `Right_Leg` for the nine gear characters (no `Face_0x`: the Face slot always uses `HERO_FACE_LOOK`, R19.13);
  `Face_01`, `Face_02`, `Face_03` only for the three face characters. 87 frames per atlas (72 gear characters' images, + the
  barbarian's Body, arms, Head and 3 faces, + Head and 3 faces of `archerGuy` and `magician2`); both atlases hold the same names.
- `meta.scale`: the source scale (run ≈ 0.17, lobby ≈ 0.84; research R19.5). A frame's pivot is
  its `sourceSize` × the placement's pivot. WebP quality 90, one page ≤ 2048×2048.
- Left out: `Sword`, `Weapon`, `SlashFX`, `Bow`, `Arrow` (only the 9 whitelisted part timelines are slots).

## Look mapping (`src/heroArt/looks.ts`)

| Equip slot | Look from | Rig slots |
|------------|-----------|-----------|
| `weapon` | `weaponType` → `WeaponArtId` at every rarity; none → null | weapon sprite (not an atlas frame) |
| `helmet` | theme → pack (plate → knight, leather → archer, cloth → shaman); rarity → rank | `Head` |
| `armor` | same | `Body`, `Left_Arm`, `Right_Arm` |
| `gloves` | same | `Left_Hand`, `Right_Hand` |
| `boots` | same | `Left_Leg`, `Right_Leg` |
| `amulet`, `ring` | — | — |

Rank by rarity: common, uncommon → 1; rare → 2; epic, legendary → 3. Empty slot → the hero's
`baseLook` parts are drawn (the reported look stays `null` / `none`), except: armor → the bare body
(`HERO_BARE_ARMOR_LOOK`), helmet → the bare head (`HERO_BARE_HEAD_LOOK`: warrior `barbarian`, archer
`archerGuy`, mage `magician2`; R19.13). `Face` does not follow any gear (R19.13): it is always the
hero's own `HERO_FACE_LOOK` (the same three characters) with that character's own `Face`
placement and the clip's face index (the blink too); hidden only under a `knight3` helmet. Unknown
base id → no look.

### Hero base look

| Hero | Rig file | Pack | Base look (character) |
|------|----------|------|-----------------------|
| warrior | `warrior.rig.json` | knight | `knight1` (Medieval Knight) |
| archer | `archer.rig.json` | archer | `archer1` (Archer_1) |
| mage | `mage.rig.json` | shaman | `shaman1` (Shaman_3) |

## Runtime state (not stored)

- `HeroRig` (Phaser): `facing` (1 | −1), `clip`, `clipTimeMs`, `frameIndex`, `looks`
  (`HeroLooks`), resolved per-slot frame-name and placement tables (rebuilt in `setLooks`),
  `dying` flag; preallocated sprite, transform and order arrays.
- `HeroRigCanvas` (Vue): `clip` (`Idle` / `IdleBlinking`), `nextBlinkAtMs`, last drawn frame
  index, look key; no reactive per-frame state.
- `lastRunResult.revealDelayMs` in `useRunSync` (from `run:ended.deathAnimMs`, 1500 for a death, `DEATH_SCREEN_DELAY_MS`).

## State transitions (run hero)

```text
Idle ⇄ Walk|Run       (moving vector non-zero / zero; facing from pickFacing, research R19.4)
Idle|Walk|Run → Died  (HP reaches 0; once, holds the end pose; no way back)
```
