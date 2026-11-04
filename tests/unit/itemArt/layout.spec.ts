import { describe, it, expect } from "vitest"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { composePart } from "@/heroArt/compose"
import type { HeroId, HeroRigFile, PartTransform, PartsFile, RigSlot } from "@/types/heroArt"
import { GLOVES_OVERLAP } from "../../../scripts/item-art/config.ts"
import { iconLayout, partWorldBox } from "../../../scripts/item-art/layout.ts"

// Feature 025 (T006; research R2): which parts an armor-like icon draws and where, from the
// committed rigs and parts.json. No pack is needed.

const ASSET_DIR = join(import.meta.dirname, "../../../src/assets/heroes")
const readJson = <T>(fileName: string): T =>
  JSON.parse(readFileSync(join(ASSET_DIR, fileName), "utf8")) as T
const parts = readJson<PartsFile>("parts.json")
const rigs: Record<HeroId, HeroRigFile> = {
  warrior: readJson<HeroRigFile>("warrior.rig.json"),
  archer: readJson<HeroRigFile>("archer.rig.json"),
  mage: readJson<HeroRigFile>("mage.rig.json"),
}

// The transform composePart gives for a slot of the character at the Idle clip's frame 0.
function expectedTransform(
  rig: HeroRigFile,
  character: keyof PartsFile,
  slot: RigSlot
): PartTransform {
  const clip = rig.clips.Idle
  const index = rig.slots.indexOf(slot)
  const placement = parts[character][slot]
  if (!placement) throw new Error(`no placement ${character}/${slot}`)
  const out: PartTransform = { x: 0, y: 0, angle: 0, scaleX: 1, scaleY: 1, alpha: 1 }
  composePart(
    {
      x: clip.x[index],
      y: clip.y[index],
      angle: clip.angle[index],
      scaleX: clip.scaleX[index],
      scaleY: clip.scaleY[index],
    },
    placement,
    out
  )
  return out
}

const orderAtFrameZero = (rig: HeroRigFile, slot: RigSlot): number =>
  rig.clips.Idle.order[rig.slots.indexOf(slot)]

describe("iconLayout armor", () => {
  it("draws knight2 Body and both arms with the Warrior's Idle frame 0 transforms, in order", () => {
    const rig = rigs.warrior
    const layout = iconLayout(rig, parts, "knight2", "armor", "barbarian")
    const slots: RigSlot[] = ["Body", "Left_Arm", "Right_Arm"]
    expect(layout.map((part) => `${part.character}/${part.image}`).sort()).toEqual(
      ["knight2/Body", "knight2/Left_Arm", "knight2/Right_Arm"].sort()
    )
    for (const part of layout) {
      const slot = part.image as RigSlot
      expect(part.transform).toEqual(expectedTransform(rig, "knight2", slot))
      expect(part.order).toBe(orderAtFrameZero(rig, slot))
    }
    const expectedOrder = [...slots].sort(
      (left, right) => orderAtFrameZero(rig, left) - orderAtFrameZero(rig, right)
    )
    expect(layout.map((part) => part.image)).toEqual(expectedOrder)
  })
})

describe("iconLayout helmet", () => {
  it("draws archer3 Head and archerGuy Face_01", () => {
    const rig = rigs.archer
    const layout = iconLayout(rig, parts, "archer3", "helmet", "archerGuy")
    expect(layout.map((part) => `${part.character}/${part.image}`).sort()).toEqual(
      ["archer3/Head", "archerGuy/Face_01"].sort()
    )
    const head = layout.find((part) => part.image === "Head")
    const face = layout.find((part) => part.image === "Face_01")
    expect(head?.transform).toEqual(expectedTransform(rig, "archer3", "Head"))
    expect(face?.transform).toEqual(expectedTransform(rig, "archerGuy", "Face"))
    // The face is drawn over the head
    expect(layout[layout.length - 1].image).toBe("Face_01")
  })

  it("draws only the Head for knight3, which has no face opening", () => {
    const layout = iconLayout(rigs.warrior, parts, "knight3", "helmet", "barbarian")
    expect(layout.map((part) => `${part.character}/${part.image}`)).toEqual(["knight3/Head"])
  })
})

describe("iconLayout gloves", () => {
  const rig = rigs.warrior
  const layout = iconLayout(rig, parts, "knight1", "gloves", "barbarian")
  const left = layout.find((part) => part.image === "Left_Hand")
  const right = layout.find((part) => part.image === "Right_Hand")

  it("draws the back hand first, then the front hand", () => {
    expect(layout.map((part) => part.image)).toEqual(["Left_Hand", "Right_Hand"])
  })

  it("keeps each hand's angle and scale and the height of its pivot", () => {
    for (const part of layout) {
      const rigPose = expectedTransform(rig, "knight1", part.image as RigSlot)
      expect(part.transform.angle).toBe(rigPose.angle)
      expect(part.transform.scaleX).toBe(rigPose.scaleX)
      expect(part.transform.scaleY).toBe(rigPose.scaleY)
      expect(part.transform.y).toBe(rigPose.y)
    }
  })

  it("sits the hands side by side, left hand left, overlapping by 15 % of the narrower width", () => {
    if (!left || !right) throw new Error("both hands expected")
    const leftBox = partWorldBox(left)
    const rightBox = partWorldBox(right)
    const narrower = Math.min(leftBox.maxX - leftBox.minX, rightBox.maxX - rightBox.minX)
    expect(leftBox.minX).toBeLessThan(rightBox.minX)
    expect(leftBox.maxX - rightBox.minX).toBeCloseTo(GLOVES_OVERLAP * narrower, 6)
  })

  it("uses the measured opaque box for the overlap when one is given", () => {
    if (!left || !right) throw new Error("both hands expected")
    const narrowBox = { x: 40, y: 40, w: 40, h: 60 }
    const measured = iconLayout(rig, parts, "knight1", "gloves", "barbarian", () => narrowBox)
    const [measuredLeft, measuredRight] = measured
    const leftBox = partWorldBox(measuredLeft, narrowBox)
    const rightBox = partWorldBox(measuredRight, narrowBox)
    const narrower = Math.min(leftBox.maxX - leftBox.minX, rightBox.maxX - rightBox.minX)
    expect(leftBox.minX).toBeLessThan(rightBox.minX)
    expect(leftBox.maxX - rightBox.minX).toBeCloseTo(GLOVES_OVERLAP * narrower, 6)
  })
})

describe("iconLayout boots", () => {
  it("draws both legs in the rig pose", () => {
    const rig = rigs.mage
    const layout = iconLayout(rig, parts, "shaman3", "boots", "magician2")
    expect(layout).toHaveLength(2)
    for (const part of layout) {
      expect(part.character).toBe("shaman3")
      expect(part.transform).toEqual(expectedTransform(rig, "shaman3", part.image as RigSlot))
    }
    expect(layout.map((part) => part.image).sort()).toEqual(["Left_Leg", "Right_Leg"])
  })
})
