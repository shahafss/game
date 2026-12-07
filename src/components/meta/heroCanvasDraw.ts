// Canvas 2D drawing of the lobby hero (feature 017, research R12, R19.7, R19.11, FR-024/FR-025). Plain
// functions over a CanvasRenderingContext2D, no Vue: the same placement maths as the run
// (src/heroArt: bone frame + the look's placement), the lobby atlas (one 3/4 view facing right,
// never mirrored) and a pure glow ring.

import { buildWeaponStill, placeSlot, placeWeapon } from "@/heroArt/frames"
import type { StillPose, WeaponStill } from "@/heroArt/frames"
import { frameNameFor, lookForSlot, lookKey } from "@/heroArt/looks"
import {
  NO_ARM_POSE,
  WEAPON_ARM,
  WEAPON_ARM_POSE,
  WEAPON_ART,
  WEAPON_HAND,
  WEAPON_IMAGE_PX,
} from "@/data/heroArt.config"
import { GLOW_STEPS } from "@/styles/tokens"
import type { GlowStep } from "@/styles/tokens"
import type {
  AtlasFile,
  ClipData,
  HeroId,
  HeroLooks,
  HeroRigFile,
  PartPlacement,
  PartsFile,
  PartTransform,
  RigBounds,
  RigSlot,
  SwingOffset,
  WeaponArtId,
} from "@/types/heroArt"

export interface HeroDrawAtlas {
  image: CanvasImageSource
  frames: AtlasFile
  /** The game's weapon PNGs (256 x 256), drawn whole (research R17). */
  weaponImages: Readonly<Record<WeaponArtId, CanvasImageSource>>
  /** parts.json: every character's placement per slot (research R19.2). */
  parts: PartsFile
}

export interface HeroDrawBox {
  /** Canvas size in device pixels. */
  width: number
  height: number
  /** Device pixels kept free on every side for the glow ring (see glowMarginPx). */
  marginPx?: number
  /**
   * Device pixels added to the fitted horizontal origin (feature 042 Revision 3, research R13);
   * the lobby portrait uses it to centre the drawn body. Default 0.
   */
  shiftXPx?: number
}

/** Options of drawHeroFrame that no other caller sets. */
export interface HeroDrawOptions {
  /** Draw every part but the held weapon, and no weapon glow (portrait body measuring). */
  skipWeapon?: boolean
}

/** First and last opaque pixel column of an image, both inclusive. */
export interface ColumnRange {
  minX: number
  maxX: number
}

/**
 * The opaque column range of RGBA pixel data (alpha above `alphaMin`), or null when no pixel
 * passes (feature 042 Revision 3, research R13).
 */
export function opaqueColumnRange(
  data: ArrayLike<number>,
  width: number,
  height: number,
  alphaMin = 40
): ColumnRange | null {
  let minX = -1
  let maxX = -1
  for (let row = 0; row < height; row++) {
    const rowStart = row * width * 4
    for (let column = 0; column < width; column++) {
      if (data[rowStart + column * 4 + 3] <= alphaMin) continue
      if (minX === -1 || column < minX) minX = column
      if (column > maxX) maxX = column
    }
  }
  return minX === -1 ? null : { minX, maxX }
}

/**
 * Horizontal shift in device pixels that puts the body's opaque centre on the canvas centre,
 * clamped so the whole figure (`full`, weapon included) shifted stays inside [0, canvasWidth - 1].
 * 0 when either range is unknown.
 */
export function bodyCentringShiftPx(input: {
  canvasWidth: number
  body: ColumnRange | null
  full: ColumnRange | null
}): number {
  const { canvasWidth, body, full } = input
  if (!body || !full) return 0
  const wanted = canvasWidth / 2 - (body.minX + body.maxX + 1) / 2
  const lowest = -full.minX
  const highest = canvasWidth - 1 - full.maxX
  if (lowest > highest) return 0
  return Math.min(Math.max(wanted, lowest), highest)
}

/** One image ready to draw: its atlas rectangle, its top-left from the pivot, its transform. */
export interface DrawPart {
  image: CanvasImageSource
  source: { x: number; y: number; w: number; h: number }
  dest: { x: number; y: number }
  transform: PartTransform
  /** The rig slot, or "Weapon". Not read by the drawing, only by the glow selection. */
  slot?: RigSlot | "Weapon"
}

