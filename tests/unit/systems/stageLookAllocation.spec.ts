import { describe, expect, it, vi } from "vitest"
import type * as Phaser from "phaser"
import { resolveStageLook } from "@/data/stageLayout.rules"
import {
  LOOKS,
  OBSTACLE_FADE_MS,
  PARTICLE_POOL_MAX,
  PARTICLE_TUNING,
} from "@/data/stageLooks.config"
import { stageEdgeKey, stageGroundKey, stagePropsKey } from "@/game/stageArt/stageArtAssets"
import { StageLookSystem } from "@/game/systems/StageLookSystem"
import type { LookId } from "@/types/stageLooks"
import { lookFrameSizes } from "tests/helpers/meadowFrameSizes"
import { createSceneStub } from "tests/helpers/phaserStub"
import type { createSpriteStub } from "tests/helpers/phaserStub"

// Feature 022 T015 (FR-020, Principle V; tasks.md "Allocation"; pattern of obstacleAllocation.spec):
// after the setup of stages 2-5 (the four new looks), 300 frames of `StageLookSystem.update` create
// no game object, texture or tween: the particles of every kind, the crypt's torches and the
// obstacle fades of an arena close and open all run on what the constructors made. Values are read
// from `LOOKS` and `PARTICLE_TUNING`, so tuning the data does not change this test.

const FRAMES = 300
const FRAME_MS = 16
const ARENA_CLOSE_FRAME = 50
const ARENA_OPEN_FRAME = 150
const EDGE_IMAGE_HEIGHT = 128
const POLLEN_TEXTURE_KEY = "stage_pollen"
const LEAF_TEXTURE_KEY = "stage_particle_leaf"
// Larger than the field, so the arena circle covers every obstacle of the stage.
const ARENA_RADIUS_PX = 5000

const NEW_LOOK_STAGES: readonly { stage: number; lookId: LookId }[] = [
  { stage: 2, lookId: "autumnForest" },
  { stage: 3, lookId: "emeraldJungle" },
  { stage: 4, lookId: "frostpeakPass" },
  { stage: 5, lookId: "darkCrypt" },
]

type StubImage = ReturnType<typeof createSpriteStub>

