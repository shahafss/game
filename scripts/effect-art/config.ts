// Build configuration for the effects art (feature 018, contracts/effects-build.md). Plain
// constants and one pure check: no imports from src/, no Vite features.

// The atlas page limit and the WebP settings are the hero build's (ATLAS_MAX_SIZE, WEBP_OPTIONS in
// scripts/hero-art/config.ts).

// One effect (an animation or a single image) cut from a CraftPix pack.
export interface EffectDefinition {
  // Unique; the frame name prefix in the atlas
  key: string
  // Pack folder name under the packs dir
  packFolder: string
  // Folder inside the pack
  frameDir: string
  // Ordered file names, at least one
  frames: string[]
  // Uniform build scale, greater than 0
  scale: number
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
  exists: (path: string) => boolean
): EffectInputCheck {
  const packsDir = env.EFFECT_PACKS_DIR || (env.HOME ? `${env.HOME}/Downloads` : "")
  if (!packsDir) {
    return {
      ok: false,
      error: [
        "EFFECT_PACKS_DIR is not set (and HOME is not set, so $HOME/Downloads cannot be used).",
        "Point it at the folder that holds the CraftPix packs:",
        ...[...new Set(EFFECTS.map((effect) => effect.packFolder))].map((folder) => `  ${folder}/`),
        "Example: EFFECT_PACKS_DIR=~/Downloads npm run effect-art:build",
      ].join("\n"),
    }
  }
  const problems: string[] = []
  const framePaths: Record<string, string[]> = {}
  for (const effect of EFFECTS) {
    const packRoot = `${packsDir}/${effect.packFolder}`
    framePaths[effect.key] = effect.frames.map((frame) => `${packRoot}/${effect.frameDir}/${frame}`)
    if (!exists(packRoot)) {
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
