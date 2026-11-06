import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type * as Phaser from "phaser"
import type { HeroLooks, HeroRigFile, PartsFile, RigSlot, WeaponArt } from "@/types/heroArt"
import { RUN_ATLAS_KEY, weaponTextureKey } from "@/heroArt/assets"
import type * as FramesModule from "@/heroArt/frames"
import type * as LooksModule from "@/heroArt/looks"
import {
  FIXTURE_ANCHOR,
  FIXTURE_ATLAS_SCALE,
  FIXTURE_RUN_PX_PER_UNIT,
  FIXTURE_SLOTS,
  fakeClipData,
  fakeClips,
  fakeParts,
  fakeRig,
  fakeSkillClips,
} from "../../helpers/heroArtStub"

// Feature 017 T013 (research R10, R11), rewritten at T049 (feature 017: art source change, R19):
// the run hero on the chibi art, with a Phaser fake and the fixture rig and parts file of
// tests/helpers/heroArtStub.ts. One view facing right, mirrored with the facing (R19.4).

vi.mock("@/heroArt/looks", async (importOriginal) => {
  const original = await importOriginal<typeof LooksModule>()
  return { ...original, frameNameFor: vi.fn(original.frameNameFor) }
})

vi.mock("@/heroArt/frames", async (importOriginal) => {
  const original = await importOriginal<typeof FramesModule>()
  return {
    ...original,
    placeSlot: vi.fn(original.placeSlot),
    buildWeaponStill: vi.fn(original.buildWeaponStill),
    setArmPose: vi.fn(original.setArmPose),
  }
})

// tests/setup.ts already loads the run scene (through PhaserBridge) and so HeroRig, looks and
// frames, before the mocks above exist. A fresh module graph makes HeroRig use the spies.
vi.resetModules()
const { HeroRig, readAtlasScale } = await import("@/game/entities/player/HeroRig")
const { RUN_DRAW_SCALE, WEAPON_ART, WEAPON_ARM_POSE } = await import("@/data/heroArt.config")
const framesModule = await import("@/heroArt/frames")
const looksModule = await import("@/heroArt/looks")

const ATLAS_SCALE = FIXTURE_ATLAS_SCALE
const PX_PER_UNIT = FIXTURE_RUN_PX_PER_UNIT
const ANCHOR = FIXTURE_ANCHOR

// ---- Phaser fakes -------------------------------------------------------------------------

class FakeSprite {
  x = 0
  y = 0
  rotation = 0
  scaleX = 1
  scaleY = 1
  alpha = 1
  visible = true
  frameName: string | null = null
  originX = 0.5
  originY = 0.5
  tint: number | null = null
  tintMode: number | null = null
  destroyed = 0
  textureKey: string
  setTexture = vi.fn((key: string) => {
    this.textureKey = key
    return this
  })
  setPosition = vi.fn((x: number, y: number) => {
    this.x = x
    this.y = y
    return this
  })
  setRotation = vi.fn((rotation: number) => {
    this.rotation = rotation
    return this
  })
  setScale = vi.fn((scaleX: number, scaleY: number) => {
    this.scaleX = scaleX
    this.scaleY = scaleY
    return this
  })
  setAlpha = vi.fn((alpha: number) => {
    this.alpha = alpha
    return this
  })
  setVisible = vi.fn((visible: boolean) => {
    this.visible = visible
    return this
  })
  setFrame = vi.fn((name: string) => {
    this.frameName = name
    return this
  })
  setOrigin = vi.fn((originX: number, originY: number) => {
    this.originX = originX
    this.originY = originY
    return this
  })
  setTint = vi.fn((tint: number) => {
    this.tint = tint
    return this
  })
  setTintMode = vi.fn((mode: number) => {
    this.tintMode = mode
    return this
  })
  clearTint = vi.fn(() => {
    this.tint = null
    this.tintMode = null
    return this
  })
  destroy = vi.fn(() => {
    this.destroyed++
  })

  constructor(textureKey: string) {
    this.textureKey = textureKey
  }
}

class FakeContainer {
  list: unknown[] = []
  visible = true
  /** Written by setLift (feature 027). */
  y = 0
  size: [number, number] | null = null
  destroyed = 0
  /** How often scaleX was assigned (the facing mirror writes it only on a change). */
  scaleXWrites = 0
  private scaleXValue = 1
  get scaleX(): number {
    return this.scaleXValue
  }
  set scaleX(value: number) {
    this.scaleXWrites++
    this.scaleXValue = value
  }
  add = vi.fn((child: unknown) => {
    this.list.push(child)
    return this
  })
  setSize = vi.fn((width: number, height: number) => {
    this.size = [width, height]
    return this
  })
  setVisible = vi.fn((visible: boolean) => {
    this.visible = visible
    return this
  })
  destroy = vi.fn(() => {
    this.destroyed++
  })
}

const createScene = () => {
  const sprites: FakeSprite[] = []
  const containers: FakeContainer[] = []
  const scene = {
    add: {
      sprite: vi.fn((_x: number, _y: number, key: string) => {
        const sprite = new FakeSprite(key)
        sprites.push(sprite)
        return sprite
      }),
      container: vi.fn(() => {
        const container = new FakeContainer()
        containers.push(container)
        return container
      }),
    },
  } as unknown as Phaser.Scene
  return { scene, sprites, containers }
}

// ---- Helpers --------------------------------------------------------------------------------

const looksWith = (patch: Partial<HeroLooks>): HeroLooks => ({
  weapon: null,
  helmet: null,
  armor: null,
  gloves: null,
  boots: null,
  ...patch,
})

interface Subject {
  rig: InstanceType<typeof HeroRig>
  container: FakeContainer
  sprites: FakeSprite[]
  containers: FakeContainer[]
  rigFile: HeroRigFile
  parts: PartsFile
  slotSprites: FakeSprite[]
  copySprites: FakeSprite[]
  weapon: FakeSprite
  partsContainer: FakeContainer
  glowCopy: FakeContainer
  spriteOf: (slot: RigSlot) => FakeSprite
}

interface BuildOptions {
  heroId?: "warrior" | "archer" | "mage"
  swing?: ConstructorParameters<typeof HeroRig>[6]
  rigFile?: HeroRigFile
  parts?: PartsFile
}

const build = (options: BuildOptions = {}): Subject => {
  const heroId = options.heroId ?? "warrior"
  const { scene, sprites, containers } = createScene()
  const container = new FakeContainer()
  const rigFile = options.rigFile ?? fakeRig(heroId)
  const parts = options.parts ?? fakeParts()
  const rig = new HeroRig(
    scene,
    container as unknown as Phaser.GameObjects.Container,
    heroId,
    rigFile,
    parts,
    ATLAS_SCALE,
    options.swing
  )
  // creation order: glowCopy container, 3 copies, parts container, 9 slots, weapon
  const [glowCopy, partsContainer] = containers
  const copySprites = sprites.slice(0, 3)
  const slotSprites = sprites.slice(3, 3 + FIXTURE_SLOTS.length)
  const weapon = sprites[sprites.length - 1]
  return {
    rig,
    container,
    sprites,
    containers,
    rigFile,
    parts,
    slotSprites,
    copySprites,
    weapon,
    partsContainer,
    glowCopy,
    spriteOf: (slot) => slotSprites[FIXTURE_SLOTS.indexOf(slot)],
  }
}

const frameNameForMock = looksModule.frameNameFor as unknown as ReturnType<typeof vi.fn>
const placeSlotMock = framesModule.placeSlot as unknown as ReturnType<typeof vi.fn>
const buildWeaponStillMock = framesModule.buildWeaponStill as unknown as ReturnType<typeof vi.fn>
const setArmPoseMock = framesModule.setArmPose as unknown as ReturnType<typeof vi.fn>

// The shipped arm poses are tuned by eye (R19.13), so these tests start from the zero pose and
// set the pose they need themselves; the shipped values are restored after each test.
const shippedArmPose = {
  sword: { ...WEAPON_ARM_POSE.sword },
  bow: { ...WEAPON_ARM_POSE.bow },
  staff: { ...WEAPON_ARM_POSE.staff },
}

beforeEach(() => {
  placeSlotMock.mockClear()
  buildWeaponStillMock.mockClear()
  setArmPoseMock.mockClear()
  for (const weapon of ["sword", "bow", "staff"] as const) {
    WEAPON_ARM_POSE[weapon] = { dx: 0, dy: 0, angle: 0 }
  }
})

afterEach(() => {
  for (const weapon of ["sword", "bow", "staff"] as const) {
    WEAPON_ARM_POSE[weapon] = { ...shippedArmPose[weapon] }
  }
})

// ---- Construction ---------------------------------------------------------------------------

describe("HeroRig construction", () => {
  // feature 017: T052 check, R19.10: the glow copy was added before the parts, so the hero hid its
  // outline; it is added after them now (above every hero part)
  // feature 017: T056 re-check, R19.11: the armor outline copy moved into the parts container (it
  // sits below the Head and Face); the Player container holds only the parts.
  it("adds one child container holding the nine slot sprites, the armor glow copy and the weapon, all on the run atlas", () => {
    const subject = build()

    expect(subject.container.list).toEqual([subject.partsContainer])
    expect(subject.slotSprites).toHaveLength(9)
    expect(subject.partsContainer.list).toHaveLength(11)
    expect(subject.partsContainer.list).toContain(subject.glowCopy)
    expect(subject.partsContainer.list).toContain(subject.weapon)
    for (const sprite of [...subject.slotSprites, subject.weapon, ...subject.copySprites]) {
      expect(sprite.textureKey).toBe(RUN_ATLAS_KEY)
    }
    expect(subject.rig.weaponSprite).toBe(subject.weapon)
    expect(subject.rig.armorGlowCopy).toBe(subject.glowCopy)
  })

  it("holds three copy sprites (Body and both arms) in the glow copy and keeps it hidden", () => {
    const subject = build()

    expect(subject.glowCopy.list).toEqual(subject.copySprites)
    expect(subject.glowCopy.visible).toBe(false)
  })

  it("sizes the glow copy symmetrically about its origin from armorBounds, before any filter", () => {
    const subject = build()

    // width: 2 * max(|-10|, |40|) * pxPerUnit + 2 * 10; height: 2 * max(|-5|, |60|) * pxPerUnit + 2 * 10
    const [width, height] = subject.glowCopy.size as [number, number]
    expect(width).toBeCloseTo(2 * 40 * PX_PER_UNIT + 20, 6)
    expect(height).toBeCloseTo(2 * 60 * PX_PER_UNIT + 20, 6)
  })

  it("has a weaponBaseScale getter that follows the weapon type, never the swing", () => {
    const swing = { x: 0, y: 0, rotation: 0, scaleMul: 1 }
    const subject = build({ swing })
    subject.rig.setLooks(looksWith({ weapon: "bow" }))
    expect(subject.rig.weaponBaseScale).toBe(WEAPON_ART.bow.heightPx / 256)

    subject.rig.setMovement(1, 0)
    swing.scaleMul = 3
    subject.rig.update(16)
    subject.rig.update(300)
    expect(subject.rig.weaponBaseScale).toBe(WEAPON_ART.bow.heightPx / 256)

    subject.rig.setLooks(looksWith({ weapon: "staff" }))
    expect(subject.rig.weaponBaseScale).toBe(WEAPON_ART.staff.heightPx / 256)
  })

  it("rejects an unknown hero", () => {
    const { scene } = createScene()
    expect(
      () =>
        new HeroRig(
          scene,
          new FakeContainer() as unknown as Phaser.GameObjects.Container,
          "ranger",
          fakeRig("warrior"),
          fakeParts(),
          ATLAS_SCALE
        )
    ).toThrow(/ranger/)
  })
})

