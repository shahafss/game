import { describe, it, expect } from "vitest"
import type * as Phaser from "phaser"
import { obstacleOverlapsCircle } from "@/data/obstacleCollision.rules"
import { buildObstacleLayout, obstacleShapeCentre } from "@/data/obstacleLayout.rules"
import { mulColor, resolveStageLook } from "@/data/stageLayout.rules"
import {
  LOOKS,
  OBSTACLE_DEPTH,
  OBSTACLE_FADE_MS,
  OBSTACLE_SHADOW_ALPHA,
  OBSTACLE_SHADOW_DEPTH,
  OBSTACLE_SHADOW_HEIGHT_SHARE,
  OBSTACLE_SHADOW_WIDTH_SHARE,
} from "@/data/stageLooks.config"
import { stagePropsKey } from "@/game/stageArt/stageArtAssets"
import { StageObstacles } from "@/game/systems/StageObstacles"
import { createSceneStub } from "tests/helpers/phaserStub"
import type { LookArt } from "@/types/stageLooks"

// Feature 021 T007 (FR-009, FR-010 shadow; contracts/obstacles-in-run.md "StageObstacles"; research
// R8): the obstacles of a stage are drawn once under every actor, each with a strong shadow.

const SHADOW_KEY = "stage_obstacle_shadow"
const PROPS_KEY = stagePropsKey("sunlitMeadow")

const meadowArt = (): LookArt => {
  const art = LOOKS.sunlitMeadow.art
  if (art === null) throw new Error("The meadow has art")
  return art
}

const makeScene = (cachedKeys: string[] = []) => {
  const scene = createSceneStub()
  scene.textures.exists.mockImplementation((key: string) => cachedKeys.includes(key))
  return scene
}

const stage1 = () => {
  const art = meadowArt()
  return { art, look: resolveStageLook(1), layout: buildObstacleLayout(1, "sunlitMeadow", art) }
}

const build = (scene: ReturnType<typeof makeScene>) => {
  const { art, look, layout } = stage1()
  return new StageObstacles(scene as unknown as Phaser.Scene, look, art, layout)
}

/** Every image made on the scene, in creation order, with the texture key it was made for. */
const imagesOf = (scene: ReturnType<typeof makeScene>, textureKey: string) =>
  scene.add.image.mock.calls
    .map((call, index) => ({ call, image: scene.add.image.mock.results[index].value }))
    .filter(({ call }) => call[2] === textureKey)

