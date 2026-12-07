import { describe, expect, it, vi } from "vitest"
import { createCamerasStub, createHealPickupsStub } from "tests/helpers/healPickupsStub"
import { RunScene } from "@/game/scenes/RunScene"
import {
  STAGE_ART_URLS,
  stageEdgeKey,
  stageGroundKey,
  stagePropsKey,
} from "@/game/stageArt/stageArtAssets"
import { StageLookSystem } from "@/game/systems/StageLookSystem"
import { LOOKS } from "@/data/stageLooks.config"
import type { LookId } from "@/types/stageLooks"
import { createSceneStub, type SpriteGPULayerStub } from "tests/helpers/phaserStub"
import { toStageId } from "@/types/ids"
import type { MidRunSnapshot } from "@/types/save"

// Feature 020 (T007; research R10; FR-018, SC-004): the scene loads the stage look's files itself,
// only for a stage whose look has art and only when they are not cached.

interface PreloadProbe {
  init: (data?: object) => void
  preload: () => void
  textures: { exists: ReturnType<typeof vi.fn> }
  cache: { json: { exists: ReturnType<typeof vi.fn> } }
  load: {
    atlas: ReturnType<typeof vi.fn>
    json: ReturnType<typeof vi.fn>
    image: ReturnType<typeof vi.fn>
    spritesheet: ReturnType<typeof vi.fn>
  }
}

const MEADOW_KEYS = [
  stageGroundKey("sunlitMeadow"),
  stageEdgeKey("sunlitMeadow"),
  stagePropsKey("sunlitMeadow"),
]

const lookKeys = (lookId: LookId): string[] => [
  stageGroundKey(lookId),
  stageEdgeKey(lookId),
  stagePropsKey(lookId),
]

const createProbe = (options: { cachedTextures?: string[] } = {}) => {
  const scene = Object.create(RunScene.prototype) as PreloadProbe
  const cachedTextures = options.cachedTextures ?? []
  scene.textures = { exists: vi.fn((key: string) => cachedTextures.includes(key)) }
  scene.cache = { json: { exists: vi.fn(() => false) } }
  scene.load = { atlas: vi.fn(), json: vi.fn(), image: vi.fn(), spritesheet: vi.fn() }
  return scene
}

const startStage = (scene: PreloadProbe, stageNumber: number) => {
  scene.init({
    stageId: toStageId(`stage_${stageNumber}`),
    difficulty: "normal",
    stageLengthMs: 900_000,
  })
}

// Every key a load call was made with (image, atlas, json), whatever the loader method
const loadedKeys = (scene: PreloadProbe): string[] =>
  [...scene.load.image.mock.calls, ...scene.load.atlas.mock.calls, ...scene.load.json.mock.calls]
    .map((call) => call[0] as string)
    .filter((key) => key.startsWith("stage_"))

describe("RunScene.preload stage look", () => {
  it("loads the meadow ground, edge and props atlas once each on stage 1", () => {
    const scene = createProbe()
    startStage(scene, 1)

    scene.preload()

    const urls = STAGE_ART_URLS.sunlitMeadow
    expect(urls).toBeDefined()
    const groundCalls = scene.load.image.mock.calls.filter(
      (call) => call[0] === stageGroundKey("sunlitMeadow")
    )
    const edgeCalls = scene.load.image.mock.calls.filter(
      (call) => call[0] === stageEdgeKey("sunlitMeadow")
    )
    const propsCalls = scene.load.atlas.mock.calls.filter(
      (call) => call[0] === stagePropsKey("sunlitMeadow")
    )
    expect(groundCalls).toEqual([[stageGroundKey("sunlitMeadow"), urls?.ground]])
    expect(edgeCalls).toEqual([[stageEdgeKey("sunlitMeadow"), urls?.edge]])
    expect(propsCalls).toEqual([[stagePropsKey("sunlitMeadow"), urls?.propsImage, urls?.propsJson]])
    expect(loadedKeys(scene).sort()).toEqual([...MEADOW_KEYS].sort())
  })

  it("loads none of them when they are already cached", () => {
    const scene = createProbe({ cachedTextures: MEADOW_KEYS })
    startStage(scene, 1)

    scene.preload()

    expect(loadedKeys(scene)).toEqual([])
  })

  it("loads only the missing ones", () => {
    const scene = createProbe({ cachedTextures: [stageGroundKey("sunlitMeadow")] })
    startStage(scene, 1)

    scene.preload()

    expect(loadedKeys(scene).sort()).toEqual(
      [stageEdgeKey("sunlitMeadow"), stagePropsKey("sunlitMeadow")].sort()
    )
  })

  it("loads the same files for stage 6, which has the meadow look too", () => {
    const scene = createProbe()
    startStage(scene, 6)

    scene.preload()

    expect(loadedKeys(scene).sort()).toEqual([...MEADOW_KEYS].sort())
  })

  // feature 022: every look has art (FR-001), so stage 2 loads the autumn look and nothing else
  it("loads the autumn ground, edge and atlas only on stage 2", () => {
    const scene = createProbe()
    startStage(scene, 2)

    scene.preload()

    const urls = STAGE_ART_URLS.autumnForest
    expect(loadedKeys(scene).sort()).toEqual(lookKeys("autumnForest").sort())
    expect(scene.load.image.mock.calls).toContainEqual([
      stageGroundKey("autumnForest"),
      urls.ground,
    ])
    expect(scene.load.image.mock.calls).toContainEqual([stageEdgeKey("autumnForest"), urls.edge])
    expect(scene.load.atlas.mock.calls).toContainEqual([
      stagePropsKey("autumnForest"),
      urls.propsImage,
      urls.propsJson,
    ])
  })

  it.each([
    [3, "emeraldJungle"],
    [4, "frostpeakPass"],
    [5, "darkCrypt"],
  ] as const)("loads only the own look on stage %i", (stage, lookId) => {
    const scene = createProbe()
    startStage(scene, stage)

    scene.preload()

    expect(loadedKeys(scene).sort()).toEqual(lookKeys(lookId).sort())
  })

  it("loads no stage art on the cold boot, when no stage is set", () => {
    const scene = createProbe()
    scene.init({})

    scene.preload()

    expect(loadedKeys(scene)).toEqual([])
  })
})

