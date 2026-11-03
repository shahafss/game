import { describe, it, expect } from "vitest"
import {
  STAGES_OUTPUT_DIR,
  STAGE_LOOK_BUDGET_BYTES,
  STAGE_LOOK_BUILDS,
  alignFireFrames,
  checkEdgeBand,
  checkEdgeCrop,
  checkStageInputs,
  selectLookBuilds,
} from "../../../scripts/stage-art/config.ts"
import type { StageLookBuild, StagePieceSource } from "../../../scripts/stage-art/config.ts"
import { LOOKS, LOOK_IDS } from "@/data/stageLooks.config"

// Feature 020 (T005): the pure input check of the stage art build and the piece list it reads. No
// file is read; `exists` is injected. The default test environment is used because tests/setup.ts
// needs a window (same as tests/unit/effectArt/buildConfig.spec.ts).

const PACK_FOLDER = "craftpix-901235-2d-rpg-summer-tileset"

function meadowBuild(): StageLookBuild {
  const build = STAGE_LOOK_BUILDS.find((entry) => entry.lookId === "sunlitMeadow")
  if (!build) throw new Error("no sunlitMeadow build")
  return build
}

// Feature 022 (T003, reason "feature 022: four more builds and a second pack"): a piece with a
// `sourceDir` is read from `<packsDir>/<sourceDir>/<file>`, the lip exists only when the edge has
// one, and the crypt's torch handle and fire frames are inputs too.
function pieceFolder(packsDir: string, build: StageLookBuild, piece: StagePieceSource): string {
  return piece.sourceDir
    ? `${packsDir}/${piece.sourceDir}`
    : `${packsDir}/${build.packFolder}/${build.pngDir}`
}

function everyPath(packsDir: string, builds: readonly StageLookBuild[] = STAGE_LOOK_BUILDS) {
  const paths = new Set<string>()
  for (const build of builds) {
    const dir = `${packsDir}/${build.packFolder}/${build.pngDir}`
    paths.add(`${packsDir}/${build.packFolder}`)
    paths.add(`${dir}/${build.groundFile}`)
    paths.add(`${dir}/${build.edge.fillFile}`)
    if (build.edge.lipFile) paths.add(`${dir}/${build.edge.lipFile}`)
    const pieces = [
      ...build.props,
      ...build.obstacles,
      ...(build.torch ? [build.torch.handle, ...build.torch.fireFrames] : []),
    ]
    for (const piece of pieces) {
      if (piece.sourceDir) paths.add(`${packsDir}/${piece.sourceDir.split("/")[0]}`)
      paths.add(`${pieceFolder(packsDir, build, piece)}/${piece.file}`)
    }
  }
  return paths
}

const FAKE_PACK = "craftpix-fake-dungeon"
const FAKE_ICONS = "craftpix-fake-icons"

// A crypt-shaped build: a lip-less edge with a fillTop, icons from a second pack, a torch whose
// fire frames come from a folder inside the first pack.
function fakeCryptBuild(): StageLookBuild {
  const bone = (id: number): StagePieceSource => ({
    key: `bone_${id}`,
    file: `${id}.png`,
    scale: 0.2,
    sourceDir: `${FAKE_ICONS}/PNG/without_shadow`,
  })
  const fire = (id: number): StagePieceSource => ({
    key: `fire_${id}`,
    file: `${id}.png`,
    scale: 0.2,
    sourceDir: `${FAKE_PACK}/Animations_fire/SCML/PNG`,
  })
  return {
    lookId: "darkCrypt",
    packFolder: FAKE_PACK,
    pngDir: "PNG",
    groundFile: "land.png",
    groundScale: 0.5,
    groundModulate: { brightness: 1.35, saturation: 1 },
    edge: { fillFile: "wall_1.png", fillRows: 230, fillTop: 11, scale: 0.2783 },
    props: [{ key: "greenery_1", file: "greenery_1.png", scale: 0.3 }, bone(1), bone(3)],
    obstacles: [{ key: "decor_2", file: "decor_2.png", scale: 0.4 }],
    torch: {
      handle: { key: "torch", file: "decor_29.png", scale: 0.26 },
      fireFrames: [fire(1), fire(2)],
    },
  }
}

const DUNGEON_FOLDER = "craftpix-891134-2d-top-down-dungeon-tileset"
const ICONS_FOLDER = "craftpix-net-101210-skull-and-bone-rpg-icons"
const BONES_DIR = `${ICONS_FOLDER}/PNG/without_shadow`
const FIRE_DIR = `${DUNGEON_FOLDER}/Animations_fire/SCML/PNG`

const numbered = (prefix: string, ...ids: number[]): string[] => ids.map((id) => `${prefix}_${id}`)
const range = (from: number, to: number): number[] =>
  Array.from({ length: to - from + 1 }, (_, index) => from + index)