describe("StageObstacles - drawing (stage 1)", () => {
  it("makes one shadow image per placement at the shape centre, under the pieces", () => {
    const { art, layout } = stage1()
    const scene = makeScene()
    build(scene)

    const shadows = imagesOf(scene, SHADOW_KEY)
    expect(layout.length).toBeGreaterThan(0)
    expect(shadows).toHaveLength(layout.length)
    const centre = { x: 0, y: 0 }
    layout.forEach((placement, index) => {
      const piece = art.obstacles[placement.pieceIndex]
      obstacleShapeCentre(placement, piece, centre)
      const { call, image } = shadows[index]
      expect(call[0]).toBe(centre.x)
      expect(call[1]).toBe(centre.y)
      expect(image.depth).toBe(OBSTACLE_SHADOW_DEPTH)
      // feature 022: the shadow colour is per look (FR-010)
      expect(image.setTint).toHaveBeenCalledWith(art.obstacleShadowColor)
      expect(image.alpha).toBe(OBSTACLE_SHADOW_ALPHA)
      expect(image.displayWidth).toBeCloseTo(
        2 * piece.shape.halfWidth * OBSTACLE_SHADOW_WIDTH_SHARE
      )
      expect(image.displayHeight).toBeCloseTo(
        2 * piece.shape.halfWidth * OBSTACLE_SHADOW_HEIGHT_SHARE
      )
    })
  })

  // Feature 022 review: stage 1's colour equals the old constant, so a look with another colour
  // catches a regression to a hard-coded value.
  it.each([
    [4, "frostpeakPass"],
    [5, "darkCrypt"],
  ] as const)("tints the shadows of stage %i with its look's own colour", (stageNumber, lookId) => {
    const art = LOOKS[lookId].art
    if (art === null) throw new Error(`${lookId} has art`)
    expect(art.obstacleShadowColor).not.toBe(meadowArt().obstacleShadowColor)
    const layout = buildObstacleLayout(stageNumber, lookId, art)
    const scene = makeScene()
    new StageObstacles(scene as unknown as Phaser.Scene, resolveStageLook(stageNumber), art, layout)

    const shadows = imagesOf(scene, SHADOW_KEY)
    expect(shadows).toHaveLength(layout.length)
    expect(layout.length).toBeGreaterThan(0)
    for (const { image } of shadows) {
      expect(image.setTint).toHaveBeenCalledWith(art.obstacleShadowColor)
    }
  })

  it("makes one piece image per placement with its frame, flip, tint and depth", () => {
    const { art, look, layout } = stage1()
    const scene = makeScene()
    build(scene)

    const pieces = imagesOf(scene, PROPS_KEY)
    expect(pieces).toHaveLength(layout.length)
    const tint = mulColor(art.propTint, look.tier.tint)
    layout.forEach((placement, index) => {
      const { call, image } = pieces[index]
      expect(call).toEqual([
        placement.x,
        placement.y,
        PROPS_KEY,
        art.obstacles[placement.pieceIndex].frame,
      ])
      expect(image.originX).toBe(0.5)
      expect(image.originY).toBe(0.5)
      expect(image.flipX).toBe(placement.flipX)
      expect(image.setTint).toHaveBeenCalledWith(tint)
      expect(image.depth).toBe(OBSTACLE_DEPTH)
    })
  })

  it("draws the shadows under the pieces and both over the props", () => {
    expect(OBSTACLE_SHADOW_DEPTH).toBeLessThan(OBSTACLE_DEPTH)
  })

  it("creates the shadow texture only when it is missing", () => {
    const missing = makeScene()
    build(missing)
    expect(missing.textures.createCanvas).toHaveBeenCalledTimes(1)
    expect(missing.textures.createCanvas.mock.calls[0][0]).toBe(SHADOW_KEY)

    const cached = makeScene([SHADOW_KEY])
    build(cached)
    expect(cached.textures.createCanvas).not.toHaveBeenCalled()
  })

  it("exposes a field with every obstacle, all active", () => {
    const { layout } = stage1()
    const obstacles = build(makeScene())
    expect(obstacles.field.count).toBe(layout.length)
    for (let index = 0; index < obstacles.field.count; index++) {
      expect(obstacles.field.active[index]).toBe(1)
    }
  })

  it("update with no fade running changes nothing and creates nothing", () => {
    const scene = makeScene()
    const obstacles = build(scene)
    const imageCalls = scene.add.image.mock.calls.length
    const alphas = scene.add.image.mock.results.map((result) => result.value.alpha)

    obstacles.update(16)
    obstacles.update(200)

    expect(scene.add.image.mock.calls.length).toBe(imageCalls)
    expect(scene.add.graphics).not.toHaveBeenCalled()
    expect(scene.make.graphics).not.toHaveBeenCalled()
    expect(scene.tweens.add).not.toHaveBeenCalled()
    expect(scene.textures.createCanvas).toHaveBeenCalledTimes(1)
    expect(scene.add.image.mock.results.map((result) => result.value.alpha)).toEqual(alphas)
    for (const result of scene.add.image.mock.results) {
      expect(result.value.setVisible).not.toHaveBeenCalled()
    }
  })

  it("destroys every image once; a second destroy does nothing", () => {
    const scene = makeScene()
    const obstacles = build(scene)
    const images = scene.add.image.mock.results.map((result) => result.value)
    expect(images.length).toBe(2 * stage1().layout.length)

    obstacles.destroy()
    for (const image of images) expect(image.destroy).toHaveBeenCalledTimes(1)

    obstacles.destroy()
    for (const image of images) expect(image.destroy).toHaveBeenCalledTimes(1)
  })
})