// ---- Placement ------------------------------------------------------------------------------

describe("HeroRig placement (units)", () => {
  it("starts in Idle and puts each part at (composed pivot point - anchor) x pxPerUnit, scale x drawScale", () => {
    const subject = build()

    subject.rig.update(0)

    const body = subject.spriteOf("Body")
    // feature 017: T052 check, R19.10: the Warrior's empty armor slot is the barbarian's bare body
    expect(body.frameName).toBe("barbarian/Body")
    // slot 0: bone frame x = anchor + 10, y = anchor - 20, identity placement
    expect(body.x).toBeCloseTo(10 * PX_PER_UNIT, 6)
    expect(body.y).toBeCloseTo(-20 * PX_PER_UNIT, 6)
    expect(body.rotation).toBeCloseTo(0, 6)
    expect(body.scaleX).toBeCloseTo(2 * RUN_DRAW_SCALE, 6)
    expect(body.scaleY).toBeCloseTo(3 * RUN_DRAW_SCALE, 6)
    expect(body.alpha).toBeCloseTo(0.5, 6)
    expect(body.visible).toBe(true)
    const rightHand = subject.spriteOf("Right_Hand")
    expect(rightHand.x).toBeCloseTo(70 * PX_PER_UNIT, 6)
    expect(rightHand.rotation).toBeCloseTo(0.6, 6)
  })

  it("composes the bone frame with the look's placement (offset, angle, scale)", () => {
    const parts = fakeParts()
    // the Warrior's empty helmet slot shows the barbarian's bare head (T063)
    const headPlacement = parts.barbarian.Head
    if (!headPlacement) throw new Error("fixture has no Head placement")
    Object.assign(headPlacement, { x: 5, y: 7, angle: 0.5, scaleX: 1.5, scaleY: 0.5 })
    const subject = build({ parts })

    subject.rig.update(0)

    // Head is slot 1: bone (anchor + 20, anchor - 40), angle 0.1, scale (2, 3)
    const head = subject.spriteOf("Head")
    const localX = 5 * 2
    const localY = 7 * 3
    const rigX = ANCHOR.x + 20 + localX * Math.cos(0.1) - localY * Math.sin(0.1)
    const rigY = ANCHOR.y - 40 + localX * Math.sin(0.1) + localY * Math.cos(0.1)
    expect(head.x).toBeCloseTo((rigX - ANCHOR.x) * PX_PER_UNIT, 6)
    expect(head.y).toBeCloseTo((rigY - ANCHOR.y) * PX_PER_UNIT, 6)
    expect(head.rotation).toBeCloseTo(0.1 + 0.5, 6)
    expect(head.scaleX).toBeCloseTo(2 * 1.5 * RUN_DRAW_SCALE, 6)
    expect(head.scaleY).toBeCloseTo(3 * 0.5 * RUN_DRAW_SCALE, 6)
  })

  it("sets every slot sprite's origin to its placement pivot, not Phaser's default 0.5 (plan review C1)", () => {
    const subject = build()
    // feature 017: T052 check, R19.10: the empty armor slot is the barbarian now, so equip
    // knight1's armor to see its (0, 0) pivot
    subject.rig.setLooks(looksWith({ armor: "knight1" }))

    subject.rig.setLooks(looksWith({ armor: "knight1", helmet: "knight1" }))

    // knight1's Body has the (0, 0) pivot of the real packs; Head is (0, 1/20)
    expect(subject.spriteOf("Body").setOrigin).toHaveBeenLastCalledWith(0, 0)
    expect(subject.spriteOf("Body").originX).toBe(0)
    expect(subject.spriteOf("Body").originY).toBe(0)
    expect(subject.spriteOf("Head").originX).toBe(0)
    expect(subject.spriteOf("Head").originY).toBeCloseTo(0.05, 9)
  })

  it("uses the equipped look's frame, placement and origin, and the base look for an empty slot", () => {
    const subject = build({ heroId: "archer" })

    subject.rig.setLooks(looksWith({ armor: "knight2" }))
    subject.rig.update(0)

    expect(subject.spriteOf("Body").frameName).toBe("knight2/Body")
    expect(subject.spriteOf("Body").originX).toBeCloseTo(0.1, 9)
    expect(subject.spriteOf("Left_Arm").frameName).toBe("knight2/Left_Arm")
    // an empty helmet slot: the archer's bare head (T063), with its own placement (index 10)
    expect(subject.spriteOf("Head").frameName).toBe("archerGuy/Head")
    expect(subject.spriteOf("Head").originX).toBeCloseTo(1, 9)
    // an empty gloves and boots slot: the archer's base look, not nothing
    expect(subject.spriteOf("Left_Hand").frameName).toBe("archer1/Left_Hand")
    expect(subject.spriteOf("Right_Leg").frameName).toBe("archer1/Right_Leg")
    expect(subject.spriteOf("Head").visible).toBe(true)
  })

  it("takes the placement of the equipped look for the transform too", () => {
    const parts = fakeParts()
    const knightBody = parts.knight2.Body
    if (!knightBody) throw new Error("fixture has no Body placement")
    knightBody.x = 10
    const subject = build({ parts })

    subject.rig.setLooks(looksWith({ armor: "knight2" }))
    subject.rig.update(0)

    // Body: bone x = anchor + 10 (angle 0, scaleX 2), local x 10 -> + 20
    expect(subject.spriteOf("Body").x).toBeCloseTo((10 + 20) * PX_PER_UNIT, 6)
  })

  // Feature 017 T053 (R19.10, spec Clarifications "Phase C, T052"): the bare body.
  it("draws the hero's bare body in Body, Left_Arm and Right_Arm when no armor is equipped", () => {
    const expected = {
      warrior: ["barbarian", 9],
      archer: ["archer3", 5],
      mage: ["shaman1", 6],
    } as const
    for (const heroId of ["warrior", "archer", "mage"] as const) {
      const subject = build({ heroId })
      subject.rig.update(0)
      const [character, characterIndex] = expected[heroId]
      for (const slot of ["Body", "Left_Arm", "Right_Arm"] as const) {
        const sprite = subject.spriteOf(slot)
        expect(sprite.frameName).toBe(`${character}/${slot}`)
        // the bare look's own placement: its pivot is the fixture's pivot of that character
        expect(sprite.originX).toBeCloseTo(characterIndex / 10, 9)
        expect(sprite.originY).toBeCloseTo(FIXTURE_SLOTS.indexOf(slot) / 20, 9)
        expect(sprite.visible).toBe(true)
      }
      // the other empty slots keep the base look (the Head is the bare head, T063)
      expect(subject.spriteOf("Left_Leg").frameName).toBe(`${subject.rigFile.baseLook}/Left_Leg`)
    }
  })

  it("places the bare body with the bare look's placement offset, and swaps to the armor and back", () => {
    const parts = fakeParts()
    const bareBody = parts.barbarian.Body
    if (!bareBody) throw new Error("fixture has no barbarian Body placement")
    bareBody.x = 10
    const subject = build({ parts })

    subject.rig.update(0)
    // Body: bone x = anchor + 10 (scaleX 2), local x 10 -> + 20
    expect(subject.spriteOf("Body").x).toBeCloseTo((10 + 20) * PX_PER_UNIT, 6)

    subject.rig.setLooks(looksWith({ armor: "knight2" }))
    subject.rig.update(0)
    expect(subject.spriteOf("Body").frameName).toBe("knight2/Body")
    expect(subject.spriteOf("Body").x).toBeCloseTo(10 * PX_PER_UNIT, 6)

    subject.rig.setLooks(looksWith({}))
    subject.rig.update(0)
    expect(subject.spriteOf("Body").frameName).toBe("barbarian/Body")
    expect(subject.spriteOf("Body").x).toBeCloseTo((10 + 20) * PX_PER_UNIT, 6)
  })

  it("hides the Face of a helmet look without faces (knight3) and shows it again for another", () => {
    const subject = build()

    subject.rig.setLooks(looksWith({ helmet: "knight3" }))
    subject.rig.update(0)
    expect(subject.spriteOf("Head").frameName).toBe("knight3/Head")
    expect(subject.spriteOf("Face").visible).toBe(false)

    subject.rig.setLooks(looksWith({ helmet: "knight2" }))
    subject.rig.update(0)
    expect(subject.spriteOf("Face").visible).toBe(true)
    // the face is the hero's own under any helmet (T063)
    expect(subject.spriteOf("Face").frameName).toBe("barbarian/Face_01")
  })

  it("hides slots whose order is -1", () => {
    const rigFile = fakeRig("warrior", {
      clips: fakeClips((_frame, slot) => (slot === 0 ? -1 : slot)),
    })
    const subject = build({ rigFile })

    subject.rig.update(0)

    expect(subject.spriteOf("Body").visible).toBe(false)
    expect(subject.spriteOf("Right_Hand").visible).toBe(true)
  })
})

describe("HeroRig face", () => {
  // Feature 017 T063 (R19.13): the face is the hero's own, whatever the helmet.
  it("follows the clip's face value through the hero's face look's Face_0n image", () => {
    const subject = build()

    subject.rig.update(0)
    expect(subject.spriteOf("Face").frameName).toBe("barbarian/Face_01")

    subject.rig.update(100)
    expect(subject.spriteOf("Face").frameName).toBe("barbarian/Face_02")
  })

  it("takes the face from the hero's face look, never from the helmet", () => {
    const expected = { warrior: "barbarian", archer: "archerGuy", mage: "magician2" } as const
    for (const heroId of ["warrior", "archer", "mage"] as const) {
      for (const helmet of [null, "knight1", "knight2", "archer3", "shaman2"] as const) {
        const subject = build({ heroId })
        subject.rig.setLooks(looksWith({ helmet }))
        subject.rig.update(100)
        expect(subject.spriteOf("Face").frameName).toBe(`${expected[heroId]}/Face_02`)
        expect(subject.spriteOf("Head").frameName).toBe(`${helmet ?? expected[heroId]}/Head`)
      }
    }
  })

  it("swapping the helmet leaves the Face frame, origin and position unchanged", () => {
    const subject = build({ heroId: "mage" })
    subject.rig.update(0)
    const face = subject.spriteOf("Face")
    const before = {
      frame: face.frameName,
      x: face.x,
      y: face.y,
      originX: face.originX,
      originY: face.originY,
      rotation: face.rotation,
    }
    // magician2 is fixture index 11
    expect(before.frame).toBe("magician2/Face_01")
    expect(before.originX).toBeCloseTo(1.1, 9)

    for (const helmet of ["knight1", "archer2", "shaman3", null] as const) {
      subject.rig.setLooks(looksWith({ helmet }))
      subject.rig.update(0)
      expect({
        frame: face.frameName,
        x: face.x,
        y: face.y,
        originX: face.originX,
        originY: face.originY,
        rotation: face.rotation,
      }).toEqual(before)
    }
  })

  it("blinks with the hero's face look under any helmet", () => {
    const rigFile = fakeRig("archer")
    const subject = build({ heroId: "archer", rigFile })
    subject.rig.setLooks(looksWith({ helmet: "shaman2" }))
    // Idle's face runs 1 then 2 (the blink); the face character stays archerGuy
    subject.rig.update(0)
    expect(subject.spriteOf("Face").frameName).toBe("archerGuy/Face_01")
    subject.rig.update(100)
    expect(subject.spriteOf("Face").frameName).toBe("archerGuy/Face_02")
  })

  it("hides the Face when the clip's face is 0", () => {
    const clips = fakeClips()
    clips.Idle = fakeClipData({ frames: 2, durationMs: 200, loop: true, face: [0, 0] })
    const subject = build({ rigFile: fakeRig("warrior", { clips }) })

    subject.rig.update(0)

    expect(subject.spriteOf("Face").visible).toBe(false)
  })
})

