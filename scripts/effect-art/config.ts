// Build configuration for the effects art (feature 018, contracts/effects-build.md). Plain
// constants and one pure check: no imports from src/, no Vite features.

// The atlas page limit and the WebP settings are the hero build's (ATLAS_MAX_SIZE, WEBP_OPTIONS in
// scripts/hero-art/config.ts).

// One effect (an animation or a single image) cut from a CraftPix pack.
export interface EffectDefinition {
  // Unique; the frame name prefix in the atlas
  key: string
  // Pack folder name under the packs dir; "" when the files sit directly in the packs dir
  packFolder: string
  // Folder inside the pack; "" for none
  frameDir: string
  // Ordered file names, at least one
  frames: string[]
  // Uniform build scale, greater than 0
  scale: number
  // Feature 028 revision 1: the source has a painted light checkerboard instead of alpha; the
  // build flood-fills it into transparency (scripts/effect-art/cutout.ts)
  cutoutCheckerboard?: {
    // Extra fill starts as shares of the image size (0-1), e.g. the centre of an enclosed hole
    seeds?: { x: number; y: number }[]
  }
  // Feature 028 revision 1: recolour by rotating the hue (degrees), see HueRotateOptions
  hueRotate?: {
    degrees: number
    saturationScale?: number
    lightnessLift?: number
    // Revision 2: multiplies the lightness of every pixel (greys too) after the lift
    lightnessScale?: number
  }
  // Revision 2: keeps the alpha inside `keepFraction` x the trimmed image's half-size around its
  // centre, feathered over `featherPx` source px (removes a round orb's bright rim)
  radialMask?: { keepFraction: number; featherPx?: number }
  // Revision 2: a coloured, blurred dilation of the alpha drawn under the image (source px)
  outerGlow?: { color: string; radiusPx: number; alpha: number }
}

