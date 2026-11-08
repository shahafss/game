// Vite URLs of the shipped skills atlas (feature 028, contracts/skills-atlas.md) and its Phaser
// key. Built by `npm run skill-art:build` from SKILL_EFFECTS in scripts/effect-art/config.ts; the
// JSON uses `?url` as effectAssets.ts does. Phaser-only, so it lives under src/game/.

import skillsAtlasImage from "../../assets/skills/skills-atlas.webp"
import skillsAtlasJson from "../../assets/skills/skills-atlas.json?url"
import {
  FIRE_EXPLOSION_FRAME_COUNT,
  FIREBALL_BURST_FRAME_COUNT,
  FIREBALL_FRAME_COUNT,
  HALO_ORB_FRAME_COUNT,
  METEOR_FRAME_COUNT,
  TYPHOON_FRAME_COUNT,
  WIND_FRAME_COUNT,
} from "@/data/skillArt.config"

// Phaser texture key of the skills atlas.
export const SKILLS_ATLAS_KEY = "skills_atlas"

export const SKILLS_ATLAS_URLS = {
  image: skillsAtlasImage,
  json: skillsAtlasJson,
} as const satisfies { image: string; json: string }

// Single-frame effects
export const DAGGER_FRAME = "dagger/0"
export const DAGGER_MEGA_FRAME = "daggerMega/0"
export const SHURIKEN_FRAME = "shuriken/0"
export const TOXIC_FRAME = "toxic/0"
// Revision 2: the red Storm Star and the black-purple Venom Bloom puddle
export const SHURIKEN_MEGA_FRAME = "shurikenMega/0"
export const TOXIC_MEGA_FRAME = "toxicMega/0"

// Builds `${key}/0` ... `${key}/${count - 1}` once (never in a hot path).
const buildFrames = (key: string, count: number): readonly string[] =>
  Array.from({ length: count }, (_unused, index) => `${key}/${index}`)

export const FIREBALL_FRAMES = buildFrames("fireball", FIREBALL_FRAME_COUNT)
export const METEOR_FRAMES = buildFrames("meteor", METEOR_FRAME_COUNT)
export const WIND_FRAMES = buildFrames("wind", WIND_FRAME_COUNT)
export const HALO_ORB_FRAMES = buildFrames("haloOrb", HALO_ORB_FRAME_COUNT)
// Revision 2: the Fire Explosion (Fireball blast and Meteor Strike impact) and the Typhoon
export const FIRE_EXPLOSION_FRAMES = buildFrames("fireExplosion", FIRE_EXPLOSION_FRAME_COUNT)
// Revision 3: the Fireball's explosion (flame2 burst); Meteor Strike keeps the Fire Explosion
export const FIREBALL_BURST_FRAMES = buildFrames("fireballBurst", FIREBALL_BURST_FRAME_COUNT)
export const TYPHOON_FRAMES = buildFrames("typhoon", TYPHOON_FRAME_COUNT)
