import { describe, it, expect } from "vitest"
import {
  STAGES_OUTPUT_DIR,
  STAGE_LOOK_BUDGET_BYTES,
  STAGE_LOOK_BUILDS,
  checkStageInputs,
} from "../../../scripts/stage-art/config.ts"
import type { StageLookBuild } from "../../../scripts/stage-art/config.ts"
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

function everyPath(packsDir: string): Set<string> {
  const paths = new Set<string>()
  for (const build of STAGE_LOOK_BUILDS) {
    const dir = `${packsDir}/${build.packFolder}/${build.pngDir}`
    paths.add(`${packsDir}/${build.packFolder}`)
    paths.add(`${dir}/${build.groundFile}`)
    paths.add(`${dir}/${build.edge.fillFile}`)
    paths.add(`${dir}/${build.edge.lipFile}`)
    for (const prop of build.props) paths.add(`${dir}/${prop.file}`)
  }
  return paths
}

describe("STAGE_LOOK_BUILDS", () => {
  it("has exactly one entry, the meadow, with the pack's folders and files", () => {
    expect(STAGE_LOOK_BUILDS).toHaveLength(1)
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
  })

  it("has unique prop keys that are the file names without .png, and positive scales", () => {
    const props = meadowBuild().props
    const keys = props.map((prop) => prop.key)
    expect(new Set(keys).size).toBe(keys.length)
    for (const prop of props) {
      expect(prop.file).toBe(`${prop.key}.png`)
      expect(prop.scale).toBeGreaterThan(0)
    }
  })

  it("builds exactly the frames the meadow look draws", () => {
    const art = LOOKS.sunlitMeadow.art
    expect(art).not.toBeNull()
    if (!art) return
    const keys = meadowBuild()
      .props.map((prop) => prop.key)
      .sort()
    expect(keys).toEqual(art.props.map((piece) => piece.frame).sort())
  })

  // research R12: only low decoration pieces are allowed
  it("uses only the allowed pieces", () => {
    const keys = meadowBuild().props.map((prop) => prop.key)
    expect(keys).not.toContain("stones_1")
    for (const key of keys) {
      if (key.startsWith("tree_")) expect(["tree_13", "tree_14", "tree_15"]).toContain(key)
      if (key.startsWith("decor_")) expect(["decor_5", "decor_6", "decor_7"]).toContain(key)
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
  })

  it("defaults to $HOME/Downloads when only HOME is set", () => {
    const paths = everyPath("/home/x/Downloads")
    const result = checkStageInputs({ HOME: "/home/x" }, (p) => paths.has(p))
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.packsDir).toBe("/home/x/Downloads")
  })

  it("treats an empty STAGE_PACKS_DIR as unset", () => {
    const paths = everyPath("/home/x/Downloads")
    const result = checkStageInputs({ STAGE_PACKS_DIR: "", HOME: "/home/x" }, (p) => paths.has(p))
    expect(result.ok).toBe(true)
  })

  it("fails when neither variable is set, naming STAGE_PACKS_DIR and the pack folder", () => {
    for (const env of [{}, { STAGE_PACKS_DIR: "", HOME: "" }]) {
      const result = checkStageInputs(env, () => true)
      expect(result.ok).toBe(false)
      if (result.ok) return
      expect(result.error).toContain("STAGE_PACKS_DIR")
      expect(result.error).toContain(PACK_FOLDER)
    }
  })

  it("reports a missing pack folder once, not once per file", () => {
    const result = checkStageInputs({ STAGE_PACKS_DIR: "/packs" }, () => false)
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

  it("names every missing prop file", () => {
    const paths = everyPath("/packs")
    const missing = [
      `/packs/${PACK_FOLDER}/PNG/greenery_1.png`,
      `/packs/${PACK_FOLDER}/PNG/tree_14.png`,
    ]
    for (const path of missing) paths.delete(path)
    const result = checkStageInputs({ STAGE_PACKS_DIR: "/packs" }, (p) => paths.has(p))
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error.split("\n")).toEqual(missing.map((path) => `Missing file: ${path}`))
  })
})