// ---- Movement and facing ----------------------------------------------------------------------

describe("HeroRig movement", () => {
  it("plays the locomotion clip when moving and Idle when still", () => {
    const subject = build()
    // Idle has 2 frames over 200 ms; Walk has 4 over 400 ms (LOCOMOTION_CLIP default Walk)
    subject.rig.setMovement(1, 0)
    subject.rig.update(0)
    expect(subject.spriteOf("Body").x).toBeCloseTo(10 * PX_PER_UNIT, 6)
    subject.rig.update(300)
    // frame 3 of Walk: x = anchor + 10 + 3
    expect(subject.spriteOf("Body").x).toBeCloseTo(13 * PX_PER_UNIT, 6)

    // stopping switches back to Idle (2 frames), frame 0
    subject.rig.setMovement(0, 0)
    subject.rig.update(0)
    expect(subject.spriteOf("Body").x).toBeCloseTo(10 * PX_PER_UNIT, 6)
  })

  it("orders only the parts container by the frame's draw order, the weapon always last", () => {
    // reversed: the last slot is at the back
    const rigFile = fakeRig("warrior", {
      clips: fakeClips((_frame, slot) => FIXTURE_SLOTS.length - 1 - slot),
    })
    const subject = build({ rigFile })
    subject.rig.setLooks(looksWith({ weapon: "sword" }))

    subject.rig.update(0)

    // feature 017: T056 re-check, R19.11: the glow copy sits directly below the Face, the lowest
    // of Head and Face in this frame's order
    const expected = [...FIXTURE_SLOTS].reverse().map((slot) => subject.spriteOf(slot))
    expected.splice(expected.indexOf(subject.spriteOf("Face")), 0, subject.glowCopy as never)
    expect(subject.partsContainer.list.slice(0, 10)).toEqual(expected)
    expect(subject.partsContainer.list[10]).toBe(subject.weapon)
    expect(subject.container.list).toEqual([subject.partsContainer])
  })

  it("keeps the weapon sprite the last child of parts after every reorder, in every clip", () => {
    const subject = build()
    subject.rig.setLooks(looksWith({ weapon: "bow" }))
    const lastChild = () => subject.partsContainer.list[subject.partsContainer.list.length - 1]

    subject.rig.update(0)
    expect(lastChild()).toBe(subject.weapon)
    subject.rig.setMovement(1, 0)
    for (let step = 0; step < 8; step++) {
      subject.rig.update(100)
      expect(lastChild()).toBe(subject.weapon)
    }
    subject.rig.playDied()
    for (let step = 0; step < 8; step++) {
      subject.rig.update(100)
      expect(lastChild()).toBe(subject.weapon)
    }
  })

  it("keeps the weapon last when the hero holds none", () => {
    const subject = build()
    subject.rig.update(0)
    // feature 017: T056 re-check, R19.11: the glow copy is a child of the parts now, so the
    // weapon is the 11th child
    expect(subject.partsContainer.list[10]).toBe(subject.weapon)
  })
})

describe("HeroRig facing (R19.4)", () => {
  it("starts facing right and writes no scale at construction or while facing right", () => {
    const subject = build()

    subject.rig.setMovement(1, 0)
    subject.rig.update(0)
    subject.rig.setMovement(0, 0)
    subject.rig.setMovement(0, 1)

    expect(subject.partsContainer.scaleX).toBe(1)
    expect(subject.glowCopy.scaleX).toBe(1)
    expect(subject.partsContainer.scaleXWrites).toBe(0)
    expect(subject.glowCopy.scaleXWrites).toBe(0)
  })

  // feature 017: T056 re-check, R19.11: the glow copy is a child of the parts container now, so
  // the parts container's mirror carries it; mirroring the copy as well would undo it.
  it("mirrors the parts container (and so the glow copy inside it) to -1 when moving left, writing only on the change", () => {
    const subject = build()

    subject.rig.setMovement(-1, 0)
    expect(subject.partsContainer.scaleX).toBe(-1)
    subject.rig.setMovement(-1, 0.3)
    subject.rig.setMovement(-0.5, 0)
    expect(subject.partsContainer.scaleXWrites).toBe(1)

    subject.rig.setMovement(1, 0)
    expect(subject.partsContainer.scaleX).toBe(1)
    expect(subject.partsContainer.scaleXWrites).toBe(2)
    // the copy itself is never scaled: the parent's mirror is its mirror
    expect(subject.glowCopy.scaleX).toBe(1)
    expect(subject.glowCopy.scaleXWrites).toBe(0)
  })

  it("keeps the facing for pure up and down, standing still, and inside the dead zone", () => {
    const subject = build()
    subject.rig.setMovement(-1, 0)

    subject.rig.setMovement(0, 1)
    subject.rig.setMovement(0, -1)
    subject.rig.setMovement(0, 0)
    // |vx| = 0.1 is under 0.2 x hypot(0.1, 1)
    subject.rig.setMovement(0.1, 1)

    expect(subject.partsContainer.scaleX).toBe(-1)
    expect(subject.partsContainer.scaleXWrites).toBe(1)
  })

  it("never touches the Player container: it holds only the parts", () => {
    const subject = build()

    subject.rig.setMovement(-1, 0)

    expect(subject.container.scaleX).toBe(1)
    expect(subject.container.scaleXWrites).toBe(0)
  })

  it("does not rewrite the transforms when only the facing changes", () => {
    const subject = build()
    subject.rig.setMovement(1, 0)
    subject.rig.update(0)
    placeSlotMock.mockClear()

    subject.rig.setMovement(-1, 0)
    subject.rig.update(0)

    expect(placeSlotMock).not.toHaveBeenCalled()
  })

  it("does not mirror the weapon sprite itself: the parts container carries the facing", () => {
    const subject = build()
    subject.rig.setLooks(looksWith({ weapon: "sword" }))
    subject.rig.update(0)
    const scaleBefore = subject.weapon.scaleX

    subject.rig.setMovement(-1, 0)
    subject.rig.update(0)

    expect(subject.weapon.scaleX).toBe(scaleBefore)
  })
})

// ---- Frame-change writes ---------------------------------------------------------------------

describe("HeroRig writes on frame change only", () => {
  it("places the slots through placeSlot once per frame, not on a second update inside the frame", () => {
    const subject = build()
    subject.rig.update(0)
    expect(placeSlotMock).toHaveBeenCalledTimes(9)
    const orderBefore = [...subject.partsContainer.list]

    subject.rig.update(10)
    subject.rig.update(10)

    expect(placeSlotMock).toHaveBeenCalledTimes(9)
    expect(subject.partsContainer.list).toEqual(orderBefore)
  })

  it("writes again when the frame, the clip or the looks change", () => {
    const subject = build()
    subject.rig.update(0)
    expect(placeSlotMock).toHaveBeenCalledTimes(9)

    subject.rig.update(100)
    expect(placeSlotMock).toHaveBeenCalledTimes(18)

    subject.rig.setMovement(1, 0)
    subject.rig.update(0)
    expect(placeSlotMock).toHaveBeenCalledTimes(27)

    subject.rig.setLooks(looksWith({ weapon: "sword" }))
    subject.rig.update(0)
    expect(placeSlotMock).toHaveBeenCalledTimes(36)
  })

  it("writes into one scratch transform, building no object per update", () => {
    const subject = build()
    subject.rig.setLooks(looksWith({ weapon: "bow" }))

    subject.rig.setMovement(1, 0)
    for (let step = 0; step < 40; step++) subject.rig.update(25)

    const outs = new Set(placeSlotMock.mock.calls.map((call) => call[7]))
    expect(outs.size).toBe(1)
  })

  it("never calls frameNameFor inside update", () => {
    const subject = build()
    subject.rig.setLooks(looksWith({ weapon: "bow" }))
    subject.rig.update(0)
    // the spy is wired: setLooks builds the name tables through it
    expect(frameNameForMock).toHaveBeenCalled()
    frameNameForMock.mockClear()

    subject.rig.setMovement(0, 1)
    for (let step = 0; step < 40; step++) subject.rig.update(25)
    subject.rig.setMovement(-1, 0)
    for (let step = 0; step < 40; step++) subject.rig.update(25)
    subject.rig.playDied()
    for (let step = 0; step < 40; step++) subject.rig.update(25)

    expect(frameNameForMock).not.toHaveBeenCalled()
  })

  it("sets a slot's frame only when its name changes", () => {
    const subject = build()
    subject.rig.update(0)
    const body = subject.spriteOf("Body")
    const face = subject.spriteOf("Face")
    const bodyFrames = body.setFrame.mock.calls.length

    subject.rig.update(100)
    subject.rig.update(100)

    expect(body.setFrame.mock.calls.length).toBe(bodyFrames)
    // the Idle face goes Face_01 -> Face_02 -> Face_01
    expect(face.setFrame).toHaveBeenCalledTimes(3)
  })
})

// ---- Died ---------------------------------------------------------------------------------------

describe("HeroRig Died", () => {
  it("switches to Died, returns 500, ignores movement afterwards and holds the end pose", () => {
    const subject = build()
    subject.rig.update(0)

    expect(subject.rig.playDied()).toBe(500)
    subject.rig.setMovement(1, 0)
    subject.rig.update(0)
    // still Died, frame 0: slot 0 x = anchor + 10
    expect(subject.spriteOf("Body").x).toBeCloseTo(10 * PX_PER_UNIT, 6)

    subject.rig.update(5000)
    // end pose, frame 2: x = anchor + 10 + 2
    expect(subject.spriteOf("Body").x).toBeCloseTo(12 * PX_PER_UNIT, 6)
    subject.rig.update(5000)
    expect(subject.spriteOf("Body").x).toBeCloseTo(12 * PX_PER_UNIT, 6)
  })

  it("keeps the facing it had when it died", () => {
    const subject = build()
    subject.rig.setMovement(-1, 0)
    subject.rig.update(0)

    subject.rig.playDied()
    subject.rig.setMovement(1, 0)
    subject.rig.update(100)

    // the copy is mirrored through the parts container it sits in (R19.11)
    expect(subject.partsContainer.scaleX).toBe(-1)
    expect(subject.glowCopy.scaleX).toBe(1)
  })

  // feature 023 T007: the sword slash reads the facing to mirror itself
  it("getFacing is 1 at start, -1 after moving left, kept for a vertical move, 1 after moving right", () => {
    const subject = build()
    expect(subject.rig.getFacing()).toBe(1)

    subject.rig.setMovement(-1, 0)
    expect(subject.rig.getFacing()).toBe(-1)

    subject.rig.setMovement(0, 1)
    expect(subject.rig.getFacing()).toBe(-1)
    subject.rig.setMovement(0, -1)
    expect(subject.rig.getFacing()).toBe(-1)

    subject.rig.setMovement(1, 0)
    expect(subject.rig.getFacing()).toBe(1)
  })

  it("getFacing is unchanged once dying", () => {
    const subject = build()
    subject.rig.setMovement(-1, 0)

    subject.rig.playDied()
    subject.rig.setMovement(1, 0)

    expect(subject.rig.getFacing()).toBe(-1)
  })

  it("starts Died once: a second call returns the length without restarting the clip", () => {
    const subject = build()

    subject.rig.playDied()
    subject.rig.update(400)
    expect(subject.rig.playDied()).toBe(500)
    subject.rig.update(0)

    // frame at 400 ms of 500: floor(400 / 500 x 2) = 1 -> x = anchor + 10 + 1
    expect(subject.spriteOf("Body").x).toBeCloseTo(11 * PX_PER_UNIT, 6)
  })
})

