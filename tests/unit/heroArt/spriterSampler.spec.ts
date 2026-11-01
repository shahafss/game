import { describe, it, expect } from "vitest"
import { parseScml } from "../../../scripts/hero-art/scml.ts"
import { applyCurve, sampleAnimation } from "../../../scripts/hero-art/spriter.ts"
import type { Curve } from "../../../scripts/hero-art/scml.ts"

// Feature 017 (T005): the Spriter sampler. Every expected value is worked out by hand (or by an
// independent brute-force solver for the bezier), never taken from a pack file.

const DEG = Math.PI / 180

interface KeySpec {
  time: number
  attrs?: string
  // The <object .../> or <bone .../> attributes
  payload?: string
}

function timeline(id: number, name: string, keys: KeySpec[], kind: "object" | "bone" = "object") {
  const header =
    kind === "bone"
      ? `<timeline id="${id}" obj="${id}" name="${name}" object_type="bone">`
      : `<timeline id="${id}" name="${name}">`
  const body = keys
    .map((key, index) => {
      const payload =
        kind === "bone"
          ? `<bone ${key.payload ?? ""}/>`
          : `<object folder="0" file="0" ${key.payload ?? ""}/>`
      return `<key id="${index}" time="${key.time}" ${key.attrs ?? ""}>${payload}</key>`
    })
    .join("")
  return `${header}${body}</timeline>`
}

interface MainlineSpec {
  time: number
  attrs?: string
  // Raw <bone_ref/> and <object_ref/> elements
  refs: string
}

function entityOf(options: {
  length?: number
  looping?: boolean
  mainline: MainlineSpec[]
  timelines: string[]
}) {
  const mainline = options.mainline
    .map(
      (key, index) => `<key id="${index}" time="${key.time}" ${key.attrs ?? ""}>${key.refs}</key>`
    )
    .join("")
  const xml = `<spriter_data scml_version="1.0">
    <folder id="0">
      <file id="0" name="Body.png" width="100" height="100" pivot_x="0.5" pivot_y="0.5"/>
      <file id="1" name="Alt.png" width="100" height="100" pivot_x="0.5" pivot_y="0.5"/>
      <file id="2" name="Blade.png" width="400" height="128" pivot_x="0" pivot_y="1"/>
    </folder>
    <entity id="0" name="T">
      <animation id="0" name="A" length="${options.length ?? 1000}" interval="33" looping="${options.looping ?? true}">
        <mainline>${mainline}</mainline>
        ${options.timelines.join("")}
      </animation>
    </entity>
  </spriter_data>`
  return parseScml(xml).entities[0]
}

const objectRef = (timelineId: number, key: number, extra = "", zIndex = 0, id = 0) =>
  `<object_ref id="${id}" ${extra} timeline="${timelineId}" key="${key}" z_index="${zIndex}"/>`

// Two keys at 0 and 500 in a 1000 ms looping clip; one object moving x 0 -> 100, y 0 -> 20.
function twoKeyMover(firstKeyAttrs = "", mainlineFirstAttrs = "") {
  return entityOf({
    mainline: [
      { time: 0, attrs: mainlineFirstAttrs, refs: objectRef(0, 0) },
      { time: 500, refs: objectRef(0, 1) },
    ],
    timelines: [
      timeline(0, "Body", [
        { time: 0, attrs: `spin="0" ${firstKeyAttrs}`, payload: 'x="0" y="0"' },
        { time: 500, attrs: 'spin="0"', payload: 'x="100" y="20"' },
      ]),
    ],
  })
}

// Independent bezier reference: dense scan of the parameter instead of the sampler's solver.
function bezierReference(c1: number, c2: number, c3: number, c4: number, t: number): number {
  let bestError = Infinity
  let bestY = 0
  for (let step = 0; step <= 200000; step++) {
    const s = step / 200000
    const inverse = 1 - s
    const x = 3 * inverse * inverse * s * c1 + 3 * inverse * s * s * c3 + s * s * s
    const y = 3 * inverse * inverse * s * c2 + 3 * inverse * s * s * c4 + s * s * s
    const error = Math.abs(x - t)
    if (error < bestError) {
      bestError = error
      bestY = y
    }
  }
  return bestY
}