export const EFFECTS: EffectDefinition[] = [
  {
    key: "lightning",
    packFolder: "craftpix-net-840730-free-animated-explosion-sprite-pack",
    frameDir: "PNG/Explosion_7/3",
    frames: [
      "Explosion_2_1.png",
      "Explosion_2_2.png",
      "Explosion_2_3.png",
      "Explosion_2_4.png",
      "Explosion_2_5.png",
      "Explosion_2_6.png",
    ],
    scale: 0.7,
  },
  {
    key: "arrow",
    packFolder: "craftpix-341176-archer-chibi-2d-game-sprites",
    frameDir: "Archer_3/PNG/Vector Parts",
    frames: ["Arrow.png"],
    scale: 0.3,
  },
  {
    key: "blood",
    packFolder: "craftpix-net-538115-blood-splash-sprite-effects-asset-pack",
    frameDir: "PNG/9",
    frames: ["1.png", "2.png", "3.png", "4.png", "5.png", "6.png", "7.png", "8.png"],
    scale: 0.35,
  },
  // feature 023: the sword's fire slash (CraftPix pack 837255)
  {
    key: "slash",
    packFolder: "craftpix-net-837255-free-magic-slash-effects-asset-pack",
    frameDir: "Fire Slash/PNG",
    frames: [
      "Fire Slash_Frame_01.png",
      "Fire Slash_Frame_02.png",
      "Fire Slash_Frame_03.png",
      "Fire Slash_Frame_04.png",
      "Fire Slash_Frame_05.png",
      "Fire Slash_Frame_06.png",
      "Fire Slash_Frame_07.png",
      "Fire Slash_Frame_08.png",
      "Fire Slash_Frame_09.png",
      "Fire Slash_Frame_10.png",
      "Fire Slash_Frame_11.png",
      "Fire Slash_Frame_12.png",
    ],
    scale: 0.5,
  },
  // feature 027: the Void Blink blast (pack 840730) and the Titan's Cleave crack and
  // spikes (CraftPix pack 153715)
  {
    key: "voidBlast",
    packFolder: "craftpix-net-840730-free-animated-explosion-sprite-pack",
    frameDir: "PNG/Explosion_5",
    frames: [
      "Explosion_1.png",
      "Explosion_2.png",
      "Explosion_3.png",
      "Explosion_4.png",
      "Explosion_5.png",
      "Explosion_6.png",
      "Explosion_7.png",
      "Explosion_8.png",
      "Explosion_9.png",
      "Explosion_10.png",
    ],
    scale: 0.5,
  },
  {
    key: "groundHit",
    packFolder: "craftpix-net-153715-fire-and-earth-magic-sprites-for-top-down-games",
    frameDir: "Ground Hit/PNG",
    frames: [
      "Ground Hit_Frame_01.png",
      "Ground Hit_Frame_02.png",
      "Ground Hit_Frame_03.png",
      "Ground Hit_Frame_04.png",
      "Ground Hit_Frame_05.png",
      "Ground Hit_Frame_06.png",
      "Ground Hit_Frame_07.png",
      "Ground Hit_Frame_08.png",
    ],
    scale: 0.35,
  },
  {
    key: "earthSpike",
    packFolder: "craftpix-net-153715-fire-and-earth-magic-sprites-for-top-down-games",
    frameDir: "Earth Spike/PNG",
    frames: [
      "Earth Spike_Frame_01.png",
      "Earth Spike_Frame_02.png",
      "Earth Spike_Frame_03.png",
      "Earth Spike_Frame_04.png",
      "Earth Spike_Frame_05.png",
      "Earth Spike_Frame_06.png",
      "Earth Spike_Frame_07.png",
      "Earth Spike_Frame_08.png",
      "Earth Spike_Frame_09.png",
      "Earth Spike_Frame_10.png",
      "Earth Spike_Frame_11.png",
      "Earth Spike_Frame_12.png",
    ],
    scale: 0.16,
  },
  // feature 027 play-test round 2: the blink landing shield (CraftPix pack 207889, Mana Recovery)
  {
    key: "manaShield",
    packFolder: "craftpix-net-207889-magic-buff-effects-pack-for-top-down-games",
    frameDir: "Mana Recovery/PNG",
    frames: [
      "Mana Recovery_Frame_01.png",
      "Mana Recovery_Frame_02.png",
      "Mana Recovery_Frame_03.png",
      "Mana Recovery_Frame_04.png",
      "Mana Recovery_Frame_05.png",
      "Mana Recovery_Frame_06.png",
      "Mana Recovery_Frame_07.png",
      "Mana Recovery_Frame_08.png",
      "Mana Recovery_Frame_09.png",
      "Mana Recovery_Frame_10.png",
      "Mana Recovery_Frame_11.png",
      "Mana Recovery_Frame_12.png",
    ],
    scale: 0.2,
  },
]

export const EFFECTS_OUTPUT_DIR = "src/assets/effects"

// Feature 028 (research R11, revision 1): the in-run skills' atlas, a second build target. The pack
// folders are CraftPix packs, plus Lior's Fantasy RPG Icons Pack for the daggers and two images the
// user generated with Google Gemini (in the packs dir itself, not in a pack folder).
const SKILL_FIRE_EARTH_PACK = "craftpix-net-153715-fire-and-earth-magic-sprites-for-top-down-games"
const SKILL_WIND_LIGHTNING_PACK =
  "craftpix-net-821246-top-down-wind-and-lightning-magic-effects-pack"
const SKILL_SLASH_PACK = "craftpix-net-837255-free-magic-slash-effects-asset-pack"
const SKILL_WATER_FIRE_PACK = "craftpix-net-381552-free-water-and-fire-magic-sprite-vector-pack"
const SKILL_FLAME_PACK = "craftpix-net-460474-free-flame-effects-sprite-pack"
const SKILL_ICON_PACK = "Liors Fantasy RPG Icons Pack"
// The Gemini images sit directly in the packs dir: empty packFolder and frameDir
const PACKS_DIR_ROOT = ""

const paddedFrames = (prefix: string, count: number): string[] =>
  Array.from(
    { length: count },
    (_unused, index) => `${prefix}${String(index + 1).padStart(2, "0")}.png`
  )

