// Vite URLs of the shipped effects atlas (feature 018, research R9) and its Phaser keys. The JSON
// uses `?url`, so Vite serves it as a file in dev. With the fire slash (feature 023) it is about
// 4.5 KB, over Vite's 4 KB inline limit, so the production build emits it as a hashed file in
// dist/assets (as the WebP) and the URL points at that file. Phaser-only, so it lives under
// src/game/.

import effectsAtlasImage from "../../assets/effects/effects-atlas.webp"
import effectsAtlasJson from "../../assets/effects/effects-atlas.json?url"
import {
  BEAM_FRAME_COUNT,
  EARTH_SPIKE_FRAME_COUNT,
  GROUND_HIT_FRAME_COUNT,
  MANA_SHIELD_FRAME_COUNT,
  SLASH_FRAME_COUNT,
  SPARK_FRAME_COUNT,
  VOID_BLAST_FRAME_COUNT,
} from "@/data/effectArt.config"

// Phaser texture key of the effects atlas.
export const EFFECTS_ATLAS_KEY = "effects_atlas"

export const EFFECTS_ATLAS_URLS = {
  image: effectsAtlasImage,
  json: effectsAtlasJson,
} as const satisfies { image: string; json: string }

// The frame names of the lightning effect (`lightning/0` ... `lightning/5`, from the EFFECTS list
// in scripts/effect-art/config.ts), built once (never in a hot path). The count is
// BEAM_FRAME_COUNT, the one source.
export const LIGHTNING_FRAMES: readonly string[] = Array.from(
  { length: BEAM_FRAME_COUNT },
  (_unused, index) => `lightning/${index}`
)

// The frame name of the bow's arrow (`arrow/0`, feature 019).
export const ARROW_FRAME = "arrow/0"

// The frame names of the hit splash (`blood/0` ... `blood/7`), built once. The count is
// SPARK_FRAME_COUNT, the one source.
export const BLOOD_FRAMES: readonly string[] = Array.from(
  { length: SPARK_FRAME_COUNT },
  (_unused, index) => `blood/${index}`
)

// The frame names of the sword's fire slash (`slash/0` ... `slash/11`, feature 023), built once.
// The count is SLASH_FRAME_COUNT, the one source.
export const SLASH_FRAMES: readonly string[] = Array.from(
  { length: SLASH_FRAME_COUNT },
  (_unused, index) => `slash/${index}`
)

// Feature 027: the Void Blink blast (`voidBlast/0` ... `voidBlast/9`), built once.
export const VOID_BLAST_FRAMES: readonly string[] = Array.from(
  { length: VOID_BLAST_FRAME_COUNT },
  (_unused, index) => `voidBlast/${index}`
)

// The Titan's Cleave ground crack (`groundHit/0` ... `groundHit/7`), built once.
export const GROUND_HIT_FRAMES: readonly string[] = Array.from(
  { length: GROUND_HIT_FRAME_COUNT },
  (_unused, index) => `groundHit/${index}`
)

// The Titan's Cleave spikes (`earthSpike/0` ... `earthSpike/11`), built once.
export const EARTH_SPIKE_FRAMES: readonly string[] = Array.from(
  { length: EARTH_SPIKE_FRAME_COUNT },
  (_unused, index) => `earthSpike/${index}`
)

// The blink landing shield (`manaShield/0` ... `manaShield/11`), built once.
export const MANA_SHIELD_FRAMES: readonly string[] = Array.from(
  { length: MANA_SHIELD_FRAME_COUNT },
  (_unused, index) => `manaShield/${index}`
)
