// Build configuration for the hero art bake (feature 017, contracts/build-script.md; art source
// change, research R19). Plain constants only: no imports from src/ other than types, no Vite
// features.

import type {
  BareCharacterId,
  CharacterId,
  GearCharacterId,
  HeroClip,
  HeroId,
  PackId,
  RigSlot,
  SkillClip,
} from "../../src/types/heroArt.ts"

// The three CraftPix chibi packs (folder names inside HERO_PACKS_DIR).
export const PACK_FOLDERS: Record<PackId, string> = {
  knight: "craftpix-789901-armored-knight-chibi-2d-game-sprites",
  archer: "craftpix-341176-archer-chibi-2d-game-sprites",
  shaman: "craftpix-net-444508-shaman-chibi-character-sprites",
}

// The 4th pack (R19.10, R19.13): only its Barbarian Warrior (bare body, head and face) and Archer
// Guy (head and face) are used.
export const BARE_PACK_FOLDER = "craftpix-661390-archer-barbarian-mage-chibi-2d-game-sprites"

// The 5th pack (R19.13): only its Magician 2 is used, for the Mage's bare head and face.
export const MAGICIAN_PACK_FOLDER = "craftpix-781165-magician-chibi-2d-game-sprites"

export const PACK_IDS: readonly PackId[] = ["knight", "archer", "shaman"]

// The nine gear looks. Ranks follow the user's order, not the pack folder numbers (R19.3).
export const CHARACTER_IDS: readonly GearCharacterId[] = [
  "knight1",
  "knight2",
  "knight3",
  "archer1",
  "archer2",
  "archer3",
  "shaman1",
  "shaman2",
  "shaman3",
]

// The characters that are no gear look (R19.10, R19.13): the Barbarian Warrior gives the Warrior's
// bare Body and arms, Head and Face; Archer Guy and Magician 2 give the Archer's and the Mage's
// bare Head and Face.
export const BARE_CHARACTER_IDS: readonly BareCharacterId[] = [
  "barbarian",
  "archerGuy",
  "magician2",
]

// Everything the build reads: the nine gear characters, then the bare ones.
export const BAKED_CHARACTER_IDS: readonly CharacterId[] = [...CHARACTER_IDS, ...BARE_CHARACTER_IDS]

// Character -> its folder inside the pack.
export const CHARACTER_FOLDERS: Record<CharacterId, string> = {
  knight1: "Medieval Knight",
  knight2: "White Armored Knight",
  knight3: "Templar Knight",
  archer1: "Archer_1",
  archer2: "Archer_2",
  archer3: "Archer_3",
  shaman1: "Shaman_3",
  shaman2: "Shaman_1",
  shaman3: "Shaman_2",
  barbarian: "Barbarian Warrior",
  archerGuy: "Archer Guy",
  magician2: "Magician_2",
}

export const HERO_IDS: readonly HeroId[] = ["warrior", "archer", "mage"]

// The pack each hero belongs to.
export const HERO_PACK: Record<HeroId, PackId> = {
  warrior: "knight",
  archer: "archer",
  mage: "shaman",
}

// The character whose rig gives the hero's animations; an empty equip slot draws its parts.
export const BASE_LOOK_OF_HERO: Record<HeroId, GearCharacterId> = {
  warrior: "knight1",
  archer: "archer1",
  mage: "shaman1",
}

export function packOfCharacter(character: GearCharacterId): PackId {
  return character.slice(0, -1) as PackId
}

// The pack folder (inside HERO_PACKS_DIR) a character lives in.
export function packFolderOf(character: CharacterId): string {
  if (character === "magician2") return MAGICIAN_PACK_FOLDER
  if (character === "barbarian" || character === "archerGuy") return BARE_PACK_FOLDER
  return PACK_FOLDERS[packOfCharacter(character)]
}

// The clips the game uses and the pack animation each one is baked from.
export const CLIP_ANIMATIONS: Record<HeroClip, { animation: string; loop: boolean }> = {
  Idle: { animation: "Idle", loop: true },
  Walk: { animation: "Walking", loop: true },
  Run: { animation: "Running", loop: true },
  Died: { animation: "Dying", loop: false },
  IdleBlinking: { animation: "Idle Blinking", loop: true },
  // feature 027: the skill clips
  Throwing: { animation: "Throwing", loop: false },
  JumpStart: { animation: "Jump Start", loop: false },
  JumpLoop: { animation: "Jump Loop", loop: true },
}