// Feature 022 (research R2): the piece keys of each look, props and obstacles
const LOOK_PIECES: Record<string, { props: string[]; obstacles: string[] }> = {
  autumnForest: {
    props: [...numbered("greenery", ...range(1, 9)), ...numbered("decor", 5, 6, 7)],
    obstacles: [...numbered("stones", ...range(2, 6)), "decor_1", ...numbered("tree", 13, 14, 15)],
  },
  emeraldJungle: {
    props: [...numbered("greenery", 1, 2, 3, 4, 5, 7, 8, 9, 10), "decor_5"],
    obstacles: [...numbered("stones", ...range(4, 10)), "tree_11", "tree_13", "decor_1"],
  },
  frostpeakPass: {
    props: numbered("greenery", ...range(1, 9)),
    obstacles: [...numbered("stones", ...range(2, 7)), "decor_9", ...numbered("tree", 13, 14, 15)],
  },
  darkCrypt: {
    props: [
      ...numbered("greenery", 1, 3, 4, 6, 7),
      ...numbered("decor", 14, 15, 31),
      ...numbered("bone", 1, 3, 15, 17, 21, 41),
    ],
    obstacles: [
      ...numbered("decor", 2, 17, 20, 21),
      ...numbered("bricks", 3, 5, 7, 9, 10),
      ...numbered("stones", 4, 6, 7),
    ],
  },
}

const NEW_LOOK_IDS = Object.keys(LOOK_PIECES)

function buildOf(lookId: string): StageLookBuild {
  const build = STAGE_LOOK_BUILDS.find((entry) => entry.lookId === lookId)
  if (!build) throw new Error(`no ${lookId} build`)
  return build
}

// Every piece a build packs into its atlas: props, obstacles and (crypt) the torch
function atlasPieces(build: StageLookBuild): StagePieceSource[] {
  return [
    ...build.props,
    ...build.obstacles,
    ...(build.torch ? [build.torch.handle, ...build.torch.fireFrames] : []),
  ]
}

