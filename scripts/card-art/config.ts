// Build configuration of the card icon sheet (feature 030, contracts/card-icons.md). Plain
// constants and one pure check. The only import is the sheet layout (no `@/` alias, so Node can
// run the build script directly).

import { CARD_ICON_KEYS } from "../../src/assets/cardIcons/layout.ts"
import type { CardIconKey } from "../../src/assets/cardIcons/layout.ts"

export const CARD_ICON_OUTPUT_DIR = "src/assets/cardIcons"
export const CARD_ICON_OUTPUT_FILE = "card-icons.webp"
// SC-004 / feature 040 FR-020: the sheet stays within 128 KiB
export const CARD_ICON_BUDGET_BYTES = 131_072
export const CARD_ICON_WEBP_OPTIONS = { quality: 80, alphaQuality: 100, effort: 6 } as const

export interface CardIconSource {
  key: CardIconKey
  // Pack folder name under the packs dir
  packFolder: string
  // File inside the pack folder
  file: string
}

const SKILL_ICONS = "craftpix-net-213946-100-rpg-skill-icons"
const SKILL_GAME_ICONS = "craftpix-net-550412-100-skill-game-icons"
const DEBUFF_ICONS = "craftpix-net-473782-50-rpg-debuff-skill-icons"
const PRIEST_ICONS = "craftpix-net-390906-rpg-priest-skill-icons"
const BUFF_ICONS = "craftpix-net-844646-rpg-buff-skill-icons"
const GAME_ICONS = "craftpix-net-606038-100-rpg-game-icons"

// The user's picks of 2026-11-08 (spec "Card icons"), in the sheet order of CARD_ICON_KEYS.
const SOURCES_BY_KEY: Record<CardIconKey, { packFolder: string; file: string }> = {
  twin_fang: { packFolder: SKILL_ICONS, file: "PNG/skill 68.png" },
  fireball: { packFolder: SKILL_GAME_ICONS, file: "PNG/skill 75.png" },
  shuriken: { packFolder: SKILL_ICONS, file: "PNG/skill 57.png" },
  toxic_pool: { packFolder: DEBUFF_ICONS, file: "PNG/32.png" },
  wind_boomerang: { packFolder: SKILL_ICONS, file: "PNG/skill 75.png" },
  golden_ward: { packFolder: PRIEST_ICONS, file: "PNG/13.png" },
  twin_fang_mega: { packFolder: SKILL_ICONS, file: "PNG/skill 39.png" },
  fireball_mega: { packFolder: SKILL_ICONS, file: "PNG/skill 17.png" },
  shuriken_mega: { packFolder: SKILL_ICONS, file: "PNG/skill 38.png" },
  toxic_pool_mega: { packFolder: SKILL_ICONS, file: "PNG/skill 63.png" },
  wind_boomerang_mega: { packFolder: SKILL_ICONS, file: "PNG/skill 8.png" },
  golden_ward_mega: { packFolder: BUFF_ICONS, file: "PNG/21.png" },
  might: { packFolder: SKILL_GAME_ICONS, file: "PNG/skill 64.png" },
  haste: { packFolder: SKILL_ICONS, file: "PNG/skill 7.png" },
  swift_feet: { packFolder: BUFF_ICONS, file: "PNG/27.png" },
  vitality: { packFolder: BUFF_ICONS, file: "PNG/8.png" },
  critical_eye: { packFolder: SKILL_GAME_ICONS, file: "PNG/skill 86.png" },
  deadly_strikes: { packFolder: BUFF_ICONS, file: "PNG/2.png" },
  focus: { packFolder: BUFF_ICONS, file: "PNG/15.png" },
  fallback_heal: { packFolder: SKILL_ICONS, file: "PNG/skill 30.png" },
  fallback_gold: { packFolder: GAME_ICONS, file: "PNG/background/4.png" },
  // Feature 040 (T013): basic-attack cards, picked by the implementer; swap here and rebuild
  cleave: { packFolder: SKILL_GAME_ICONS, file: "PNG/skill 11.png" },
  multishot: { packFolder: SKILL_GAME_ICONS, file: "PNG/skill 43.png" },
  chain_lightning: { packFolder: SKILL_GAME_ICONS, file: "PNG/skill 6.png" },
  cleave_mega: { packFolder: SKILL_ICONS, file: "PNG/skill 14.png" },
  multishot_mega: { packFolder: SKILL_GAME_ICONS, file: "PNG/skill 82.png" },
  chain_lightning_mega: { packFolder: SKILL_ICONS, file: "PNG/skill 12.png" },
}

export const CARD_ICON_SOURCES: CardIconSource[] = CARD_ICON_KEYS.map((key) => ({
  key,
  ...SOURCES_BY_KEY[key],
}))

export type CardIconInputCheck =
  | { ok: true; packsDir: string; paths: Record<CardIconKey, string> }
  | { ok: false; error: string }

// Pure: `exists` is injected so the check is unit-tested without touching the disk. Mirrors
// checkEffectInputs in scripts/effect-art/config.ts (same env variable and fallback).
export function checkCardIconInputs(
  env: Record<string, string | undefined>,
  exists: (path: string) => boolean,
  sources: CardIconSource[] = CARD_ICON_SOURCES
): CardIconInputCheck {
  const packsDir = env.EFFECT_PACKS_DIR || (env.HOME ? `${env.HOME}/Downloads` : "")
  if (!packsDir) {
    return {
      ok: false,
      error: [
        "EFFECT_PACKS_DIR is not set (and HOME is not set, so $HOME/Downloads cannot be used).",
        "Point it at the folder that holds the CraftPix packs:",
        ...[...new Set(sources.map((source) => source.packFolder))].map((folder) => `  ${folder}/`),
        "Example: EFFECT_PACKS_DIR=~/Downloads npm run card-art:build",
      ].join("\n"),
    }
  }
  const problems: string[] = []
  const paths = {} as Record<CardIconKey, string>
  for (const source of sources) {
    const packRoot = `${packsDir}/${source.packFolder}`
    paths[source.key] = `${packRoot}/${source.file}`
    if (!exists(packRoot)) {
      const message = `Missing pack folder: ${packRoot}`
      // A missing pack folder is reported once, not once per icon
      if (!problems.includes(message)) problems.push(message)
      continue
    }
    if (!exists(paths[source.key])) problems.push(`Missing icon file: ${paths[source.key]}`)
  }
  if (problems.length > 0) return { ok: false, error: problems.join("\n") }
  return { ok: true, packsDir, paths }
}