describe("applyCurve", () => {
  const curve = (type: Curve["type"], c1 = 0, c2 = 0, c3 = 0, c4 = 0): Curve => ({
    type,
    c1,
    c2,
    c3,
    c4,
  })

  it("instant holds the first value, linear is the identity", () => {
    expect(applyCurve(curve("instant"), 0.75)).toBe(0)
    expect(applyCurve(curve("linear"), 0.25)).toBe(0.25)
  })

  it("quadratic with c1 = 0 is t squared", () => {
    expect(applyCurve(curve("quadratic", 0), 0.25)).toBeCloseTo(0.0625, 10)
    expect(applyCurve(curve("quadratic", 0), 0.5)).toBeCloseTo(0.25, 10)
    expect(applyCurve(curve("quadratic", 0), 0.75)).toBeCloseTo(0.5625, 10)
  })

  it("quadratic with c1 = 1 is 2t - t squared", () => {
    expect(applyCurve(curve("quadratic", 1), 0.5)).toBeCloseTo(0.75, 10)
  })

  it("cubic with c1 = c2 = 0 is t cubed; with c1 = 0, c2 = 1 it is symmetric at 0.5", () => {
    expect(applyCurve(curve("cubic", 0, 0), 0.25)).toBeCloseTo(0.015625, 10)
    expect(applyCurve(curve("cubic", 0, 0), 0.5)).toBeCloseTo(0.125, 10)
    expect(applyCurve(curve("cubic", 0, 0), 0.75)).toBeCloseTo(0.421875, 10)
    expect(applyCurve(curve("cubic", 0, 1), 0.5)).toBeCloseTo(0.5, 10)
  })

  it("bezier (0, 0.5, 1, 1) at 0.5 is 0.6875 (x(s) = 3s^2 - 2s^3 gives s = 0.5)", () => {
    expect(applyCurve(curve("bezier", 0, 0.5, 1, 1), 0.5)).toBeCloseTo(0.6875, 6)
  })

  it.each([0.25, 0.5, 0.75])("bezier matches a brute-force solve at %s", (t) => {
    const value = applyCurve(curve("bezier", 0.452579, 0.0751, 1, 0), t)
    expect(value).toBeCloseTo(bezierReference(0.452579, 0.0751, 1, 0, t), 3)
  })

  it("bezier keeps its end points", () => {
    expect(applyCurve(curve("bezier", 0.3, 0.9, 0.6, 0.1), 0)).toBeCloseTo(0, 6)
    expect(applyCurve(curve("bezier", 0.3, 0.9, 0.6, 0.1), 1)).toBeCloseTo(1, 6)
  })
})