export interface HeroGlowOptions {
  weapon: GlowStep | null
  armor: GlowStep | null
  /** Seconds since the glow started, for the pulse. */
  timeSeconds: number
  /** Device pixels per rem (root font size x device pixel ratio). */
  pxPerRem: number
  /** Scratch context of an offscreen canvas as large as the main one. */
  offscreen: CanvasRenderingContext2D
}

// The slots of the armor glow ring: the armor look's body and both arms (plan review W1).
const ARMOR_SLOTS: ReadonlySet<string> = new Set(["Body", "Left_Arm", "Right_Arm"])
const NO_SWING: SwingOffset = { x: 0, y: 0, rotation: 0, scaleMul: 1 }
const FACE_COUNT = 3

/** What a hero's looks resolve to, per slot of its rig: built once per hero and looks. */
interface LookTable {
  /** Atlas frame name per slot (null for Face and for a slot without an image). */
  names: (string | null)[]
  /** Face expression 1..3 -> atlas frame name or null (index 0: hidden). */
  faceNames: (string | null)[]
  /** The placement of the slot's look, or null when it has none (a Face without faces). */
  placements: (PartPlacement | null)[]
  /** The objects layoutHeroFrame rewrites on every frame, created once (Constitution V). */
  layout: LayoutScratch
}

/**
 * Preallocated per-frame layout state of one hero and looks: a DrawPart per slot (and one for the
 * held weapon), the sort keys and the returned array. layoutHeroFrame rewrites them in place, so
 * its result is valid until the next layoutHeroFrame call for the same hero and looks.
 */
interface LayoutScratch {
  slotParts: DrawPart[]
  weaponPart: DrawPart | null
  keys: number[]
  output: DrawPart[]
}

function createDrawPart(image: CanvasImageSource, slot: RigSlot | "Weapon"): DrawPart {
  return {
    image,
    source: { x: 0, y: 0, w: 0, h: 0 },
    dest: { x: 0, y: 0 },
    transform: { x: 0, y: 0, angle: 0, scaleX: 1, scaleY: 1, alpha: 1 },
    slot,
  }
}

// Look tables per parts file, hero and looks: built once, not on every redraw.
const lookTables = new WeakMap<PartsFile, Map<string, LookTable>>()
const MAX_TABLES = 200

// The table of a looks object, found by identity: the redraw loop passes the same (computed) looks
// object every frame, so it needs no look key string. A looks object is never mutated in place.
interface TableMemo {
  parts: PartsFile
  heroId: string
  table: LookTable
}
const tableByLooks = new WeakMap<HeroLooks, TableMemo>()

function lookTableFor(
  rig: HeroRigFile,
  parts: PartsFile,
  heroId: HeroId,
  looks: HeroLooks,
  image: CanvasImageSource
): LookTable {
  const memo = tableByLooks.get(looks)
  if (memo && memo.parts === parts && memo.heroId === heroId) return memo.table
  const table = buildLookTable(rig, parts, heroId, looks, image)
  tableByLooks.set(looks, { parts, heroId, table })
  return table
}

function buildLookTable(
  rig: HeroRigFile,
  parts: PartsFile,
  heroId: HeroId,
  looks: HeroLooks,
  image: CanvasImageSource
): LookTable {
  let perParts = lookTables.get(parts)
  if (!perParts) {
    perParts = new Map()
    lookTables.set(parts, perParts)
  }
  const key = `${heroId}|${lookKey(looks)}`
  const cached = perParts.get(key)
  if (cached) return cached
  if (perParts.size >= MAX_TABLES) perParts.clear()
  const table: LookTable = {
    names: rig.slots.map((slot) => (slot === "Face" ? null : frameNameFor(slot, heroId, looks, 1))),
    faceNames: [null],
    placements: rig.slots.map((slot) => parts[lookForSlot(slot, heroId, looks)]?.[slot] ?? null),
    layout: {
      slotParts: rig.slots.map((slot) => createDrawPart(image, slot)),
      weaponPart: looks.weapon === null ? null : createDrawPart(image, "Weapon"),
      keys: rig.slots.map(() => 0),
      output: [],
    },
  }
  for (let face = 1; face <= FACE_COUNT; face++) {
    table.faceNames.push(frameNameFor("Face", heroId, looks, face))
  }
  perParts.set(key, table)
  return table
}

