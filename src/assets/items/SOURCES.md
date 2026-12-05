# Item art sources

The item pictures (the 56 lobby icons in `icons/` and the run's `loot-atlas`) are built by
`scripts/item-art/build.ts` from CraftPix packs and from the game's own weapon PNGs. The raw
packs are kept outside the repository (the build reads them from `HERO_PACKS_DIR`, for example
`~/Downloads`) and are never copied into it.

## Armor-like pictures (36)

Helmet, armor, gloves and boots of each of the nine gear looks are composed from the hero packs'
part images (the same parts the hero wears, posed by the theme hero's Idle frame 0). The helmet
shows the hero's face from the 4th and 5th packs (below), except the closed Templar visor
(`knight3`). The hero packs are described in `src/assets/heroes/SOURCES.md`.

| Look (art keys `<look>-helmet`, `-armor`, `-gloves`, `-boots`) | Pack folder | CraftPix id |
|------|------|------|
| knight1, knight2, knight3 | `craftpix-789901-armored-knight-chibi-2d-game-sprites` | 789901 |
| archer1, archer2, archer3 | `craftpix-341176-archer-chibi-2d-game-sprites` | 341176 |
| shaman1, shaman2, shaman3 | `craftpix-net-444508-shaman-chibi-character-sprites` | 444508 |
| faces of the Warrior and the Archer (helmets) | `craftpix-661390-archer-barbarian-mage-chibi-2d-game-sprites` | 661390 |
| face of the Mage (helmets) | `craftpix-781165-magician-chibi-2d-game-sprites` | 781165 |

## Jewelry, stones, scrolls, gold pile, diamond and elixir (15)

| Pack | Folder | CraftPix id | Files used |
|------|--------|-------------|------------|
| 50 RPG Jewelry Icons | `craftpix-net-991553-50-rpg-jewelry-icons` | 991553 | `PNG/without background/`: `dex_ring` 6.png, `might_ring` 10.png, `reach_ring` 11.png, `dex_amulet` 21.png, `vitality_amulet` 27.png, `fury_amulet` 32.png |
| RPG Gems Icons Pack | `craftpix-net-668473-rpg-gems-icons-pack` | 668473 | `PNG/`: `enhancement_stone` 16.png, `purity_stone` 27.png, and the chest's `diamond` 3.png (feature 037) |
| 100 RPG Game Icons | `craftpix-net-606038-100-rpg-game-icons` | 606038 | `PNG/without background/`: `gold_pile` 4.png (the chest's gold pile, feature 037), `elixir` 62.png (the red flask of a boss heal pickup, feature 043) |
| Scroll RPG Icons | `craftpix-net-435936-scroll-rpg-icons` | 435936 | `PNG/shadow/10.png`, one picture; the four ranks `scroll_low`, `scroll_medium`, `scroll_high`, `scroll_highest` are it tinted per rank (Low as drawn) |

## Weapons (3)

The held weapons are the game's own pictures, also used for the hero's weapon:

| File | Art key | Source |
|------|---------|--------|
| `dex_sword.png` | `dex_sword` | source unknown, to be replaced |
| `dex_bow.png` | `dex_bow` | source unknown, to be replaced |
| `dex_staff.png` | `dex_staff` | source unknown, to be replaced |

Replacing them is its own feature.

## Fallback and meat

The grey pouch (`fallback`) is drawn by the build from an inline SVG; it has no source file.

The roast drumstick (`meat`, the heal pickup of feature 043) is drawn the same way, from an inline SVG next to the pouch in `scripts/item-art/build.ts`; it has no source file either.

## What is committed

Only the build output: `icons/<key>.webp` (56, 128 px) and `loot-atlas.webp|json` (56 px frames,
Phaser JSON hash). Regenerate with `HERO_PACKS_DIR=~/Downloads npm run item-art:build` (by hand,
never in CI). This file is written by hand and the script never touches it.

## Licence terms (CraftPix)

- Commercial use is allowed, including in a game with paid currency.
- Changes to the assets are allowed (here: trimming, resizing, tinting, composing and packing).
- Sharing the source files is not allowed (the raw packs stay out of the repository).
- Using the assets to train AI is not allowed.

The licence text is at https://craftpix.net/file-licenses/ (each pack carries a `license.txt` or
`TXT/license.txt` that links to it).