describe("STAGE_LOOK_BUILDS", () => {
  // feature 022: every look has art (FR-001); was "has exactly one entry, the meadow"
  it("has one entry per look, in LOOK_IDS order", () => {
    expect(STAGE_LOOK_BUILDS.map((build) => build.lookId)).toEqual([...LOOK_IDS])
    expect(STAGE_LOOK_BUILDS).toHaveLength(5)
  })

  it("has the meadow entry with the pack's folders and files", () => {
    const build = meadowBuild()
    expect(LOOK_IDS).toContain(build.lookId)
    expect(build.packFolder).toBe(PACK_FOLDER)
    expect(build.pngDir).toBe("PNG")
    expect(build.groundFile).toBe("bg.png")
    expect(build.groundScale).toBeGreaterThan(0)
    expect(build.edge.fillFile).toBe("land_17.png")
    // land_17 has 237 fully opaque rows; the rows below fade into a transparent shadow
    expect(build.edge.fillRows).toBeGreaterThanOrEqual(1)
    expect(build.edge.fillRows).toBeLessThanOrEqual(237)
    expect(build.edge.lipFile).toBe("land_18.png")
    expect(build.edge.lipRows).toBeGreaterThan(0)
    expect(build.edge.scale).toBeGreaterThan(0)
    expect(build.groundModulate).toBeUndefined()
    expect(build.torch).toBeUndefined()
  })

  // data-model "Build config": folders, ground and edge recipes of the four new looks
  it("gives autumn, jungle and frost their pack, bg.png at 0.5 and the meadow's edge recipe", () => {
    const folders: Record<string, string> = {
      autumnForest: "craftpix-611011-2d-rpg-autumn-tileset",
      emeraldJungle: "craftpix-781551-2d-rpg-tropical-tileset",
      frostpeakPass: "craftpix-891123-2d-rpg-winter-tileset",
    }
    for (const [lookId, folder] of Object.entries(folders)) {
      const build = buildOf(lookId)
      expect(build.packFolder, lookId).toBe(folder)
      expect(build.pngDir, lookId).toBe("PNG")
      expect(build.groundFile, lookId).toBe("bg.png")
      expect(build.groundScale, lookId).toBe(0.5)
      expect(build.edge, lookId).toEqual(meadowBuild().edge)
      expect(build.torch, lookId).toBeUndefined()
    }
  })

  it("gives the crypt the dungeon pack, land.png at 0.5 and a lip-less wall_1 edge", () => {
    const build = buildOf("darkCrypt")
    expect(build.packFolder).toBe(DUNGEON_FOLDER)
    expect(build.pngDir).toBe("PNG")
    expect(build.groundFile).toBe("land.png")
    expect(build.groundScale).toBe(0.5)
    expect(build.edge.fillFile).toBe("wall_1.png")
    expect(build.edge.fillTop).toBe(11)
    expect(build.edge.fillRows).toBe(230)
    expect(build.edge.lipFile).toBeUndefined()
    expect(build.edge.lipRows).toBeUndefined()
    // 230 source rows at the scale are the 64 px edge width
    expect(build.edge.scale).toBeCloseTo(64 / 230, 3)
  })

  // research R7: the start values of the two looks that need a build-time modulate
  it("modulates the jungle (desaturate) and the crypt (lighten) ground only", () => {
    expect(buildOf("emeraldJungle").groundModulate).toEqual({ brightness: 1.1, saturation: 0.7 })
    expect(buildOf("darkCrypt").groundModulate).toEqual({ brightness: 1.35, saturation: 1 })
    expect(buildOf("autumnForest").groundModulate).toBeUndefined()
    expect(buildOf("frostpeakPass").groundModulate).toBeUndefined()
  })

  it("builds exactly the props and obstacles research R2 lists for each new look", () => {
    for (const lookId of NEW_LOOK_IDS) {
      const build = buildOf(lookId)
      expect(build.props.map((piece) => piece.key).sort(), `${lookId} props`).toEqual(
        [...LOOK_PIECES[lookId].props].sort()
      )
      expect(build.obstacles.map((piece) => piece.key).sort(), `${lookId} obstacles`).toEqual(
        [...LOOK_PIECES[lookId].obstacles].sort()
      )
    }
  })

  it("has unique keys per look across props, obstacles and torch pieces, and positive scales", () => {
    for (const build of STAGE_LOOK_BUILDS) {
      const pieces = atlasPieces(build)
      const keys = pieces.map((piece) => piece.key)
      expect(new Set(keys).size, build.lookId).toBe(keys.length)
      for (const piece of pieces)
        expect(piece.scale, `${build.lookId} ${piece.key}`).toBeGreaterThan(0)
    }
  })

  it("names each file <key>.png except the torch handle, the bones and the fire frames", () => {
    for (const lookId of NEW_LOOK_IDS) {
      const build = buildOf(lookId)
      for (const piece of [...build.props, ...build.obstacles]) {
        const bone = /^bone_(\d+)$/.exec(piece.key)
        if (bone) {
          expect(piece.file, piece.key).toBe(`${bone[1]}.png`)
          expect(piece.sourceDir, piece.key).toBe(BONES_DIR)
        } else {
          expect(piece.file, `${lookId} ${piece.key}`).toBe(`${piece.key}.png`)
          expect(piece.sourceDir, `${lookId} ${piece.key}`).toBeUndefined()
        }
      }
    }
    const torch = buildOf("darkCrypt").torch
    expect(torch).toBeDefined()
    if (!torch) return
    expect(torch.handle).toMatchObject({ key: "torch", file: "decor_29.png" })
    expect(torch.handle.sourceDir).toBeUndefined()
    for (const frame of torch.fireFrames) {
      const id = /^fire_(\d+)$/.exec(frame.key)?.[1]
      expect(id, frame.key).toBeDefined()
      expect(frame.file).toBe(`${id}.png`)
      expect(frame.sourceDir).toBe(FIRE_DIR)
    }
  })

  it("gives only the crypt a torch: handle decor_29 as key torch, fire frames fire_1 to fire_7 on one scale", () => {
    for (const build of STAGE_LOOK_BUILDS) {
      if (build.lookId !== "darkCrypt") expect(build.torch, build.lookId).toBeUndefined()
    }
    const torch = buildOf("darkCrypt").torch
    expect(torch).toBeDefined()
    if (!torch) return
    expect(torch.fireFrames.map((frame) => frame.key)).toEqual(numbered("fire", ...range(1, 7)))
    // One shared scale keeps the flame the same size in every frame (research R5)
    const scales = new Set(torch.fireFrames.map((frame) => frame.scale))
    expect(scales.size).toBe(1)
  })

  it("uses no piece research R2 marks as not used, and no building, road, river, lake or land piece", () => {
    const notUsed: Record<string, string[]> = {
      autumnForest: ["stones_1"],
      emeraldJungle: ["stones_1", "stones_2", "stones_3", "stones_11", "greenery_6", "decor_4"],
      frostpeakPass: ["stones_1"],
      darkCrypt: [
        ...numbered("decor", 6, 16, 18, 19, ...range(22, 28), ...range(34, 42)),
        "bricks_6",
        "stones_1",
        "stones_2",
        // The torch art is the edge's only (research R4, R5)
        "decor_5",
        "decor_29",
        "decor_30",
      ],
    }
    for (const lookId of NEW_LOOK_IDS) {
      const keys = [...buildOf(lookId).props, ...buildOf(lookId).obstacles].map(
        (piece) => piece.key
      )
      for (const key of notUsed[lookId]) expect(keys, `${lookId} ${key}`).not.toContain(key)
      for (const key of keys) {
        for (const forbidden of ["building_", "road_", "river", "lake", "land"]) {
          expect(key.startsWith(forbidden), `${lookId} ${key}`).toBe(false)
        }
        // Only the short stumps of the pack are used, never a tree
        if (key.startsWith("tree_"))
          expect(["tree_11", "tree_13", "tree_14", "tree_15"]).toContain(key)
      }
    }
  })

  // feature 021: stones and stumps become obstacles (FR-010)
  it("has unique keys across props and obstacles that are the file names without .png, and positive scales", () => {
    const build = meadowBuild()
    const pieces = [...build.props, ...build.obstacles]
    const keys = pieces.map((piece) => piece.key)
    expect(new Set(keys).size).toBe(keys.length)
    for (const piece of pieces) {
      expect(piece.file).toBe(`${piece.key}.png`)
      expect(piece.scale).toBeGreaterThan(0)
    }
  })

  // feature 021: stones and stumps become obstacles (FR-010)
  it("builds exactly the props and the obstacles the meadow look draws", () => {
    const art = LOOKS.sunlitMeadow.art
    expect(art).not.toBeNull()
    if (!art) return
    const build = meadowBuild()
    const propKeys = build.props.map((prop) => prop.key).sort()
    expect(propKeys).toEqual(art.props.map((piece) => piece.frame).sort())
    const obstacleKeys = build.obstacles.map((obstacle) => obstacle.key).sort()
    expect(obstacleKeys).toEqual(art.obstacles.map((piece) => piece.frame).sort())
    expect(propKeys).toEqual(
      [
        ...Array.from({ length: 10 }, (_, index) => `greenery_${index + 1}`),
        "decor_5",
        "decor_6",
        "decor_7",
      ].sort()
    )
    expect(obstacleKeys).toEqual(
      [
        ...Array.from({ length: 6 }, (_, index) => `stones_${index + 2}`),
        "decor_10",
        ...Array.from({ length: 3 }, (_, index) => `tree_${index + 13}`),
      ].sort()
    )
  })

  // Feature 022 T007: the build lists are the look's frames (contracts/stage-art-build.md "Checks")
  it.each([...LOOK_IDS])("builds exactly the props, obstacles and torch frames %s draws", (lookId) => {
    const art = LOOKS[lookId].art
    if (!art) throw new Error(`The look ${lookId} has art`)
    const build = buildOf(lookId)
    expect(build.props.map((piece) => piece.key).sort()).toEqual(
      art.props.map((piece) => piece.frame).sort()
    )
    expect(build.obstacles.map((piece) => piece.key).sort()).toEqual(
      art.obstacles.map((piece) => piece.frame).sort()
    )
    const torchKeys = build.torch
      ? [build.torch.handle, ...build.torch.fireFrames].map((piece) => piece.key)
      : []
    const artTorchFrames = art.edgeTorches
      ? [art.edgeTorches.handleFrame, ...art.edgeTorches.fireFrames]
      : []
    expect(torchKeys.sort()).toEqual([...artTorchFrames].sort())
  })

  // Feature 022 T004 review follow-up: a Skull and Bone icon sits in a 256 px canvas with a wide
  // transparent margin, and the resize leaves a faint halo that the atlas trim kept, so the bones
  // came out trimmed (source size larger than the frame). The build crops each icon to its opaque
  // box before the resize; the pack pieces and the fire frames (a shared canvas) are not cropped.
  it("crops the bone icons to their opaque box and no other piece", () => {
    for (const build of STAGE_LOOK_BUILDS) {
      for (const piece of atlasPieces(build)) {
        const isBone = /^bone_\d+$/.test(piece.key)
        expect(piece.cropToAlpha === true, `${build.lookId} ${piece.key}`).toBe(isBone)
      }
    }
  })

  // The opaque heights of the six icons in the source files (measured with the build's alpha box),
  // so the plain rule scale = 24 / height, rounded down to 0.01, keeps every bone frame at most 24
  // px tall (PROP_MAX_HEIGHT_PX).
  it("sets the bone scales by the 24 / opaque height rule", () => {
    const opaqueHeights: Record<string, number> = {
      bone_1: 132,
      bone_3: 148,
      bone_15: 143,
      bone_17: 158,
      bone_21: 144,
      bone_41: 138,
    }
    const crypt = buildOf("darkCrypt")
    for (const [key, height] of Object.entries(opaqueHeights)) {
      const piece = crypt.props.find((entry) => entry.key === key)
      expect(piece, key).toBeDefined()
      expect(piece?.scale, key).toBe(Math.floor((24 / height) * 100) / 100)
      expect(Math.round(height * (piece?.scale ?? 0)), key).toBeLessThanOrEqual(24)
    }
  })

  // Feature 022 T004 review follow-up: three looks must not share one edge object
  it("gives each tileset look its own edge object", () => {
    const edges = ["autumnForest", "emeraldJungle", "frostpeakPass"].map(
      (lookId) => buildOf(lookId).edge
    )
    expect(new Set(edges).size).toBe(3)
  })

  // research R12 and R10: only low decoration pieces are allowed, props and obstacles separately
  it("uses only the allowed pieces", () => {
    const build = meadowBuild()
    const allowedPropKey = /^(greenery_\d+|decor_[567])$/
    for (const prop of build.props) expect(prop.key, prop.key).toMatch(allowedPropKey)
    const allowedObstacleKeys = [
      "stones_2",
      "stones_3",
      "stones_4",
      "stones_5",
      "stones_6",
      "stones_7",
      "decor_10",
      "tree_13",
      "tree_14",
      "tree_15",
    ]
    for (const obstacle of build.obstacles) {
      expect(allowedObstacleKeys, obstacle.key).toContain(obstacle.key)
    }
    for (const key of [...build.props, ...build.obstacles].map((piece) => piece.key)) {
      expect(key).not.toBe("stones_1")
      for (const forbidden of ["building_", "road_", "river", "land_"]) {
        expect(key.startsWith(forbidden), key).toBe(false)
      }
    }
  })
})