// Feature 020 T009 (contracts/stage-look-system.md "RunScene wiring"): create() calls
// setupStageLook(), which builds the stage look system and sets the camera bounds; shutdown()
// destroys it. Prototype probes, as every RunScene spec (no full create()).
interface SetupProbe {
  init: (data?: object) => void
  setupStageLook: () => void
  shutdown: () => void
  stageLook: StageLookSystem | null
  isActive: boolean
  unsubs: Array<() => void>
  add: ReturnType<typeof createSceneStub>["add"]
  make: ReturnType<typeof createSceneStub>["make"]
  textures: {
    exists: ReturnType<typeof vi.fn>
    getFrame: ReturnType<typeof vi.fn>
    createCanvas: ReturnType<typeof vi.fn>
  }
  cameras: {
    main: {
      setBounds: ReturnType<typeof vi.fn>
      width: number
      height: number
      worldView: { x: number; y: number; width: number; height: number }
    }
  }
}

const createSetupProbe = (cachedTextures: string[] = []) => {
  const stub = createSceneStub()
  const scene = Object.create(RunScene.prototype) as SetupProbe
  scene.add = stub.add
  scene.make = stub.make
  scene.textures = {
    exists: vi.fn((key: string) => cachedTextures.includes(key) || key === "tile_stone"),
    getFrame: vi.fn(() => ({ realWidth: 58, realHeight: 64 })),
    createCanvas: stub.textures.createCanvas,
  }
  // feature 020: Phase D feedback: the pollen reads the camera's world view
  scene.cameras = {
    main: {
      setBounds: vi.fn(),
      width: 800,
      height: 600,
      worldView: { x: -400, y: -300, width: 800, height: 600 },
    },
  }
  return scene
}