describe("sampleAnimation: timeline interpolation", () => {
  it("interpolates position linearly and converts y to screen-down", () => {
    const entity = twoKeyMover()
    const [at250] = sampleAnimation(entity, "A", 250)
    expect(at250.x).toBeCloseTo(50, 6)
    expect(at250.y).toBeCloseTo(-10, 6)
    const [at125] = sampleAnimation(entity, "A", 125)
    expect(at125.x).toBeCloseTo(25, 6)
    expect(at125.y).toBeCloseTo(-5, 6)
  })

  it("an instant key holds its value until the next key", () => {
    const entity = twoKeyMover('curve_type="instant"')
    expect(sampleAnimation(entity, "A", 250)[0].x).toBe(0)
    expect(sampleAnimation(entity, "A", 499)[0].x).toBe(0)
    expect(sampleAnimation(entity, "A", 500)[0].x).toBeCloseTo(100, 6)
  })

  it("quadratic, cubic and bezier on timeline keys ease at 25, 50 and 75 percent", () => {
    // t is the fraction of the 500 ms key interval: 125, 250, 375 ms
    const quadratic = twoKeyMover('curve_type="quadratic" c1="0"')
    expect(sampleAnimation(quadratic, "A", 125)[0].x).toBeCloseTo(6.25, 6)
    expect(sampleAnimation(quadratic, "A", 250)[0].x).toBeCloseTo(25, 6)
    expect(sampleAnimation(quadratic, "A", 375)[0].x).toBeCloseTo(56.25, 6)

    const cubic = twoKeyMover('curve_type="cubic" c1="0" c2="0"')
    expect(sampleAnimation(cubic, "A", 125)[0].x).toBeCloseTo(1.5625, 6)
    expect(sampleAnimation(cubic, "A", 250)[0].x).toBeCloseTo(12.5, 6)
    expect(sampleAnimation(cubic, "A", 375)[0].x).toBeCloseTo(42.1875, 6)

    const bezier = twoKeyMover('curve_type="bezier" c1="0" c2="0.5" c3="1" c4="1"')
    expect(sampleAnimation(bezier, "A", 250)[0].x).toBeCloseTo(68.75, 4)
    for (const [timeMs, t] of [
      [125, 0.25],
      [375, 0.75],
    ] as const) {
      expect(sampleAnimation(bezier, "A", timeMs)[0].x).toBeCloseTo(
        100 * bezierReference(0, 0.5, 1, 1, t),
        1
      )
    }
  })

  it("applies the mainline key's curve before looking up the timeline keys (Died layout)", () => {
    // Mainline keys at 0, 700 and 1000 ms; the 700 ms key has a bezier toward the 1000 ms key.
    const entity = entityOf({
      mainline: [
        { time: 0, refs: objectRef(0, 0) },
        {
          time: 700,
          attrs: 'curve_type="bezier" c1="0.9501" c2="0" c3="1" c4="0"',
          refs: objectRef(0, 1),
        },
        { time: 1000, refs: objectRef(0, 2) },
      ],
      timelines: [
        timeline(0, "Ghost", [
          { time: 0, attrs: 'spin="0"', payload: 'x="0"' },
          { time: 700, attrs: 'spin="0"', payload: 'x="0"' },
          { time: 1000, attrs: 'spin="0"', payload: 'x="100"' },
        ]),
      ],
    })
    // 850 ms is halfway through the 300 ms interval: the curve's output is the eased factor
    const eased = bezierReference(0.9501, 0, 1, 0, 0.5)
    expect(sampleAnimation(entity, "A", 850)[0].x).toBeCloseTo(100 * eased, 1)
    // Before the 700 ms key the plain linear 0 -> 0 segment holds the ghost still
    expect(sampleAnimation(entity, "A", 350)[0].x).toBeCloseTo(0, 6)
    // The easing is not linear: halfway in time is far from halfway in value
    expect(Math.abs(eased - 0.5)).toBeGreaterThan(0.2)
  })

  it("a looping clip wraps from the last keys back to key 0", () => {
    const entity = twoKeyMover()
    // 750 ms: halfway between key 1 (x 100) and key 0 at 1000 ms (x 0)
    expect(sampleAnimation(entity, "A", 750)[0].x).toBeCloseTo(50, 6)
    expect(sampleAnimation(entity, "A", 1000)[0].x).toBeCloseTo(0, 6)
    expect(sampleAnimation(entity, "A", 1250)[0].x).toBeCloseTo(50, 6)
  })

  it("a non-looping clip holds its last key", () => {
    const entity = entityOf({
      looping: false,
      mainline: [
        { time: 0, refs: objectRef(0, 0) },
        { time: 500, refs: objectRef(0, 1) },
      ],
      timelines: [
        timeline(0, "Body", [
          { time: 0, attrs: 'spin="0"', payload: 'x="0"' },
          { time: 500, attrs: 'spin="0"', payload: 'x="100"' },
        ]),
      ],
    })
    expect(sampleAnimation(entity, "A", 900)[0].x).toBeCloseTo(100, 6)
  })

  it("an explicit loop option overrides the file's looping flag", () => {
    const entity = twoKeyMover()
    // The file says looping: 900 ms is on the way back to key 0 (x 100 -> 0 over 500..1000)
    expect(sampleAnimation(entity, "A", 900)[0].x).toBeCloseTo(20, 6)
    expect(sampleAnimation(entity, "A", 900, { loop: false })[0].x).toBeCloseTo(100, 6)
    expect(sampleAnimation(entity, "A", 1500, { loop: false })[0].x).toBeCloseTo(100, 6)
  })

  it("uses the mainline key in force and its own timeline key pair", () => {
    const entity = entityOf({
      mainline: [
        { time: 0, refs: objectRef(0, 0) },
        { time: 300, refs: objectRef(0, 1) },
        { time: 600, refs: objectRef(0, 2) },
      ],
      timelines: [
        timeline(0, "Body", [
          { time: 0, attrs: 'spin="0"', payload: 'x="0"' },
          { time: 300, attrs: 'spin="0"', payload: 'x="30"' },
          { time: 600, attrs: 'spin="0"', payload: 'x="90"' },
        ]),
      ],
    })
    // at 299 the first key is in force (0 -> 30), at 300 the second (30 -> 90)
    expect(sampleAnimation(entity, "A", 299)[0].x).toBeCloseTo(29.9, 6)
    expect(sampleAnimation(entity, "A", 300)[0].x).toBeCloseTo(30, 6)
    expect(sampleAnimation(entity, "A", 450)[0].x).toBeCloseTo(60, 6)
  })

  it("swaps the image at the key, not between keys (face expressions)", () => {
    const entity = entityOf({
      mainline: [
        { time: 0, refs: objectRef(0, 0) },
        { time: 900, refs: objectRef(0, 1) },
      ],
      timelines: [
        `<timeline id="0" name="Face_01">
          <key id="0" time="0" spin="0"><object folder="0" file="0"/></key>
          <key id="1" time="900" spin="0"><object folder="0" file="1"/></key>
        </timeline>`,
      ],
    })
    expect(sampleAnimation(entity, "A", 600)[0].file.name).toBe("Body.png")
    expect(sampleAnimation(entity, "A", 900)[0].file.name).toBe("Alt.png")
    expect(sampleAnimation(entity, "A", 950)[0].file.name).toBe("Alt.png")
  })

  it("interpolates alpha and scale linearly", () => {
    const entity = entityOf({
      mainline: [
        { time: 0, refs: objectRef(0, 0) },
        { time: 500, refs: objectRef(0, 1) },
      ],
      timelines: [
        timeline(0, "Body", [
          { time: 0, attrs: 'spin="0"', payload: 'a="1" scale_x="1" scale_y="2"' },
          { time: 500, attrs: 'spin="0"', payload: 'a="0.5" scale_x="3" scale_y="2"' },
        ]),
      ],
    })
    const [sample] = sampleAnimation(entity, "A", 250)
    expect(sample.alpha).toBeCloseTo(0.75, 6)
    expect(sample.scaleX).toBeCloseTo(2, 6)
    expect(sample.scaleY).toBeCloseTo(2, 6)
  })
})