// The skill clips each hero's rig carries (feature 027).
export const SKILL_CLIPS_OF_HERO: Record<HeroId, readonly SkillClip[]> = {
  warrior: ["JumpStart", "JumpLoop"],
  archer: ["Throwing"],
  mage: [],
}

// The hero a character belongs to: its look can be worn by that hero, and the bare characters
// (barbarian, archerGuy, magician2) are that hero's bare parts.
export function heroOfCharacter(character: CharacterId): HeroId {
  if (character === "barbarian") return "warrior"
  if (character === "archerGuy") return "archer"
  if (character === "magician2") return "mage"
  const pack = packOfCharacter(character)
  const hero = HERO_IDS.find((candidate) => HERO_PACK[candidate] === pack)
  if (!hero) throw new Error(`No hero for character ${character}`)
  return hero
}

// Slot order used by every clip's arrays.
export const SLOTS: readonly RigSlot[] = [
  "Body",
  "Head",
  "Face",
  "Left_Arm",
  "Right_Arm",
  "Left_Hand",
  "Right_Hand",
  "Left_Leg",
  "Right_Leg",
]

// The whitelist: the nine part timelines of the rigs and the slot each feeds. Every other
// timeline (Sword, Weapon, SlashFX, Bow, Arrow, ...) is ignored. "Face 01" is the one Face
// timeline; its key's file switches between Face 01 | 02 | 03.
export const PART_TIMELINES: Record<string, RigSlot> = {
  Body: "Body",
  Head: "Head",
  "Face 01": "Face",
  "Left Arm": "Left_Arm",
  "Right Arm": "Right_Arm",
  "Left Hand": "Left_Hand",
  "Right Hand": "Right_Hand",
  "Left Leg": "Left_Leg",
  "Right Leg": "Right_Leg",
}

// The Templar Knight has a closed visor: no Face timeline and no Idle Blinking animation (R19.1).
export const CHARACTERS_WITHOUT_BLINK: readonly CharacterId[] = ["knight3"]

// The bare characters only give some parts: their other parts are never baked or packed. The
// barbarian gives the bare Body and arms (R19.10) and Head and Face (R19.13); Archer Guy and
// Magician 2 give Head and Face (R19.13).
const BARBARIAN_SLOTS: readonly RigSlot[] = ["Body", "Head", "Face", "Left_Arm", "Right_Arm"]
const BARE_HEAD_SLOTS: readonly RigSlot[] = ["Head", "Face"]

// The slots a character's placements are baked for.
export function slotsOf(character: CharacterId): readonly RigSlot[] {
  if (character === "barbarian") return BARBARIAN_SLOTS
  if (character === "archerGuy" || character === "magician2") return BARE_HEAD_SLOTS
  return SLOTS
}

// Today's five clips (without IdleBlinking for knight3) and then the skill clips of the
// character's hero.
export function clipsOf(character: CharacterId): HeroClip[] {
  const clips: HeroClip[] = ["Idle", "IdleBlinking", "Walk", "Run", "Died"]
  const base = CHARACTERS_WITHOUT_BLINK.includes(character)
    ? clips.filter((clip) => clip !== "IdleBlinking")
    : clips
  return [...base, ...SKILL_CLIPS_OF_HERO[heroOfCharacter(character)]]
}

const BODY_IMAGES = [
  "Body",
  "Head",
  "Left_Arm",
  "Right_Arm",
  "Left_Hand",
  "Right_Hand",
  "Left_Leg",
  "Right_Leg",
] as const
export const FACE_IMAGES = ["Face_01", "Face_02", "Face_03"] as const
const BARBARIAN_IMAGES = ["Body", "Head", "Left_Arm", "Right_Arm"] as const

// The images of a character that go into the atlases (frame name = `${character}/${image}`).
// Never the Sword, Weapon, SlashFX, Bow or Arrow. Only the three face characters (barbarian,
// archerGuy, magician2) give Face images: the Face slot always uses HERO_FACE_LOOK (R19.13), so the
// gear characters' faces are never drawn and are not packed.
export function imagesOf(character: CharacterId): readonly string[] {
  if (character === "barbarian") return [...BARBARIAN_IMAGES, ...FACE_IMAGES]
  if (character === "archerGuy" || character === "magician2") return ["Head", ...FACE_IMAGES]
  return BODY_IMAGES
}