// Feature 027 T010 (research R13; contracts/hero-rig.md "HeroRig"): skill clips, weapon hide, lift.
describe("HeroRig skill clips (feature 027)", () => {
  const skillRig = (heroId: "warrior" | "archer" | "mage" = "warrior"): HeroRigFile =>
    fakeRig(heroId, { clips: { ...fakeClips(), ...fakeSkillClips() } })
  // The Body x tells the clip and the frame apart: anchor + 10 + shift + frame (see fakeSkillClips)
  const bodyX = (subject: Subject): number => subject.spriteOf("Body").x / PX_PER_UNIT
  const rightHandStillArgs = (): unknown[] => {
    const handSlot = FIXTURE_SLOTS.indexOf("Right_Hand")
    const call = placeSlotMock.mock.calls.filter((args) => args[3] === handSlot).at(-1)
    if (!call) throw new Error("placeSlot was not called for the Right_Hand")
    return call
  }

  it("switches to JumpLoop when JumpStart ends and keeps looping until endSkillClip()", () => {
    const subject = build({ rigFile: skillRig() })
    subject.rig.update(0)
    subject.rig.playSkillClip("JumpStart", "JumpLoop")
    subject.rig.update(0)
    expect(bodyX(subject)).toBeCloseTo(110, 6)
    subject.rig.update(150)
    // JumpStart frame 1 of 3 (non-looping: frame = floor(t x 2 / 300))
    expect(bodyX(subject)).toBeCloseTo(111, 6)

    // 300 ms in: JumpStart is over, JumpLoop starts from frame 0
    subject.rig.update(150)
    expect(bodyX(subject)).toBeCloseTo(210, 6)
    // JumpLoop has 4 frames over 400 ms and loops: 1000 ms later it is still JumpLoop
    subject.rig.update(1000)
    expect(bodyX(subject)).toBeGreaterThanOrEqual(210)
    expect(bodyX(subject)).toBeLessThan(214)

    subject.rig.endSkillClip()
    subject.rig.update(0)
    // back to Idle frame 0
    expect(bodyX(subject)).toBeCloseTo(10, 6)
  })

  it("returns to Idle by itself after a Throwing clip with no follow-up", () => {
    const subject = build({ rigFile: skillRig("archer"), heroId: "archer" })
    subject.rig.playSkillClip("Throwing", null)
    subject.rig.update(0)
    expect(bodyX(subject)).toBeCloseTo(310, 6)
    subject.rig.update(299)
    expect(bodyX(subject)).toBeGreaterThanOrEqual(310)
    subject.rig.update(1)
    expect(bodyX(subject)).toBeCloseTo(10, 6)
  })

  it("returns to the locomotion clip the hero moves with, not the one it had at the start", () => {
    const subject = build({ rigFile: skillRig("archer"), heroId: "archer" })
    subject.rig.playSkillClip("Throwing", null)
    subject.rig.update(0)
    // setMovement only records the locomotion choice; the skill clip keeps playing.
    subject.rig.setMovement(1, 0)
    subject.rig.update(0)
    expect(bodyX(subject)).toBeCloseTo(310, 6)
    subject.rig.update(300) // runs the clip out
    subject.rig.update(250)
    // Final frame: Walk frame 2, not Idle.
    expect(bodyX(subject)).toBeCloseTo(12, 6)
  })

  it("keeps the facing rule while a skill clip plays", () => {
    const subject = build({ rigFile: skillRig() })
    subject.rig.playSkillClip("JumpStart", "JumpLoop")
    subject.rig.setMovement(-1, 0)
    expect(subject.rig.getFacing()).toBe(-1)
    expect(subject.partsContainer.scaleX).toBe(-1)
  })

  it("ends a skill clip when the hero dies, and ignores skill clips after that", () => {
    const subject = build({ rigFile: skillRig() })
    subject.rig.playSkillClip("JumpStart", "JumpLoop")
    subject.rig.update(0)
    expect(subject.rig.playDied()).toBe(500)
    subject.rig.update(0)
    // Died frame 0
    expect(bodyX(subject)).toBeCloseTo(10, 6)
    subject.rig.playSkillClip("JumpStart", "JumpLoop")
    subject.rig.update(100)
    // still Died: 100 ms of 500 over 3 frames is frame 0
    expect(bodyX(subject)).toBeCloseTo(10, 6)
    subject.rig.update(5000)
    expect(bodyX(subject)).toBeCloseTo(12, 6)
  })

  it("endSkillClip does nothing without a skill clip", () => {
    const subject = build({ rigFile: skillRig() })
    subject.rig.setMovement(1, 0)
    subject.rig.update(250)
    const before = bodyX(subject)
    subject.rig.endSkillClip()
    subject.rig.update(0)
    expect(bodyX(subject)).toBe(before)
  })

  it("does not hold the weapon arm still during Throwing, and holds it during the jumps", () => {
    const subject = build({ rigFile: skillRig() })
    subject.rig.update(0)
    placeSlotMock.mockClear()
    subject.rig.playSkillClip("Throwing", null)
    subject.rig.update(0)
    // placeSlot(rig, clip, frame, slot, placement, pxPerUnit, drawScale, out, stillPose)
    expect(rightHandStillArgs()[8]).toBeNull()

    placeSlotMock.mockClear()
    subject.rig.playSkillClip("JumpStart", "JumpLoop")
    subject.rig.update(0)
    expect(rightHandStillArgs()[8]).not.toBeNull()

    subject.rig.update(300)
    placeSlotMock.mockClear()
    subject.rig.update(100)
    // a frame change inside JumpLoop writes the slots again
    expect(rightHandStillArgs()[8]).not.toBeNull()
  })

  it("does nothing when the rig file has no such clip, and warns once in development", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined)
    const subject = build({ rigFile: fakeRig("mage") })
    subject.rig.update(0)
    expect(() => subject.rig.playSkillClip("Throwing", null)).not.toThrow()
    subject.rig.playSkillClip("Throwing", null)
    subject.rig.update(100)
    // plain Idle: frame 1 of 2 at 100 ms
    expect(bodyX(subject)).toBeCloseTo(11, 6)
    expect(warn).toHaveBeenCalledTimes(1)
    warn.mockRestore()
  })

  it("setWeaponHidden(true) keeps the weapon sprite hidden across updates and shows it again", () => {
    const subject = build({ rigFile: skillRig() })
    subject.rig.setLooks(looksWith({ weapon: "sword" }))
    subject.rig.update(16)
    expect(subject.weapon.visible).toBe(true)

    subject.rig.setWeaponHidden(true)
    expect(subject.weapon.visible).toBe(false)
    subject.rig.update(16)
    subject.rig.update(300)
    expect(subject.weapon.visible).toBe(false)

    subject.rig.setWeaponHidden(false)
    subject.rig.update(16)
    expect(subject.weapon.visible).toBe(true)
  })

  it("makes writeWeaponPoint, writeBeamStart and writeArrowStart return false while hidden", () => {
    const original = WEAPON_ART.bow
    WEAPON_ART.bow = {
      ...original,
      beamStart: { x: 0.5, y: 0.1 },
      arrowStart: { x: 0.5, y: 0.2 },
    }
    try {
      const subject = build({ rigFile: skillRig("archer"), heroId: "archer" })
      subject.rig.setLooks(looksWith({ weapon: "bow" }))
      subject.rig.update(16)
      const out = { x: 7, y: 8 }
      expect(subject.rig.writeWeaponPoint(0.5, 0.5, out)).toBe(true)

      subject.rig.setWeaponHidden(true)
      subject.rig.update(16)
      out.x = 7
      out.y = 8
      expect(subject.rig.writeWeaponPoint(0.5, 0.5, out)).toBe(false)
      expect(subject.rig.writeBeamStart(out)).toBe(false)
      expect(subject.rig.writeArrowStart(out)).toBe(false)
      expect(out).toEqual({ x: 7, y: 8 })
    } finally {
      WEAPON_ART.bow = original
    }
  })

  it("setLift(30) sets the parts container's y to -30 and leaves the sprites and the Player container alone", () => {
    const subject = build({ rigFile: skillRig() })
    subject.rig.update(0)
    const bodyYBefore = subject.spriteOf("Body").y

    subject.rig.setLift(30)
    expect(subject.partsContainer.y).toBe(-30)
    expect(subject.spriteOf("Body").y).toBe(bodyYBefore)
    expect(subject.container.y).toBe(0)

    subject.rig.setLift(0)
    expect(subject.partsContainer.y).toBeCloseTo(0)
  })
})

describe("HeroRig flash", () => {
  it("fills every hero sprite white and clears it, leaving the glow copy alone", () => {
    const subject = build()

    subject.rig.setFlash(true)

    for (const sprite of [...subject.slotSprites, subject.weapon]) {
      expect(sprite.setTint).toHaveBeenCalledWith(0xffffff)
      expect(sprite.setTintMode).toHaveBeenCalledWith(1)
    }
    for (const copy of subject.copySprites) {
      expect(copy.setTint).not.toHaveBeenCalled()
      expect(copy.setTintMode).not.toHaveBeenCalled()
    }

    subject.rig.setFlash(false)

    for (const sprite of [...subject.slotSprites, subject.weapon]) {
      expect(sprite.clearTint).toHaveBeenCalledTimes(1)
    }
    for (const copy of subject.copySprites) expect(copy.clearTint).not.toHaveBeenCalled()
  })
})

// ---- The weapon (R17, R19.6) -----------------------------------------------------------------