describe("sampleAnimation: angle and spin", () => {
  function spinner(from: number, to: number, spin: number) {
    return entityOf({
      mainline: [
        { time: 0, refs: objectRef(0, 0) },
        { time: 500, refs: objectRef(0, 1) },
      ],
      timelines: [
        timeline(0, "Body", [
          { time: 0, attrs: `spin="${spin}"`, payload: `angle="${from}"` },
          { time: 500, attrs: 'spin="1"', payload: `angle="${to}"` },
        ]),
      ],
    })
  }

  it("converts Spriter degrees (counter-clockwise) to clockwise radians", () => {
    const [sample] = sampleAnimation(spinner(90, 90, 0), "A", 0)
    expect(sample.angle).toBeCloseTo(-Math.PI / 2, 10)
  })

  it("spin 1 turns counter-clockwise: 350 -> 10 passes through 360", () => {
    expect(sampleAnimation(spinner(350, 10, 1), "A", 250)[0].angle).toBeCloseTo(-360 * DEG, 8)
  })

  it("spin -1 turns clockwise: 10 -> 350 passes through 0", () => {
    expect(sampleAnimation(spinner(10, 350, -1), "A", 250)[0].angle).toBeCloseTo(0, 8)
  })

  it("spin 0 keeps the first key's angle until the next key", () => {
    expect(sampleAnimation(spinner(10, 200, 0), "A", 250)[0].angle).toBeCloseTo(-10 * DEG, 8)
  })

  it("spin 1 with a plain increase interpolates the short way up", () => {
    expect(sampleAnimation(spinner(10, 20, 1), "A", 250)[0].angle).toBeCloseTo(-15 * DEG, 8)
  })
})

