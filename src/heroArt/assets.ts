// Vite URLs of the shipped hero art files (feature 017, contracts/hero-art-module.md). The run
// and the lobby import these, never their own copies (FR-008). The JSON files use `?url` so
// they are fetched by the loaders instead of being bundled into the JS.

import runAtlasImage from "../assets/heroes/run-atlas.webp"
import runAtlasJson from "../assets/heroes/run-atlas.json?url"
import lobbyAtlasImage from "../assets/heroes/lobby-atlas.webp"
import lobbyAtlasJson from "../assets/heroes/lobby-atlas.json?url"
import warriorRig from "../assets/heroes/warrior.rig.json?url"
import archerRig from "../assets/heroes/archer.rig.json?url"
import mageRig from "../assets/heroes/mage.rig.json?url"
import partsJson from "../assets/heroes/parts.json?url"
// The held weapons are the game's own item art (research R17)
import { WEAPON_IMAGES } from "../assets/items"
import type { HeroId, WeaponArtId } from "@/types/heroArt"

export const HERO_ART_URLS = {
  runAtlasImage,
  runAtlasJson,
  lobbyAtlasImage,
  lobbyAtlasJson,
  rigs: { warrior: warriorRig, archer: archerRig, mage: mageRig },
  // Every character's part placements (research R19.2)
  parts: partsJson,
  weapons: {
    sword: WEAPON_IMAGES.dex_sword,
    bow: WEAPON_IMAGES.dex_bow,
    staff: WEAPON_IMAGES.dex_staff,
  },
} as const satisfies {
  runAtlasImage: string
  runAtlasJson: string
  lobbyAtlasImage: string
  lobbyAtlasJson: string
  rigs: Record<HeroId, string>
  parts: string
  weapons: Record<WeaponArtId, string>
}

export const RUN_ATLAS_KEY = "hero_run"

// Phaser cache key of parts.json.
export const PARTS_JSON_KEY = "hero_parts"

// Phaser cache key of a hero's rig file, e.g. "hero_rig_warrior".
export const rigJsonKey = (heroId: HeroId): string => `hero_rig_${heroId}`

// Phaser cache key of a weapon image, e.g. "wpn_sword".
export const weaponTextureKey = (id: WeaponArtId): string => `wpn_${id}`
