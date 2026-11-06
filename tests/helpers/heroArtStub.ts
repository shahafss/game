import { useHeroArt } from "@/composables/useHeroArt"
import type { LobbyAtlas } from "@/composables/useHeroArt"
import { RUN_DRAW_SCALE } from "@/data/heroArt.config"
import { CHARACTER_IDS } from "@/heroArt/looks"
import type {
  ClipData,
  HeroRigFile,
  PartPlacement,
  PartsFile,
  RigSlot,
  WeaponArtId,
} from "@/types/heroArt"

// Feature 017 T022: tests/setup.ts replaces `useHeroArt` with a stub that never loads anything
// (status "loading"). A spec that needs art calls `setHeroArtState`; setup resets it before each
// test.

type Writable<T> = { -readonly [Key in keyof T]: T[Key] }

export interface HeroArtStubState {
  status: "loading" | "ready" | "failed"
  lobbyAtlas: LobbyAtlas | null
  rigs: Record<string, HeroRigFile> | null
  // Feature 017 T050 (research R19.2): parts.json; null when omitted
  parts?: PartsFile | null
  // Feature 017 T038 (research R17): the weapon images; null when omitted
  weaponImages?: Record<WeaponArtId, HTMLImageElement> | null
}

export const LOADING_HERO_ART: HeroArtStubState = {
  status: "loading",
  lobbyAtlas: null,
  rigs: null,
  parts: null,
  weaponImages: null,
}

export function setHeroArtState(state: HeroArtStubState): void {
  const art = useHeroArt() as unknown as {
    status: { value: HeroArtStubState["status"] }
    lobbyAtlas: Writable<{ value: LobbyAtlas | null }>
    rigs: Writable<{ value: Record<string, HeroRigFile> | null }>
    parts: Writable<{ value: PartsFile | null }>
    weaponImages: Writable<{ value: Record<WeaponArtId, HTMLImageElement> | null }>
  }
  art.status.value = state.status
  art.lobbyAtlas.value = state.lobbyAtlas
  art.rigs.value = state.rigs
  art.parts.value = state.parts ?? null
  art.weaponImages.value = state.weaponImages ?? null
}

// ---- Chibi fixture (feature 017 T049/T050, research R19): a small rig file and parts file ------------

