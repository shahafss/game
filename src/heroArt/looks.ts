// Gear to look mapping and atlas frame names (feature 017, data-model.md "Look mapping" and
// "Atlas"; art source change, research R19.3). Pure: shared by Phaser and Vue.

import { getItemBase } from "@/data/items.catalog"
import type { EquipSlot, GearTheme, Item, Rarity, WeaponType } from "@/types/item"
import type { ItemId } from "@/types/ids"
import type {
  CharacterId,
  GearCharacterId,
  HeroId,
  HeroLooks,
  LookId,
  PackId,
  Rank,
  RigSlot,
  WeaponArtId,
} from "@/types/heroArt"

export const PACK_IDS: readonly PackId[] = ["knight", "archer", "shaman"]

// The nine looks: three characters per pack, in rank order.
export const CHARACTER_IDS: readonly GearCharacterId[] = PACK_IDS.flatMap((pack) =>
  ([1, 2, 3] as const).map((rank): GearCharacterId => `${pack}${rank}`)
)

// An empty equip slot draws the hero's base look (its parts, not nothing), except the armor slot
// (see HERO_BARE_ARMOR_LOOK).
export const HERO_BASE_LOOK: Readonly<Record<HeroId, CharacterId>> = {
  warrior: "knight1",
  archer: "archer1",
  mage: "shaman1",
}

// The head of each hero with no helmet equipped (research R19.13): the Head.png of the Barbarian
// Warrior (4th pack) for the Warrior, Archer Guy (4th pack) for the Archer, Magician 2 (5th pack)
// for the Mage. It is the skull with its hair and a bare skin face area; the hero's face is drawn
// over it (HERO_FACE_LOOK). No gear item maps to these three.
export const HERO_BARE_HEAD_LOOK: Readonly<Record<HeroId, CharacterId>> = {
  warrior: "barbarian",
  archer: "archerGuy",
  mage: "magician2",
}

// The character whose Face_01 to Face_03 (eyes, brows, mouth only) a hero always shows, whatever
// helmet is equipped: the face does not change with the gear (research R19.13, spec Clarifications
// "Phase C, faces and bare heads"). The same three characters as the bare heads, so the face fits
// the bare head. Only a helmet look without faces (LOOKS_WITHOUT_FACE) hides it.
export const HERO_FACE_LOOK: Readonly<Record<HeroId, CharacterId>> = {
  warrior: "barbarian",
  archer: "archerGuy",
  mage: "magician2",
}

// With no armor equipped the Body, Left_Arm and Right_Arm are this character's, a bare body
// instead of the base character's armor (research R19.10): the Barbarian Warrior (4th pack) for
// the Warrior, Archer 3 for the Archer, Shaman 3 for the Mage (already its base look). No gear
// item maps to the barbarian.
export const HERO_BARE_ARMOR_LOOK: Readonly<Record<HeroId, CharacterId>> = {
  warrior: "barbarian",
  archer: "archer3",
  mage: "shaman1",
}

// The weapon look of each weapon type (research R17); the same at every rarity.
const WEAPON_ART_OF: Readonly<Partial<Record<WeaponType, WeaponArtId>>> = {
  sword: "sword",
  bow: "bow",
  staff: "staff",
}

// The pack each gear theme is drawn from (research R19.3).
const PACK_OF_THEME: Readonly<Record<GearTheme, PackId>> = {
  plate: "knight",
  leather: "archer",
  cloth: "shaman",
}

// The rank (1st, 2nd or 3rd character of the pack) of each rarity.
const RANK_OF_RARITY: Readonly<Record<Rarity, Rank>> = {
  common: 1,
  uncommon: 1,
  rare: 2,
  epic: 3,
  legendary: 3,
}

// The gear equip slots that change the look.
type GearSlot = Exclude<keyof HeroLooks, "weapon">

// The equip slot that fills each rig slot. The Face has none: it is the hero's own (see
// HERO_FACE_LOOK).
const GEAR_SLOT_OF_RIG_SLOT: Readonly<Record<Exclude<RigSlot, "Face">, GearSlot>> = {
  Head: "helmet",
  Body: "armor",
  Left_Arm: "armor",
  Right_Arm: "armor",
  Left_Hand: "gloves",
  Right_Hand: "gloves",
  Left_Leg: "boots",
  Right_Leg: "boots",
}

// The helmet look has no face opening (a closed visor): Templar Knight. Under it the face is hidden.
export const LOOKS_WITHOUT_FACE: ReadonlySet<CharacterId> = new Set<CharacterId>(["knight3"])

// The rig slots the armor look fills: with no armor they show the hero's bare body.
const ARMOR_RIG_SLOTS: ReadonlySet<RigSlot> = new Set<RigSlot>(["Body", "Left_Arm", "Right_Arm"])

// The weapon art an item of this base id shows: its weapon type's art, or null for any other item
// (no type, unknown id, not a weapon).
function weaponArtForItem(baseId: string): WeaponArtId | null {
  const base = getItemBase(baseId)
  if (!base || base.slot !== "weapon" || !base.weaponType) return null
  return WEAPON_ART_OF[base.weaponType] ?? null
}

