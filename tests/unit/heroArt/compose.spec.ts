import { describe, it, expect } from "vitest"
import { composePart } from "../../../src/heroArt/compose.ts"
import { parseScml } from "../../../scripts/hero-art/scml.ts"
import { sampleAnimation } from "../../../scripts/hero-art/spriter.ts"
import type { BoneFrame, PartPlacement, PartTransform } from "../../../src/types/heroArt.ts"

// Feature 017 (T046; research R19.2): composePart places a part from its bone frame and its
// placement. Every expected value is worked out by hand in the comments.

function placement(overrides: Partial<PartPlacement> = {}): PartPlacement {
  return {
    x: 0,
    y: 0,
    angle: 0,
    scaleX: 1,
    scaleY: 1,
    pivotX: 0,
    pivotY: 0,
    w: 100,
    h: 100,
    ...overrides,
  }
}

function bone(overrides: Partial<BoneFrame> = {}): BoneFrame {
  return { x: 0, y: 0, angle: 0, scaleX: 1, scaleY: 1, ...overrides }
}

function blank(): PartTransform {
  return { x: 0, y: 0, angle: 0, scaleX: 1, scaleY: 1, alpha: 1 }
}

describe("composePart: hand-computed cases", () => {
  it("a bone rotated 90 degrees clockwise (y down) with a local offset", () => {
    const out = blank()
    composePart(
      bone({ x: 10, y: 20, angle: Math.PI / 2 }),
      placement({ x: 5, y: 0, angle: 0.25 }),
      out
    )
    // R(90 cw) * (5, 0) = (0, 5) -> (10, 25); angles add
    expect(out.x).toBeCloseTo(10, 10)
    expect(out.y).toBeCloseTo(25, 10)
    expect(out.angle).toBeCloseTo(Math.PI / 2 + 0.25, 10)
    expect(out.scaleX).toBe(1)
    expect(out.scaleY).toBe(1)
  })

  it("rotates the offset along y as well", () => {
    const out = blank()
    composePart(bone({ angle: Math.PI / 2 }), placement({ x: 3, y: 4 }), out)
    // R(90 cw) * (3, 4) = (3*0 - 4*1, 3*1 + 4*0) = (-4, 3)
    expect(out.x).toBeCloseTo(-4, 10)
    expect(out.y).toBeCloseTo(3, 10)
  })

  it("a bone scale of 2 scales the offset and the part", () => {
    const out = blank()
    composePart(
      bone({ x: 1, y: 1, scaleX: 2, scaleY: 2 }),
      placement({ x: 3, y: 4, scaleX: 0.5, scaleY: 1.5 }),
      out
    )
    // (1 + 3*2, 1 + 4*2); scale = bone scale * local scale
    expect(out.x).toBeCloseTo(7, 10)
    expect(out.y).toBeCloseTo(9, 10)
    expect(out.scaleX).toBeCloseTo(1, 10)
    expect(out.scaleY).toBeCloseTo(3, 10)
  })

  it("a negative bone scale mirrors the angle and the offset", () => {
    const out = blank()
    composePart(
      bone({ x: 10, y: 0, angle: 0.5, scaleX: -1, scaleY: 1 }),
      placement({ x: 4, y: 0, angle: 0.2 }),
      out
    )
    // scaled offset (-4, 0), rotated by 0.5: (-4 cos 0.5, -4 sin 0.5)
    expect(out.x).toBeCloseTo(10 - 4 * Math.cos(0.5), 10)
    expect(out.y).toBeCloseTo(-4 * Math.sin(0.5), 10)
    // scale product < 0: angle = bone angle - local angle
    expect(out.angle).toBeCloseTo(0.5 - 0.2, 10)
    expect(out.scaleX).toBeCloseTo(-1, 10)
  })

  it("a bone mirrored on both axes (positive product) adds the angles", () => {
    const out = blank()
    composePart(bone({ angle: 0.5, scaleX: -1, scaleY: -1 }), placement({ angle: 0.2 }), out)
    expect(out.angle).toBeCloseTo(0.7, 10)
  })

  it("writes into `out` in place, leaves alpha alone and returns nothing", () => {
    const out = blank()
    out.alpha = 0.4
    const result = composePart(bone({ x: 1 }), placement({ x: 1 }), out)
    expect(result).toBeUndefined()
    expect(out.x).toBeCloseTo(2, 10)
    expect(out.alpha).toBe(0.4)
  })
})

// A one-bone, one-object Spriter file with the given values (Spriter space: degrees, y up).
function scmlOf(boneAttrs: string, objectAttrs: string): string {
  return `<spriter_data scml_version="1.0">
    <folder id="0"><file id="0" name="Body.png" width="100" height="100" pivot_x="0" pivot_y="1"/></folder>
    <entity id="0" name="T">
      <animation id="0" name="A" length="1000" interval="33">
        <mainline><key id="0" time="0">
          <bone_ref id="0" timeline="1" key="0"/>
          <object_ref id="0" parent="0" timeline="0" key="0" z_index="0"/>
        </key></mainline>
        <timeline id="0" name="Body"><key id="0" time="0"><object folder="0" file="0" ${objectAttrs}/></key></timeline>
        <timeline id="1" obj="0" name="bone_000" object_type="bone"><key id="0" time="0"><bone ${boneAttrs}/></key></timeline>
      </animation>
    </entity>
  </spriter_data>`
}

// A small deterministic pseudo-random generator, so the cases are the same every run.
function lcg(seed: number): () => number {
  let state = seed
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296
    return state / 4294967296
  }
}

describe("composePart equals the sampler's object world transform (same maths)", () => {
  it("holds for random bone and local pairs, including mirrored bones", () => {
    const random = lcg(17)
    const between = (low: number, high: number): number => low + (high - low) * random()
    for (let round = 0; round < 60; round++) {
      const mirrored = round % 3 === 0
      const boneScaleX = (mirrored ? -1 : 1) * between(0.4, 2)
      const boneScaleY = between(0.4, 2)
      const boneAttrs = `x="${between(-300, 300)}" y="${between(-300, 300)}" angle="${between(0, 360)}" scale_x="${boneScaleX}" scale_y="${boneScaleY}"`
      const objectAttrs = `x="${between(-200, 200)}" y="${between(-200, 200)}" angle="${between(0, 360)}" scale_x="${between(0.5, 1.5)}" scale_y="${between(0.5, 1.5)}"`
      const entity = parseScml(scmlOf(boneAttrs, objectAttrs)).entities[0]
      const [sample] = sampleAnimation(entity, "A", 0)
      if (!sample.parent) throw new Error("the object has a parent bone")
      const out = blank()
      composePart(
        sample.parent,
        placement({
          x: sample.local.x,
          y: sample.local.y,
          angle: sample.local.angle,
          scaleX: sample.local.scaleX,
          scaleY: sample.local.scaleY,
        }),
        out
      )
      expect(out.x).toBeCloseTo(sample.x, 6)
      expect(out.y).toBeCloseTo(sample.y, 6)
      // Angles agree modulo a full turn
      const turn = out.angle - sample.angle
      expect(Math.abs(turn - 2 * Math.PI * Math.round(turn / (2 * Math.PI)))).toBeLessThan(1e-9)
      expect(out.scaleX).toBeCloseTo(sample.scaleX, 8)
      expect(out.scaleY).toBeCloseTo(sample.scaleY, 8)
    }
  })
})
