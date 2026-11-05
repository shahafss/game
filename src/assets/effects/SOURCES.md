# Effects art sources

The effect art (the staff's lightning beam, feature 018; the bow's arrow and the hit splash,
feature 019; the sword's fire slash, feature 023; the Void Blink blast and the Titan's
Cleave ground crack and spikes, feature 027) is cut from five CraftPix packs:

- Free Animated Explosion Sprite Pack (`craftpix-net-840730-free-animated-explosion-sprite-pack`,
  CraftPix id 840730)
- Archer Chibi 2D Game Sprites (`craftpix-341176-archer-chibi-2d-game-sprites`, CraftPix id 341176;
  the same pack as the hero art)
- Blood Splash Sprite Effects Asset Pack (`craftpix-net-538115-blood-splash-sprite-effects-asset-pack`,
  CraftPix id 538115)
- Free Magic Slash Effects Asset Pack (`craftpix-net-837255-free-magic-slash-effects-asset-pack`,
  CraftPix id 837255)
- Fire and Earth Magic Sprites for Top-Down Games
  (`craftpix-net-153715-fire-and-earth-magic-sprites-for-top-down-games`, CraftPix id 153715)
- Magic Buff Effects Pack for Top-Down Games
  (`craftpix-net-207889-magic-buff-effects-pack-for-top-down-games`, CraftPix id 207889)

| Effect | Pack | Source files in the pack | Frames | Build scale |
|--------|------|--------------------------|--------|-------------|
| `lightning` | `craftpix-net-840730-free-animated-explosion-sprite-pack` (840730) | `PNG/Explosion_7/3/Explosion_2_1.png` … `PNG/Explosion_7/3/Explosion_2_6.png` | 6 (`lightning/0` … `lightning/5`) | 0.7 |
| `arrow` | `craftpix-341176-archer-chibi-2d-game-sprites` (341176) | `Archer_3/PNG/Vector Parts/Arrow.png` | 1 (`arrow/0`) | 0.3 |
| `blood` | `craftpix-net-538115-blood-splash-sprite-effects-asset-pack` (538115) | `PNG/9/1.png` … `PNG/9/8.png` | 8 (`blood/0` … `blood/7`) | 0.35 |
| `slash` | `craftpix-net-837255-free-magic-slash-effects-asset-pack` (837255) | `Fire Slash/PNG/Fire Slash_Frame_01.png` … `Fire Slash/PNG/Fire Slash_Frame_12.png` | 12 (`slash/0` … `slash/11`) | 0.5 |
| `voidBlast` | `craftpix-net-840730-free-animated-explosion-sprite-pack` (840730) | `PNG/Explosion_5/Explosion_1.png` … `PNG/Explosion_5/Explosion_10.png` | 10 (`voidBlast/0` … `voidBlast/9`) | 0.5 |
| `groundHit` | `craftpix-net-153715-fire-and-earth-magic-sprites-for-top-down-games` (153715) | `Ground Hit/PNG/Ground Hit_Frame_01.png` … `Ground Hit/PNG/Ground Hit_Frame_08.png` | 8 (`groundHit/0` … `groundHit/7`) | 0.35 |
| `earthSpike` | `craftpix-net-153715-fire-and-earth-magic-sprites-for-top-down-games` (153715) | `Earth Spike/PNG/Earth Spike_Frame_01.png` … `Earth Spike/PNG/Earth Spike_Frame_12.png` | 12 (`earthSpike/0` … `earthSpike/11`) | 0.16 |
| `manaShield` | `craftpix-net-207889-magic-buff-effects-pack-for-top-down-games` (207889) | `Mana Recovery/PNG/Mana Recovery_Frame_01.png` … `Mana Recovery/PNG/Mana Recovery_Frame_12.png` | 12 (`manaShield/0` … `manaShield/11`) | 0.2 |

The readmes of packs 840730 and 538115 also credit a font (Moon Get!). The font is not used.
Pack 837255 has no font credit. Packs 153715 and 207889 are used for frames only. Pack 207889's `license.txt` is the same CraftPix file licence.

## What is committed

The raw packs are kept outside the repository (the build reads them from `EFFECT_PACKS_DIR`,
default `$HOME/Downloads`) and are never copied into it. Only this build output is committed:

- `effects-atlas.webp` and `effects-atlas.json` (the 69 frames, resized per effect (0.7 / 0.3 /
  0.35 / 0.5 / 0.5 / 0.35 / 0.16 / 0.2), trimmed and packed into one page)

Regenerate with `EFFECT_PACKS_DIR=~/Downloads npm run effect-art:build` (by hand, never in CI).
This file is written by hand and the script never touches it.

## Licence terms (CraftPix)

- Commercial use is allowed, including in a game with paid currency.
- Changes to the assets are allowed (here: resizing, trimming and packing into an atlas).
- Sharing the source files is not allowed (the raw packs stay out of the repository).
- Using the assets to train AI is not allowed.

The licence text is at https://craftpix.net/file-licenses/ (each pack's `TXT` file links to it).