describe("constants", () => {
  it("exposes the output folder and the per-look budget", () => {
    expect(STAGES_OUTPUT_DIR).toBe("src/assets/stages")
    expect(STAGE_LOOK_BUDGET_BYTES).toBe(524_288)
  })
})

describe("checkStageInputs", () => {
  it("uses STAGE_PACKS_DIR when set and lists the resolved paths", () => {
    const dir = "/custom/packs"
    const paths = everyPath(dir)
    const result = checkStageInputs({ STAGE_PACKS_DIR: dir, HOME: "/home/x" }, (p) => paths.has(p))
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.packsDir).toBe(dir)
    const meadow = result.paths.sunlitMeadow
    expect(meadow.ground).toBe(`${dir}/${PACK_FOLDER}/PNG/bg.png`)
    expect(meadow.edgeFill).toBe(`${dir}/${PACK_FOLDER}/PNG/land_17.png`)
    expect(meadow.edgeLip).toBe(`${dir}/${PACK_FOLDER}/PNG/land_18.png`)
    expect(meadow.props.greenery_1).toBe(`${dir}/${PACK_FOLDER}/PNG/greenery_1.png`)
    expect(Object.keys(meadow.props)).toHaveLength(meadowBuild().props.length)
    expect(meadow.obstacles.stones_2).toBe(`${dir}/${PACK_FOLDER}/PNG/stones_2.png`)
    expect(Object.keys(meadow.obstacles)).toHaveLength(meadowBuild().obstacles.length)
    // feature 022: four more builds and a second pack
    expect(Object.keys(result.paths)).toEqual([...LOOK_IDS])
    const crypt = result.paths.darkCrypt
    expect(crypt.ground).toBe(`${dir}/${DUNGEON_FOLDER}/PNG/land.png`)
    expect(crypt.edgeFill).toBe(`${dir}/${DUNGEON_FOLDER}/PNG/wall_1.png`)
    expect(crypt.edgeLip).toBeUndefined()
    expect(crypt.props.bone_1).toBe(`${dir}/${BONES_DIR}/1.png`)
    expect(crypt.props.bone_41).toBe(`${dir}/${BONES_DIR}/41.png`)
    expect(crypt.obstacles.bricks_3).toBe(`${dir}/${DUNGEON_FOLDER}/PNG/bricks_3.png`)
    expect(crypt.torch?.handle).toBe(`${dir}/${DUNGEON_FOLDER}/PNG/decor_29.png`)
    expect(crypt.torch?.fireFrames.fire_7).toBe(`${dir}/${FIRE_DIR}/7.png`)
    expect(Object.keys(crypt.torch?.fireFrames ?? {})).toHaveLength(7)
    const autumn = result.paths.autumnForest
    expect(autumn.ground).toBe(`${dir}/craftpix-611011-2d-rpg-autumn-tileset/PNG/bg.png`)
    expect(autumn.edgeLip).toBe(`${dir}/craftpix-611011-2d-rpg-autumn-tileset/PNG/land_18.png`)
  })

  it("defaults to $HOME/Downloads when only HOME is set", () => {
    const paths = everyPath("/home/x/Downloads")
    const result = checkStageInputs({ HOME: "/home/x" }, (p) => paths.has(p))
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.packsDir).toBe("/home/x/Downloads")
    expect(result.paths.darkCrypt.props.bone_3).toBe(`/home/x/Downloads/${BONES_DIR}/3.png`)
  })

  it("treats an empty STAGE_PACKS_DIR as unset", () => {
    const paths = everyPath("/home/x/Downloads")
    const result = checkStageInputs({ STAGE_PACKS_DIR: "", HOME: "/home/x" }, (p) => paths.has(p))
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.packsDir).toBe("/home/x/Downloads")
    expect(result.paths.darkCrypt.torch?.fireFrames.fire_1).toBe(
      `/home/x/Downloads/${FIRE_DIR}/1.png`
    )
  })

  it("fails when neither variable is set, naming STAGE_PACKS_DIR and the pack folder", () => {
    for (const env of [{}, { STAGE_PACKS_DIR: "", HOME: "" }]) {
      const result = checkStageInputs(env, () => true)
      expect(result.ok).toBe(false)
      if (result.ok) return
      expect(result.error).toContain("STAGE_PACKS_DIR")
      expect(result.error).toContain(PACK_FOLDER)
      // feature 022: the other packs, including the second pack of the crypt
      expect(result.error).toContain(DUNGEON_FOLDER)
      expect(result.error).toContain(ICONS_FOLDER)
    }
  })

  it("reports a missing pack folder once, not once per file", () => {
    const result = checkStageInputs({ STAGE_PACKS_DIR: "/packs" }, () => false)
    expect(result.ok).toBe(false)
    if (result.ok) return
    // feature 022: one line per pack folder of the checked builds (the meadow's pack, the three
    // tileset packs, the dungeon pack and the icon pack), in the order the builds first need them
    expect(result.error.split("\n")).toEqual([
      `Missing pack folder: /packs/${PACK_FOLDER}`,
      "Missing pack folder: /packs/craftpix-611011-2d-rpg-autumn-tileset",
      "Missing pack folder: /packs/craftpix-781551-2d-rpg-tropical-tileset",
      "Missing pack folder: /packs/craftpix-891123-2d-rpg-winter-tileset",
      `Missing pack folder: /packs/${DUNGEON_FOLDER}`,
      `Missing pack folder: /packs/${ICONS_FOLDER}`,
    ])
  })

  it("reports a missing pack folder once for the meadow build alone", () => {
    const result = checkStageInputs({ STAGE_PACKS_DIR: "/packs" }, () => false, [meadowBuild()])
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error.split("\n")).toEqual([`Missing pack folder: /packs/${PACK_FOLDER}`])
  })

  it("names a missing file by its full path", () => {
    const paths = everyPath("/packs")
    const missing = `/packs/${PACK_FOLDER}/PNG/land_18.png`
    expect(paths.has(missing)).toBe(true)
    paths.delete(missing)
    const result = checkStageInputs({ STAGE_PACKS_DIR: "/packs" }, (p) => paths.has(p))
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error).toBe(`Missing file: ${missing}`)
  })

  // feature 021: obstacle files are checked too
  it("names a missing obstacle file by its full path", () => {
    const paths = everyPath("/packs")
    const missing = `/packs/${PACK_FOLDER}/PNG/tree_14.png`
    expect(paths.has(missing)).toBe(true)
    paths.delete(missing)
    const result = checkStageInputs({ STAGE_PACKS_DIR: "/packs" }, (p) => paths.has(p))
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error).toBe(`Missing file: ${missing}`)
  })

  // feature 022: the crypt's second-pack and fire-frame files are checked too
  it("names a missing bone icon, a missing fire frame and the missing torch handle", () => {
    const paths = everyPath("/packs")
    const missing = [
      `/packs/${BONES_DIR}/15.png`,
      `/packs/${DUNGEON_FOLDER}/PNG/decor_29.png`,
      `/packs/${FIRE_DIR}/4.png`,
    ]
    for (const path of missing) expect(paths.has(path), path).toBe(true)
    for (const path of missing) paths.delete(path)
    const result = checkStageInputs({ STAGE_PACKS_DIR: "/packs" }, (p) => paths.has(p))
    expect(result.ok).toBe(false)
    if (result.ok) return
    // Reported in build order: props, obstacles, the torch handle, then the fire frames
    expect(result.error.split("\n")).toEqual(missing.map((path) => `Missing file: ${path}`))
  })

  it("names every missing prop file", () => {
    const paths = everyPath("/packs")
    const missing = [
      `/packs/${PACK_FOLDER}/PNG/greenery_1.png`,
      `/packs/${PACK_FOLDER}/PNG/decor_6.png`,
    ]
    for (const path of missing) paths.delete(path)
    const result = checkStageInputs({ STAGE_PACKS_DIR: "/packs" }, (p) => paths.has(p))
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error.split("\n")).toEqual(missing.map((path) => `Missing file: ${path}`))
  })
})