/** The largest glow step's outline width, kept as a fixed margin so the hero never resizes. */
const LARGEST_OUTLINE_REM = Math.max(...GLOW_STEPS.map((step) => step.outlineRem))

/** The device pixels kept free around the hero for any glow step (research R17). */
export const glowMarginPx = (pxPerRem: number): number => LARGEST_OUTLINE_REM * pxPerRem

/** The weapon arm's still poses of a rig and weapon, with the slots they apply to. */
export interface LobbyStill {
  still: WeaponStill
  handSlot: number
  armSlot: number
}

const stillCache = new WeakMap<HeroRigFile, Map<WeaponArtId | null, LobbyStill>>()

/**
 * The holding hand and its arm keep their Idle-frame-0 pose in the Body's frame on the Character
 * screen and in the carousel too, with the weapon's arm adjustment (research R19.11, R19.12), the
 * same as the run. Built once per rig file and weapon type, not per frame.
 */
export function weaponStillFor(rig: HeroRigFile, weapon: WeaponArtId | null): LobbyStill {
  let perWeapon = stillCache.get(rig)
  if (!perWeapon) {
    perWeapon = new Map()
    stillCache.set(rig, perWeapon)
  }
  const cached = perWeapon.get(weapon)
  if (cached) return cached
  const built: LobbyStill = {
    still: buildWeaponStill(rig, weapon === null ? NO_ARM_POSE : WEAPON_ARM_POSE[weapon]),
    handSlot: rig.slots.indexOf(WEAPON_HAND),
    armSlot: rig.slots.indexOf(WEAPON_ARM),
  }
  perWeapon.set(weapon, built)
  return built
}

// The still pose of `slot` in `clip`: the hand and its arm, except in the Died clip (never drawn
// in the lobby, kept for the same rule as the run).
function stillPoseFor(
  rig: HeroRigFile,
  lobbyStill: LobbyStill,
  clip: ClipData,
  slot: number
): StillPose | null {
  if (clip === rig.clips.Died) return null
  if (slot === lobbyStill.handSlot) return lobbyStill.still.hand
  if (slot === lobbyStill.armSlot) return lobbyStill.still.arm
  return null
}

const fitCache = new WeakMap<HeroRigFile, Map<WeaponArtId | null, RigBounds>>()

/**
 * The rig-unit box the Character screen and the carousel fit: the rig's `idleBounds` (every
 * character's trimmed images over Idle and Idle Blinking, so the framing does not jump between
 * looks) united with the held weapon's extent over the Idle frames (research R17, R19.7). The
 * weapon's quad comes from `placeWeapon` with no swing at the run's scale, converted back to rig
 * units. Computed once per hero file and weapon type.
 */
export function heroFitBounds(rig: HeroRigFile, weapon: WeaponArtId | null): RigBounds {
  let perWeapon = fitCache.get(rig)
  if (!perWeapon) {
    perWeapon = new Map()
    fitCache.set(rig, perWeapon)
  }
  const cached = perWeapon.get(weapon)
  if (cached) return cached

  const bounds: RigBounds = { ...rig.idleBounds }
  if (weapon !== null) {
    const art = WEAPON_ART[weapon]
    const heldHand = weaponStillFor(rig, weapon).still.hand
    const out: PartTransform = { x: 0, y: 0, angle: 0, scaleX: 1, scaleY: 1, alpha: 1 }
    for (const clip of [rig.clips.Idle, rig.clips.IdleBlinking]) {
      if (!clip) continue
      for (let frame = 0; frame < clip.frames; frame++) {
        placeWeapon(rig, clip, frame, art, NO_SWING, rig.runPxPerUnit, out, heldHand)
        const cosine = Math.cos(out.angle)
        const sine = Math.sin(out.angle)
        // The corners of the PNG's non-transparent box, not of the whole square
        const left = art.opaque.x0 * WEAPON_IMAGE_PX
        const right = art.opaque.x1 * WEAPON_IMAGE_PX
        const top = art.opaque.y0 * WEAPON_IMAGE_PX
        const bottom = art.opaque.y1 * WEAPON_IMAGE_PX
        for (const [cornerX, cornerY] of [
          [left, top],
          [right, top],
          [left, bottom],
          [right, bottom],
        ]) {
          const localX = (cornerX - art.handleX * WEAPON_IMAGE_PX) * out.scaleX
          const localY = (cornerY - art.handleY * WEAPON_IMAGE_PX) * out.scaleY
          const unitX = (out.x + localX * cosine - localY * sine) / rig.runPxPerUnit
          const unitY = (out.y + localX * sine + localY * cosine) / rig.runPxPerUnit
          bounds.minX = Math.min(bounds.minX, unitX)
          bounds.maxX = Math.max(bounds.maxX, unitX)
          bounds.minY = Math.min(bounds.minY, unitY)
          bounds.maxY = Math.max(bounds.maxY, unitY)
        }
      }
    }
  }
  perWeapon.set(weapon, bounds)
  return bounds
}