describe("RunScene.setupStageLook", () => {
  // feature 022: every look has art, so the fallback is a load failure (FR-016)
  it("sets the field-sized camera bounds for stage 2 when the look's textures failed to load", () => {
    const scene = createSetupProbe()
    startStage(scene as unknown as PreloadProbe, 2)

    scene.setupStageLook()

    expect(scene.stageLook).toBeInstanceOf(StageLookSystem)
    expect(scene.stageLook?.usesArt).toBe(false)
    expect(scene.cameras.main.setBounds).toHaveBeenCalledWith(-1500, -1500, 3000, 3000)
  })

  it("grows the camera bounds by the edge width for stage 2 when the textures are there", () => {
    const edgeWidthPx = LOOKS.autumnForest.art?.edgeWidthPx ?? 0
    expect(edgeWidthPx).toBe(64)
    const scene = createSetupProbe(lookKeys("autumnForest"))
    startStage(scene as unknown as PreloadProbe, 2)

    scene.setupStageLook()

    expect(scene.stageLook?.usesArt).toBe(true)
    expect(scene.cameras.main.setBounds).toHaveBeenCalledWith(
      -1500 - edgeWidthPx,
      -1500 - edgeWidthPx,
      3000 + 2 * edgeWidthPx,
      3000 + 2 * edgeWidthPx
    )
  })

  it("uses the fallback explicitly on the cold boot, even with the meadow textures cached", () => {
    const scene = createSetupProbe(MEADOW_KEYS)
    scene.init({})

    scene.setupStageLook()

    expect(scene.stageLook?.usesArt).toBe(false)
    expect(scene.cameras.main.setBounds).toHaveBeenCalledWith(-1500, -1500, 3000, 3000)
  })

  // FR-012 / SC-002: the look never depends on resume data (nor on the seed init sets beside it).
  it("builds the same look on a resumed run as on a fresh one", () => {
    const resumeSnapshot = { savedAt: 1 } as unknown as MidRunSnapshot
    const stageData = {
      stageId: toStageId("stage_1"),
      difficulty: "normal",
      stageLengthMs: 900_000,
    }
    const fresh = createSetupProbe(MEADOW_KEYS)
    fresh.init({ ...stageData, seed: "fresh-seed" })
    const resumed = createSetupProbe(MEADOW_KEYS)
    resumed.init({ ...stageData, resumeSnapshot, seed: "resumed-seed" })

    fresh.setupStageLook()
    resumed.setupStageLook()

    const freshLayer = fresh.add.spriteGPULayer.mock.results[0].value as SpriteGPULayerStub
    const resumedLayer = resumed.add.spriteGPULayer.mock.results[0].value as SpriteGPULayerStub
    expect(freshLayer.members.length).toBeGreaterThan(0)
    expect(resumedLayer.members).toEqual(freshLayer.members)
    expect(resumed.cameras.main.setBounds.mock.calls).toEqual(
      fresh.cameras.main.setBounds.mock.calls
    )
  })

  it("destroys the stage look on shutdown", () => {
    const scene = createSetupProbe()
    startStage(scene as unknown as PreloadProbe, 2)
    scene.setupStageLook()
    const destroy = vi.spyOn(scene.stageLook as StageLookSystem, "destroy")
    scene.isActive = true
    scene.unsubs = []

    scene.shutdown()

    expect(destroy).toHaveBeenCalledTimes(1)
  })

  it("does not throw on shutdown when there is no stage look", () => {
    const scene = createSetupProbe()
    scene.isActive = true
    scene.unsubs = []

    expect(() => scene.shutdown()).not.toThrow()
  })
})

/** The members update() touches, as plain stubs (pattern of the speed probe in RunSceneCapture). */
const createUpdateProbeState = (move: ReturnType<typeof vi.fn>) => ({
  isActive: true,
  waitingForStart: false,
  runEnded: false,
  runElapsedMs: 0,
  debugSpeed: 1,
  blinkScale: 1, // feature 039 T007: the scene's own Blink scale (a field the probe does not initialise)
  dyingRemainingMs: 0,
  lastHpEmit: 0,
  lastCombatEmit: 0,
  healEmitPending: false,
  healEmitCooldownMs: 0,
  playerHurtCooldownMs: 0,
  counterEmitElapsedMs: 0,
  lastEmittedKills: 0,
  lastEmittedGold: 0,
  kills: 0,
  runGold: 0,
  touchWindow: { windowMs: 0 },
  input$: { readVector: () => ({ x: 0, y: 0 }) },
  vectorScratch: { x: 0, y: 0 },
  victoryCollector: { isCollecting: false },
  specialSkills: { update: vi.fn() },
  damageNumbers: { update: vi.fn() }, // feature 027: the labels step in the frame
  player: { hp: 10, move, getWorldPosition: () => ({ x: 0, y: 0 }) },
  arena: { constrain: vi.fn() },
  bossDir: { allBosses: [], update: vi.fn() },
  enemies: { update: vi.fn() },
  corpses: { update: vi.fn() }, // feature 034
  bolts: { update: vi.fn() },
  abilities: { update: vi.fn() },
  projectiles: { update: vi.fn() },
  basicAttack: { update: vi.fn() },
  activeSkills: { update: vi.fn(), clear: vi.fn() },
  skillChests: { update: vi.fn() }, // feature 028
  healPickups: createHealPickupsStub(), // feature 043
  cameras: createCamerasStub(),
  xpSystem: { update: vi.fn() },
  killCoins: { update: vi.fn() }, // feature 037 Revision 2
  gearDrops: { update: vi.fn() },
  stageDir: { update: vi.fn(), stageTimeMs: 0 },
  // Feature 039 T005: the main and victory-collect frames step the world themselves.
  physics: { world: { isPaused: false, update: vi.fn(), step: vi.fn() } },
  physicsSlicesScratch: { count: 0, sliceMs: 0 },
})