// Feature 022 (T003; contracts/stage-art-build.md "Look filter")
describe("selectLookBuilds", () => {
  const cryptBuild = fakeCryptBuild()
  const otherBuild: StageLookBuild = { ...fakeCryptBuild(), lookId: "frostpeakPass" }
  const available = [meadowBuild(), cryptBuild, otherBuild]

  it("returns every entry when no id is given", () => {
    const result = selectLookBuilds([])
    expect(result).toEqual({ ok: true, builds: STAGE_LOOK_BUILDS })
    expect(selectLookBuilds([], available)).toEqual({ ok: true, builds: available })
  })

  it("returns only the named entries, in the config order, each once", () => {
    expect(selectLookBuilds(["sunlitMeadow"])).toEqual({ ok: true, builds: [meadowBuild()] })
    expect(selectLookBuilds(["frostpeakPass", "sunlitMeadow", "frostpeakPass"], available)).toEqual(
      { ok: true, builds: [meadowBuild(), otherBuild] }
    )
  })

  it("fails on an unknown id with `Unknown look: <id>`, selecting nothing", () => {
    expect(selectLookBuilds(["nope"])).toEqual({ ok: false, error: "Unknown look: nope" })
    expect(selectLookBuilds(["sunlitMeadow", "nope"], available)).toEqual({
      ok: false,
      error: "Unknown look: nope",
    })
  })
})