describe.each(NEW_LOOK_STAGES)(
  "stage $stage ($lookId): the look's hot paths create nothing (feature 022)",
  ({ stage, lookId }) => {
    it("runs 300 frames without any scene.add, scene.make, texture or tween call", () => {
      const art = LOOKS[lookId].art
      if (art === null) throw new Error(`${lookId} has art`)
      const tuning = PARTICLE_TUNING[art.particleKind]
      const propsKey = stagePropsKey(lookId)

      const scene = createSceneStub()
      const loaded = [stageGroundKey(lookId), stageEdgeKey(lookId), propsKey]
      scene.textures.exists.mockImplementation((key: string) => loaded.includes(key))
      const atlasSizes = lookFrameSizes(lookId)
      scene.textures.getFrame.mockImplementation((key: string, frame?: string) => {
        if (key === stageEdgeKey(lookId)) return { realWidth: 58, realHeight: EDGE_IMAGE_HEIGHT }
        if (key === propsKey && frame !== undefined && atlasSizes[frame] !== undefined) {
          return { realWidth: atlasSizes[frame].w, realHeight: atlasSizes[frame].h }
        }
        return key === propsKey ? null : { realWidth: 1, realHeight: 1 }
      })

      const system = new StageLookSystem(
        scene as unknown as Phaser.Scene,
        resolveStageLook(stage),
        stage
      )
      expect(system.usesArt).toBe(true)
      const arenaLink = system.arenaLink
      if (arenaLink === null) throw new Error(`${lookId} has obstacles`)

      // The images the setup made, told apart by texture key and frame.
      const created: { image: StubImage; key: string | undefined; frame: string | undefined }[] =
        scene.add.image.mock.calls.map((call, index) => ({
          image: scene.add.image.mock.results[index].value,
          key: call[2],
          frame: call[3],
        }))
      const specks = created
        .filter(({ key }) => key === POLLEN_TEXTURE_KEY || key === LEAF_TEXTURE_KEY)
        .map(({ image }) => image)
      const obstacleFrames = art.obstacles.map((piece) => piece.frame)
      const obstacleImages = created
        .filter(({ key, frame }) => key === propsKey && obstacleFrames.includes(frame ?? ""))
        .map(({ image }) => image)
      const fires = created
        .filter(
          ({ key, frame }) =>
            key === propsKey && art.edgeTorches?.fireFrames.includes(frame ?? "") === true
        )
        .map(({ image }) => image)
      const handles = created.filter(
        ({ key, frame }) => key === propsKey && frame === art.edgeTorches?.handleFrame
      )

      // Not vacuous: the things the loop steps really exist (the setup made them).
      expect(specks).toHaveLength(Math.min(PARTICLE_POOL_MAX, art.particleCount))
      expect(specks.length).toBeGreaterThan(0)
      expect(tuning.texture === "leaf" ? LEAF_TEXTURE_KEY : POLLEN_TEXTURE_KEY).toBe(
        created.find(({ image }) => image === specks[0])?.key
      )
      expect(obstacleImages).toHaveLength(art.obstacleCount)
      expect(obstacleImages.length).toBeGreaterThan(0)
      if (art.edgeTorches === null) {
        expect(fires).toHaveLength(0)
        expect(handles).toHaveLength(0)
      } else {
        // A torch is a handle and a flame; there are many of them around the field.
        expect(handles.length).toBeGreaterThan(0)
        expect(fires).toHaveLength(handles.length)
      }

      // Every mock under add, make, physics.add, time and tweens, plus the texture creation.
      const mocksOf = (group: object) =>
        Object.values(group).filter((member) => vi.isMockFunction(member))
      const counts = () =>
        [
          ...mocksOf(scene.add),
          ...mocksOf(scene.make),
          ...mocksOf(scene.physics.add),
          ...mocksOf(scene.time),
          ...mocksOf(scene.tweens),
          scene.textures.createCanvas,
        ].map((mock) => mock.mock.calls.length)
      const before = counts()
      const positionCallsBefore = specks.map((speck) => speck.setPosition.mock.calls.length)
      const frameCallsBefore = fires.map((fire) => fire.setFrame.mock.calls.length)

      let lowestObstacleAlpha = 1
      let hiddenObstacles = 0
      for (let frame = 0; frame < FRAMES; frame++) {
        if (frame === ARENA_CLOSE_FRAME) arenaLink.closeArena(0, 0, ARENA_RADIUS_PX, false)
        if (frame === ARENA_OPEN_FRAME) arenaLink.openArena()
        system.update(FRAME_MS)
        for (const obstacle of obstacleImages) {
          lowestObstacleAlpha = Math.min(lowestObstacleAlpha, obstacle.alpha)
        }
        if (frame === ARENA_OPEN_FRAME - 1) {
          hiddenObstacles = obstacleImages.filter((obstacle) => !obstacle.visible).length
        }
      }

      expect(counts()).toEqual(before)

      // The paths really ran. Particles: every speck was placed and set to a position each frame.
      for (const [index, speck] of specks.entries()) {
        expect(speck.visible).toBe(true)
        expect(speck.setPosition.mock.calls.length - positionCallsBefore[index]).toBe(FRAMES)
      }
      // Torches: every flame advanced to other frames over 4,800 ms (several fire frame times).
      for (const [index, fire] of fires.entries()) {
        expect(fire.setFrame.mock.calls.length).toBeGreaterThan(frameCallsBefore[index])
      }
      // Obstacle fades: the arena faded every obstacle out (the fade is shorter than the closed
      // span) and back in after it opened.
      expect(OBSTACLE_FADE_MS).toBeLessThan((ARENA_OPEN_FRAME - ARENA_CLOSE_FRAME) * FRAME_MS)
      expect(OBSTACLE_FADE_MS).toBeLessThan((FRAMES - ARENA_OPEN_FRAME) * FRAME_MS)
      expect(lowestObstacleAlpha).toBe(0)
      expect(hiddenObstacles).toBe(obstacleImages.length)
      for (const obstacle of obstacleImages) {
        expect(obstacle.visible).toBe(true)
        expect(obstacle.alpha).toBe(1)
      }
    })
  }
)
