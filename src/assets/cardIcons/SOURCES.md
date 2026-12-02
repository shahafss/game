# Card icon sources (features 030 / 040)

`card-icons.webp` is one sheet of 27 icons (7 columns x 4 rows, 128 px cells, 4 px gutter) built by
`scripts/card-art/build.ts` from CraftPix icon packs. The raw packs stay outside the repo. Licence:
https://craftpix.net/file-licenses/

## Packs

| CraftPix id | Pack                      | Folder                                          |
| ----------- | ------------------------- | ----------------------------------------------- |
| 213946      | 100 RPG skill icons       | `craftpix-net-213946-100-rpg-skill-icons`       |
| 550412      | 100 skill game icons      | `craftpix-net-550412-100-skill-game-icons`      |
| 473782      | 50 RPG debuff skill icons | `craftpix-net-473782-50-rpg-debuff-skill-icons` |
| 390906      | RPG priest skill icons    | `craftpix-net-390906-rpg-priest-skill-icons`    |
| 844646      | RPG buff skill icons      | `craftpix-net-844646-rpg-buff-skill-icons`      |
| 606038      | 100 RPG game icons        | `craftpix-net-606038-100-rpg-game-icons`        |

## Icons (sheet order)

| Key                    | Pack folder                                     | File                   |
| ---------------------- | ----------------------------------------------- | ---------------------- |
| `twin_fang`            | `craftpix-net-213946-100-rpg-skill-icons`       | `PNG/skill 68.png`     |
| `fireball`             | `craftpix-net-550412-100-skill-game-icons`      | `PNG/skill 75.png`     |
| `shuriken`             | `craftpix-net-213946-100-rpg-skill-icons`       | `PNG/skill 57.png`     |
| `toxic_pool`           | `craftpix-net-473782-50-rpg-debuff-skill-icons` | `PNG/32.png`           |
| `wind_boomerang`       | `craftpix-net-213946-100-rpg-skill-icons`       | `PNG/skill 75.png`     |
| `golden_ward`          | `craftpix-net-390906-rpg-priest-skill-icons`    | `PNG/13.png`           |
| `twin_fang_mega`       | `craftpix-net-213946-100-rpg-skill-icons`       | `PNG/skill 39.png`     |
| `fireball_mega`        | `craftpix-net-213946-100-rpg-skill-icons`       | `PNG/skill 17.png`     |
| `shuriken_mega`        | `craftpix-net-213946-100-rpg-skill-icons`       | `PNG/skill 38.png`     |
| `toxic_pool_mega`      | `craftpix-net-213946-100-rpg-skill-icons`       | `PNG/skill 63.png`     |
| `wind_boomerang_mega`  | `craftpix-net-213946-100-rpg-skill-icons`       | `PNG/skill 8.png`      |
| `golden_ward_mega`     | `craftpix-net-844646-rpg-buff-skill-icons`      | `PNG/21.png`           |
| `might`                | `craftpix-net-550412-100-skill-game-icons`      | `PNG/skill 64.png`     |
| `haste`                | `craftpix-net-213946-100-rpg-skill-icons`       | `PNG/skill 7.png`      |
| `swift_feet`           | `craftpix-net-844646-rpg-buff-skill-icons`      | `PNG/27.png`           |
| `vitality`             | `craftpix-net-844646-rpg-buff-skill-icons`      | `PNG/8.png`            |
| `critical_eye`         | `craftpix-net-550412-100-skill-game-icons`      | `PNG/skill 86.png`     |
| `deadly_strikes`       | `craftpix-net-844646-rpg-buff-skill-icons`      | `PNG/2.png`            |
| `focus`                | `craftpix-net-844646-rpg-buff-skill-icons`      | `PNG/15.png`           |
| `fallback_heal`        | `craftpix-net-213946-100-rpg-skill-icons`       | `PNG/skill 30.png`     |
| `fallback_gold`        | `craftpix-net-606038-100-rpg-game-icons`        | `PNG/background/4.png` |
| `cleave`               | `craftpix-net-550412-100-skill-game-icons`      | `PNG/skill 11.png`     |
| `multishot`            | `craftpix-net-550412-100-skill-game-icons`      | `PNG/skill 43.png`     |
| `chain_lightning`      | `craftpix-net-550412-100-skill-game-icons`      | `PNG/skill 6.png`      |
| `cleave_mega`          | `craftpix-net-213946-100-rpg-skill-icons`       | `PNG/skill 14.png`     |
| `multishot_mega`       | `craftpix-net-550412-100-skill-game-icons`      | `PNG/skill 82.png`     |
| `chain_lightning_mega` | `craftpix-net-213946-100-rpg-skill-icons`       | `PNG/skill 12.png`     |

## Rebuild

```
EFFECT_PACKS_DIR=~/Downloads npm run card-art:build
```

`EFFECT_PACKS_DIR` defaults to `$HOME/Downloads`. The sheet must stay within 131,072 bytes (the
build exits non-zero and keeps the old file otherwise); `--dry-run` prints the size only.