describe("checkEdgeBand (lip fields: both or neither)", () => {
  const fill = { fillFile: "wall_1.png", fillRows: 230, scale: 0.28 }

  it("accepts an edge with both lip fields or with neither", () => {
    expect(checkEdgeBand({ ...fill, lipFile: "land_18.png", lipRows: 48 })).toEqual({ ok: true })
    expect(checkEdgeBand(fill)).toEqual({ ok: true })
    expect(checkEdgeBand({ ...fill, fillTop: 11 })).toEqual({ ok: true })
  })

  it("rejects a lipFile without lipRows and lipRows without a lipFile", () => {
    for (const edge of [
      { ...fill, lipFile: "land_18.png" },
      { ...fill, lipRows: 48 },
    ]) {
      const result = checkEdgeBand(edge)
      expect(result.ok).toBe(false)
      if (result.ok) return
      expect(result.error).toContain("lipFile")
      expect(result.error).toContain("lipRows")
    }
  })

  it("accepts the edge of every build entry", () => {
    for (const build of [...STAGE_LOOK_BUILDS, fakeCryptBuild()]) {
      expect(checkEdgeBand(build.edge), build.lookId).toEqual({ ok: true })
    }
  })
})

describe("checkEdgeCrop", () => {
  const tile = { w: 256, h: 256 }
  const withLip = { fillFile: "a.png", fillRows: 237, lipFile: "b.png", lipRows: 48, scale: 0.225 }
  const lipless = { fillFile: "a.png", fillRows: 230, fillTop: 11, scale: 0.28 }

  it("accepts the meadow-style crop and the lip-less crop with a fillTop", () => {
    expect(checkEdgeCrop(withLip, tile, tile)).toEqual({ ok: true })
    expect(checkEdgeCrop(lipless, null, tile)).toEqual({ ok: true })
    // fillTop + fillRows may end exactly on the last row
    expect(checkEdgeCrop({ ...lipless, fillTop: 26 }, null, tile)).toEqual({ ok: true })
  })

  it("rejects a fill crop that runs past the bottom, counting fillTop", () => {
    const result = checkEdgeCrop({ ...lipless, fillTop: 27 }, null, tile)
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error).toContain("fill")
    expect(checkEdgeCrop({ ...withLip, fillRows: 257 }, tile, tile).ok).toBe(false)
  })

  it("rejects more lip rows than the lip tile has", () => {
    const result = checkEdgeCrop({ ...withLip, lipRows: 257 }, tile, tile)
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error).toContain("lip")
  })

  it("rejects a negative fillTop and a fill crop without rows", () => {
    for (const edge of [
      { ...lipless, fillTop: -1 },
      { ...lipless, fillRows: 0 },
      { ...lipless, fillRows: -5 },
    ]) {
      const result = checkEdgeCrop(edge, null, tile)
      expect(result.ok, JSON.stringify(edge)).toBe(false)
    }
    expect(checkEdgeCrop({ ...withLip, fillRows: 0 }, tile, tile).ok).toBe(false)
  })

  it("rejects a lip without rows, but only when there is a lip", () => {
    const result = checkEdgeCrop({ ...withLip, lipRows: 0 }, tile, tile)
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error).toContain("lip")
    expect(checkEdgeCrop({ ...withLip, lipRows: -3 }, tile, tile).ok).toBe(false)
    // No lip tile: lipRows is not looked at
    expect(checkEdgeCrop({ ...lipless, lipRows: 0 }, null, tile)).toEqual({ ok: true })
  })

  it("rejects a lip and a fill of different widths, only when there is a lip", () => {
    const result = checkEdgeCrop(withLip, { w: 128, h: 256 }, tile)
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error).toContain("width")
    expect(checkEdgeCrop(lipless, null, tile)).toEqual({ ok: true })
  })
})