/**
 * Pixels per rig unit and the screen position of the rig anchor that fit the bounds in the box,
 * leaving `box.marginPx` free on every side.
 */
export function fitBounds(bounds: RigBounds, box: HeroDrawBox): FitResult {
  return fitInto(bounds, box, { pxPerUnit: 0, originX: 0, originY: 0 })
}

interface FitResult {
  pxPerUnit: number
  originX: number
  originY: number
}

// fitBounds writing into a caller-owned object (the per-frame layout allocates nothing).
function fitInto(bounds: RigBounds, box: HeroDrawBox, out: FitResult): FitResult {
  const margin = box.marginPx ?? 0
  const boundsWidth = bounds.maxX - bounds.minX
  const boundsHeight = bounds.maxY - bounds.minY
  const pxPerUnit = Math.max(
    0,
    Math.min((box.width - 2 * margin) / boundsWidth, (box.height - 2 * margin) / boundsHeight)
  )
  const centerX = (bounds.minX + bounds.maxX) / 2
  const centerY = (bounds.minY + bounds.maxY) / 2
  out.pxPerUnit = pxPerUnit
  out.originX = box.width / 2 - centerX * pxPerUnit
  out.originY = box.height / 2 - centerY * pxPerUnit
  return out
}

const FIT_SCRATCH: FitResult = { pxPerUnit: 0, originX: 0, originY: 0 }

/**
 * Lays out one frame of the hero in draw order, back to front: the slots by the frame's `order`,
 * each composed from its bone frame and its look's placement and anchored at the placement's
 * pivot, then the held weapon after every part (spec FR-012). `frame` may be fractional: the
 * transforms then blend the two baked frames around it (angles along the shortest arc), the draw
 * order and the face come from the baked frame below it (research R19.11). The holding hand and its
 * arm keep their Idle-frame-0 pose in the Body's frame in Idle and IdleBlinking, as in the run
 * (research R19.12). Allocation-free after the first call
 * for a hero and looks: the returned array and the parts in it are reused by the next call, so
 * read them before laying out again.
 */