describe("HeroRig weapon", () => {
  const original = { ...WEAPON_ART }
  beforeEach(() => {
    const art = (overrides: Partial<WeaponArt> = {}): WeaponArt => ({
      handleX: 0.5,
      handleY: 0.6,
      angle: 0.5,
      heightPx: 64,
      dx: 10,
      dy: 20,
      flipX: false,
      opaque: { x0: 0, y0: 0, x1: 1, y1: 1 },
      ...overrides,
    })
    WEAPON_ART.sword = art({ handleX: 0.25, handleY: 0.75, heightPx: 32 })
    WEAPON_ART.bow = art()
    WEAPON_ART.staff = art({ heightPx: 128, flipX: true })
  })
  afterEach(() => {
    Object.assign(WEAPON_ART, original)
  })

  it("is hidden without a weapon look", () => {
    const subject = build()

    subject.rig.update(0)

    expect(subject.weapon.visible).toBe(false)
  })

  it("setLooks sets the texture, the handle origin and the base scale", () => {
    const subject = build()

    subject.rig.setLooks(looksWith({ weapon: "sword" }))

    expect(subject.weapon.textureKey).toBe(weaponTextureKey("sword"))
    expect(subject.weapon.originX).toBe(0.25)
    expect(subject.weapon.originY).toBe(0.75)
    expect(subject.rig.weaponBaseScale).toBe(32 / 256)

    subject.rig.setLooks(looksWith({ weapon: "bow" }))
    expect(subject.weapon.textureKey).toBe(weaponTextureKey("bow"))
    expect(subject.weapon.originX).toBe(0.5)
    expect(subject.weapon.originY).toBe(0.6)

    subject.rig.setLooks(looksWith({ weapon: null }))
    subject.rig.update(0)
    expect(subject.weapon.visible).toBe(false)
  })

  it("is placed from the holding hand's bone frame every update, with the swing", () => {
    const swing = { x: 0, y: 0, rotation: 0, scaleMul: 1 }
    const subject = build({ swing })
    subject.rig.setLooks(looksWith({ weapon: "bow" }))
    subject.rig.update(0)

    expect(subject.weapon.visible).toBe(true)
    // WEAPON_HAND is Right_Hand, slot 6: bone (anchor + 70, anchor - 140), angle 0.6
    const handX = 70 * PX_PER_UNIT
    const handY = -140 * PX_PER_UNIT
    expect(subject.weapon.x).toBeCloseTo(handX + 10 * Math.cos(0.6) - 20 * Math.sin(0.6), 6)
    expect(subject.weapon.y).toBeCloseTo(handY + 10 * Math.sin(0.6) + 20 * Math.cos(0.6), 6)
    expect(subject.weapon.rotation).toBeCloseTo(0.6 + 0.5, 6)
    // heightPx 64 / 256, heroScale 1
    expect(subject.weapon.scaleX).toBeCloseTo(0.25, 6)
    expect(subject.weapon.scaleY).toBeCloseTo(0.25, 6)
    expect(subject.weapon.alpha).toBeCloseTo(0.5 + 0.05 * 6, 6)

    // the swing moves the weapon between frames
    swing.x = 7
    subject.rig.update(1)
    expect(subject.weapon.x).toBeCloseTo(handX + 10 * Math.cos(0.6) - 20 * Math.sin(0.6) + 7, 6)
  })

  it("follows the hand bone through the frames", () => {
    const subject = build()
    subject.rig.setLooks(looksWith({ weapon: "bow" }))
    subject.rig.update(0)
    const before = subject.weapon.x

    subject.rig.update(100)

    // Idle frame 1: the bone is one rig unit further right
    expect(subject.weapon.x - before).toBeCloseTo(PX_PER_UNIT, 6)
  })

  it("flipX mirrors the image and the swing's x and rotation", () => {
    const swing = { x: 5, y: 0, rotation: 0.4, scaleMul: 1 }
    const subject = build({ swing })
    subject.rig.setLooks(looksWith({ weapon: "staff" }))
    subject.rig.update(0)

    // staff: flipX, heightPx 128, dx 10, dy 20
    const handX = 70 * PX_PER_UNIT
    expect(subject.weapon.x).toBeCloseTo(handX + 10 * Math.cos(0.6) - 20 * Math.sin(0.6) - 5, 6)
    expect(subject.weapon.rotation).toBeCloseTo(0.6 + 0.5 - 0.4, 6)
    expect(subject.weapon.scaleX).toBeCloseTo(-0.5, 6)
    expect(subject.weapon.scaleY).toBeCloseTo(0.5, 6)
  })

  it("does no texture, origin or name work inside update", () => {
    const subject = build()
    subject.rig.setLooks(looksWith({ weapon: "bow" }))
    subject.rig.update(0)
    subject.weapon.setTexture.mockClear()
    subject.weapon.setOrigin.mockClear()
    subject.weapon.setFrame.mockClear()
    frameNameForMock.mockClear()

    subject.rig.setMovement(0, 1)
    for (let step = 0; step < 40; step++) subject.rig.update(25)
    subject.rig.setMovement(-1, 0)
    for (let step = 0; step < 40; step++) subject.rig.update(25)

    expect(subject.weapon.setTexture).not.toHaveBeenCalled()
    expect(subject.weapon.setOrigin).not.toHaveBeenCalled()
    expect(subject.weapon.setFrame).not.toHaveBeenCalled()
    expect(frameNameForMock).not.toHaveBeenCalled()
  })
})

// ---- The weapon arm while moving (T057, R19.11) --------------------------------------------------

// feature 017: T056 re-check, R19.11 ("the hand that holds the weapon should not move at all when
// walking. the attack animation should always show, even when walking. and the weapon should not
// move while walking"): during Walk the holding hand and its arm keep their Idle-frame-0 pose in the
// Body bone's frame, moved with the current frame's Body bone. The weapon follows that hand, and
// the swing is added in every clip.
describe("HeroRig weapon arm while moving and at Idle (R19.11, R19.12)", () => {
  const SLOTS = FIXTURE_SLOTS.length
  const original = { ...WEAPON_ART }
  const ART: WeaponArt = {
    handleX: 0.5,
    handleY: 0.6,
    angle: 0.5,
    heightPx: 64,
    dx: 10,
    dy: 20,
    flipX: false,
    opaque: { x0: 0, y0: 0, x1: 1, y1: 1 },
  }
  beforeEach(() => {
    WEAPON_ART.sword = { ...ART }
    WEAPON_ART.bow = { ...ART }
    WEAPON_ART.staff = { ...ART }
  })
  afterEach(() => {
    Object.assign(WEAPON_ART, original)
  })

  // The fixture's Walk clip, with a different swing per slot and frame, so a still arm cannot be
  // mistaken for one that moves: the Body bone's angle grows by 0.2 rad per frame, the others
  // by more, and x moves by an amount that depends on the slot.
  const walkingRig = (): HeroRigFile => {
    const clips = fakeClips()
    const walk = clips.Walk
    for (let frame = 0; frame < walk.frames; frame++) {
      for (let slot = 0; slot < SLOTS; slot++) {
        const index = frame * SLOTS + slot
        walk.angle[index] += 0.2 * frame + 0.05 * slot * frame
        walk.x[index] += 4 * frame * (slot % 3)
      }
    }
    return fakeRig("warrior", { clips })
  }

  // Idle frame 0 of the fixture: slot s has bone (anchor + 10 (s + 1), anchor - 20 (s + 1)), angle
  // 0.1 s, scale (2, 3); the Body (slot 0) is at (anchor + 10, anchor - 20), angle 0. In Walk frame
  // f the Body bone is at (anchor + 10 + f, anchor - 20 - f), angle 0.2 f, scale (2, 3). The slot's
  // pose in the Body bone is ((10 s) / 2, (-20 s) / 3) at angle 0.1 s and scale 1, so in frame f
  // its bone is at the Body bone + rotate(0.2 f)((10 s, -20 s)) with angle 0.2 f + 0.1 s.
  const stillBone = (slot: number, frame: number): { x: number; y: number; angle: number } => {
    const bodyAngle = 0.2 * frame
    const offsetX = 10 * slot
    const offsetY = -20 * slot
    return {
      x: 10 + frame + offsetX * Math.cos(bodyAngle) - offsetY * Math.sin(bodyAngle),
      y: -20 - frame + offsetX * Math.sin(bodyAngle) + offsetY * Math.cos(bodyAngle),
      angle: bodyAngle + 0.1 * slot,
    }
  }

  const walk = (subject: Subject, frames: number): void => {
    subject.rig.setMovement(1, 0)
    subject.rig.update(0)
    for (let step = 0; step < frames; step++) subject.rig.update(100)
  }

  it.each([0, 1, 2, 3])(
    "keeps the Right_Hand and Right_Arm on their Idle pose in the Body's frame in Walk frame %s",
    (frame) => {
      const subject = build({ rigFile: walkingRig() })
      walk(subject, frame)

      for (const slotName of ["Right_Hand", "Right_Arm"] as const) {
        const slot = FIXTURE_SLOTS.indexOf(slotName)
        const expected = stillBone(slot, frame)
        const sprite = subject.spriteOf(slotName)
        expect(sprite.x, slotName).toBeCloseTo(expected.x * PX_PER_UNIT, 6)
        expect(sprite.y, slotName).toBeCloseTo(expected.y * PX_PER_UNIT, 6)
        expect(sprite.rotation, slotName).toBeCloseTo(expected.angle, 6)
        expect(sprite.scaleX, slotName).toBeCloseTo(2 * RUN_DRAW_SCALE, 6)
        expect(sprite.scaleY, slotName).toBeCloseTo(3 * RUN_DRAW_SCALE, 6)
      }
    }
  )

  it("is exactly the Idle frame 0 pose at Walk frame 0 when the Body bone is at its Idle pose", () => {
    // the fixture's Walk frame 0 equals Idle frame 0
    const subject = build({ rigFile: walkingRig() })
    walk(subject, 0)

    const slot = FIXTURE_SLOTS.indexOf("Right_Hand")
    expect(subject.spriteOf("Right_Hand").x).toBeCloseTo(10 * (slot + 1) * PX_PER_UNIT, 6)
    expect(subject.spriteOf("Right_Hand").y).toBeCloseTo(-20 * (slot + 1) * PX_PER_UNIT, 6)
    expect(subject.spriteOf("Right_Hand").rotation).toBeCloseTo(0.1 * slot, 6)
  })

  it("moves every other slot with its own bone in Walk", () => {
    const subject = build({ rigFile: walkingRig() })
    walk(subject, 2)

    // Left_Hand is slot 5: x = anchor + 60 + f + 4 f (5 % 3), angle 0.5 + 0.2 f + 0.05 5 f
    const leftHand = subject.spriteOf("Left_Hand")
    expect(leftHand.x).toBeCloseTo((60 + 2 + 4 * 2 * 2) * PX_PER_UNIT, 6)
    expect(leftHand.rotation).toBeCloseTo(0.5 + 0.2 * 2 + 0.05 * 5 * 2, 6)
    // Left_Arm too, so only the weapon arm is held still
    const leftArm = subject.spriteOf("Left_Arm")
    expect(leftArm.rotation).toBeCloseTo(0.3 + 0.2 * 2 + 0.05 * 3 * 2, 6)
  })

  // feature 017: T056 second re-check, R19.12 (T061): the arm is held still at Idle too. The
  // fixture's Idle moves every slot with the Body, which a still arm cannot be told from, so this
  // Idle clip also swings the arm and the hand on their own (angle +0.5 and x +7 in frame 1), and
  // the Died clip turns them (angle +0.5) to show that Died keeps the clip's own motion.
  const swingingRig = (): HeroRigFile => {
    const clips = fakeClips()
    for (const slotName of ["Right_Arm", "Right_Hand"] as const) {
      const slot = FIXTURE_SLOTS.indexOf(slotName)
      clips.Idle.angle[SLOTS + slot] += 0.5
      clips.Idle.x[SLOTS + slot] += 7
      for (let frame = 0; frame < clips.Died.frames; frame++) {
        clips.Died.angle[frame * SLOTS + slot] += 0.5
      }
    }
    return fakeRig("warrior", { clips })
  }

  // The Body bone is at (10 + f, -20 - f) with angle 0 in the fixture's Idle, so a still slot is
  // at the Body bone + (10 s, -20 s), angle 0.1 s.
  const idleStill = (slot: number, frame: number): { x: number; y: number; angle: number } => ({
    x: 10 + frame + 10 * slot,
    y: -20 - frame - 20 * slot,
    angle: 0.1 * slot,
  })

  it.each([0, 1])(
    "keeps the Right_Hand and Right_Arm on their Idle frame 0 pose in the Body's frame in Idle frame %s",
    (frame) => {
      const subject = build({ rigFile: swingingRig() })
      subject.rig.update(0)
      for (let step = 0; step < frame; step++) subject.rig.update(100)

      for (const slotName of ["Right_Hand", "Right_Arm"] as const) {
        const slot = FIXTURE_SLOTS.indexOf(slotName)
        const expected = idleStill(slot, frame)
        const sprite = subject.spriteOf(slotName)
        expect(sprite.x, slotName).toBeCloseTo(expected.x * PX_PER_UNIT, 6)
        expect(sprite.y, slotName).toBeCloseTo(expected.y * PX_PER_UNIT, 6)
        expect(sprite.rotation, slotName).toBeCloseTo(expected.angle, 6)
      }
      // every other slot still follows its own bone
      expect(subject.spriteOf("Left_Hand").rotation).toBeCloseTo(0.5, 6)
    }
  )

  it("holds the arm still in Idle, after a walk and when it starts moving again", () => {
    const subject = build({ rigFile: swingingRig() })
    walk(subject, 3)
    subject.rig.setMovement(0, 0)
    subject.rig.update(0)
    subject.rig.update(100)

    // Idle frame 1: still, not the own bone (which is 7 units further and turned by 0.5)
    const slot = FIXTURE_SLOTS.indexOf("Right_Hand")
    expect(subject.spriteOf("Right_Hand").x).toBeCloseTo(idleStill(slot, 1).x * PX_PER_UNIT, 6)
    expect(subject.spriteOf("Right_Hand").rotation).toBeCloseTo(0.6, 6)
  })

  it("keeps the clip's own motion of the arm and hand in Died", () => {
    const subject = build({ rigFile: swingingRig() })
    subject.rig.update(0)
    subject.rig.playDied()
    subject.rig.update(0)

    // Died frame 0: the own bone, angle 0.6 + 0.5, x = anchor + 70 (no Idle-still pose)
    expect(subject.spriteOf("Right_Hand").rotation).toBeCloseTo(0.6 + 0.5, 6)
    expect(subject.spriteOf("Right_Arm").rotation).toBeCloseTo(0.4 + 0.5, 6)
    expect(subject.spriteOf("Right_Hand").x).toBeCloseTo(70 * PX_PER_UNIT, 6)
  })

  it("places the weapon from the still hand at Idle and applies a swing started at Idle in full", () => {
    const swing = { x: 0, y: 0, rotation: 0, scaleMul: 1 }
    const subject = build({ rigFile: swingingRig(), swing })
    subject.rig.setLooks(looksWith({ weapon: "sword" }))
    subject.rig.update(0)
    subject.rig.update(100)
    const restX = subject.weapon.x
    const restRotation = subject.weapon.rotation

    // Idle frame 1: the hand's still pose (angle 0.6), not its own bone (0.6 + 0.5)
    expect(restRotation).toBeCloseTo(0.6 + 0.5, 6)
    swing.x = 7
    swing.rotation = 0.9
    subject.rig.update(10)

    expect(subject.weapon.x).toBeCloseTo(restX + 7, 6)
    expect(subject.weapon.rotation).toBeCloseTo(restRotation + 0.9, 6)
  })

  it("places the weapon from the still hand, so it does not swing with the walk", () => {
    const subject = build({ rigFile: walkingRig() })
    subject.rig.setLooks(looksWith({ weapon: "bow" }))
    walk(subject, 3)

    const hand = stillBone(FIXTURE_SLOTS.indexOf("Right_Hand"), 3)
    expect(subject.weapon.x).toBeCloseTo(
      hand.x * PX_PER_UNIT + 10 * Math.cos(hand.angle) - 20 * Math.sin(hand.angle),
      6
    )
    expect(subject.weapon.y).toBeCloseTo(
      hand.y * PX_PER_UNIT + 10 * Math.sin(hand.angle) + 20 * Math.cos(hand.angle),
      6
    )
    expect(subject.weapon.rotation).toBeCloseTo(hand.angle + 0.5, 6)
  })

  it("keeps the weapon at the same distance from the Body bone through the whole Walk", () => {
    const subject = build({ rigFile: walkingRig() })
    subject.rig.setLooks(looksWith({ weapon: "bow" }))
    const distances: number[] = []
    subject.rig.setMovement(1, 0)
    subject.rig.update(0)
    for (let frame = 0; frame < 4; frame++) {
      // the Body bone moves by (1, -1) rig units per frame and rotates by 0.2 rad
      const bodyX = (10 + frame) * PX_PER_UNIT
      const bodyY = (-20 - frame) * PX_PER_UNIT
      distances.push(Math.hypot(subject.weapon.x - bodyX, subject.weapon.y - bodyY))
      subject.rig.update(100)
    }

    for (const distance of distances) expect(distance).toBeCloseTo(distances[0], 6)
  })

  it("applies the swing in full while walking: a swing started mid-Walk moves the weapon at once", () => {
    const swing = { x: 0, y: 0, rotation: 0, scaleMul: 1 }
    const subject = build({ rigFile: walkingRig(), swing })
    subject.rig.setLooks(looksWith({ weapon: "sword" }))
    walk(subject, 1)
    const restX = subject.weapon.x
    const restRotation = subject.weapon.rotation

    // the swing started between two frames of the Walk (no frame change in this update)
    swing.x = 7
    swing.rotation = 0.9
    subject.rig.update(10)

    expect(subject.weapon.x).toBeCloseTo(restX + 7, 6)
    expect(subject.weapon.rotation).toBeCloseTo(restRotation + 0.9, 6)
    swing.x = 0
    swing.rotation = 0
    subject.rig.update(10)
    expect(subject.weapon.x).toBeCloseTo(restX, 6)
  })

  it("carries the armor copy of the arm along with the still pose", () => {
    const subject = build({ rigFile: walkingRig() })
    subject.rig.setLooks(looksWith({ armor: "knight2" }))
    walk(subject, 2)

    const armCopy = subject.copySprites[2]
    const arm = subject.spriteOf("Right_Arm")
    expect(armCopy.x).toBe(arm.x)
    expect(armCopy.rotation).toBe(arm.rotation)
  })
})

