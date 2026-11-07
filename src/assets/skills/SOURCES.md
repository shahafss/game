# Skills art sources

The in-run skill art (feature 028: the Twin Fang daggers, the Fireball and the Meteor Strike meteor with their
Fire Explosion (the Fireball's blast is the flame2 burst since revision 3), the Shuriken and the red Storm Star, the Toxic Pool and the black-purple Venom Bloom,
the Wind Boomerang and its Typhoon, and the Divine Halo orbs) is cut into one atlas,
`skills-atlas.webp` + `skills-atlas.json`, from five CraftPix packs
(the same CraftPix licence as `src/assets/effects/SOURCES.md`), one free icon pack by Liors and three
images the user generated with Google Gemini.

## Packs

- Free Water and Fire Magic Sprite Vector Pack
  (`craftpix-net-381552-free-water-and-fire-magic-sprite-vector-pack`, CraftPix id 381552)
- Top-Down Wind and Lightning Magic Effects Pack
  (`craftpix-net-821246-top-down-wind-and-lightning-magic-effects-pack`, CraftPix id 821246;
  revision 2, the Typhoon)
- Fire and Earth Magic Sprites for Top-Down Games
  (`craftpix-net-153715-fire-and-earth-magic-sprites-for-top-down-games`, CraftPix id 153715)
- Free Magic Slash Effects Asset Pack (`craftpix-net-837255-free-magic-slash-effects-asset-pack`,
  CraftPix id 837255)
- Free Flame Effects Sprite Pack (`craftpix-net-460474-free-flame-effects-sprite-pack`, CraftPix id 460474;
  revision 3, the Fireball's explosion; licence terms below, https://craftpix.net/file-licenses/)
- Lior's Fantasy RPG Icons Pack (folder `Liors Fantasy RPG Icons Pack`, not CraftPix)
- Three Gemini images (files directly in the packs dir, not in a pack folder)

## Files used

| Effect          | Source                        | Source files                                                                                                                        | Frames                                      | Build scale |
| --------------- | ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- | ----------- |
| `dagger`        | Lior's Fantasy RPG Icons Pack | `256x256/Daggers/Dagger1.png`                                                                                                       | 1 (`dagger/0`)                              | 0.36        |
| `daggerMega`    | Lior's Fantasy RPG Icons Pack | `256x256/Daggers/Dagger6.png`                                                                                                       | 1 (`daggerMega/0`)                          | 0.36        |
| `fireball`      | pack 381552                   | `Fire Spell/PNG/Fire Spell_Frame_01.png` … `Fire Spell_Frame_08.png`                                                                | 8 (`fireball/0` … `fireball/7`)             | 0.25        |
| `fireExplosion` | pack 153715                   | `Fire Explosion/PNG/Fire Explosion_Frame_01.png` … `_Frame_12.png` (Meteor Strike impact; the Fireball used it until revision 3)    | 12 (`fireExplosion/0` … `fireExplosion/11`) | 0.5         |
| `fireballBurst` | pack 460474                   | `flame2/png/00.png` … `13.png` (`14.png` and `15.png` are empty and not used)                                                       | 14 (`fireballBurst/0` … `fireballBurst/13`) | 0.15        |
| `meteor`        | pack 153715                   | `Meteor/PNG/Meteor_Frame_01.png` … `Meteor_Frame_12.png`                                                                            | 12 (`meteor/0` … `meteor/11`)               | 0.3         |
| `shuriken`      | Gemini image                  | `Gemini_Generated_Image_2o9xlt2o9xlt2o9x.jpeg`, checkerboard cut out by the build                                                   | 1 (`shuriken/0`)                            | 0.03        |
| `shurikenMega`  | Gemini image                  | `Gemini_Generated_Image_evmk2devmk2devmk.jpeg`, a red fire star, checkerboard cut out by the build (border and centre hole)         | 1 (`shurikenMega/0`)                        | 0.03        |
| `toxic`         | Gemini image                  | `Gemini_Generated_Image_rgjaxnrgjaxnrgja.jpeg`, checkerboard cut out by the build                                                   | 1 (`toxic/0`)                               | 0.065       |
| `toxicMega`     | Gemini image                  | the same puddle JPEG as `toxic`, cut out, then darkened and more saturated by the build, with a green outer glow                    | 1 (`toxicMega/0`)                           | 0.075       |
| `wind`          | pack 837255                   | `Double Wind Slashes/PNG/Double Wind Slashes_Frame_01.png` … `_Frame_18.png`                                                        | 18 (`wind/0` … `wind/17`)                   | 0.22        |
| `typhoon`       | pack 821246                   | `Typhoon/PNG/Typhoon_Frame_01.png` … `_Frame_12.png`                                                                                | 12 (`typhoon/0` … `typhoon/11`)             | 0.25        |
| `haloOrb`       | pack 381552                   | `Water Ball/PNG/Water Ball_Frame_01.png` … `_Frame_12.png` (used only for the halo orbs), hue rotated to black-purple by the build (about 290 degrees, darker), outer rim removed by a round mask | 12 (`haloOrb/0` … `haloOrb/11`)             | 0.08        |

94 frames in all (Revision 4 dropped `wardOrb`: Golden Ward levels 1 to 4 draw sparks from the scene's `glow_mask` texture, so Water Ball is used only for the recoloured Divine Halo orbs). Packs 460474, 381552, 153715, 837255 and 821246 are used for frames only. The revision 1 frames
Flame (pack 153715) and Explosion_1 (pack 840730) are dropped; pack 840730 is no longer used by the
skills atlas.

The three Gemini images were generated by the user with Google Gemini, 2026-11-07. All have a
painted light checkerboard instead of transparency; the build flood-fills it from the image border
(and, for the Shuriken and the red Storm Star, from the centre of the enclosed hole) up to the dark outline, then
adds a soft 1 to 2 px alpha edge. The Gemini images are the user's own generations and are not
covered by the CraftPix licence below.

## What is committed

The raw packs are kept outside the repository (the build reads them from `EFFECT_PACKS_DIR`,
default `$HOME/Downloads`) and are never copied into it. Only this build output is committed:

- `skills-atlas.webp` and `skills-atlas.json` (the 94 frames, resized per effect, trimmed and
  packed into one 2048x1024 page)

Regenerate with `EFFECT_PACKS_DIR=~/Downloads npm run skill-art:build` (by hand, never in CI).
This file is written by hand and the script never touches it.

## Licence terms (CraftPix packs)

- Commercial use is allowed, including in a game with paid currency.
- Changes to the assets are allowed (here: resizing, trimming and packing into an atlas, the black-purple
  recolour and rim mask of the Water Ball frames, and the checkerboard cut-out, darkening and glow of the user's images).
- Sharing the source files is not allowed (the raw packs stay out of the repository).
- Using the assets to train AI is not allowed.

The licence text is at https://craftpix.net/file-licenses/ (each pack's `TXT` file links to it).

## Lior's Fantasy RPG Icons Pack

- Source page: https://liors.itch.io/liors-fantasy-icons (author "Liors", itch.io, Game assets,
  Free).
- The only usage statement on the page is "256x256 Handrawn icons for free use". The page has no
  licence field and the zip has no licence file.
- Date checked: 2026-11-06.
- Licence: not stated. Author permission for commercial use is to be confirmed before release.
- Credit: "Liors".