export function layoutHeroFrame(
  atlas: HeroDrawAtlas,
  rigs: Readonly<Record<string, HeroRigFile>>,
  heroId: string,
  looks: HeroLooks,
  clip: ClipData,
  frame: number,
  box: HeroDrawBox
): DrawPart[] {
  const rig = rigs[heroId]
  const atlasScale = atlas.frames.meta.scale
  const {
    pxPerUnit,
    originX: fittedOriginX,
    originY,
  } = fitInto(heroFitBounds(rig, looks.weapon), box, FIT_SCRATCH)
  const originX = fittedOriginX + (box.shiftXPx ?? 0)
  // One atlas pixel covers 1 / atlasScale rig units
  const drawScale = pxPerUnit / atlasScale
  const table = lookTableFor(rig, atlas.parts, heroId as HeroId, looks, atlas.image)
  const lobbyStill = weaponStillFor(rig, looks.weapon)
  const { slotParts, weaponPart, keys, output } = table.layout
  const slotCount = rig.slots.length
  // The draw order and the face come from the baked frame the position has passed; the transforms
  // blend it with the next one (research R19.11)
  const bakedFrame = Math.floor(frame)
  let count = 0

  for (let slot = 0; slot < slotCount; slot++) {
    const order = clip.order[bakedFrame * slotCount + slot]
    if (order < 0) continue
    const slotName = rig.slots[slot]
    const name = slotName === "Face" ? table.faceNames[clip.face[bakedFrame]] : table.names[slot]
    const placement = table.placements[slot]
    if (!name || !placement) continue
    const atlasFrame = atlas.frames.frames[name]
    if (!atlasFrame) continue
    const part = slotParts[slot]
    const transform = part.transform
    placeSlot(
      rig,
      clip,
      frame,
      slot,
      placement,
      pxPerUnit,
      drawScale,
      transform,
      stillPoseFor(rig, lobbyStill, clip, slot)
    )
    transform.x += originX
    transform.y += originY
    part.image = atlas.image
    part.source.x = atlasFrame.frame.x
    part.source.y = atlasFrame.frame.y
    part.source.w = atlasFrame.frame.w
    part.source.h = atlasFrame.frame.h
    part.dest.x = atlasFrame.spriteSourceSize.x - placement.pivotX * atlasFrame.sourceSize.w
    part.dest.y = atlasFrame.spriteSourceSize.y - placement.pivotY * atlasFrame.sourceSize.h
    // Insertion by draw order (stable: equal orders keep slot order)
    let position = count
    while (position > 0 && keys[position - 1] > order) {
      keys[position] = keys[position - 1]
      output[position] = output[position - 1]
      position--
    }
    keys[position] = order
    output[position] = part
    count++
  }

  if (looks.weapon !== null && weaponPart) {
    const art = WEAPON_ART[looks.weapon]
    placeWeapon(
      rig,
      clip,
      frame,
      art,
      NO_SWING,
      pxPerUnit,
      weaponPart.transform,
      clip === rig.clips.Died ? null : lobbyStill.still.hand
    )
    weaponPart.transform.x += originX
    weaponPart.transform.y += originY
    weaponPart.image = atlas.weaponImages[looks.weapon]
    weaponPart.source.w = WEAPON_IMAGE_PX
    weaponPart.source.h = WEAPON_IMAGE_PX
    weaponPart.dest.x = -art.handleX * WEAPON_IMAGE_PX
    weaponPart.dest.y = -art.handleY * WEAPON_IMAGE_PX
    output[count] = weaponPart
    count++
  }
  output.length = count
  return output
}

const IDENTITY: readonly [number, number, number, number, number, number] = [1, 0, 0, 1, 0, 0]

function drawPart(ctx: CanvasRenderingContext2D, part: DrawPart): void {
  const { transform, source, dest } = part
  const cosine = Math.cos(transform.angle)
  const sine = Math.sin(transform.angle)
  ctx.setTransform(
    cosine * transform.scaleX,
    sine * transform.scaleX,
    -sine * transform.scaleY,
    cosine * transform.scaleY,
    transform.x,
    transform.y
  )
  ctx.globalAlpha = transform.alpha
  ctx.drawImage(
    part.image,
    source.x,
    source.y,
    source.w,
    source.h,
    dest.x,
    dest.y,
    source.w,
    source.h
  )
}

function drawParts(
  ctx: CanvasRenderingContext2D,
  parts: readonly DrawPart[],
  from = 0,
  to = parts.length
): void {
  for (let index = from; index < to; index++) drawPart(ctx, parts[index])
  ctx.setTransform(...IDENTITY)
  ctx.globalAlpha = 1
}

/** Opacity of a glow ring: alphaMin -> 1 -> alphaMin over cssPulseSeconds; 1 without a pulse. */
export function glowOpacity(step: GlowStep, timeSeconds: number): number {
  if (step.cssPulseSeconds === null) return 1
  const phase = (timeSeconds / step.cssPulseSeconds) * 2 * Math.PI
  return step.alphaMin + (1 - step.alphaMin) * (0.5 - 0.5 * Math.cos(phase))
}

/**
 * Draws the outline of `parts` onto `ctx`: the parts with a shadow in the step colour on the
 * offscreen context, then the parts' own pixels erased, leaving only the ring.
 */
