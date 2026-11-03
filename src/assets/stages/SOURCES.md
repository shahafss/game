# Stage art sources

The stage art of the five looks is cut from CraftPix packs, one section per pack below (the Sunlit Meadow
of stage 1, feature 020, with its blocking obstacles, feature 021; the other four looks, feature 022):

- 2D RPG Summer Tileset (`craftpix-901235-2d-rpg-summer-tileset`, id 901235): Sunlit Meadow
- 2D RPG Autumn Tileset (`craftpix-611011-2d-rpg-autumn-tileset`, id 611011): Autumn Forest
- 2D RPG Tropical Tileset (`craftpix-781551-2d-rpg-tropical-tileset`, id 781551): Emerald Jungle
- 2D RPG Winter Tileset (`craftpix-891123-2d-rpg-winter-tileset`, id 891123): Frostpeak Pass
- 2D Top Down Dungeon Tileset (`craftpix-891134-2d-top-down-dungeon-tileset`, id 891134): Dark Crypt
- Skull and Bone RPG Icons (`craftpix-net-101210-skull-and-bone-rpg-icons`, id 101210): Dark Crypt bones

Height caps for every look: props are at most 24 px tall once built (`PROP_MAX_HEIGHT_PX`, half of the
hero's 48 px) and obstacles at most 32 px (`OBSTACLE_MAX_HEIGHT_PX`), so each piece has its own scale
(a prop's start scale is `min(0.4, 24 / trimmed height)`, an obstacle's `min(0.5, 31 / trimmed height)`,
lowered where the build report shows a taller frame). An obstacle is also at least 20 px on both sides
so its collision shape fits.

## 2D RPG Summer Tileset (Sunlit Meadow)

All source files are in the pack's `PNG` folder. Props (walk-over decoration) are at most 24 px tall
once built, so each piece has its own scale (0.4 where it fits, smaller where it would be taller).
Obstacles (feature 021: the stones, the barrel and the stumps, which block the hero and the enemies;
since feature 021's Q4 reversal they do not block projectiles) are at most 32 px tall once built, with
their own scales. The stones and the stumps are obstacles only; they are no longer props (FR-010).

| Role | Source files in the pack | Build scale |
|------|--------------------------|-------------|
| ground (`ground.webp`) | `PNG/bg.png` | 0.5 |
| edge band (`edge.webp`) | the bottom 48 rows of `PNG/land_18.png` (the grass lip) above the top 237 rows of `PNG/land_17.png` (the fully opaque cobble rows), composed, then scaled | 0.225 |
| prop `greenery_1` | `PNG/greenery_1.png` | 0.24 |
| prop `greenery_2` | `PNG/greenery_2.png` | 0.24 |
| prop `greenery_3` | `PNG/greenery_3.png` | 0.27 |
| prop `greenery_4` | `PNG/greenery_4.png` | 0.4 |
| prop `greenery_5` | `PNG/greenery_5.png` | 0.4 |
| prop `greenery_6` | `PNG/greenery_6.png` | 0.24 |
| prop `greenery_7` | `PNG/greenery_7.png` | 0.4 |
| prop `greenery_8` | `PNG/greenery_8.png` | 0.4 |
| prop `greenery_9` | `PNG/greenery_9.png` | 0.19 |
| prop `greenery_10` | `PNG/greenery_10.png` | 0.4 |
| prop `decor_5` | `PNG/decor_5.png` | 0.37 |
| prop `decor_6` | `PNG/decor_6.png` | 0.4 |
| prop `decor_7` | `PNG/decor_7.png` | 0.4 |
| obstacle `stones_2` | `PNG/stones_2.png` | 0.21 |
| obstacle `stones_3` | `PNG/stones_3.png` | 0.5 |
| obstacle `stones_4` | `PNG/stones_4.png` | 0.23 |
| obstacle `stones_5` | `PNG/stones_5.png` | 0.37 |
| obstacle `stones_6` | `PNG/stones_6.png` | 0.34 |
| obstacle `stones_7` | `PNG/stones_7.png` | 0.42 |
| obstacle `decor_10` (barrel) | `PNG/decor_10.png` | 0.26 |
| obstacle `tree_13` (stump) | `PNG/tree_13.png` | 0.4 |
| obstacle `tree_14` (stump) | `PNG/tree_14.png` | 0.35 |
| obstacle `tree_15` (stump) | `PNG/tree_15.png` | 0.33 |

The props and the obstacles form `props-atlas.webp` and `props-atlas.json` (13 props and 10
obstacles, 23 frames); each frame is named after its pack file
without `.png` (for example `greenery_3`). The berry bush (`greenery_9`) is the flowering piece, as
the pack has no separate flower.

## 2D RPG Autumn Tileset (Autumn Forest)

Files are in the pack's `PNG` folder. Edge rows as the meadow (the three tileset packs share the Summer
pack's file layout).

| Role | Source file in the pack | Build scale |
|------|-------------------------|-------------|
| ground (`ground.webp`) | `PNG/bg.png` | 0.5 |
| edge band (`edge.webp`) | the bottom 48 rows of `PNG/land_18.png` (the lip, showing this pack's own ground) above the top 237 rows of `PNG/land_17.png` (the fully opaque cobble rows), composed, then scaled | 0.225 |
| prop `greenery_1` | `PNG/greenery_1.png` | 0.25 |
| prop `greenery_2` | `PNG/greenery_2.png` | 0.24 |
| prop `greenery_3` | `PNG/greenery_3.png` | 0.27 |
| prop `greenery_4` | `PNG/greenery_4.png` | 0.27 |
| prop `greenery_5` | `PNG/greenery_5.png` | 0.4 |
| prop `greenery_6` | `PNG/greenery_6.png` | 0.25 |
| prop `greenery_7` | `PNG/greenery_7.png` | 0.4 |
| prop `greenery_8` | `PNG/greenery_8.png` | 0.4 |
| prop `greenery_9` | `PNG/greenery_9.png` | 0.19 |
| prop `decor_5` | `PNG/decor_5.png` | 0.37 |
| prop `decor_6` | `PNG/decor_6.png` | 0.4 |
| prop `decor_7` | `PNG/decor_7.png` | 0.4 |
| obstacle `stones_2` | `PNG/stones_2.png` | 0.32 |
| obstacle `stones_3` | `PNG/stones_3.png` | 0.29 |
| obstacle `stones_4` | `PNG/stones_4.png` | 0.41 |
| obstacle `stones_5` | `PNG/stones_5.png` | 0.2 |
| obstacle `stones_6` | `PNG/stones_6.png` | 0.26 |
| obstacle `decor_1` | `PNG/decor_1.png` | 0.2 |
| obstacle `tree_13` | `PNG/tree_13.png` | 0.38 |
| obstacle `tree_14` | `PNG/tree_14.png` | 0.34 |
| obstacle `tree_15` | `PNG/tree_15.png` | 0.32 |

## 2D RPG Tropical Tileset (Emerald Jungle)

Files are in the pack's `PNG` folder. The ground and the edge band get a build-time `modulate`
(brightness 1.1, saturation 0.7) so the jungle green is less saturated (research R7).

| Role | Source file in the pack | Build scale |
|------|-------------------------|-------------|
| ground (`ground.webp`) | `PNG/bg.png` | 0.5 |
| edge band (`edge.webp`) | the bottom 48 rows of `PNG/land_18.png` (the lip, showing this pack's own ground) above the top 237 rows of `PNG/land_17.png` (the fully opaque cobble rows), composed, then scaled | 0.225 |
| prop `greenery_1` | `PNG/greenery_1.png` | 0.19 |
| prop `greenery_2` | `PNG/greenery_2.png` | 0.22 |
| prop `greenery_3` | `PNG/greenery_3.png` | 0.39 |
| prop `greenery_4` | `PNG/greenery_4.png` | 0.4 |
| prop `greenery_5` | `PNG/greenery_5.png` | 0.17 |
| prop `greenery_7` | `PNG/greenery_7.png` | 0.18 |
| prop `greenery_8` | `PNG/greenery_8.png` | 0.28 |
| prop `greenery_9` | `PNG/greenery_9.png` | 0.19 |
| prop `greenery_10` | `PNG/greenery_10.png` | 0.12 |
| prop `decor_5` | `PNG/decor_5.png` | 0.35 |
| obstacle `stones_4` | `PNG/stones_4.png` | 0.19 |
| obstacle `stones_5` | `PNG/stones_5.png` | 0.19 |
| obstacle `stones_6` | `PNG/stones_6.png` | 0.19 |
| obstacle `stones_7` | `PNG/stones_7.png` | 0.21 |
| obstacle `stones_8` | `PNG/stones_8.png` | 0.31 |
| obstacle `stones_9` | `PNG/stones_9.png` | 0.29 |
| obstacle `stones_10` | `PNG/stones_10.png` | 0.5 |
| obstacle `tree_11` | `PNG/tree_11.png` | 0.5 |
| obstacle `tree_13` | `PNG/tree_13.png` | 0.26 |
| obstacle `decor_1` | `PNG/decor_1.png` | 0.44 |

## 2D RPG Winter Tileset (Frostpeak Pass)

Files are in the pack's `PNG` folder.

| Role | Source file in the pack | Build scale |
|------|-------------------------|-------------|
| ground (`ground.webp`) | `PNG/bg.png` | 0.5 |
| edge band (`edge.webp`) | the bottom 48 rows of `PNG/land_18.png` (the lip, showing this pack's own ground) above the top 237 rows of `PNG/land_17.png` (the fully opaque cobble rows), composed, then scaled | 0.225 |
| prop `greenery_1` | `PNG/greenery_1.png` | 0.27 |
| prop `greenery_2` | `PNG/greenery_2.png` | 0.26 |
| prop `greenery_3` | `PNG/greenery_3.png` | 0.3 |
| prop `greenery_4` | `PNG/greenery_4.png` | 0.4 |
| prop `greenery_5` | `PNG/greenery_5.png` | 0.4 |
| prop `greenery_6` | `PNG/greenery_6.png` | 0.27 |
| prop `greenery_7` | `PNG/greenery_7.png` | 0.4 |
| prop `greenery_8` | `PNG/greenery_8.png` | 0.4 |
| prop `greenery_9` | `PNG/greenery_9.png` | 0.21 |
| obstacle `stones_2` | `PNG/stones_2.png` | 0.22 |
| obstacle `stones_3` | `PNG/stones_3.png` | 0.5 |
| obstacle `stones_4` | `PNG/stones_4.png` | 0.25 |
| obstacle `stones_5` | `PNG/stones_5.png` | 0.4 |
| obstacle `stones_6` | `PNG/stones_6.png` | 0.36 |
| obstacle `stones_7` | `PNG/stones_7.png` | 0.45 |
| obstacle `decor_9` | `PNG/decor_9.png` | 0.28 |
| obstacle `tree_13` | `PNG/tree_13.png` | 0.43 |
| obstacle `tree_14` | `PNG/tree_14.png` | 0.38 |
| obstacle `tree_15` | `PNG/tree_15.png` | 0.36 |

## 2D Top Down Dungeon Tileset (Dark Crypt)

Files are in the pack's `PNG` folder, except the fire frames (`Animations_fire/SCML/PNG`). The ground and
the edge band get a build-time `modulate` (brightness 1.35, saturation 1) because the raw floor is too
dark (research R7). The edge is the stone wall alone, with no lip: rows 11 to 240 of `wall_1.png` (230 fully
opaque rows, the stone cap on top, the cobble wall below), scaled by 64 / 230. The torch is the handle
`torch` plus the seven fire frames `fire_1` to `fire_7`, all packed in the atlas; the fire frames share one
scale and one common canvas so the flame does not jump (the game plays them at 50 ms each on the edge
only).

| Role | Source file in the pack | Build scale |
|------|-------------------------|-------------|
| ground (`ground.webp`) | `PNG/land.png` | 0.5 |
| edge band (`edge.webp`) | rows 11 to 240 of `PNG/wall_1.png` (230 rows), no lip | 0.2783 (64 / 230) |
| prop `greenery_1` | `PNG/greenery_1.png` | 0.28 |
| prop `greenery_3` | `PNG/greenery_3.png` | 0.22 |
| prop `greenery_4` | `PNG/greenery_4.png` | 0.32 |
| prop `greenery_6` | `PNG/greenery_6.png` | 0.4 |
| prop `greenery_7` | `PNG/greenery_7.png` | 0.34 |
| prop `decor_14` | `PNG/decor_14.png` | 0.26 |
| prop `decor_15` | `PNG/decor_15.png` | 0.4 |
| prop `decor_31` | `PNG/decor_31.png` | 0.4 |
| prop `bone_1` | `craftpix-net-101210-skull-and-bone-rpg-icons/PNG/without_shadow/1.png` (Skull and Bone pack) | 0.18 |
| prop `bone_3` | `craftpix-net-101210-skull-and-bone-rpg-icons/PNG/without_shadow/3.png` (Skull and Bone pack) | 0.16 |
| prop `bone_15` | `craftpix-net-101210-skull-and-bone-rpg-icons/PNG/without_shadow/15.png` (Skull and Bone pack) | 0.16 |
| prop `bone_17` | `craftpix-net-101210-skull-and-bone-rpg-icons/PNG/without_shadow/17.png` (Skull and Bone pack) | 0.15 |
| prop `bone_21` | `craftpix-net-101210-skull-and-bone-rpg-icons/PNG/without_shadow/21.png` (Skull and Bone pack) | 0.16 |
| prop `bone_41` | `craftpix-net-101210-skull-and-bone-rpg-icons/PNG/without_shadow/41.png` (Skull and Bone pack) | 0.17 |
| obstacle `decor_2` | `PNG/decor_2.png` | 0.22 |
| obstacle `decor_17` | `PNG/decor_17.png` | 0.26 |
| obstacle `decor_20` | `PNG/decor_20.png` | 0.29 |
| obstacle `decor_21` | `PNG/decor_21.png` | 0.26 |
| obstacle `bricks_3` | `PNG/bricks_3.png` | 0.36 |
| obstacle `bricks_5` | `PNG/bricks_5.png` | 0.46 |
| obstacle `bricks_7` | `PNG/bricks_7.png` | 0.32 |
| obstacle `bricks_9` | `PNG/bricks_9.png` | 0.43 |
| obstacle `bricks_10` | `PNG/bricks_10.png` | 0.43 |
| obstacle `stones_4` | `PNG/stones_4.png` | 0.28 |
| obstacle `stones_6` | `PNG/stones_6.png` | 0.26 |
| obstacle `stones_7` | `PNG/stones_7.png` | 0.32 |
| torch `torch` | `PNG/decor_29.png` | 0.26 |
| fire `fire_1` | `Animations_fire/SCML/PNG/1.png` | 0.2 |
| fire `fire_2` | `Animations_fire/SCML/PNG/2.png` | 0.2 |
| fire `fire_3` | `Animations_fire/SCML/PNG/3.png` | 0.2 |
| fire `fire_4` | `Animations_fire/SCML/PNG/4.png` | 0.2 |
| fire `fire_5` | `Animations_fire/SCML/PNG/5.png` | 0.2 |
| fire `fire_6` | `Animations_fire/SCML/PNG/6.png` | 0.2 |
| fire `fire_7` | `Animations_fire/SCML/PNG/7.png` | 0.2 |

## Skull and Bone RPG Icons (Dark Crypt bones)

The `bone_<n>` props of the Dark Crypt (table above) are the icons `PNG/without_shadow/<n>.png` of this
pack (`craftpix-net-101210-skull-and-bone-rpg-icons`): `1` and `3` skulls, `15`, `17`, `21` bones, `41` a rib
cage. The icons sit on a 256 px canvas, so the build crops each one to its opaque box before the resize
(`cropToAlpha`; the boxes are 132, 148, 143, 158, 144 and 138 px tall for `1`, `3`, `15`, `17`, `21`, `41`)
and the scale is `24 / cropped height` rounded down to 0.01 (0.18, 0.16, 0.16, 0.15, 0.16, 0.17), so every
bone frame is at most 24 px tall and untrimmed like the pack pieces.

## What is committed

The raw pack is kept outside the repository (the build reads it from `STAGE_PACKS_DIR`, default
`$HOME/Downloads`) and is never copied into it. Only this build output is committed, per look, in
`src/assets/stages/<lookId>/` (`sunlitMeadow/`, `autumnForest/`, `emeraldJungle/`, `frostpeakPass/`, `darkCrypt/`):

- `ground.webp`
- `edge.webp`
- `props-atlas.webp` and `props-atlas.json` (the pieces, resized per piece, trimmed and packed into
  one page: 23 for the meadow, 21 autumn, 20 jungle, 19 frost, 34 crypt including the torch and the
  seven fire frames)

Regenerate with `STAGE_PACKS_DIR=~/Downloads npm run stage-art:build` (by hand, never in CI). Look ids
after `--` build only those looks (`npm run stage-art:build -- darkCrypt`); feature 022 built only the
four new looks, so the meadow's committed files were never rewritten. This
file is written by hand and the script never touches it.

## Licence terms (CraftPix)

- Commercial use is allowed, including in a game with paid currency.
- Changes to the assets are allowed (here: resizing, cropping, composing and packing into an atlas).
- Sharing the source files is not allowed (the raw pack stays out of the repository).
- Using the assets to train AI is not allowed.

The licence text is at https://craftpix.net/file-licenses/ (the pack's `TXT/license.txt` links to
it).