// ---- The adjustable weapon arm pose (T062, R19.12) -------------------------------------------

// feature 017: T056 second re-check, R19.12: WEAPON_ARM_POSE turns the arm about its own bone origin
// and moves it in the Body bone's frame, with the hand and the weapon following. It applies where
// the still pose does (Idle, Walk, Run), never to Died, and is written once per weapon change.
describe("HeroRig weapon arm pose (R19.12)", () => {
  const original = { bow: { ...WEAPON_ARM_POSE.bow }, sword: { ...WEAPON_ARM_POSE.sword } }
  afterEach(() => {
    Object.assign(WEAPON_ARM_POSE.bow, original.bow)
    Object.assign(WEAPON_ARM_POSE.sword, original.sword)
  })

  // In the fixture's Idle the Body bone has angle 0 and the run px per rig unit equals PX_PER_UNIT
  // (the pose's game px are screen px), so a (dx, dy) pose moves the still slots by (dx, dy).
  const idleSlot = (slotName: RigSlot): { x: number; y: number } => {
    const slot = FIXTURE_SLOTS.indexOf(slotName)
    return { x: 10 * (slot + 1) * PX_PER_UNIT, y: -20 * (slot + 1) * PX_PER_UNIT }
  }

  it("moves the arm and the hand by (dx, dy) game px at Idle, and the weapon follows", () => {
    WEAPON_ARM_POSE.bow = { dx: 3, dy: -2, angle: 0 }
    const subject = build()
    subject.rig.setLooks(looksWith({ weapon: "bow" }))
    const plain = build()
    plain.rig.setLooks(looksWith({ weapon: "bow" }))
    WEAPON_ARM_POSE.bow = { dx: 0, dy: 0, angle: 0 }
    plain.rig.setLooks(looksWith({ weapon: "sword" }))
    plain.rig.setLooks(looksWith({ weapon: "bow" }))
    subject.rig.update(0)
    plain.rig.update(0)

    for (const slotName of ["Right_Arm", "Right_Hand"] as const) {
      expect(subject.spriteOf(slotName).x - plain.spriteOf(slotName).x, slotName).toBeCloseTo(3, 6)
      expect(subject.spriteOf(slotName).y - plain.spriteOf(slotName).y, slotName).toBeCloseTo(-2, 6)
    }
    expect(subject.weapon.x - plain.weapon.x).toBeCloseTo(3, 6)
    expect(subject.weapon.y - plain.weapon.y).toBeCloseTo(-2, 6)
    // the other arm is not touched
    expect(subject.spriteOf("Left_Arm").x).toBeCloseTo(plain.spriteOf("Left_Arm").x, 8)
  })

  it("turns the arm, the hand and the weapon by the angle", () => {
    WEAPON_ARM_POSE.bow = { dx: 0, dy: 0, angle: 0.4 }
    const subject = build()
    subject.rig.setLooks(looksWith({ weapon: "bow" }))
    subject.rig.update(0)

    expect(subject.spriteOf("Right_Arm").rotation).toBeCloseTo(0.4 + 0.4, 6)
    expect(subject.spriteOf("Right_Hand").rotation).toBeCloseTo(0.6 + 0.4, 6)
    expect(subject.weapon.rotation).toBeCloseTo(0.6 + 0.4 + WEAPON_ART.bow.angle, 6)
  })

  it("applies it while walking and running too, in the Body's moving frame", () => {
    WEAPON_ARM_POSE.bow = { dx: 0, dy: 0, angle: 0.4 }
    const subject = build()
    subject.rig.setLooks(looksWith({ weapon: "bow" }))
    subject.rig.setMovement(1, 0)
    subject.rig.update(0)

    expect(subject.spriteOf("Right_Hand").rotation).toBeCloseTo(0.6 + 0.4, 6)
  })

  it("does not apply it to Died", () => {
    WEAPON_ARM_POSE.bow = { dx: 3, dy: -2, angle: 0.4 }
    const subject = build()
    subject.rig.setLooks(looksWith({ weapon: "bow" }))
    subject.rig.update(0)
    subject.rig.playDied()
    subject.rig.update(0)

    // Died frame 0 is the own bone: the fixture's pose of slot 6
    expect(subject.spriteOf("Right_Hand").x).toBeCloseTo(idleSlot("Right_Hand").x, 6)
    expect(subject.spriteOf("Right_Hand").y).toBeCloseTo(idleSlot("Right_Hand").y, 6)
    expect(subject.spriteOf("Right_Hand").rotation).toBeCloseTo(0.6, 6)
    expect(subject.spriteOf("Right_Arm").rotation).toBeCloseTo(0.4, 6)
  })

  it("is not applied with bare hands, and each weapon type has its own pose", () => {
    WEAPON_ARM_POSE.bow = { dx: 0, dy: 0, angle: 0.4 }
    WEAPON_ARM_POSE.sword = { dx: 0, dy: 0, angle: -0.3 }
    const subject = build()
    subject.rig.update(0)
    expect(subject.spriteOf("Right_Hand").rotation).toBeCloseTo(0.6, 6)

    subject.rig.setLooks(looksWith({ weapon: "bow" }))
    subject.rig.update(0)
    expect(subject.spriteOf("Right_Hand").rotation).toBeCloseTo(0.6 + 0.4, 6)

    subject.rig.setLooks(looksWith({ weapon: "sword" }))
    subject.rig.update(0)
    expect(subject.spriteOf("Right_Hand").rotation).toBeCloseTo(0.6 - 0.3, 6)

    subject.rig.setLooks(looksWith({ weapon: null }))
    subject.rig.update(0)
    expect(subject.spriteOf("Right_Hand").rotation).toBeCloseTo(0.6, 6)
  })

  it("with all zero gives exactly the pose without an adjustment", () => {
    const subject = build()
    subject.rig.setLooks(looksWith({ weapon: "bow" }))
    subject.rig.update(0)

    const slot = idleSlot("Right_Hand")
    expect(subject.spriteOf("Right_Hand").x).toBeCloseTo(slot.x, 10)
    expect(subject.spriteOf("Right_Hand").y).toBeCloseTo(slot.y, 10)
    expect(subject.spriteOf("Right_Hand").rotation).toBeCloseTo(0.6, 10)
  })

  it("builds the poses once and rewrites them only when the weapon type changes", () => {
    const subject = build()
    expect(buildWeaponStillMock).toHaveBeenCalledTimes(1)
    setArmPoseMock.mockClear()

    subject.rig.setLooks(looksWith({ weapon: "bow" }))
    expect(setArmPoseMock).toHaveBeenCalledTimes(1)
    // the same weapon again (a gear change that leaves the weapon alone): nothing to rewrite
    subject.rig.setLooks(looksWith({ weapon: "bow", armor: "knight2" }))
    expect(setArmPoseMock).toHaveBeenCalledTimes(1)
    // updates, moves and the Died clip never rewrite them
    subject.rig.setMovement(1, 0)
    for (let step = 0; step < 40; step++) subject.rig.update(25)
    subject.rig.setMovement(0, 0)
    for (let step = 0; step < 40; step++) subject.rig.update(25)
    subject.rig.playDied()
    subject.rig.update(600)
    expect(setArmPoseMock).toHaveBeenCalledTimes(1)
    expect(buildWeaponStillMock).toHaveBeenCalledTimes(1)

    subject.rig.setLooks(looksWith({ weapon: "sword" }))
    expect(setArmPoseMock).toHaveBeenCalledTimes(2)
  })
})