describe("sampleAnimation: bone hierarchy", () => {
  function hierarchy(parentPayload: string, childPayload: string, objectPayload: string) {
    return entityOf({
      mainline: [
        {
          time: 0,
          refs:
            `<bone_ref id="0" timeline="1" key="0"/>` +
            `<bone_ref id="1" parent="0" timeline="2" key="0"/>` +
            objectRef(0, 0, 'parent="1"'),
        },
      ],
      timelines: [
        timeline(0, "Body", [{ time: 0, payload: objectPayload }]),
        timeline(1, "bone_000", [{ time: 0, payload: parentPayload }], "bone"),
        timeline(2, "bone_001", [{ time: 0, payload: childPayload }], "bone"),
      ],
    })
  }

  it("composes position, angle and scale through two bones", () => {
    const entity = hierarchy(
      'x="10" y="0" angle="90" scale_x="2" scale_y="2"',
      'x="5" y="0" angle="30"',
      'x="1" y="0"'
    )
    const [sample] = sampleAnimation(entity, "A", 0)
    // child bone: (10, 0) + R(90) * (5 * 2, 0) = (10, 10), angle 120, scale 2
    // object: (10, 10) + R(120) * (1 * 2, 0) = (9, 10 + sqrt(3))
    expect(sample.x).toBeCloseTo(9, 6)
    expect(sample.y).toBeCloseTo(-(10 + Math.sqrt(3)), 6)
    expect(sample.angle).toBeCloseTo(-120 * DEG, 8)
    expect(sample.scaleX).toBeCloseTo(2, 8)
    expect(sample.scaleY).toBeCloseTo(2, 8)
  })

  it("a negative parent scale mirrors the angle", () => {
    const entity = hierarchy('scale_x="-1"', 'x="5" angle="0"', 'angle="30"')
    const [sample] = sampleAnimation(entity, "A", 0)
    // mirrored parent: angles subtract (0 - 0 - 30 = -30 in Spriter degrees)
    expect(sample.angle).toBeCloseTo(30 * DEG, 8)
    // the child bone sits at (-5, 0)
    expect(sample.x).toBeCloseTo(-5, 6)
    expect(sample.scaleX).toBeCloseTo(-1, 8)
  })

  it("multiplies alpha down the chain", () => {
    const entity = hierarchy('a="0.5"', 'a="0.8"', 'a="0.5"')
    expect(sampleAnimation(entity, "A", 0)[0].alpha).toBeCloseTo(0.2, 8)
  })

  it("reports the bone chain from the direct parent upward", () => {
    const entity = hierarchy('x="1"', 'x="1"', "")
    expect(sampleAnimation(entity, "A", 0)[0].boneChain).toEqual([1, 0])
  })

  // Feature 017 T046 (R19.2): the bake needs each slot's bone frame (the parent bone's world
  // transform) and the object's own transform inside it, both in screen convention.
  it("exposes the parent bone's world transform and the object's local transform", () => {
    const entity = hierarchy(
      'x="10" y="0" angle="90" scale_x="2" scale_y="2"',
      'x="5" y="0" angle="30"',
      'x="1" y="2" angle="10" scale_x="0.5" a="0.5"'
    )
    const [sample] = sampleAnimation(entity, "A", 0)
    // child bone world: (10, 10), angle 120 CCW, scale 2 -> screen y -10, angle -120 deg
    expect(sample.parent).not.toBeNull()
    expect(sample.parent?.x).toBeCloseTo(10, 6)
    expect(sample.parent?.y).toBeCloseTo(-10, 6)
    expect(sample.parent?.angle).toBeCloseTo(-120 * DEG, 8)
    expect(sample.parent?.scaleX).toBeCloseTo(2, 8)
    expect(sample.parent?.scaleY).toBeCloseTo(2, 8)
    // local: as keyed, converted to screen convention
    expect(sample.local.x).toBeCloseTo(1, 8)
    expect(sample.local.y).toBeCloseTo(-2, 8)
    expect(sample.local.angle).toBeCloseTo(-10 * DEG, 8)
    expect(sample.local.scaleX).toBeCloseTo(0.5, 8)
    expect(sample.local.alpha).toBeCloseTo(0.5, 8)
  })

  it("has no parent frame for an object without a parent bone; local is then its world transform", () => {
    const entity = entityOf({
      mainline: [{ time: 0, refs: objectRef(0, 0) }],
      timelines: [timeline(0, "Body", [{ time: 0, payload: 'x="3" y="4"' }])],
    })
    const [sample] = sampleAnimation(entity, "A", 0)
    expect(sample.parent).toBeNull()
    expect(sample.local).toMatchObject({ x: 3, y: -4 })
  })

  it("an object without a parent is in world space and has an empty chain", () => {
    const entity = entityOf({
      mainline: [{ time: 0, refs: objectRef(0, 0) }],
      timelines: [timeline(0, "Body", [{ time: 0, payload: 'x="3" y="4" angle="90"' }])],
    })
    const [sample] = sampleAnimation(entity, "A", 0)
    expect(sample).toMatchObject({ x: 3, y: -4, boneChain: [] })
    expect(sample.angle).toBeCloseTo(-Math.PI / 2, 10)
  })
})

