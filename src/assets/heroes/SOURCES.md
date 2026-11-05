# Hero art sources

The hero art (Warrior, Archer, Mage) is built from three CraftPix chibi character packs (plus two more used for bare heads, faces and bodies, below), each in a
3/4 view facing right (drawn mirrored when a hero moves left). Each pack has three characters; a
hero wears the parts of one, and gear swaps in the parts of the others.

| Pack | Characters (pack folders) | Used as | CraftPix id |
|------|---------------------------|---------|-------------|
| Armored Knight Chibi 2D Game Sprites (`craftpix-789901-armored-knight-chibi-2d-game-sprites`) | Medieval Knight, White Armored Knight, Templar Knight | Warrior (knight1, knight2, knight3) | 789901 |
| Archer Chibi 2D Game Sprites (`craftpix-341176-archer-chibi-2d-game-sprites`) | Archer_1, Archer_2, Archer_3 | Archer (archer1, archer2, archer3) | 341176 |
| Shaman Chibi Character Sprites (`craftpix-net-444508-shaman-chibi-character-sprites`) | Shaman_3, Shaman_1, Shaman_2 | Mage (shaman1, shaman2, shaman3) | 444508 |

A fourth pack, Archer, Barbarian & Mage Chibi 2D Game Sprites
(`craftpix-661390-archer-barbarian-mage-chibi-2d-game-sprites`, CraftPix id 661390), is used for
the Warrior's bare body: the Body and both arms (`Body`, `Left Arm`, `Right Arm`) of its
Barbarian Warrior are shown when the Warrior has no armor equipped. They are packed as the
`barbarian/Body`, `barbarian/Left_Arm` and `barbarian/Right_Arm` frames and no gear item maps to
them. The Archer's and the Mage's bare bodies are the Body and arms of Archer_3 and Shaman_3,
which are already part of the packs above. Its licence is the same CraftPix licence (below; the
pack's `TXT/license.txt` links to it).

The 4th pack is also used for the heads and faces of two heroes: the `Head` and `Face 01`–`Face 03`
of its Barbarian Warrior (the Warrior's head with no helmet, and its face under any helmet) and of
its Archer Guy (the Archer's head with no helmet and its face under any helmet; packed as
`archerGuy/Head` and `archerGuy/Face_01`–`archerGuy/Face_03`). A fifth pack, Magician Chibi 2D Game
Sprites (`craftpix-781165-magician-chibi-2d-game-sprites`, CraftPix id 781165), gives the Mage's
head with no helmet and its face under any helmet: the `Head` and `Face 01`–`Face 03` of its
Magician_2 (packed as `magician2/Head` and `magician2/Face_01`–`magician2/Face_03`). Only those
images are baked and packed; no gear item maps to these characters. Same CraftPix licence.

The 4-Direction packs the first prototype was built on (CraftPix ids 901123, 971189, 671151) are
no longer used.

## What is committed

The raw packs are kept outside the repository (the build reads them from `HERO_PACKS_DIR`, for
example `~/Downloads`) and are never copied into it. Only this build output is committed:

- `warrior.rig.json`, `archer.rig.json`, `mage.rig.json` (animation tables baked from the
  packs' Spriter rigs: the bone frames of each hero's base character). Feature 027 adds three
  pack animations: Throwing (in `archer.rig.json`, for Arrow Storm) and Jump Start and Jump Loop
  (in `warrior.rig.json`, for Titan's Cleave). `mage.rig.json` keeps its five clips.
- `parts.json` (where each character's part images sit in their bones)
- `run-atlas.webp|json` and `lobby-atlas.webp|json` (the packs' part images, resized and packed)

Regenerate with `HERO_PACKS_DIR=~/Downloads npm run hero-art:build` (by hand, never in CI).
This file is written by hand and the script never touches it.

## Licence terms (CraftPix)

- Commercial use is allowed, including in a game with paid currency.
- Changes to the assets are allowed (here: resizing, trimming and packing into atlases, and
  baking the animations into tables).
- Sharing the source files is not allowed (the raw packs stay out of the repository).
- Using the assets to train AI is not allowed.

The licence text is at https://craftpix.net/file-licenses/ (the Armored Knight pack's
`TXT/license.txt` links to it).
