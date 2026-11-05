// Hero art types (feature 017, specs/017-hero-art/data-model.md; art source change, research
// R19: the CraftPix chibi packs, one 3/4 view facing right).
// Self-contained on purpose: no imports at all. scripts/ type-checks this file through
// tsconfig.node.json, which has no "@/" paths.

// 1 = the art as drawn (facing right); -1 = mirrored.
export type Facing = 1 | -1

// IdleBlinking exists for every character but knight3.
export type BaseClip = "Idle" | "Walk" | "Run" | "Died" | "IdleBlinking"

// Feature 027: the clips the special skills play. The Warrior carries JumpStart and JumpLoop (Titan's
// Cleave), the Archer Throwing (Arrow Storm), the Mage none.
export type SkillClip = "Throwing" | "JumpStart" | "JumpLoop"

export type HeroClip = BaseClip | SkillClip

// The CraftPix chibi pack: Armored Knight, Archer, Shaman.
export type PackId = "knight" | "archer" | "shaman"

// The character's place in its pack's order (common/uncommon, rare, epic/legendary).
export type Rank = 1 | 2 | 3

// One character of a pack, e.g. knight2 = White Armored Knight (folder map: scripts config).
export type GearCharacterId = `${PackId}${Rank}`

// Every character the build reads: the nine gear characters and three bare ones that no gear item
// shows (research R19.10, R19.13): the Barbarian Warrior (Body, arms, Head, Face; pack 661390), Archer
// Guy (Head, Face; pack 661390) and Magician 2 (Head, Face; pack 781165). They give each hero's
// bare body (Warrior), bare head and fixed face.
export type BareCharacterId = "barbarian" | "archerGuy" | "magician2"
export type CharacterId = GearCharacterId | BareCharacterId

// The look a gear item shows is a whole character's parts.
export type LookId = GearCharacterId

export type HeroId = "warrior" | "archer" | "mage"

// One sprite per slot. Left = the far side (behind the body), Right = the near side.
export type RigSlot =
  | "Body"
  | "Head"
  | "Face"
  | "Left_Arm"
  | "Right_Arm"
  | "Left_Hand"
  | "Right_Hand"
  | "Left_Leg"
  | "Right_Leg"

export interface RigBounds {
  minX: number
  minY: number
  maxX: number
  maxY: number
}

// The world transform of a slot's parent bone in one frame: rig units, y down, angle in radians
// (clockwise positive). A negative scale mirrors.
export interface BoneFrame {
  x: number
  y: number
  angle: number
  scaleX: number
  scaleY: number
}

// All arrays are flat: length frames * slots.length, index frame * slots.length + slot.
// Exception: face has one entry per frame.
export interface ClipData {
  frames: number
  durationMs: number
  // false for Died, JumpStart and Throwing
  loop: boolean
  // The slot's bone frame (the parent bone's world transform; the part is placed on it with
  // composePart and the character's placement). Position: rig units, 2 decimals.
  x: number[]
  y: number[]
  // Bone frame angle: radians, clockwise positive, 4 decimals
  angle: number[]
  // Bone frame scale: 4 decimals; negative = mirrored
  scaleX: number[]
  scaleY: number[]
  // The object's alpha, 0-1, 2 decimals
  alpha: number[]
  // Draw order in the frame: 0 = back, -1 = hidden this frame
  order: number[]
  // Per frame: face index 1-3 for the Face slot, 0 when hidden
  face: number[]
}

export interface HeroRigFile {
  version: 3
  heroId: HeroId
  pack: PackId
  // The character whose rig gives the animations
  baseLook: CharacterId
  fps: 15
  // The centre of the base look's Body canvas at Idle frame 0, rig units, y down
  anchor: { x: number; y: number }
  // Union over every clip and slot, the trimmed images of every character, relative to anchor
  bounds: RigBounds
  // Body and both arms, all clips, every character
  armorBounds: RigBounds
  // Idle and Idle Blinking, all slots, every character (lobby and portrait fit)
  idleBounds: RigBounds
  // Height of the base look's alpha-trimmed Idle frame 0
  heroHeight: number
  // Run game px per rig unit (HERO_SCREEN_HEIGHT_PX / the largest hero height); equal in all
  // three files. Scales the weapon art in the lobby.
  runPxPerUnit: number
  // Slot order used by every clip's arrays
  slots: RigSlot[]
  // The five base clips always; the skill clips only in the rig of the hero that owns them
  clips: Record<BaseClip, ClipData> & Partial<Record<SkillClip, ClipData>>
}