// ---- The armor glow copy (R11, R19.7) ----------------------------------------------------------

// Feature 017 T054 (research R19.10), reworked at T057 (feature 017: T056 re-check, R19.11, spec
// Clarifications "Phase C, T056 re-check with the user"): only the weapon's glow is on top of
// everything (the weapon sprite is the last child of the parts); the armor outline copy sits
// directly below the Head (and Face) so the head covers it, above the parts drawn before them.
describe("HeroRig glow layer", () => {
  const CLIPS = ["Idle", "IdleBlinking", "Walk", "Run", "Died"] as const

  // The two real draw orders, back to front (research R19.1), by slot name
  const KNIGHT_ORDER: Record<RigSlot, number> = {
    Left_Hand: 0,
    Left_Arm: 1,
    Left_Leg: 2,
    Right_Leg: 3,
    Body: 4,
    Head: 5,
    Face: 6,
    Right_Hand: 7,
    Right_Arm: 8,
  }
  const ARCHER_ORDER: Record<RigSlot, number> = {
    Left_Hand: 0,
    Left_Arm: 1,
    Left_Leg: 2,
    Right_Leg: 3,
    Body: 4,
    Head: 5,
    Right_Hand: 6,
    Right_Arm: 7,
    Face: 8,
  }

  const rigWithOrder = (order: Record<RigSlot, number>): HeroRigFile =>
    fakeRig("warrior", { clips: fakeClips((_frame, slot) => order[FIXTURE_SLOTS[slot]]) })

  // The armor copy sits directly below the lowest visible of Head and Face, and the weapon is last
  const expectLayers = (subject: Subject, label: string): void => {
    const list = subject.partsContainer.list
    const copyIndex = list.indexOf(subject.glowCopy)
    expect(copyIndex, label).toBeGreaterThanOrEqual(0)
    const headIndex = list.indexOf(subject.spriteOf("Head"))
    const faceIndex = list.indexOf(subject.spriteOf("Face"))
    expect(copyIndex, label).toBe(Math.min(headIndex, faceIndex) - 1)
    expect(list[list.length - 1], label).toBe(subject.weapon)
    // nothing but the Player container's single child holds the copy
    expect(subject.container.list, label).toEqual([subject.partsContainer])
  }

  it.each([
    ["knight", KNIGHT_ORDER],
    ["archer", ARCHER_ORDER],
  ] as const)(
    "places the armor copy directly below Head and Face, in %s order, at both facings and in every clip",
    (_name, order) => {
      for (const clip of CLIPS) {
        const subject = build({ rigFile: rigWithOrder(order) })
        subject.rig.setLooks(looksWith({ weapon: "sword", armor: "knight2" }))
        for (const facing of [1, -1]) {
          if (clip === "Died") subject.rig.playDied()
          else if (clip === "Idle" || clip === "IdleBlinking") subject.rig.setMovement(0, 0)
          else subject.rig.setMovement(facing, 0)
          subject.rig.update(0)
          subject.rig.update(120)
          expectLayers(subject, `${clip} facing ${facing}`)
        }
      }
    }
  )

  it("puts every part drawn before the Head below the copy and keeps the parts above the Head above it", () => {
    const subject = build({ rigFile: rigWithOrder(KNIGHT_ORDER) })
    subject.rig.setLooks(looksWith({ armor: "knight2" }))
    subject.rig.update(0)

    const list = subject.partsContainer.list
    const copyIndex = list.indexOf(subject.glowCopy)
    for (const slot of ["Left_Hand", "Left_Arm", "Left_Leg", "Right_Leg", "Body"] as const) {
      expect(list.indexOf(subject.spriteOf(slot)), slot).toBeLessThan(copyIndex)
    }
    for (const slot of ["Head", "Face", "Right_Hand", "Right_Arm"] as const) {
      expect(list.indexOf(subject.spriteOf(slot)), slot).toBeGreaterThan(copyIndex)
    }
  })

  it("keeps the copy below the Head when the Face is hidden in a frame (it never counts as the lowest)", () => {
    const subject = build({
      rigFile: fakeRig("warrior", {
        clips: fakeClips((_frame, slot) =>
          FIXTURE_SLOTS[slot] === "Face" ? -1 : KNIGHT_ORDER[FIXTURE_SLOTS[slot]]
        ),
      }),
    })
    subject.rig.setLooks(looksWith({ armor: "knight2" }))

    subject.rig.update(0)

    const list = subject.partsContainer.list
    expect(list.indexOf(subject.glowCopy)).toBe(list.indexOf(subject.spriteOf("Head")) - 1)
  })

  it("keeps the weapon sprite, which carries the weapon glow, above every part and the copy in every clip", () => {
    for (const clip of CLIPS) {
      const rigFile = fakeRig("warrior", {
        // a reversed draw order in every clip, so any reorder would show
        clips: fakeClips((_frame, slot) => FIXTURE_SLOTS.length - 1 - slot),
      })
      const subject = build({ rigFile })
      subject.rig.setLooks(looksWith({ weapon: "staff", armor: "knight2" }))
      if (clip === "Died") subject.rig.playDied()
      else if (clip === "Idle") subject.rig.setMovement(0, 0)
      else subject.rig.setMovement(-1, 0)

      subject.rig.update(0)
      subject.rig.update(120)

      const children = subject.partsContainer.list
      expect(children[children.length - 1], clip).toBe(subject.weapon)
      expect(children.indexOf(subject.glowCopy), clip).toBeGreaterThanOrEqual(0)
      expect(children.indexOf(subject.glowCopy), clip).toBeLessThan(children.length - 1)
    }
  })

  it("builds no array or string per update: the order is written into the container's own list", () => {
    const subject = build({ rigFile: rigWithOrder(KNIGHT_ORDER) })
    subject.rig.setLooks(looksWith({ weapon: "bow", armor: "knight2" }))
    subject.rig.update(0)
    const list = subject.partsContainer.list

    subject.rig.setMovement(1, 0)
    for (let step = 0; step < 40; step++) subject.rig.update(25)

    expect(subject.partsContainer.list).toBe(list)
    expect(list).toHaveLength(11)
  })
})

describe("HeroRig armor glow copy", () => {
  it("keeps the copy sprites hidden while there is no armor look", () => {
    const subject = build()
    subject.rig.update(0)
    // the Body slot shows the base look, but the copy only follows an armor look
    for (const copy of subject.copySprites) expect(copy.visible).toBe(false)
  })

  const ARMOR_LOOKS: HeroLooks = looksWith({ armor: "knight2" })

  it("holds Body, Left_Arm and Right_Arm of the armor look, placed in the same update", () => {
    const subject = build()
    subject.rig.setLooks(ARMOR_LOOKS)
    subject.rig.update(0)

    const [bodyCopy, leftArmCopy, rightArmCopy] = subject.copySprites
    expect(bodyCopy.frameName).toBe("knight2/Body")
    expect(leftArmCopy.frameName).toBe("knight2/Left_Arm")
    expect(rightArmCopy.frameName).toBe("knight2/Right_Arm")
    const pairs: [FakeSprite, RigSlot][] = [
      [bodyCopy, "Body"],
      [leftArmCopy, "Left_Arm"],
      [rightArmCopy, "Right_Arm"],
    ]
    for (const [copy, slot] of pairs) {
      const source = subject.spriteOf(slot)
      expect(copy.visible).toBe(true)
      expect(copy.x).toBe(source.x)
      expect(copy.y).toBe(source.y)
      expect(copy.rotation).toBe(source.rotation)
      expect(copy.scaleX).toBe(source.scaleX)
      expect(copy.scaleY).toBe(source.scaleY)
      expect(copy.alpha).toBe(source.alpha)
      // the same pivot as the part it copies (knight2's placement, plan review C1)
      expect(copy.originX).toBe(source.originX)
      expect(copy.originY).toBe(source.originY)
    }
    expect(bodyCopy.originX).toBeCloseTo(0.1, 9)
  })

  it("hides a copy on the frame where its source slot is hidden (order -1)", () => {
    const rigFile = fakeRig("warrior", {
      clips: {
        ...fakeClips(),
        // Body shows on frame 0 and is hidden on frame 1
        Idle: fakeClipData({
          frames: 2,
          durationMs: 200,
          loop: true,
          face: [1, 1],
          order: (frame, slot) => (frame === 1 && slot === 0 ? -1 : slot),
        }),
      },
    })
    const subject = build({ rigFile })
    subject.rig.setLooks(ARMOR_LOOKS)

    subject.rig.update(0)
    expect(subject.copySprites[0].visible).toBe(true)

    subject.rig.update(100)
    expect(subject.spriteOf("Body").visible).toBe(false)
    expect(subject.copySprites[0].visible).toBe(false)
    // the arm copies still follow their own visible slots
    expect(subject.copySprites[1].visible).toBe(true)
  })

  it("hides every copy after the armor look is removed", () => {
    const subject = build()
    subject.rig.setLooks(ARMOR_LOOKS)
    subject.rig.update(0)
    for (const copy of subject.copySprites) expect(copy.visible).toBe(true)

    subject.rig.setLooks(looksWith({}))
    subject.rig.update(0)

    for (const copy of subject.copySprites) expect(copy.visible).toBe(false)
  })

  it("sets a copy's frame only when its name changes, not on every frame change", () => {
    const subject = build()
    subject.rig.setLooks(ARMOR_LOOKS)
    subject.rig.update(0)
    const setFrameCalls = () => subject.copySprites.map((copy) => copy.setFrame.mock.calls.length)
    const before = setFrameCalls()

    subject.rig.update(100)
    subject.rig.update(100)
    subject.rig.update(100)

    expect(setFrameCalls()).toEqual(before)
    // the transform still follows
    expect(subject.copySprites[0].setPosition.mock.calls.length).toBeGreaterThan(1)
  })

  it("stays centred when mirrored: the size is symmetric and the facing only flips the parent's scaleX", () => {
    const subject = build()
    const sizeBefore = subject.glowCopy.size

    subject.rig.setMovement(-1, 0)

    // the mirror is the parts container's (the copy is its child), the copy's size is untouched
    expect(subject.partsContainer.scaleX).toBe(-1)
    expect(subject.glowCopy.scaleX).toBe(1)
    expect(subject.glowCopy.size).toEqual(sizeBefore)
    const [width, height] = subject.glowCopy.size as [number, number]
    expect(width).toBeGreaterThan(0)
    expect(height).toBeGreaterThan(0)
  })

  it("destroys everything once", () => {
    const subject = build()

    subject.rig.destroy()

    expect(subject.glowCopy.destroy).toHaveBeenCalledTimes(1)
    expect(subject.partsContainer.destroy).toHaveBeenCalledTimes(1)
  })
})