describe("sampleAnimation: objects", () => {
  it("returns the objects in z order with the file and its pivot", () => {
    const entity = entityOf({
      mainline: [
        {
          time: 0,
          refs: objectRef(0, 0, "", 5, 0) + objectRef(1, 0, "", 2, 1) + objectRef(2, 0, "", 9, 2),
        },
      ],
      timelines: [
        timeline(0, "Front", [{ time: 0, payload: "" }]),
        timeline(1, "Back", [{ time: 0, payload: "" }]),
        `<timeline id="2" name="Sword"><key id="0"><object folder="0" file="2"/></key></timeline>`,
      ],
    })
    const samples = sampleAnimation(entity, "A", 0)
    expect(samples.map((sample) => sample.timeline)).toEqual(["Back", "Front", "Sword"])
    expect(samples.map((sample) => sample.z)).toEqual([2, 5, 9])
    const sword = samples[2]
    expect(sword.file).toMatchObject({ name: "Blade.png", width: 400, height: 128 })
    // raw Spriter pivot: (0, 1) = top-left; the bake converts it to screen convention
    expect(sword.pivotX).toBe(0)
    expect(sword.pivotY).toBe(1)
  })

  it("an object's own pivot overrides the file's", () => {
    const entity = entityOf({
      mainline: [{ time: 0, refs: objectRef(0, 0) }],
      timelines: [timeline(0, "Body", [{ time: 0, payload: 'pivot_x="0.1" pivot_y="0.2"' }])],
    })
    const [sample] = sampleAnimation(entity, "A", 0)
    expect(sample.pivotX).toBeCloseTo(0.1, 10)
    expect(sample.pivotY).toBeCloseTo(0.2, 10)
  })

  it("throws for an unknown animation", () => {
    expect(() => sampleAnimation(twoKeyMover(), "Nope", 0)).toThrow(/Nope/)
  })
})