// Feature 020 T010 (FR-006): a look with an edge grows the camera bounds, never the playable area.
describe("RunScene.setupStageLook with the meadow look", () => {
  const edgeWidth = LOOKS.sunlitMeadow.art?.edgeWidthPx ?? 0

  it("sets the bounds to the field plus the edge width on every side for stage 1", () => {
    expect(edgeWidth).toBeGreaterThan(0)
    const scene = createSetupProbe(MEADOW_KEYS)
    startStage(scene as unknown as PreloadProbe, 1)

    scene.setupStageLook()

    expect(scene.stageLook?.usesArt).toBe(true)
    expect(scene.cameras.main.setBounds).toHaveBeenCalledWith(
      -1500 - edgeWidth,
      -1500 - edgeWidth,
      3000 + 2 * edgeWidth,
      3000 + 2 * edgeWidth
    )
  })

  it("still limits the hero to the field", () => {
    const scene = createSetupProbe(MEADOW_KEYS)
    startStage(scene as unknown as PreloadProbe, 1)
    scene.setupStageLook()
    const move = vi.fn()
    Object.assign(scene, createUpdateProbeState(move))
    ;(scene as unknown as { update: (time: number, delta: number) => void }).update(0, 16)

    // Feature 021: the 5th argument is the stage's obstacle field (the meadow has one).
    expect(scene.stageLook?.obstacles).not.toBeNull()
    expect(move).toHaveBeenCalledWith(
      expect.anything(),
      expect.any(Number),
      -1500,
      1500,
      scene.stageLook?.obstacles
    )
  })
})

// Feature 020 T012 (contracts/stage-look-system.md "RunScene wiring"): the pollen and vignette step
// from update() with the effective delta in the play path, with the plain delta while the victory
// loot is collected, and not while the hero is dying or the run waits for its start.
describe("RunScene.update steps the stage look", () => {
  type UpdateProbe = { update: (time: number, delta: number) => void } & Record<string, unknown>

  const createStepProbe = (overrides: Record<string, unknown> = {}) => {
    const scene = Object.create(RunScene.prototype) as UpdateProbe
    const stageLookUpdate = vi.fn()
    Object.assign(scene, createUpdateProbeState(vi.fn()), {
      stageLook: { update: stageLookUpdate },
      updateDying: vi.fn(),
      ...overrides,
    })
    return { scene, stageLookUpdate }
  }

  it("passes the effective delta in the play path", () => {
    const { scene, stageLookUpdate } = createStepProbe()

    scene.update(0, 16)

    expect(stageLookUpdate).toHaveBeenCalledTimes(1)
    expect(stageLookUpdate).toHaveBeenCalledWith(16)
  })

  it("passes four times the delta at debug speed 4", () => {
    const { scene, stageLookUpdate } = createStepProbe({ debugSpeed: 4 })

    scene.update(0, 16)

    expect(stageLookUpdate).toHaveBeenCalledWith(64)
  })

  it("passes the delta scaled by the blink slow motion", () => {
    // Feature 039 T007: the Blink scale is the scene's `blinkScale`, no longer read from the skill system.
    const { scene, stageLookUpdate } = createStepProbe({ blinkScale: 0.5 })

    scene.update(0, 16)

    expect(stageLookUpdate).toHaveBeenCalledWith(8)
  })

  it("passes the plain delta in the victory-collect path", () => {
    const { scene, stageLookUpdate } = createStepProbe({
      victoryCollector: { isCollecting: true, update: vi.fn() },
      debugSpeed: 4,
      gearDrops: { update: vi.fn() },
      tickRunCounters: vi.fn(),
    })

    scene.update(0, 16)

    expect(stageLookUpdate).toHaveBeenCalledTimes(1)
    expect(stageLookUpdate).toHaveBeenCalledWith(16)
  })

  // 039 FR-013: the scenery moves until the result screen, so the dying path steps the stage look too.
  it("steps in the dying path, on the frame delta", () => {
    // The real updateDying runs (not a stub).
    const move = vi.fn()
    const pause = vi.fn()
    const { scene, stageLookUpdate } = createStepProbe({
      dyingRemainingMs: 500,
      player: { hp: 0, move },
      lightning: null,
      hitSparks: null,
      scene: { pause },
    })
    Reflect.deleteProperty(scene, "updateDying")

    scene.update(0, 16)

    expect(move).toHaveBeenCalledTimes(1)
    expect(pause).not.toHaveBeenCalled()
    expect(stageLookUpdate).toHaveBeenCalledTimes(1)
    expect(stageLookUpdate).toHaveBeenCalledWith(16)
  })

  it("does not step while waiting for the start", () => {
    const { scene, stageLookUpdate } = createStepProbe({ waitingForStart: true })

    scene.update(0, 16)

    expect(stageLookUpdate).not.toHaveBeenCalled()
  })

  it("runs without a stage look", () => {
    const { scene } = createStepProbe({ stageLook: null })

    expect(() => scene.update(0, 16)).not.toThrow()
  })
})