// Feature 018 T013 (research R4): the weapon's image points in the Player container's frame, read
// from the weapon sprite as drawn (arm pose, swing and pulse included) and mirrored with the facing.
describe("HeroRig weapon points (feature 018)", () => {
  const staffRig = (swing = { x: 0, y: 0, rotation: 0, scaleMul: 1 }) => {
    const subject = build({ swing })
    subject.rig.setLooks(looksWith({ weapon: "staff" }))
    subject.rig.update(16)
    return { subject, swing }
  }

  // The point the weapon sprite shows at image point (u, v), mirrored by the facing
  const expectedPoint = (subject: Subject, facing: 1 | -1, u: number, v: number) => {
    const sprite = subject.weapon
    const point = { x: 0, y: 0 }
    framesModule.weaponImagePointToParts(
      {
        x: sprite.x,
        y: sprite.y,
        angle: sprite.rotation,
        scaleX: sprite.scaleX,
        scaleY: sprite.scaleY,
      },
      WEAPON_ART.staff,
      u,
      v,
      point
    )
    return { x: facing * point.x, y: point.y }
  }

  it("writeBeamStart writes the staff's beam start as drawn, for both facings", () => {
    const beamStart = WEAPON_ART.staff.beamStart as { x: number; y: number }
    for (const facing of [1, -1] as const) {
      const { subject } = staffRig()
      subject.rig.setMovement(facing, 0)
      subject.rig.update(16)
      const out = { x: Number.NaN, y: Number.NaN }

      expect(subject.rig.writeBeamStart(out)).toBe(true)

      const expected = expectedPoint(subject, facing, beamStart.x, beamStart.y)
      expect(Math.abs(out.x - expected.x)).toBeLessThan(3)
      expect(Math.abs(out.y - expected.y)).toBeLessThan(3)
      expect(out.x).toBeCloseTo(expected.x, 6)
      expect(out.y).toBeCloseTo(expected.y, 6)
    }
  })

  it("writeBeamStart writes the staff's beam start as drawn while standing, for both facings", () => {
    const beamStart = WEAPON_ART.staff.beamStart as { x: number; y: number }
    for (const facing of [1, -1] as const) {
      const { subject } = staffRig()
      // Face first, then stand still: the facing stays and the clip becomes Idle
      subject.rig.setMovement(facing, 0)
      subject.rig.update(16)
      subject.rig.setMovement(0, 0)
      subject.rig.update(16)
      const out = { x: Number.NaN, y: Number.NaN }

      expect(subject.rig.writeBeamStart(out)).toBe(true)

      const expected = expectedPoint(subject, facing, beamStart.x, beamStart.y)
      expect(Math.abs(out.x - expected.x)).toBeLessThan(3)
      expect(Math.abs(out.y - expected.y)).toBeLessThan(3)
      expect(out.x).toBeCloseTo(expected.x, 6)
      expect(out.y).toBeCloseTo(expected.y, 6)
    }
  })

  it("mirrors x and keeps y when the facing flips", () => {
    const { subject } = staffRig()
    const right = { x: 0, y: 0 }
    const left = { x: 0, y: 0 }
    subject.rig.setMovement(1, 0)
    subject.rig.update(0)
    subject.rig.writeBeamStart(right)

    subject.rig.setMovement(-1, 0)
    subject.rig.update(0)
    subject.rig.writeBeamStart(left)

    expect(left.x).toBeCloseTo(-right.x, 6)
    expect(left.y).toBeCloseTo(right.y, 6)
  })

  it("follows the staff pulse (scaleMul) and the clip", () => {
    const { subject, swing } = staffRig()
    const beamStart = WEAPON_ART.staff.beamStart as { x: number; y: number }
    const rest = { x: 0, y: 0 }
    subject.rig.writeBeamStart(rest)

    swing.scaleMul = 1.5
    swing.y = -4
    subject.rig.setMovement(1, 0)
    subject.rig.update(16)
    subject.rig.update(130)
    const pulsed = { x: 0, y: 0 }
    expect(subject.rig.writeBeamStart(pulsed)).toBe(true)

    const expected = expectedPoint(subject, 1, beamStart.x, beamStart.y)
    expect(pulsed.x).toBeCloseTo(expected.x, 6)
    expect(pulsed.y).toBeCloseTo(expected.y, 6)
    expect(pulsed.x === rest.x && pulsed.y === rest.y).toBe(false)
  })

  it("writeWeaponPoint maps any image point and writes into the given object", () => {
    const { subject } = staffRig()
    subject.rig.setMovement(-1, 0)
    subject.rig.update(16)
    const out = { x: Number.NaN, y: Number.NaN }

    expect(subject.rig.writeWeaponPoint(0.4, 0.2, out)).toBe(true)

    const expected = expectedPoint(subject, -1, 0.4, 0.2)
    expect(out.x).toBeCloseTo(expected.x, 6)
    expect(out.y).toBeCloseTo(expected.y, 6)
  })

  it("returns false and leaves `out` alone with no weapon shown", () => {
    const subject = build()
    subject.rig.update(16)
    const out = { x: 1, y: 2 }

    expect(subject.rig.writeWeaponPoint(0.5, 0.5, out)).toBe(false)
    expect(subject.rig.writeBeamStart(out)).toBe(false)
    expect(out).toEqual({ x: 1, y: 2 })
  })

  it.each(["sword", "bow"] as const)(
    "writeBeamStart is false for a %s (no beam start)",
    (weapon) => {
      const subject = build()
      subject.rig.setLooks(looksWith({ weapon }))
      subject.rig.update(16)
      const out = { x: 1, y: 2 }

      expect(subject.rig.writeBeamStart(out)).toBe(false)
      // The weapon is shown, so another point of it can still be asked for
      expect(subject.rig.writeWeaponPoint(0.5, 0.5, out)).toBe(true)
    }
  )

  it("creates no game objects when asked repeatedly", () => {
    const { subject } = staffRig()
    const spritesBefore = subject.sprites.length
    const out = { x: 0, y: 0 }

    for (let call = 0; call < 100; call++) subject.rig.writeBeamStart(out)

    expect(subject.sprites).toHaveLength(spritesBefore)
  })
})

// Feature 019 T011 (research R5): the bow's arrow start, read like the staff's beam start from the
// weapon sprite as drawn, mirrored with the facing.
describe("HeroRig bow arrow start (feature 019)", () => {
  const bowRig = (swing = { x: 0, y: 0, rotation: 0, scaleMul: 1 }) => {
    const subject = build({ swing })
    subject.rig.setLooks(looksWith({ weapon: "bow" }))
    subject.rig.update(16)
    return { subject, swing }
  }

  // The point the bow sprite shows at image point (u, v), mirrored by the facing
  const expectedBowPoint = (subject: Subject, facing: 1 | -1, u: number, v: number) => {
    const sprite = subject.weapon
    const point = { x: 0, y: 0 }
    framesModule.weaponImagePointToParts(
      {
        x: sprite.x,
        y: sprite.y,
        angle: sprite.rotation,
        scaleX: sprite.scaleX,
        scaleY: sprite.scaleY,
      },
      WEAPON_ART.bow,
      u,
      v,
      point
    )
    return { x: facing * point.x, y: point.y }
  }

  it("writeArrowStart writes the bow's arrow start as drawn, walking, for both facings", () => {
    const arrowStart = WEAPON_ART.bow.arrowStart as { x: number; y: number }
    for (const facing of [1, -1] as const) {
      const { subject } = bowRig()
      subject.rig.setMovement(facing, 0)
      subject.rig.update(16)
      const out = { x: Number.NaN, y: Number.NaN }

      expect(subject.rig.writeArrowStart(out)).toBe(true)

      const expected = expectedBowPoint(subject, facing, arrowStart.x, arrowStart.y)
      expect(Math.abs(out.x - expected.x)).toBeLessThan(3)
      expect(Math.abs(out.y - expected.y)).toBeLessThan(3)
      expect(out.x).toBeCloseTo(expected.x, 6)
      expect(out.y).toBeCloseTo(expected.y, 6)
    }
  })

  it("writeArrowStart writes the bow's arrow start as drawn, standing, for both facings", () => {
    const arrowStart = WEAPON_ART.bow.arrowStart as { x: number; y: number }
    for (const facing of [1, -1] as const) {
      const { subject } = bowRig()
      subject.rig.setMovement(facing, 0)
      subject.rig.update(16)
      subject.rig.setMovement(0, 0)
      subject.rig.update(16)
      const out = { x: Number.NaN, y: Number.NaN }

      expect(subject.rig.writeArrowStart(out)).toBe(true)

      const expected = expectedBowPoint(subject, facing, arrowStart.x, arrowStart.y)
      expect(Math.abs(out.x - expected.x)).toBeLessThan(3)
      expect(Math.abs(out.y - expected.y)).toBeLessThan(3)
    }
  })

  it("follows the bow's kick (the weapon sprite as drawn)", () => {
    const { subject, swing } = bowRig()
    const arrowStart = WEAPON_ART.bow.arrowStart as { x: number; y: number }
    const rest = { x: 0, y: 0 }
    subject.rig.writeArrowStart(rest)

    swing.x = 6
    swing.rotation = 0.3
    subject.rig.setMovement(1, 0)
    subject.rig.update(16)
    subject.rig.update(130)
    const kicked = { x: 0, y: 0 }
    expect(subject.rig.writeArrowStart(kicked)).toBe(true)

    const expected = expectedBowPoint(subject, 1, arrowStart.x, arrowStart.y)
    expect(kicked.x).toBeCloseTo(expected.x, 6)
    expect(kicked.y).toBeCloseTo(expected.y, 6)
    expect(kicked.x === rest.x && kicked.y === rest.y).toBe(false)
  })

  it("returns false and leaves `out` alone with no weapon shown", () => {
    const subject = build()
    subject.rig.update(16)
    const out = { x: 1, y: 2 }

    expect(subject.rig.writeArrowStart(out)).toBe(false)
    expect(out).toEqual({ x: 1, y: 2 })
  })

  it.each(["sword", "staff"] as const)(
    "writeArrowStart is false for a %s (no arrow start)",
    (weapon) => {
      const subject = build()
      subject.rig.setLooks(looksWith({ weapon }))
      subject.rig.update(16)
      const out = { x: 1, y: 2 }

      expect(subject.rig.writeArrowStart(out)).toBe(false)
      expect(out).toEqual({ x: 1, y: 2 })
    }
  )

  it("reuses `out` and creates no game objects when asked repeatedly", () => {
    const { subject } = bowRig()
    const spritesBefore = subject.sprites.length
    const out = { x: 0, y: 0 }

    for (let call = 0; call < 100; call++) subject.rig.writeArrowStart(out)

    expect(subject.sprites).toHaveLength(spritesBefore)
  })
})

describe("readAtlasScale", () => {
  it("reads meta.scale from the texture's customData", () => {
    expect(readAtlasScale({ customData: { meta: { scale: 0.1756 } } })).toBe(0.1756)
  })

  it("throws when the atlas has no scale", () => {
    expect(() => readAtlasScale({ customData: {} })).toThrow()
    expect(() => readAtlasScale({ customData: { meta: {} } })).toThrow()
  })
})
