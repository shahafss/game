# Contract: art builds (effects atlas and hero clips)

> **Play-test 2026-11-05 (T028)**: the `voidDome` entry is removed (no Blink dome). The atlas now
> holds 57 frames: 402,890 B WebP + 1,279 B gzipped JSON = 404,169 of 524,288 B (77.1%). Rows and
> counts below that mention `voidDome` or 58 frames are superseded.

Both builds run by hand, never in CI, and read the packs from `~/Downloads`:

```bash
EFFECT_PACKS_DIR=~/Downloads npm run effect-art:build
HERO_PACKS_DIR=~/Downloads npm run hero-art:build
```

## Effects build (`scripts/effect-art/config.ts`, CHANGED)

New `EFFECTS` entries, appended after `slash`:

| key | packFolder | frameDir | frames | scale |
|-----|------------|----------|--------|-------|
| `voidBlast` | `craftpix-net-840730-free-animated-explosion-sprite-pack` | `PNG/Explosion_5` | `Explosion_1.png` … `Explosion_10.png` (numeric order, listed explicitly) | 0.5 |
| `voidDome` | `craftpix-net-840730-free-animated-explosion-sprite-pack` | `PNG/Explosion_6` | `Explosion_8.png` | 0.3 |
| `groundHit` | `craftpix-net-153715-fire-and-earth-magic-sprites-for-top-down-games` | `Ground Hit/PNG` | `Ground Hit_Frame_01.png` … `_08.png` | 0.35 |
| `earthSpike` | `craftpix-net-153715-fire-and-earth-magic-sprites-for-top-down-games` | `Earth Spike/PNG` | `Earth Spike_Frame_01.png` … `_12.png` | 0.16 |

- `EFFECTS_BUDGET_BYTES`: 262,144 → **524,288**, matching `BUDGET_BYTES` in
  `tests/unit/effectArt/effectAssetsBudget.spec.ts`.
- The output is still one page, `effects-atlas.webp|json`, 58 frames (27 today + 31). The
  budget test's frame list adds `voidBlast/0-9`, `voidDome/0`, `groundHit/0-7` and
  `earthSpike/0-11`.
- Expected size: about 430 KB (research R1). If over budget, lower the scales in R1's order and
  rebuild; never raise the budget again without the user.
- `tests/unit/effectArt/buildConfig.spec.ts`: the new keys are unique, every frame path is listed,
  and `checkEffectInputs` reports the new pack folder once when it is missing.

`src/assets/effects/SOURCES.md` (written by hand): adds pack 153715 (`Fire and Earth Magic
Sprites for Top-Down Games`, `craftpix-net-153715-fire-and-earth-magic-sprites-for-top-down-games`,
CraftPix id 153715) to the pack list. Adds the four rows (files, frames, build scale) to the
table. Updates the committed-frames count and the scale list. The licence section stays (pack
153715's `license.txt` links to the same CraftPix file licence) (FR-031).

## Hero-art build (`scripts/hero-art/config.ts`, CHANGED)

```ts
CLIP_ANIMATIONS: {
  ...today,
  Throwing: { animation: "Throwing", loop: false },
  JumpStart: { animation: "Jump Start", loop: false },
  JumpLoop: { animation: "Jump Loop", loop: true },
}
SKILL_CLIPS_OF_HERO: Record<HeroId, readonly SkillClip[]> = {
  warrior: ["JumpStart", "JumpLoop"],
  archer: ["Throwing"],
  mage: [],
}
heroOfCharacter(character: CharacterId): HeroId
clipsOf(character) = today's clips + SKILL_CLIPS_OF_HERO[heroOfCharacter(character)]
```

- `bakePlacements` (every look, including `barbarian` and `archerGuy`) now also checks the new
  clips. This was verified to pass on 2026-11-05 (research R2).
- `scripts/hero-art/bake.ts` (CHANGED): `bakeHeroTable` bakes `clipsOf(input.baseLook)` instead
  of its fixed five-clip list, in the clip loop and in the bounds loop (the skill clips count
  toward `bounds` and `armorBounds`, not `idleBounds`). `validateRig` allows as non-looping
  only `Died` plus the hero's non-looping skill clips, and still refuses any other.
- So the build writes `warrior.rig.json` (+ JumpStart, JumpLoop) and `archer.rig.json`
  (+ Throwing). `mage.rig.json` keeps its clips. The other outputs are rewritten
  by the build as today; only the rig JSONs are expected to change.
- `tests/unit/heroArt/buildConfig.spec.ts`: `clipsOf` per character (knight3 still lacks
  IdleBlinking), `heroOfCharacter` for all 12 characters.
- `tests/unit/heroArt/bake.spec.ts`: the `chibiRig` fixture gains Jump Start, Jump Loop and
  Throwing animations. Each hero's baked clip list is checked (today's five + its skill clips),
  with `JumpStart` and `Throwing` non-looping and `JumpLoop` looping. A rig with an unexpected
  non-looping clip is still refused by `validateRig`.
- `tests/unit/heroArt/heroAssetsBudget.spec.ts`: still 8 files, still ≤ 1 MB (no change to the
  budget). The shipped rig JSONs have the new clips for the right heroes only.
- `src/assets/heroes/SOURCES.md` (by hand): names the three new animations (Throwing, Jump
  Start, Jump Loop) and which heroes carry them (FR-031).
