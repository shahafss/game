// Which parts an armor-like icon draws and where (feature 025, research R2). Pure: the rig, the
// placements and the clip's bone frames come in as data; no image IO. Relative imports only.

import { composePart } from "../../src/heroArt/compose.ts"
import type {
  CharacterId,
  HeroRigFile,
  PartPlacement,
  PartTransform,
  PartsFile,
  RigSlot,
} from "../../src/types/heroArt.ts"
import { GLOVES_OVERLAP, MIRRORED_ICON_RIG_SLOTS, MIRRORED_LOOKS_WITHOUT_FACE } from "./config.ts"
import type { ArmorSlot } from "./config.ts"

// One part to draw. The image is drawn from its pivot (placement.pivotX/Y of its canvas) at
// transform.x/y, scaled and rotated by the transform, in rig units (= source pixels).
export interface IconPart {
  slot: RigSlot
  character: CharacterId
  // "Body", "Left_Arm", ..., "Face_01": the pack's file name without ".png" spaces
  image: string
  transform: PartTransform
  placement: PartPlacement
  // The rig's draw order at Idle frame 0, 0 = back
  order: number
}

// A rectangle of the part's source canvas, px (the opaque area when the caller measured it).
export interface CanvasBox {
  x: number
  y: number
  w: number
  h: number
}

export interface WorldBox {
  minX: number
  minY: number
  maxX: number
  maxY: number
}

// The part's box in rig units: the canvas box (the whole canvas by default) through the part's
// scale, rotation and position. Axis-aligned bounds of the four corners.
export function partWorldBox(part: IconPart, box?: CanvasBox): WorldBox {
  const { placement, transform } = part
  const area = box ?? { x: 0, y: 0, w: placement.w, h: placement.h }
  const cosine = Math.cos(transform.angle)
  const sine = Math.sin(transform.angle)
  const pivotX = placement.pivotX * placement.w
  const pivotY = placement.pivotY * placement.h
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const [cornerX, cornerY] of [
    [area.x, area.y],
    [area.x + area.w, area.y],
    [area.x, area.y + area.h],
    [area.x + area.w, area.y + area.h],
  ]) {
    const localX = (cornerX - pivotX) * transform.scaleX
    const localY = (cornerY - pivotY) * transform.scaleY
    const worldX = transform.x + localX * cosine - localY * sine
    const worldY = transform.y + localX * sine + localY * cosine
    if (worldX < minX) minX = worldX
    if (worldX > maxX) maxX = worldX
    if (worldY < minY) minY = worldY
    if (worldY > maxY) maxY = worldY
  }
  return { minX, minY, maxX, maxY }
}

// Optional: the opaque box of a part image, so the gloves overlap is measured on the visible hand.
export type OpaqueBoxOf = (character: CharacterId, image: string) => CanvasBox | null

// The parts to draw for one armor-like icon, back to front (the Idle clip's frame 0 order). The
// pose is the hero rig's own: every transform is composePart(bone, placement). The Face (helmet
// only) is Face_01 of `faceLook` and is left out under a look without a face opening. Gloves: the
// two hands keep their angle and scale but are moved side by side (research R2).
export function iconLayout(
  rig: HeroRigFile,
  parts: PartsFile,
  look: CharacterId,
  slot: ArmorSlot,
  faceLook: CharacterId,
  opaqueBoxOf?: OpaqueBoxOf
): IconPart[] {
  const clip = rig.clips.Idle
  const layout: IconPart[] = []
  for (const rigSlot of MIRRORED_ICON_RIG_SLOTS[slot]) {
    if (rigSlot === "Face" && MIRRORED_LOOKS_WITHOUT_FACE.has(look)) continue
    const slotIndex = rig.slots.indexOf(rigSlot)
    if (slotIndex < 0) throw new Error(`Rig "${rig.heroId}" has no slot ${rigSlot}`)
    const character = rigSlot === "Face" ? faceLook : look
    const placement = parts[character]?.[rigSlot]
    if (!placement) throw new Error(`No placement for ${character}/${rigSlot} in parts.json`)
    const order = clip.order[slotIndex]
    if (order < 0) continue
    const transform: PartTransform = { x: 0, y: 0, angle: 0, scaleX: 1, scaleY: 1, alpha: 1 }
    composePart(
      {
        x: clip.x[slotIndex],
        y: clip.y[slotIndex],
        angle: clip.angle[slotIndex],
        scaleX: clip.scaleX[slotIndex],
        scaleY: clip.scaleY[slotIndex],
      },
      placement,
      transform
    )
    transform.alpha = clip.alpha[slotIndex]
    layout.push({
      slot: rigSlot,
      character,
      image: rigSlot === "Face" ? "Face_01" : rigSlot,
      transform,
      placement,
      order,
    })
  }
  layout.sort((left, right) => left.order - right.order)
  if (slot === "gloves") placeHandsSideBySide(layout, opaqueBoxOf)
  return layout
}

// Moves the back (left) hand horizontally so it sits left of the front hand and overlaps it by
// GLOVES_OVERLAP of the narrower hand. Heights, angles and scales stay as in the rig.
function placeHandsSideBySide(layout: IconPart[], opaqueBoxOf?: OpaqueBoxOf): void {
  const back = layout.find((part) => part.slot === "Left_Hand")
  const front = layout.find((part) => part.slot === "Right_Hand")
  if (!back || !front) return
  const backBox = partWorldBox(back, opaqueBoxOf?.(back.character, back.image) ?? undefined)
  const frontBox = partWorldBox(front, opaqueBoxOf?.(front.character, front.image) ?? undefined)
  const narrower = Math.min(backBox.maxX - backBox.minX, frontBox.maxX - frontBox.minX)
  const overlap = GLOVES_OVERLAP * narrower
  back.transform.x += frontBox.minX + overlap - backBox.maxX
  // The back hand is drawn first
  layout.splice(layout.indexOf(back), 1)
  layout.unshift(back)
}