// The character a gear item of this base id and rarity shows, or null (weapons, amulets, rings,
// unknown ids).
function gearLookForItem(baseId: string, rarity: Rarity): LookId | null {
  const base = getItemBase(baseId)
  if (!base || base.slot === "weapon" || base.slot === "amulet" || base.slot === "ring") return null
  if (!base.theme) return null
  return `${PACK_OF_THEME[base.theme]}${RANK_OF_RARITY[rarity]}`
}

// The look an item of this base id and rarity shows, or null (amulets, rings, unknown ids,
// weapons without a type). A weapon gives its type; the other gear gives a character.
export function lookForItem(baseId: string, rarity: Rarity): LookId | WeaponArtId | null {
  return weaponArtForItem(baseId) ?? gearLookForItem(baseId, rarity)
}

// The equipped item of a slot, or null when the slot is empty or the id is not in the inventory.
const equippedItem = (
  inventory: readonly Item[],
  equipped: Partial<Record<EquipSlot, ItemId>>,
  slot: EquipSlot
): Item | null => {
  const id = equipped[slot]
  if (!id) return null
  for (let index = 0; index < inventory.length; index++) {
    if (inventory[index].id === id) return inventory[index]
  }
  return null
}

const gearLookOfEquipped = (
  inventory: readonly Item[],
  equipped: Partial<Record<EquipSlot, ItemId>>,
  slot: EquipSlot
): LookId | null => {
  const item = equippedItem(inventory, equipped, slot)
  return item ? gearLookForItem(item.baseId, item.rarity) : null
}

// The hero's looks for the equipped items; an equipped id missing from the inventory is null.
export function heroLooks(
  inventory: readonly Item[],
  equipped: Partial<Record<EquipSlot, ItemId>>
): HeroLooks {
  const weapon = equippedItem(inventory, equipped, "weapon")
  return {
    weapon: weapon ? weaponArtForItem(weapon.baseId) : null,
    helmet: gearLookOfEquipped(inventory, equipped, "helmet"),
    armor: gearLookOfEquipped(inventory, equipped, "armor"),
    gloves: gearLookOfEquipped(inventory, equipped, "gloves"),
    boots: gearLookOfEquipped(inventory, equipped, "boots"),
  }
}

function baseLookOf(heroId: HeroId): CharacterId {
  const look = HERO_BASE_LOOK[heroId]
  if (!look) throw new Error(`Unknown hero "${heroId}"`)
  return look
}

function bareHeadLookOf(heroId: HeroId): CharacterId {
  const look = HERO_BARE_HEAD_LOOK[heroId]
  if (!look) throw new Error(`Unknown hero "${heroId}"`)
  return look
}

function faceLookOf(heroId: HeroId): CharacterId {
  const look = HERO_FACE_LOOK[heroId]
  if (!look) throw new Error(`Unknown hero "${heroId}"`)
  return look
}

function bareArmorLookOf(heroId: HeroId): CharacterId {
  const look = HERO_BARE_ARMOR_LOOK[heroId]
  if (!look) throw new Error(`Unknown hero "${heroId}"`)
  return look
}

// The character whose image a rig slot shows: the hero's own face look for the Face, always; the
// equipped look otherwise; the hero's bare head for the Head with no helmet; the hero's bare body
// for Body and the arms when no armor is equipped; the hero's base look for any other empty slot.
export function lookForSlot(slot: RigSlot, heroId: HeroId, looks: HeroLooks): CharacterId {
  if (slot === "Face") return faceLookOf(heroId)
  const equipped = looks[GEAR_SLOT_OF_RIG_SLOT[slot]]
  if (equipped) return equipped
  if (slot === "Head") return bareHeadLookOf(heroId)
  return ARMOR_RIG_SLOTS.has(slot) ? bareArmorLookOf(heroId) : baseLookOf(heroId)
}

// The atlas frame each rig slot shows for these looks and this hero, or null (hidden: the Face
// under a helmet look without faces, or a face index outside 1 to 3). `face` is the clip's face
// index, used with the hero's own face look. Never depends on the helmet except to hide the face.
// Callers precompute name tables; never call this per frame.
export function frameNameFor(
  slot: RigSlot,
  heroId: HeroId,
  looks: HeroLooks,
  face: number
): string | null {
  const look = lookForSlot(slot, heroId, looks)
  if (slot !== "Face") return `${look}/${slot}`
  if (looks.helmet !== null && LOOKS_WITHOUT_FACE.has(looks.helmet)) return null
  if (!Number.isInteger(face) || face < 1 || face > 3) return null
  return `${look}/Face_0${face}`
}

// A hero with nothing equipped.
export const EMPTY_LOOKS: Readonly<HeroLooks> = {
  weapon: null,
  helmet: null,
  armor: null,
  gloves: null,
  boots: null,
}

// "sword|none|knight2|none|none" in slot order (weapon, helmet, armor, gloves, boots).
export function lookKey(looks: HeroLooks): string {
  return [looks.weapon, looks.helmet, looks.armor, looks.gloves, looks.boots]
    .map((look) => look ?? "none")
    .join("|")
}