// Where a character's image sits in its parent bone (read from that character's own rig at Idle
// key 0, constant over every clip). Screen convention.
export interface PartPlacement {
  // Position in the bone, rig units, 2 decimals
  x: number
  y: number
  // Radians, clockwise positive, 4 decimals
  angle: number
  scaleX: number
  scaleY: number
  // 0-1 from the top-left of the source canvas; the run uses it as the sprite origin and the
  // lobby as the draw anchor
  pivotX: number
  pivotY: number
  // Source canvas size, px
  w: number
  h: number
}

// parts.json: every character's placement per slot (knight3 has no Face; the bare characters only
// the slots they give).
export type PartsFile = Record<CharacterId, Partial<Record<RigSlot, PartPlacement>>>

// Phaser JSON-hash atlas
export interface AtlasFrame {
  frame: { x: number; y: number; w: number; h: number }
  rotated: false
  trimmed: boolean
  spriteSourceSize: { x: number; y: number; w: number; h: number }
  sourceSize: { w: number; h: number }
}

export interface AtlasFile {
  frames: Record<string, AtlasFrame>
  meta: { image: string; size: { w: number; h: number }; scale: number }
}

// The held weapon's look: the weapon type only (research R17).
export type WeaponArtId = "sword" | "bow" | "staff"

// The PNG's non-transparent box, 0-1 of the image (y from the top)
export interface WeaponOpaqueBox {
  x0: number
  y0: number
  x1: number
  y1: number
}

// Where the game's weapon PNG sits in the holding hand's bone frame (research R19.6). Lengths are
// game px of the run; the lobby scales them with the hero.
export interface WeaponArt {
  // The handle point in the PNG, 0-1, y from the top; the sprite origin
  handleX: number
  handleY: number
  // Radians added to the holding hand's bone angle
  angle: number
  // On-screen height of the weapon in the run, game px
  heightPx: number
  // Offset from the hand bone's position, game px, in the bone's frame
  dx: number
  dy: number
  // Mirror the image and the swing's x and rotation
  flipX: boolean
  // The lobby fit uses this box instead of the whole square, so padding does not shrink the hero
  opaque: WeaponOpaqueBox
  // The beam's start in the PNG, 0-1, y from the top (feature 018): one point per weapon image,
  // used by the staff's lightning. A weapon art without it has no beam start point.
  beamStart?: { x: number; y: number }
  // The arrow's start in the PNG, 0-1, y from the top (feature 019): one point per weapon image,
  // used by the bow's attack. A weapon art without it has no arrow start point.
  arrowStart?: { x: number; y: number }
}

// The weapon arm's adjustment (research R19.12): the arm turns by `angle` about its own bone
// origin (the shoulder) and moves by (dx, dy) in the Body bone's frame; the hand, and the weapon
// in it, follow rigidly. Lengths are game px of the run (the lobby scales them with the hero),
// the angle is radians, clockwise positive.
export interface WeaponArmPose {
  dx: number
  dy: number
  angle: number
}

// Equipment slots that change the hero's look, with their own keys (no import of EquipSlot).
export interface HeroLooks {
  weapon: WeaponArtId | null
  helmet: LookId | null
  armor: LookId | null
  gloves: LookId | null
  boots: LookId | null
}

export interface PartTransform {
  x: number
  y: number
  angle: number
  scaleX: number
  scaleY: number
  alpha: number
}

export interface SwingOffset {
  x: number
  y: number
  rotation: number
  scaleMul: number
}
