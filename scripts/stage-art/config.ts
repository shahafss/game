// Build configuration for the stage art (feature 020, contracts/stage-art-build.md). Plain
// constants and one pure check: no imports from src/, no Vite features. The unit test, not this
// script, compares the piece list against the looks in src/data/stageLooks.config.ts.

// The atlas page limit and the WebP settings are the hero build's (ATLAS_MAX_SIZE, WEBP_OPTIONS in
// scripts/hero-art/config.ts).

// One decoration piece cut from the pack: the atlas frame name, its file and its build scale.
export interface StagePieceSource {
  // Atlas frame name; the pack file name without ".png"
  key: string
  // File name inside the PNG folder of the pack
  file: string
  // Uniform build scale, greater than 0
  scale: number
}

// The edge band: the grass lip on the field side (the image's top edge) above a cobble fill.
export interface EdgeBandSource {
  // Fill that repeats along x
  fillFile: string
  // Source rows kept from the top of fillFile (the fully opaque ones)
  fillRows: number
  // Tile whose bottom rows hold the grass lip
  lipFile: string
  // Source rows cut from the bottom of lipFile
  lipRows: number
  // Applied to the composed band
  scale: number
}

export interface StageLookBuild {
  // Must be a LookId (checked by a unit test against LOOK_IDS)
  lookId: string
  packFolder: string
  pngDir: string
  groundFile: string
  groundScale: number
  edge: EdgeBandSource
  // The allowed walk-over pieces only (research R12)
  props: StagePieceSource[]
  // Feature 021: the blocking pieces (stones, stump, barrel), at most OBSTACLE_MAX_HEIGHT_PX tall
  // once trimmed; packed into the same atlas page as the props
  obstacles: StagePieceSource[]
}

// Props are at most PROP_MAX_HEIGHT_PX (24) tall once trimmed (the user's decision at the Phase B
// gate: the cap wins over the 0.4 start scale), so each piece has its own scale: 0.4 where it
// fits, smaller where it would be taller. By-eye values.
const piece = (key: string, scale: number): StagePieceSource => ({
  key,
  file: `${key}.png`,
  scale,
})

export const STAGE_LOOK_BUILDS: StageLookBuild[] = [
  {
    lookId: "sunlitMeadow",
    packFolder: "craftpix-901235-2d-rpg-summer-tileset",
    pngDir: "PNG",
    groundFile: "bg.png",
    groundScale: 0.5,
    edge: {
      fillFile: "land_17.png",
      fillRows: 237,
      lipFile: "land_18.png",
      lipRows: 48,
      // 285 source rows at 0.225 are 64 px, the edge width (a tile scale of 1)
      scale: 0.225,
    },
    props: [
      piece("greenery_1", 0.24),
      piece("greenery_2", 0.24),
      piece("greenery_3", 0.27),
      piece("greenery_4", 0.4),
      piece("greenery_5", 0.4),
      piece("greenery_6", 0.24),
      piece("greenery_7", 0.4),
      piece("greenery_8", 0.4),
      // The berry bush: the flowering piece
      piece("greenery_9", 0.19),
      piece("greenery_10", 0.4),
      piece("decor_5", 0.37),
      piece("decor_6", 0.4),
      piece("decor_7", 0.4),
    ],
    // Feature 021 (research R10): start scales so every trimmed frame is at most 32 px tall; by-eye
    // values, lowered where the build report shows a taller frame.
    obstacles: [
      piece("stones_2", 0.21),
      piece("stones_3", 0.5),
      piece("stones_4", 0.23),
      piece("stones_5", 0.37),
      piece("stones_6", 0.34),
      piece("stones_7", 0.42),
      piece("decor_10", 0.26),
      piece("tree_13", 0.4),
      piece("tree_14", 0.35),
      piece("tree_15", 0.33),
    ],
  },
]

export const STAGES_OUTPUT_DIR = "src/assets/stages"

// Per look: WebP bytes + gzipped JSON bytes, counted as the hero budget counts them
export const STAGE_LOOK_BUDGET_BYTES = 524_288

// The source files of one look, resolved against the packs dir.
export interface StageLookPaths {
  ground: string
  edgeFill: string
  edgeLip: string
  // Piece key to file path
  props: Record<string, string>
  // Feature 021: obstacle piece key to file path
  obstacles: Record<string, string>
}

export type StageInputCheck =
  | { ok: true; packsDir: string; paths: Record<string, StageLookPaths> }
  | { ok: false; error: string }

// Pure: `exists` is injected so the check is unit-tested without touching the disk.
export function checkStageInputs(
  env: Record<string, string | undefined>,
  exists: (path: string) => boolean
): StageInputCheck {
  const packsDir = env.STAGE_PACKS_DIR || (env.HOME ? `${env.HOME}/Downloads` : "")
  if (!packsDir) {
    return {
      ok: false,
      error: [
        "STAGE_PACKS_DIR is not set (and HOME is not set, so $HOME/Downloads cannot be used).",
        "Point it at the folder that holds the CraftPix packs:",
        ...[...new Set(STAGE_LOOK_BUILDS.map((build) => build.packFolder))].map(
          (folder) => `  ${folder}/`
        ),
        "Example: STAGE_PACKS_DIR=~/Downloads npm run stage-art:build",
      ].join("\n"),
    }
  }
  const problems: string[] = []
  const paths: Record<string, StageLookPaths> = {}
  for (const build of STAGE_LOOK_BUILDS) {
    const packRoot = `${packsDir}/${build.packFolder}`
    const pngRoot = `${packRoot}/${build.pngDir}`
    const props: Record<string, string> = {}
    for (const prop of build.props) props[prop.key] = `${pngRoot}/${prop.file}`
    const obstacles: Record<string, string> = {}
    for (const obstacle of build.obstacles) obstacles[obstacle.key] = `${pngRoot}/${obstacle.file}`
    paths[build.lookId] = {
      ground: `${pngRoot}/${build.groundFile}`,
      edgeFill: `${pngRoot}/${build.edge.fillFile}`,
      edgeLip: `${pngRoot}/${build.edge.lipFile}`,
      props,
      obstacles,
    }
    if (!exists(packRoot)) {
      const message = `Missing pack folder: ${packRoot}`
      // A missing pack folder is reported once, not once per file
      if (!problems.includes(message)) problems.push(message)
      continue
    }
    const look = paths[build.lookId]
    for (const path of [
      look.ground,
      look.edgeFill,
      look.edgeLip,
      ...Object.values(look.props),
      ...Object.values(look.obstacles),
    ]) {
      if (!exists(path)) problems.push(`Missing file: ${path}`)
    }
  }
  if (problems.length > 0) return { ok: false, error: problems.join("\n") }
  return { ok: true, packsDir, paths }
}