// Water Ball (cyan, about 190 degrees) recoloured black-purple (about 290) for the Divine Halo ring
// (revision 3): turned 100 degrees, a little more saturated and much darker, no lift.
const BLACK_PURPLE_HUE_ROTATE = { degrees: 100, saturationScale: 1.3, lightnessScale: 0.4 }

// Build scales are chosen so every frame is about 1 to 2 times its drawn size in game px
// (data-model section 5, revision 1): daggers 45-57 px long, wind 72-96 px, fireball 34 px,
// fire explosion 220 px, typhoon 136 px, halo orb 18 px, toxic up to 110 px (Venom Bloom Mega 180 px),
// shuriken 28-36 px.
export const SKILL_EFFECTS: EffectDefinition[] = [
  {
    key: "dagger",
    packFolder: SKILL_ICON_PACK,
    frameDir: "256x256/Daggers",
    frames: ["Dagger1.png"],
    scale: 0.36,
  },
  {
    key: "daggerMega",
    packFolder: SKILL_ICON_PACK,
    frameDir: "256x256/Daggers",
    frames: ["Dagger6.png"],
    scale: 0.36,
  },
  {
    key: "fireball",
    packFolder: SKILL_WATER_FIRE_PACK,
    frameDir: "Fire Spell/PNG",
    frames: paddedFrames("Fire Spell_Frame_", 8),
    // Drawn 102 px wide since revision 2 (574 px source frames x 0.25 = 143 px, 1.4 x)
    scale: 0.25,
  },
  {
    key: "fireExplosion",
    packFolder: SKILL_FIRE_EARTH_PACK,
    frameDir: "Fire Explosion/PNG",
    frames: paddedFrames("Fire Explosion_Frame_", 12),
    scale: 0.5,
  },
  // Revision 3: the Fireball's explosion, flame2 frames 00-13 (14 and 15 are empty). The widest
  // frame is about 943 px, drawn at most 2 x 85 = 170 px. Scale 0.15, not 0.2, to keep the atlas
  // within its byte budget
  {
    key: "fireballBurst",
    packFolder: SKILL_FLAME_PACK,
    frameDir: "flame2/png",
    frames: Array.from({ length: 14 }, (_unused, index) => `${String(index).padStart(2, "0")}.png`),
    scale: 0.15,
  },
  {
    key: "meteor",
    packFolder: SKILL_FIRE_EARTH_PACK,
    frameDir: "Meteor/PNG",
    frames: paddedFrames("Meteor_Frame_", 12),
    // Drawn 180 px long since revision 2 (809 px source frames x 0.3 = 243 px)
    scale: 0.3,
  },
  {
    key: "shuriken",
    packFolder: PACKS_DIR_ROOT,
    frameDir: PACKS_DIR_ROOT,
    frames: ["Gemini_Generated_Image_2o9xlt2o9xlt2o9x.jpeg"],
    scale: 0.03,
    // The star's round hole is enclosed by the outline: seed its centre
    cutoutCheckerboard: { seeds: [{ x: 0.5, y: 0.5 }] },
  },
  {
    key: "shurikenMega",
    packFolder: PACKS_DIR_ROOT,
    frameDir: PACKS_DIR_ROOT,
    frames: ["Gemini_Generated_Image_evmk2devmk2devmk.jpeg"],
    scale: 0.03,
    // The red star's border is checkerboard; the hole in its centre shows it too
    cutoutCheckerboard: { seeds: [{ x: 0.5, y: 0.5 }] },
  },
  {
    key: "toxic",
    packFolder: PACKS_DIR_ROOT,
    frameDir: PACKS_DIR_ROOT,
    frames: ["Gemini_Generated_Image_rgjaxnrgjaxnrgja.jpeg"],
    scale: 0.065,
    cutoutCheckerboard: {},
  },
  // Revision 2: the same puddle, darker and more saturated purple, with a green outer glow. The
  // glow reaches about 4% of the puddle's width (about 2,650 source px, so about 100 source px; the
  // build pads the image by that radius so the glow is never clipped); the body is drawn 180 px wide.
  {
    key: "toxicMega",
    packFolder: PACKS_DIR_ROOT,
    frameDir: PACKS_DIR_ROOT,
    frames: ["Gemini_Generated_Image_rgjaxnrgjaxnrgja.jpeg"],
    scale: 0.075,
    cutoutCheckerboard: {},
    hueRotate: { degrees: 0, saturationScale: 1.3, lightnessScale: 0.3 },
    outerGlow: { color: "#5cff5c", radiusPx: 100, alpha: 0.85 },
  },
  {
    key: "wind",
    packFolder: SKILL_SLASH_PACK,
    frameDir: "Double Wind Slashes/PNG",
    frames: paddedFrames("Double Wind Slashes_Frame_", 18),
    scale: 0.22,
  },
  {
    key: "typhoon",
    packFolder: SKILL_WIND_LIGHTNING_PACK,
    frameDir: "Typhoon/PNG",
    frames: paddedFrames("Typhoon_Frame_", 12),
    scale: 0.25,
  },
  {
    key: "haloOrb",
    packFolder: SKILL_WATER_FIRE_PACK,
    frameDir: "Water Ball/PNG",
    frames: paddedFrames("Water Ball_Frame_", 12),
    // Drawn 18 px since revision 3 (28 px in revision 2, 0.18 for 44 px before); the mask removes
    // the bright rim
    scale: 0.08,
    hueRotate: BLACK_PURPLE_HUE_ROTATE,
    radialMask: { keepFraction: 0.8, featherPx: 8 },
  },
]

