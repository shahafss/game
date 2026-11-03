# Contract: hero art build script (`scripts/hero-art/`)

Run by hand, never in CI (FR-004). Since the art source change it reads five CraftPix chibi
packs (research R19, R19.10, R19.13).

```bash
HERO_PACKS_DIR=~/Downloads npm run hero-art:build
```

`hero-art:build` = `node scripts/hero-art/build.ts`.

## Input

`HERO_PACKS_DIR` points to a folder containing:

- `craftpix-789901-armored-knight-chibi-2d-game-sprites/` with `Medieval Knight/`,
  `White Armored Knight/`, `Templar Knight/`
- `craftpix-341176-archer-chibi-2d-game-sprites/` with `Archer_1/`, `Archer_2/`, `Archer_3/`
- `craftpix-net-444508-shaman-chibi-character-sprites/` with `Shaman_1/`, `Shaman_2/`, `Shaman_3/`
- `craftpix-661390-archer-barbarian-mage-chibi-2d-game-sprites/` (4th pack, R19.10, R19.13): only
  `Barbarian Warrior/` and `Archer Guy/` are read
- `craftpix-781165-magician-chibi-2d-game-sprites/` (5th pack, R19.13): only `Magician_2/` is read

Each character folder has `PNG/Vector Parts/Animations.scml` and its part PNGs. If the variable
is missing, or any of the five pack folders or any of the 12 `Animations.scml` files (the 9 gear
characters, Barbarian Warrior and Archer Guy from pack 661390 and Magician_2 from pack 781165) is
missing, the script prints which and exits with code 1 **before writing anything**. The error text
for an unset `HERO_PACKS_DIR` lists all five packs.

The three bare characters (R19.10, R19.13) are baked and packed for some parts only: `barbarian`
Body, both arms, Head and Face 01–03; `archerGuy` and `magician2` Head and Face 01–03 (the rest of
their folders is never read, so their hands, legs, weapons and effects are not packed). They are
no gear look (`CharacterId`, not `GearCharacterId`). Their placements go into `parts.json` and
their trimmed images into both atlases (87 frames each with the nine gear characters' body parts; no gear character packs a face); the rigs' bounds cover them. The check is the pure,
unit-tested `checkPackInputs(env, exists)` in `config.ts`.

`scripts/` imports only relative files (`.ts` extensions): `import type` from
`src/types/heroArt.ts`, and the one value import `src/heroArt/compose.ts` (pure, type-only
imports itself; research R19.2). No `@/` aliases and no Vite `?url` imports (Node's type
stripping cannot resolve them). `tsconfig.node.json` type-checks it with `strict: true`.

## Output (overwritten on every run)

`src/assets/heroes/`: `warrior.rig.json`, `archer.rig.json`, `mage.rig.json`, `parts.json`,
`run-atlas.webp`, `run-atlas.json`, `lobby-atlas.webp`, `lobby-atlas.json` (WebP quality 90,
research R9). Formats: data-model.md. JSON is written minified with stable key order, so an
unchanged input gives an unchanged file.

`src/assets/heroes/SOURCES.md` is hand-written and never touched by the script.

## Console report

Per atlas: page size, frame count, WebP bytes. Per JSON file: bytes and gzipped bytes. Total
against the 1 MB budget. If the total is over 1 MB or an atlas overflows one 2048 page, the
script says so and the implementer stops and reports to the coordinator (no quality, scale or
budget change on their own).

## Modules

| File | Role | Tested by |
|------|------|-----------|
| `scml.ts` | Parse a Spriter `.scml` string into typed folders, entity, animations, mainline and timelines (unchanged) | `tests/unit/heroArt/scml.spec.ts` |
| `spriter.ts` | Sample an animation at a time: mainline key, timeline interpolation, spin, bone hierarchy, world transforms (objects **and bones**), z order, alpha | `tests/unit/heroArt/spriterSampler.spec.ts` + the local pack comparison |
| `bake.ts` | Per hero: the base look's rig at 15 fps for the five clips → bone frames, alpha, order, face index per slot (R19.2, R19.4); per character: placements from Idle key 0, checked constant; own-look self-check through `composePart`; anchor, bounds over all characters, `heroHeight`, `runPxPerUnit` | `tests/unit/heroArt/bake.spec.ts` |
| `atlas.ts` | Trim, shelf-pack ≤ 2048, Phaser JSON-hash; `atlasFrameName(character, image)` → `${CharacterId}/${image}` (was per direction and group) | `tests/unit/heroArt/atlasPacker.spec.ts` |
| `config.ts` | Pack and character folders, character → `CharacterId` map, hero → base look, clip name map, slot names, the image list, scales, `HERO_SCREEN_HEIGHT_PX`, `LOBBY_HERO_HEIGHT_CSS_PX`, `checkPackInputs` | `tests/unit/heroArt/buildConfig.spec.ts` |
| `build.ts` | IO with `sharp`; the only file that reads the packs or writes outputs | run by hand |