export const FIXTURE_SLOTS: readonly RigSlot[] = [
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

export const FIXTURE_ANCHOR = { x: 100, y: 200 }

/** The atlas source scale the fixture is drawn at in the run. */
export const FIXTURE_ATLAS_SCALE = 0.2

/** Game px per rig unit in the run at FIXTURE_ATLAS_SCALE (RUN_DRAW_SCALE is 0.5). */
export const FIXTURE_RUN_PX_PER_UNIT = FIXTURE_ATLAS_SCALE * RUN_DRAW_SCALE

export interface FixtureClipSpec {
  frames: number
  durationMs: number
  loop: boolean
  /** Face index per frame (1-3, 0 = hidden). */
  face: number[]
  /** Draw order of a slot in a frame; defaults to the slot index. -1 hides it. */
  order?: (frame: number, slot: number) => number
}

/**
 * A clip with a recognisable bone frame per slot and frame: x = anchor.x + 10 (slot + 1) + frame,
 * y = anchor.y - 20 (slot + 1) - frame, angle 0.1 slot, scale (2, 3), alpha 0.5 + 0.05 slot.
 */
export function fakeClipData(spec: FixtureClipSpec): ClipData {
  const clip: ClipData = {
    frames: spec.frames,
    durationMs: spec.durationMs,
    loop: spec.loop,
    x: [],
    y: [],
    angle: [],
    scaleX: [],
    scaleY: [],
    alpha: [],
    order: [],
    face: spec.face,
  }
  for (let frame = 0; frame < spec.frames; frame++) {
    for (let slot = 0; slot < FIXTURE_SLOTS.length; slot++) {
      clip.x.push(FIXTURE_ANCHOR.x + 10 * (slot + 1) + frame)
      clip.y.push(FIXTURE_ANCHOR.y - 20 * (slot + 1) - frame)
      clip.angle.push(0.1 * slot)
      clip.scaleX.push(2)
      clip.scaleY.push(3)
      clip.alpha.push(0.5 + 0.05 * slot)
      clip.order.push(spec.order ? spec.order(frame, slot) : slot)
    }
  }
  return clip
}

/** The five clips of a hero rig: Idle 2 frames, IdleBlinking 2, Walk 4, Run 3, Died 3. */
export function fakeClips(
  order?: FixtureClipSpec["order"]
): Record<"Idle" | "IdleBlinking" | "Walk" | "Run" | "Died", ClipData> {
  return {
    Idle: fakeClipData({ frames: 2, durationMs: 200, loop: true, face: [1, 2], order }),
    IdleBlinking: fakeClipData({ frames: 2, durationMs: 200, loop: true, face: [2, 2], order }),
    Walk: fakeClipData({ frames: 4, durationMs: 400, loop: true, face: [1, 1, 1, 1], order }),
    Run: fakeClipData({ frames: 3, durationMs: 300, loop: true, face: [1, 1, 1], order }),
    Died: fakeClipData({ frames: 3, durationMs: 500, loop: false, face: [3, 3, 3], order }),
  }
}

/**
 * The skill clips of feature 027, each shifted in x so a test can tell which one is drawn: the Body
 * x is anchor.x + 10 + shift + frame, with shift 100 (JumpStart: 3 frames, 300 ms, plays once),
 * 200 (JumpLoop: 4 frames, 400 ms, loops) and 300 (Throwing: 3 frames, 300 ms, plays once).
 */
export function fakeSkillClips(): Record<"JumpStart" | "JumpLoop" | "Throwing", ClipData> {
  const shifted = (spec: FixtureClipSpec, shift: number): ClipData => {
    const clip = fakeClipData(spec)
    clip.x = clip.x.map((value) => value + shift)
    return clip
  }
  return {
    JumpStart: shifted({ frames: 3, durationMs: 300, loop: false, face: [1, 1, 1] }, 100),
    JumpLoop: shifted({ frames: 4, durationMs: 400, loop: true, face: [1, 1, 1, 1] }, 200),
    Throwing: shifted({ frames: 3, durationMs: 300, loop: false, face: [1, 1, 1] }, 300),
  }
}

const BASE_LOOK_OF = { warrior: "knight1", archer: "archer1", mage: "shaman1" } as const
const PACK_OF = { warrior: "knight", archer: "archer", mage: "shaman" } as const

/** A minimal hero rig file (version 3): the nine slots and the five clips of fakeClips. */
export function fakeRig(
  heroId: "warrior" | "archer" | "mage",
  overrides: Partial<HeroRigFile> = {}
): HeroRigFile {
  return {
    version: 3,
    heroId,
    pack: PACK_OF[heroId],
    baseLook: BASE_LOOK_OF[heroId],
    fps: 15,
    anchor: { ...FIXTURE_ANCHOR },
    bounds: { minX: -100, minY: -200, maxX: 100, maxY: 0 },
    // Lopsided around the anchor on purpose (the glow copy is sized symmetrically)
    armorBounds: { minX: -10, minY: -5, maxX: 40, maxY: 60 },
    idleBounds: { minX: -100, minY: -200, maxX: 100, maxY: 0 },
    heroHeight: 200,
    runPxPerUnit: FIXTURE_RUN_PX_PER_UNIT,
    slots: [...FIXTURE_SLOTS],
    clips: fakeClips(),
    ...overrides,
  }
}

export const fakeRigs = (): Record<string, HeroRigFile> => ({
  warrior: fakeRig("warrior"),
  archer: fakeRig("archer"),
  mage: fakeRig("mage"),
})

/**
 * A placement in the bone: identity (no offset, no angle, scale 1), with a pivot that tells the
 * character and the slot apart. knight1 has the pivot (0, 0) of the real packs for its Body.
 */
export const fakePlacement = (characterIndex: number, slot: RigSlot): PartPlacement => ({
  x: 0,
  y: 0,
  angle: 0,
  scaleX: 1,
  scaleY: 1,
  pivotX: characterIndex / 10,
  pivotY: FIXTURE_SLOTS.indexOf(slot) / 20,
  w: 64,
  h: 64,
})

/** The slots the barbarian has placements for: the bare body (T053) and its head and face (T063). */
export const FIXTURE_BARBARIAN_SLOTS: readonly RigSlot[] = [
  "Body",
  "Head",
  "Face",
  "Left_Arm",
  "Right_Arm",
]

/** The slots archerGuy and magician2 have placements for (T063): the bare head and the face. */
export const FIXTURE_BARE_HEAD_SLOTS: readonly RigSlot[] = ["Head", "Face"]

/** The fixture index of each bare character: its placements' pivot tells the characters apart. */
export const FIXTURE_BARE_INDEX = { barbarian: 9, archerGuy: 10, magician2: 11 } as const

/**
 * parts.json for the nine characters, the barbarian (index 9: Body, Head, Face and both arms),
 * archerGuy (10) and magician2 (11) (Head and Face only); knight3 (Templar Knight) has no Face.
 */
export function fakeParts(): PartsFile {
  const parts = {} as PartsFile
  CHARACTER_IDS.forEach((character, characterIndex) => {
    const placements: Partial<Record<RigSlot, PartPlacement>> = {}
    for (const slot of FIXTURE_SLOTS) {
      if (character === "knight3" && slot === "Face") continue
      placements[slot] = fakePlacement(characterIndex, slot)
    }
    parts[character] = placements
  })
  const bareSlots = {
    barbarian: FIXTURE_BARBARIAN_SLOTS,
    archerGuy: FIXTURE_BARE_HEAD_SLOTS,
    magician2: FIXTURE_BARE_HEAD_SLOTS,
  } as const
  for (const character of ["barbarian", "archerGuy", "magician2"] as const) {
    const placements: Partial<Record<RigSlot, PartPlacement>> = {}
    for (const slot of bareSlots[character]) {
      placements[slot] = fakePlacement(FIXTURE_BARE_INDEX[character], slot)
    }
    parts[character] = placements
  }
  return parts
}

export const fakeLobbyAtlas = (): LobbyAtlas => ({
  image: {} as HTMLImageElement,
  frames: { frames: {}, meta: { image: "lobby-atlas.webp", size: { w: 1, h: 1 }, scale: 0.9 } },
})

export const fakeWeaponImages = (): Record<WeaponArtId, HTMLImageElement> => ({
  sword: {} as HTMLImageElement,
  bow: {} as HTMLImageElement,
  staff: {} as HTMLImageElement,
})

export const readyHeroArt = (): HeroArtStubState => ({
  status: "ready",
  lobbyAtlas: fakeLobbyAtlas(),
  rigs: fakeRigs(),
  parts: fakeParts(),
  weaponImages: fakeWeaponImages(),
})