export const SKILLS_OUTPUT_DIR = "src/assets/skills"

// Same counting as the effects budget (WebP + gzipped JSON).
export const SKILLS_BUDGET_BYTES = 524_288

// WebP bytes + gzipped JSON bytes, counted as the hero budget counts them. Feature 027 doubled it
// (256 KB to 512 KB) for the three new effects; never raise it again without the user.
export const EFFECTS_BUDGET_BYTES = 524_288

// Frame `index` (0-based) of effect `key` is named `${key}/${index}` in the atlas.
export function effectFrameName(key: string, index: number): string {
  return `${key}/${index}`
}

export type EffectInputCheck =
  | { ok: true; packsDir: string; framePaths: Record<string, string[]> }
  | { ok: false; error: string }

// Pure: `exists` is injected so the check is unit-tested without touching the disk.
export function checkEffectInputs(
  env: Record<string, string | undefined>,
  exists: (path: string) => boolean,
  effects: EffectDefinition[] = EFFECTS
): EffectInputCheck {
  const packsDir = env.EFFECT_PACKS_DIR || (env.HOME ? `${env.HOME}/Downloads` : "")
  if (!packsDir) {
    return {
      ok: false,
      error: [
        "EFFECT_PACKS_DIR is not set (and HOME is not set, so $HOME/Downloads cannot be used).",
        "Point it at the folder that holds the CraftPix packs:",
        ...[...new Set(effects.map((effect) => effect.packFolder).filter(Boolean))].map(
          (folder) => `  ${folder}/`
        ),
        "Example: EFFECT_PACKS_DIR=~/Downloads npm run effect-art:build",
      ].join("\n"),
    }
  }
  const problems: string[] = []
  const framePaths: Record<string, string[]> = {}
  for (const effect of effects) {
    // An empty packFolder / frameDir means the files sit directly in the packs dir
    const packRoot = effect.packFolder ? `${packsDir}/${effect.packFolder}` : packsDir
    const frameRoot = effect.frameDir ? `${packRoot}/${effect.frameDir}` : packRoot
    framePaths[effect.key] = effect.frames.map((frame) => `${frameRoot}/${frame}`)
    if (!effect.packFolder) {
      // Single files in the packs dir: only the files themselves are checked
    } else if (!exists(packRoot)) {
      const message = `Missing pack folder: ${packRoot}`
      // A missing pack folder is reported once, not once per frame or per effect
      if (!problems.includes(message)) problems.push(message)
      continue
    }
    for (const path of framePaths[effect.key]) {
      if (!exists(path)) problems.push(`Missing frame file: ${path}`)
    }
  }
  if (problems.length > 0) return { ok: false, error: problems.join("\n") }
  return { ok: true, packsDir, framePaths }
}