// ─── The arena fade (feature 021 T016; FR-012; research R6) ─────────────────

const ARENA_RADIUS = 400

describe("StageObstacles - arena fade", () => {
  /** Builds the stage-1 obstacles and finds an arena circle that covers some but not all of them. */
  const setup = () => {
    const scene = makeScene()
    const obstacles = build(scene)
    const count = obstacles.field.count
    const images = scene.add.image.mock.results.map((result) => result.value)
    const shadows = images.slice(0, count)
    const pieces = images.slice(count, 2 * count)
    const centre = { x: 0, y: 0 }
    const { art, layout } = stage1()
    obstacleShapeCentre(layout[0], art.obstacles[layout[0].pieceIndex], centre)
    const arenaX = centre.x
    const arenaY = centre.y
    const inside: number[] = []
    const outside: number[] = []
    for (let index = 0; index < count; index++) {
      if (obstacleOverlapsCircle(obstacles.field, index, arenaX, arenaY, ARENA_RADIUS)) {
        inside.push(index)
      } else {
        outside.push(index)
      }
    }
    return { scene, obstacles, shadows, pieces, arenaX, arenaY, inside, outside }
  }

  it("covers some obstacles and not others (the fixture is meaningful)", () => {
    const { inside, outside } = setup()
    expect(inside.length).toBeGreaterThan(0)
    expect(outside.length).toBeGreaterThan(0)
  })

  it("closeArena deactivates exactly the overlapping obstacles at once and fades them out", () => {
    const { obstacles, pieces, shadows, arenaX, arenaY, inside, outside } = setup()

    obstacles.closeArena(arenaX, arenaY, ARENA_RADIUS, false)

    for (const index of inside) expect(obstacles.field.active[index]).toBe(0)
    for (const index of outside) expect(obstacles.field.active[index]).toBe(1)
    // Still drawn at the start of the fade.
    for (const index of inside) expect(pieces[index].alpha).toBe(1)

    obstacles.update(OBSTACLE_FADE_MS / 2)
    for (const index of inside) {
      expect(pieces[index].alpha).toBeCloseTo(0.5)
      expect(shadows[index].alpha).toBeCloseTo(0.5 * OBSTACLE_SHADOW_ALPHA)
      expect(pieces[index].visible).toBe(true)
    }

    obstacles.update(OBSTACLE_FADE_MS)
    for (const index of inside) {
      expect(pieces[index].alpha).toBe(0)
      expect(shadows[index].alpha).toBe(0)
      expect(pieces[index].visible).toBe(false)
      expect(shadows[index].visible).toBe(false)
    }
    for (const index of outside) {
      expect(pieces[index].alpha).toBe(1)
      expect(shadows[index].alpha).toBe(OBSTACLE_SHADOW_ALPHA)
      expect(pieces[index].setAlpha).not.toHaveBeenCalled()
      expect(pieces[index].setVisible).not.toHaveBeenCalled()
    }
  })

  it("closeArena with instant hides them at once", () => {
    const { obstacles, pieces, shadows, arenaX, arenaY, inside } = setup()

    obstacles.closeArena(arenaX, arenaY, ARENA_RADIUS, true)

    for (const index of inside) {
      expect(obstacles.field.active[index]).toBe(0)
      expect(pieces[index].alpha).toBe(0)
      expect(pieces[index].visible).toBe(false)
      expect(shadows[index].visible).toBe(false)
    }
  })

  it("openArena reactivates at once, shows, fades back to full and returns true", () => {
    const { obstacles, pieces, shadows, arenaX, arenaY, inside } = setup()
    obstacles.closeArena(arenaX, arenaY, ARENA_RADIUS, false)
    obstacles.update(2 * OBSTACLE_FADE_MS)

    expect(obstacles.openArena()).toBe(true)

    for (const index of inside) {
      expect(obstacles.field.active[index]).toBe(1)
      expect(pieces[index].visible).toBe(true)
      expect(shadows[index].visible).toBe(true)
      expect(pieces[index].alpha).toBe(0)
    }
    obstacles.update(OBSTACLE_FADE_MS / 2)
    for (const index of inside) {
      expect(pieces[index].alpha).toBeCloseTo(0.5)
      expect(shadows[index].alpha).toBeCloseTo(0.5 * OBSTACLE_SHADOW_ALPHA)
    }
    obstacles.update(OBSTACLE_FADE_MS)
    for (const index of inside) {
      expect(pieces[index].alpha).toBe(1)
      expect(shadows[index].alpha).toBe(OBSTACLE_SHADOW_ALPHA)
    }
  })

  it("openArena in the middle of a fade-out continues from the current alpha", () => {
    const { obstacles, pieces, arenaX, arenaY, inside } = setup()
    obstacles.closeArena(arenaX, arenaY, ARENA_RADIUS, false)
    obstacles.update(OBSTACLE_FADE_MS / 2)

    expect(obstacles.openArena()).toBe(true)

    for (const index of inside) expect(pieces[index].alpha).toBeCloseTo(0.5)
    obstacles.update(OBSTACLE_FADE_MS / 4)
    for (const index of inside) expect(pieces[index].alpha).toBeCloseTo(0.75)
  })

  it("openArena returns false when no obstacle had been faded", () => {
    const { obstacles } = setup()
    expect(obstacles.openArena()).toBe(false)
  })

  it("a second openArena returns false", () => {
    const { obstacles, arenaX, arenaY } = setup()
    obstacles.closeArena(arenaX, arenaY, ARENA_RADIUS, true)
    expect(obstacles.openArena()).toBe(true)
    expect(obstacles.openArena()).toBe(false)
  })

  it("closing again on the same circle changes nothing more", () => {
    const { obstacles, pieces, arenaX, arenaY, inside } = setup()
    obstacles.closeArena(arenaX, arenaY, ARENA_RADIUS, true)
    const calls = pieces[inside[0]].setAlpha.mock.calls.length

    obstacles.closeArena(arenaX, arenaY, ARENA_RADIUS, false)
    obstacles.update(OBSTACLE_FADE_MS)

    expect(pieces[inside[0]].setAlpha.mock.calls.length).toBe(calls)
    expect(pieces[inside[0]].alpha).toBe(0)
  })

  it("creates nothing during closing, fading and opening", () => {
    const { scene, obstacles, arenaX, arenaY } = setup()
    const imageCalls = scene.add.image.mock.calls.length
    const canvases = scene.textures.createCanvas.mock.calls.length

    obstacles.closeArena(arenaX, arenaY, ARENA_RADIUS, false)
    for (let frame = 0; frame < 60; frame++) obstacles.update(16)
    obstacles.openArena()
    for (let frame = 0; frame < 60; frame++) obstacles.update(16)

    expect(scene.add.image.mock.calls.length).toBe(imageCalls)
    expect(scene.add.graphics).not.toHaveBeenCalled()
    expect(scene.make.graphics).not.toHaveBeenCalled()
    expect(scene.tweens.add).not.toHaveBeenCalled()
    expect(scene.textures.createCanvas.mock.calls.length).toBe(canvases)
  })
})