describe("alignFireFrames", () => {
  it("returns the largest width and height as the shared canvas, with bottom-centred offsets", () => {
    const result = alignFireFrames([
      { w: 44, h: 90 },
      { w: 68, h: 104 },
      { w: 50, h: 87 },
    ])
    expect(result.canvas).toEqual({ w: 68, h: 104 })
    expect(result.offsets).toEqual([
      { x: 12, y: 14 },
      { x: 0, y: 0 },
      { x: 9, y: 17 },
    ])
  })

  it("floors the horizontal offset when the width difference is odd", () => {
    const result = alignFireFrames([
      { w: 45, h: 10 },
      { w: 68, h: 10 },
    ])
    expect(result.offsets[0].x).toBe(11)
  })

  it("keeps every frame inside the canvas", () => {
    const sizes = [
      { w: 7, h: 3 },
      { w: 20, h: 40 },
      { w: 13, h: 40 },
    ]
    const { canvas, offsets } = alignFireFrames(sizes)
    sizes.forEach((size, index) => {
      expect(offsets[index].x).toBeGreaterThanOrEqual(0)
      expect(offsets[index].x + size.w).toBeLessThanOrEqual(canvas.w)
      expect(offsets[index].y + size.h).toBe(canvas.h)
    })
  })
})

// Feature 022 (T003): the second pack, the lip-less edge, the torch and the build subset
describe("checkStageInputs for a crypt-shaped build", () => {
  const dir = "/packs"

  it("reads a piece with a sourceDir from <packsDir>/<sourceDir>/<file>", () => {
    const build = fakeCryptBuild()
    const paths = everyPath(dir, [build])
    const result = checkStageInputs({ STAGE_PACKS_DIR: dir }, (p) => paths.has(p), [build])
    expect(result.ok).toBe(true)
    if (!result.ok) return
    const crypt = result.paths.darkCrypt
    expect(crypt.props.greenery_1).toBe(`${dir}/${FAKE_PACK}/PNG/greenery_1.png`)
    expect(crypt.props.bone_1).toBe(`${dir}/${FAKE_ICONS}/PNG/without_shadow/1.png`)
    expect(crypt.props.bone_3).toBe(`${dir}/${FAKE_ICONS}/PNG/without_shadow/3.png`)
    expect(crypt.obstacles.decor_2).toBe(`${dir}/${FAKE_PACK}/PNG/decor_2.png`)
  })

  it("has no lip path for an edge without a lip, and the fill path as usual", () => {
    const build = fakeCryptBuild()
    const paths = everyPath(dir, [build])
    const result = checkStageInputs({ STAGE_PACKS_DIR: dir }, (p) => paths.has(p), [build])
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.paths.darkCrypt.edgeLip).toBeUndefined()
    expect(result.paths.darkCrypt.edgeFill).toBe(`${dir}/${FAKE_PACK}/PNG/wall_1.png`)
  })

  it("lists the torch handle and the fire frames", () => {
    const build = fakeCryptBuild()
    const paths = everyPath(dir, [build])
    const result = checkStageInputs({ STAGE_PACKS_DIR: dir }, (p) => paths.has(p), [build])
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.paths.darkCrypt.torch).toEqual({
      handle: `${dir}/${FAKE_PACK}/PNG/decor_29.png`,
      fireFrames: {
        fire_1: `${dir}/${FAKE_PACK}/Animations_fire/SCML/PNG/1.png`,
        fire_2: `${dir}/${FAKE_PACK}/Animations_fire/SCML/PNG/2.png`,
      },
    })
  })

  it("names a missing torch handle and a missing fire frame by their full paths", () => {
    const build = fakeCryptBuild()
    const paths = everyPath(dir, [build])
    const missing = [
      `${dir}/${FAKE_PACK}/PNG/decor_29.png`,
      `${dir}/${FAKE_PACK}/Animations_fire/SCML/PNG/2.png`,
    ]
    for (const path of missing) paths.delete(path)
    const result = checkStageInputs({ STAGE_PACKS_DIR: dir }, (p) => paths.has(p), [build])
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error.split("\n")).toEqual(missing.map((path) => `Missing file: ${path}`))
  })

  it("reports a missing second pack folder once as Missing pack folder: <packsDir>/<first segment>", () => {
    const build = fakeCryptBuild()
    const paths = everyPath(dir, [build])
    paths.delete(`${dir}/${FAKE_ICONS}`)
    const result = checkStageInputs({ STAGE_PACKS_DIR: dir }, (p) => paths.has(p), [build])
    expect(result.ok).toBe(false)
    if (result.ok) return
    // Two icon pieces, one line
    expect(result.error.split("\n")).toEqual([`Missing pack folder: ${dir}/${FAKE_ICONS}`])
  })

  it("reports the main pack folder once even when fire frames live inside it", () => {
    const build = fakeCryptBuild()
    const result = checkStageInputs(
      { STAGE_PACKS_DIR: dir },
      (p) => p.startsWith(`${dir}/${FAKE_ICONS}`),
      [build]
    )
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error.split("\n")).toEqual([`Missing pack folder: ${dir}/${FAKE_PACK}`])
  })

  it("names the second pack folder in the STAGE_PACKS_DIR hint", () => {
    const result = checkStageInputs({}, () => true, [fakeCryptBuild()])
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error).toContain(FAKE_PACK)
    expect(result.error).toContain(FAKE_ICONS)
  })

  it("checks only the builds it is given", () => {
    const crypt = fakeCryptBuild()
    const cryptPaths = everyPath(dir, [crypt])
    // Only the crypt's files exist: the default (every entry) fails, the subset passes
    expect(checkStageInputs({ STAGE_PACKS_DIR: dir }, (p) => cryptPaths.has(p)).ok).toBe(false)
    const subset = checkStageInputs({ STAGE_PACKS_DIR: dir }, (p) => cryptPaths.has(p), [crypt])
    expect(subset.ok).toBe(true)
    if (!subset.ok) return
    expect(Object.keys(subset.paths)).toEqual(["darkCrypt"])
  })
})