// "Left_Arm" -> "Left Arm.png", "Face_02" -> "Face 02.png"
export function sourceFileName(image: string): string {
  return `${image.replace(/_/g, " ")}.png`
}

export const BAKE_FPS = 15
export const HERO_SCREEN_HEIGHT_PX = 48
export const LOBBY_HERO_HEIGHT_CSS_PX = 240
export const ATLAS_MAX_SIZE = 2048

export const WEBP_OPTIONS = { quality: 90, alphaQuality: 100, effort: 6 } as const

export const OUTPUT_DIR = "src/assets/heroes"

// ---------------------------------------------------------------- paths

// <pack>/<character>/PNG/Vector Parts: the .scml and the part PNGs
export function vectorPartsDir(packsDir: string, character: CharacterId): string {
  return `${packsDir}/${packFolderOf(character)}/${CHARACTER_FOLDERS[character]}/PNG/Vector Parts`
}

export function scmlPath(packsDir: string, character: CharacterId): string {
  return `${vectorPartsDir(packsDir, character)}/Animations.scml`
}

export function imagePath(packsDir: string, character: CharacterId, image: string): string {
  return `${vectorPartsDir(packsDir, character)}/${sourceFileName(image)}`
}

// <pack>/<character>/PNG/PNG Sequences/<Animation>: the pack's own renders (the local comparison)
export function sequenceDir(packsDir: string, character: CharacterId, animation: string): string {
  return `${packsDir}/${packFolderOf(character)}/${CHARACTER_FOLDERS[character]}/PNG/PNG Sequences/${animation}`
}

// ---------------------------------------------------------------- input check

export interface CharacterPaths {
  // The "Vector Parts" folder
  root: string
  scml: string
}

export type PackInputCheck =
  | { ok: true; packsDir: string; characters: Record<CharacterId, CharacterPaths> }
  | { ok: false; error: string }

// Pure: `exists` is injected so the check is unit-tested without touching the disk.
export function checkPackInputs(
  env: Record<string, string | undefined>,
  exists: (path: string) => boolean
): PackInputCheck {
  const packsDir = env.HERO_PACKS_DIR
  if (!packsDir) {
    return {
      ok: false,
      error: [
        "HERO_PACKS_DIR is not set. Point it at the folder that holds the five CraftPix packs:",
        ...PACK_IDS.map((pack) => `  ${PACK_FOLDERS[pack]}/`),
        `  ${BARE_PACK_FOLDER}/ (only its Barbarian Warrior and Archer Guy are used)`,
        `  ${MAGICIAN_PACK_FOLDER}/ (only its Magician_2 is used)`,
        "Example: HERO_PACKS_DIR=~/Downloads npm run hero-art:build",
      ].join("\n"),
    }
  }
  const problems: string[] = []
  for (const pack of PACK_IDS) {
    const root = `${packsDir}/${PACK_FOLDERS[pack]}`
    if (!exists(root)) problems.push(`Missing pack folder: ${root}`)
  }
  const bareRoot = `${packsDir}/${BARE_PACK_FOLDER}`
  if (!exists(bareRoot)) problems.push(`Missing pack folder: ${bareRoot}`)
  const magicianRoot = `${packsDir}/${MAGICIAN_PACK_FOLDER}`
  if (!exists(magicianRoot)) problems.push(`Missing pack folder: ${magicianRoot}`)
  const characters = {} as Record<CharacterId, CharacterPaths>
  for (const character of BAKED_CHARACTER_IDS) {
    const scml = scmlPath(packsDir, character)
    characters[character] = { root: vectorPartsDir(packsDir, character), scml }
    const packRoot = `${packsDir}/${packFolderOf(character)}`
    // A missing pack folder is already reported once; do not repeat it for every character
    if (!exists(packRoot)) continue
    if (!exists(scml)) problems.push(`Missing rig file: ${scml}`)
  }
  if (problems.length > 0) return { ok: false, error: problems.join("\n") }
  return { ok: true, packsDir, characters }
}