export function drawGlowRing(
  ctx: CanvasRenderingContext2D,
  offscreen: CanvasRenderingContext2D,
  parts: readonly DrawPart[],
  step: GlowStep,
  timeSeconds: number,
  pxPerRem: number
): void {
  if (parts.length === 0) return
  const { width, height } = offscreen.canvas
  // A canvas without size cannot be drawn from (InvalidStateError)
  if (width === 0 || height === 0) return
  offscreen.setTransform(...IDENTITY)
  offscreen.clearRect(0, 0, width, height)
  offscreen.globalCompositeOperation = "source-over"
  offscreen.shadowColor = step.color
  offscreen.shadowBlur = step.outlineRem * pxPerRem
  drawParts(offscreen, parts)
  offscreen.shadowColor = "rgba(0, 0, 0, 0)"
  offscreen.shadowBlur = 0
  offscreen.globalCompositeOperation = "destination-out"
  drawParts(offscreen, parts)
  offscreen.globalCompositeOperation = "source-over"

  ctx.setTransform(...IDENTITY)
  ctx.globalAlpha = glowOpacity(step, timeSeconds)
  ctx.drawImage(offscreen.canvas, 0, 0)
  ctx.globalAlpha = 1
}

const ARMOR_PARTS_SCRATCH: DrawPart[] = []
const WEAPON_PARTS_SCRATCH: DrawPart[] = []

// Refills `into` with the armor-ring parts (Body and both arms) or the weapon, without a callback.
function collectParts(parts: readonly DrawPart[], into: DrawPart[], armor: boolean): DrawPart[] {
  into.length = 0
  for (let index = 0; index < parts.length; index++) {
    const part = parts[index]
    const wanted = armor
      ? part.slot !== undefined && ARMOR_SLOTS.has(part.slot)
      : part.slot === "Weapon"
    if (wanted) into.push(part)
  }
  return into
}

// Where the armor ring goes: directly below the first Head or Face in the draw order, so the head
// covers the armor's outline (research R19.11). With neither drawn, right before the weapon.
function armorRingIndex(parts: readonly DrawPart[]): number {
  for (let index = 0; index < parts.length; index++) {
    const slot = parts[index].slot
    if (slot === "Head" || slot === "Face" || slot === "Weapon") return index
  }
  return parts.length
}

/**
 * Draws one frame of the hero (`frame` may be fractional, see layoutHeroFrame). With `glow`, the
 * armor ring is drawn directly below the Head and Face and above the parts before them, and the
 * weapon ring after every part, the weapon included: only the weapon's glow is on top of
 * everything (research R19.11). The context is left with the identity transform and full alpha.
 */
export function drawHeroFrame(
  ctx: CanvasRenderingContext2D,
  atlas: HeroDrawAtlas,
  rigs: Readonly<Record<string, HeroRigFile>>,
  heroId: string,
  looks: HeroLooks,
  clip: ClipData,
  frame: number,
  box: HeroDrawBox,
  glow?: HeroGlowOptions,
  options?: HeroDrawOptions
): void {
  const laidOut = layoutHeroFrame(atlas, rigs, heroId, looks, clip, frame, box)
  // Only the portrait's body measuring skips the weapon, so the copy is off the in-run path
  const parts = options?.skipWeapon ? laidOut.filter((part) => part.slot !== "Weapon") : laidOut
  if (glow && glow.armor) {
    const ringIndex = armorRingIndex(parts)
    drawParts(ctx, parts, 0, ringIndex)
    const armorParts = collectParts(parts, ARMOR_PARTS_SCRATCH, true)
    drawGlowRing(ctx, glow.offscreen, armorParts, glow.armor, glow.timeSeconds, glow.pxPerRem)
    drawParts(ctx, parts, ringIndex, parts.length)
  } else {
    drawParts(ctx, parts)
  }
  if (glow && glow.weapon && !options?.skipWeapon) {
    const weaponParts = collectParts(parts, WEAPON_PARTS_SCRATCH, false)
    drawGlowRing(ctx, glow.offscreen, weaponParts, glow.weapon, glow.timeSeconds, glow.pxPerRem)
  }
}
