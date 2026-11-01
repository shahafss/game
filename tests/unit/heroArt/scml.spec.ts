import { describe, it, expect } from "vitest"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { parseScml, parseXml } from "../../../scripts/hero-art/scml.ts"

// Feature 017 (T004): the Spriter .scml reader. The fixture is hand-written, not a pack file.

const miniScml = readFileSync(join(process.cwd(), "tests/unit/heroArt/fixtures/mini.scml"), "utf8")

describe("parseXml (attribute-only tokenizer)", () => {
  it("reads nested, self-closing, commented and declared elements", () => {
    const root = parseXml(
      `<?xml version="1.0"?>\n<!-- note -->\n<a x="1" y='two'><b/><c z="&lt;&amp;&quot;"><d/></c></a>`
    )
    expect(root.name).toBe("a")
    expect(root.attrs).toEqual({ x: "1", y: "two" })
    expect(root.children.map((child) => child.name)).toEqual(["b", "c"])
    expect(root.children[1].attrs.z).toBe('<&"')
    expect(root.children[1].children[0].name).toBe("d")
  })

  it("throws with the line number on a mismatched closing tag", () => {
    expect(() => parseXml("<a>\n<b>\n</a>")).toThrow(/line 3/)
  })

  it("throws with the line number on an unclosed element", () => {
    expect(() => parseXml("<a>\n<b/>\n")).toThrow(/line 1/)
  })

  it("throws with the line number on an unquoted attribute value", () => {
    expect(() => parseXml("<a>\n\n<b x=1/></a>")).toThrow(/line 3/)
  })

  it("throws with the line number on a tag that never ends", () => {
    expect(() => parseXml('<a>\n<b x="1"')).toThrow(/line 2/)
  })
})

describe("parseScml (mini fixture)", () => {
  const document = parseScml(miniScml)

  it("reads the folders and their files", () => {
    expect(document.folders).toHaveLength(2)
    expect(document.folders[0].files[0]).toEqual({
      id: 0,
      name: "Body.png",
      width: 400,
      height: 300,
      pivotX: 0.5,
      pivotY: 0.5,
    })
    expect(document.folders[0].files[1]).toMatchObject({ name: "Blade.png", pivotX: 0, pivotY: 1 })
    expect(document.folders[1].name).toBe("clothes")
    expect(document.folders[1].files[0]).toMatchObject({
      name: "clothes/Hat.png",
      width: 500,
      height: 250,
      pivotX: 0.25,
      pivotY: 0.75,
    })
  })

  it("reads one entity with two animations (gline ignored)", () => {
    expect(document.entities).toHaveLength(1)
    const entity = document.entities[0]
    expect(entity.name).toBe("Tester")
    expect(entity.folders).toBe(document.folders)
    expect(entity.animations.map((animation) => animation.name)).toEqual(["Idle", "Walk"])
    expect(entity.animations[0]).toMatchObject({ length: 1000, interval: 33, looping: true })
    expect(entity.animations[1]).toMatchObject({ length: 500, interval: 33, looping: false })
  })

  it("reads the mainline keys with their refs", () => {
    const idle = document.entities[0].animations[0]
    expect(idle.mainlineKeys).toHaveLength(2)
    const first = idle.mainlineKeys[0]
    expect(first.time).toBe(0)
    expect(first.curve).toEqual({ type: "linear", c1: 0, c2: 0, c3: 0, c4: 0 })
    expect(first.boneRefs).toEqual([
      { id: 0, parent: null, timeline: 2, key: 0 },
      { id: 1, parent: 0, timeline: 3, key: 0 },
    ])
    expect(first.objectRefs).toEqual([
      { id: 0, parent: 0, timeline: 0, key: 0, zIndex: 1 },
      { id: 1, parent: 1, timeline: 1, key: 0, zIndex: 0 },
    ])
    const second = idle.mainlineKeys[1]
    expect(second.time).toBe(500)
    expect(second.curve).toEqual({ type: "bezier", c1: 0.5, c2: 0.25, c3: 0.75, c4: 1 })
  })

  it("reads the timelines with Spriter defaults", () => {
    const idle = document.entities[0].animations[0]
    const body = idle.timelines[0]
    expect(body).toMatchObject({ id: 0, name: "Body", objectType: "sprite" })
    expect(body.keys).toHaveLength(2)
    expect(body.keys[0]).toMatchObject({
      time: 0,
      spin: 0,
      folder: 0,
      file: 0,
      x: 10.5,
      y: -2,
      angle: 270,
      scaleX: 1,
      scaleY: 1,
      alpha: 1,
    })
    expect(body.keys[0].curve.type).toBe("linear")
    expect(body.keys[0].pivotX).toBeNull()
    expect(body.keys[1]).toMatchObject({
      time: 500,
      spin: -1,
      x: 12,
      angle: 90,
      scaleX: -1,
      scaleY: 2,
      alpha: 0.5,
      pivotX: 0.1,
      pivotY: 0.2,
    })
    expect(body.keys[1].curve.type).toBe("instant")
  })

  it("defaults spin to 1 and every transform attribute to the Spriter default", () => {
    const hat = document.entities[0].animations[0].timelines[1]
    expect(hat.keys[0]).toMatchObject({
      spin: 1,
      time: 0,
      x: 0,
      y: 0,
      angle: 0,
      scaleX: 1,
      scaleY: 1,
      alpha: 1,
      folder: 1,
      file: 0,
    })
    const bone = document.entities[0].animations[0].timelines[3]
    expect(bone.keys[0]).toMatchObject({ x: 0, y: 0, angle: 0, scaleX: 1, scaleY: 1, alpha: 1 })
  })

  it("reads bone timelines and curve parameters", () => {
    const bone = document.entities[0].animations[0].timelines[2]
    expect(bone).toMatchObject({ name: "bone_000", objectType: "bone" })
    expect(bone.keys[0]).toMatchObject({
      x: 5,
      y: 6,
      angle: 45,
      scaleX: 2,
      scaleY: 3,
      alpha: 0.8,
      folder: null,
      file: null,
    })
    expect(bone.keys[0].curve).toEqual({ type: "quadratic", c1: 0.4, c2: 0, c3: 0, c4: 0 })
    expect(bone.keys[1].curve).toEqual({ type: "cubic", c1: 0.1, c2: 0.9, c3: 0, c4: 0 })
    expect(bone.keys[1]).toMatchObject({ x: 7, y: 0 })
  })

  it("rejects an unknown curve type", () => {
    const broken = miniScml.replace('curve_type="instant"', 'curve_type="wobbly"')
    expect(() => parseScml(broken)).toThrow(/wobbly/)
  })

  it("rejects a file that is not a Spriter document", () => {
    expect(() => parseScml("<other/>")).toThrow(/spriter_data/)
  })
})