// Feature 021 T019 (FR-003 tuning; contracts/obstacles-in-run.md "StageObstacles" setShapeOutlines):
// the DEV outlines draw every active blocking shape on one Graphics.
describe("StageObstacles - shape outlines (DEV)", () => {
  const graphicsOf = (scene: ReturnType<typeof makeScene>) =>
    scene.add.graphics.mock.results.map((result) => result.value)

  it("creates no Graphics until the outlines are turned on", () => {
    const scene = makeScene()
    build(scene)
    expect(scene.add.graphics).not.toHaveBeenCalled()
  })

  it("creates one Graphics once and strokes every active shape at its centre", () => {
    const { art, layout } = stage1()
    const scene = makeScene()
    const obstacles = build(scene)

    obstacles.setShapeOutlines(true)

    const [graphics] = graphicsOf(scene)
    expect(graphics.setDepth).toHaveBeenCalledWith(expect.any(Number))
    const strokes = graphics.strokeRoundedRect.mock.calls
    expect(strokes).toHaveLength(layout.length)
    const centre = { x: 0, y: 0 }
    layout.forEach((placement, index) => {
      const { shape } = art.obstacles[placement.pieceIndex]
      obstacleShapeCentre(placement, art.obstacles[placement.pieceIndex], centre)
      expect(strokes[index]).toEqual([
        centre.x - shape.halfWidth,
        centre.y - shape.halfHeight,
        2 * shape.halfWidth,
        2 * shape.halfHeight,
        shape.cornerRadius,
      ])
    })

    obstacles.setShapeOutlines(true)
    expect(scene.add.graphics).toHaveBeenCalledTimes(1)
    expect(graphics.clear).toHaveBeenCalledTimes(2)
  })

  it("hides the Graphics when turned off and shows it again when turned on", () => {
    const scene = makeScene()
    const obstacles = build(scene)
    obstacles.setShapeOutlines(true)
    const [graphics] = graphicsOf(scene)

    obstacles.setShapeOutlines(false)
    expect(graphics.setVisible).toHaveBeenLastCalledWith(false)

    obstacles.setShapeOutlines(true)
    expect(graphics.setVisible).toHaveBeenLastCalledWith(true)
    expect(scene.add.graphics).toHaveBeenCalledTimes(1)
  })

  it("does nothing when turned off before it was ever on", () => {
    const scene = makeScene()
    build(scene).setShapeOutlines(false)
    expect(scene.add.graphics).not.toHaveBeenCalled()
  })

  it("does not draw an inactive shape, and redraws when the arena opens or closes", () => {
    const scene = makeScene()
    const obstacles = build(scene)
    const { art, layout } = stage1()
    const centre = { x: 0, y: 0 }
    obstacleShapeCentre(layout[0], art.obstacles[layout[0].pieceIndex], centre)
    obstacles.setShapeOutlines(true)
    const [graphics] = graphicsOf(scene)
    const total = layout.length

    obstacles.closeArena(centre.x, centre.y, 300, true)
    const hidden = Array.from(obstacles.field.active).filter((flag) => flag === 0).length
    expect(hidden).toBeGreaterThan(0)
    expect(graphics.strokeRoundedRect.mock.calls.length - total).toBe(total - hidden)

    const before = graphics.strokeRoundedRect.mock.calls.length
    obstacles.openArena()
    expect(graphics.strokeRoundedRect.mock.calls.length - before).toBe(total)
  })

  it("turning them on while shapes are inactive strokes only the active ones", () => {
    const scene = makeScene()
    const obstacles = build(scene)
    const { art, layout } = stage1()
    const centre = { x: 0, y: 0 }
    obstacleShapeCentre(layout[0], art.obstacles[layout[0].pieceIndex], centre)
    obstacles.closeArena(centre.x, centre.y, 300, true)
    const active = Array.from(obstacles.field.active).filter((flag) => flag === 1).length

    obstacles.setShapeOutlines(true)

    expect(graphicsOf(scene)[0].strokeRoundedRect).toHaveBeenCalledTimes(active)
  })

  it("destroys the Graphics with the obstacles", () => {
    const scene = makeScene()
    const obstacles = build(scene)
    obstacles.setShapeOutlines(true)
    const [graphics] = graphicsOf(scene)

    obstacles.destroy()
    obstacles.destroy()

    expect(graphics.destroy).toHaveBeenCalledTimes(1)
  })
})
