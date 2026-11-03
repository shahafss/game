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
  // Feature 022: a folder relative to the packs dir to read `file` from, instead of
  // <packFolder>/<pngDir> (the crypt's bone icons and torch fire frames). Its first path segment is
  // the pack folder that must exist.
  sourceDir?: string
  // Feature 022: crop the source to its opaque box before the resize (the Skull and Bone icons sit
  // in a 256 px canvas with a wide transparent margin). The resize then adds no halo outside the
  // picture, so the packed frame is untrimmed like the pack pieces. Not for the fire frames, which
  // keep their shared canvas.
  cropToAlpha?: boolean
}

// The edge band: an optional grass lip on the field side (the image's top edge) above a fill.
export interface EdgeBandSource {
  // Fill that repeats along x
  fillFile: string
  // Source rows kept from fillFile, counted from fillTop (the fully opaque ones)
  fillRows: number
  // Feature 022: first source row kept from fillFile (default 0)
  fillTop?: number
  // Tile whose bottom rows hold the grass lip. Both lip fields are set or neither is (the band is
  // then the fill rows only: the crypt's wall).
  lipFile?: string
  // Source rows cut from the bottom of lipFile
  lipRows?: number
  // Applied to the composed band
  scale: number
}

// Feature 022 (research R5): the crypt's wall torch. The handle is packed like a prop; the fire
// frames are aligned on one shared canvas (alignFireFrames) so they all share one pivot.
export interface TorchSource {
  handle: StagePieceSource
  fireFrames: StagePieceSource[]
}

export interface StageLookBuild {
  // Must be a LookId (checked by a unit test against LOOK_IDS)
  lookId: string
  packFolder: string
  pngDir: string
  groundFile: string
  groundScale: number
  edge: EdgeBandSource
  // Feature 022 (research R7): sharp `modulate` on the ground and the edge band, because a multiply
  // tint can only darken (the crypt floor needs lightening, the jungle desaturating)
  groundModulate?: { brightness: number; saturation: number }
  // Feature 022: crypt only
  torch?: TorchSource
  // The allowed walk-over pieces only (research R12)
  props: StagePieceSource[]
  // Feature 021: the blocking pieces (stones, stump, barrel), at most OBSTACLE_MAX_HEIGHT_PX tall
  // once trimmed; packed into the same atlas page as the props
  obstacles: StagePieceSource[]
}

// Props are at most PROP_MAX_HEIGHT_PX (24) tall once trimmed (the user's decision at the Phase B
// gate: the cap wins over the 0.4 start scale), so each piece has its own scale: 0.4 where it
// fits, smaller where it would be taller. By-eye values.
const piece = (key: string, scale: number, file = `${key}.png`): StagePieceSource => ({
  key,
  file,
  scale,
})

// Feature 022 (research R3): a Skull and Bone icon as a crypt prop, key `bone_<id>`, file `<id>.png`
// from the second pack. The icons sit on a 256 px canvas, so the build crops each one to its opaque
// box (`cropToAlpha`) and the scale follows that height (132 to 158 px): `24 / height`, rounded down
// to 0.01, so the frame is at most PROP_MAX_HEIGHT_PX tall.
const bone = (id: number, scale: number): StagePieceSource => ({
  key: `bone_${id}`,
  file: `${id}.png`,
  scale,
  sourceDir: "craftpix-net-101210-skull-and-bone-rpg-icons/PNG/without_shadow",
  cropToAlpha: true,
})

// Feature 022 (research R5): one frame of the dungeon pack's torch flame, key `fire_<id>`
const fire = (id: number, scale: number): StagePieceSource => ({
  key: `fire_${id}`,
  file: `${id}.png`,
  scale,
  sourceDir: "craftpix-891134-2d-top-down-dungeon-tileset/Animations_fire/SCML/PNG",
})

// Feature 022 (research R4): the edge recipe of the meadow, which the Autumn, Tropical and Winter
// packs share (same file layout; measured: land_17 has 237 fully opaque rows, land_18 is opaque).
// Each pack's lip shows its own ground above brown cobbles. 285 source rows at 0.225 are 64 px.
// Each entry spreads its own copy, so editing one look's edge cannot change another's.
const TILESET_EDGE: Readonly<EdgeBandSource> = {
  fillFile: "land_17.png",
  fillRows: 237,
  lipFile: "land_18.png",
  lipRows: 48,
  scale: 0.225,
}

// Feature 022 start scales (by eye, lowered or raised by the build report): a prop is
// `min(0.4, 24 / trimmed source height)` (PROP_MAX_HEIGHT_PX 24), an obstacle
// `min(0.5, 31 / trimmed source height)` (OBSTACLE_MAX_HEIGHT_PX 32), rounded down to 0.01.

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
  {
    lookId: "autumnForest",
    packFolder: "craftpix-611011-2d-rpg-autumn-tileset",
    pngDir: "PNG",
    groundFile: "bg.png",
    groundScale: 0.5,
    edge: { ...TILESET_EDGE },
    props: [
      piece("greenery_1", 0.25),
      piece("greenery_2", 0.24),
      piece("greenery_3", 0.27),
      piece("greenery_4", 0.27),
      piece("greenery_5", 0.4),
      piece("greenery_6", 0.25),
      piece("greenery_7", 0.4),
      piece("greenery_8", 0.4),
      piece("greenery_9", 0.19),
      piece("decor_5", 0.37),
      piece("decor_6", 0.4),
      piece("decor_7", 0.4),
    ],
    obstacles: [
      piece("stones_2", 0.32),
      piece("stones_3", 0.29),
      piece("stones_4", 0.41),
      piece("stones_5", 0.2),
      piece("stones_6", 0.26),
      piece("decor_1", 0.2),
      piece("tree_13", 0.38),
      piece("tree_14", 0.34),
      piece("tree_15", 0.32),
    ],
  },
  {
    lookId: "emeraldJungle",
    packFolder: "craftpix-781551-2d-rpg-tropical-tileset",
    pngDir: "PNG",
    groundFile: "bg.png",
    groundScale: 0.5,
    edge: { ...TILESET_EDGE },
    groundModulate: { brightness: 1.1, saturation: 0.7 },
    props: [
      piece("greenery_1", 0.19),
      piece("greenery_2", 0.22),
      piece("greenery_3", 0.39),
      piece("greenery_4", 0.4),
      piece("greenery_5", 0.17),
      piece("greenery_7", 0.18),
      piece("greenery_8", 0.28),
      piece("greenery_9", 0.19),
      piece("greenery_10", 0.12),
      piece("decor_5", 0.35),
    ],
    obstacles: [
      piece("stones_4", 0.19),
      piece("stones_5", 0.19),
      piece("stones_6", 0.19),
      piece("stones_7", 0.21),
      piece("stones_8", 0.31),
      piece("stones_9", 0.29),
      piece("stones_10", 0.5),
      piece("tree_11", 0.5),
      piece("tree_13", 0.26),
      piece("decor_1", 0.44),
    ],
  },
  {
    lookId: "frostpeakPass",
    packFolder: "craftpix-891123-2d-rpg-winter-tileset",
    pngDir: "PNG",
    groundFile: "bg.png",
    groundScale: 0.5,
    edge: { ...TILESET_EDGE },
    props: [
      piece("greenery_1", 0.27),
      piece("greenery_2", 0.26),
      piece("greenery_3", 0.3),
      piece("greenery_4", 0.4),
      piece("greenery_5", 0.4),
      piece("greenery_6", 0.27),
      piece("greenery_7", 0.4),
      piece("greenery_8", 0.4),
      piece("greenery_9", 0.21),
    ],
    obstacles: [
      piece("stones_2", 0.22),
      piece("stones_3", 0.5),
      piece("stones_4", 0.25),
      piece("stones_5", 0.4),
      piece("stones_6", 0.36),
      piece("stones_7", 0.45),
      piece("decor_9", 0.28),
      piece("tree_13", 0.43),
      piece("tree_14", 0.38),
      piece("tree_15", 0.36),
    ],
  },
  {
    lookId: "darkCrypt",
    packFolder: "craftpix-891134-2d-top-down-dungeon-tileset",
    pngDir: "PNG",
    groundFile: "land.png",
    groundScale: 0.5,
    // wall_1 rows 11-240 (stone cap on top, cobble wall below) are fully opaque; 230 rows at
    // 64 / 230 are the 64 px edge width. No lip: the cap already faces the field (research R4).
    edge: { fillFile: "wall_1.png", fillTop: 11, fillRows: 230, scale: 64 / 230 },
    groundModulate: { brightness: 1.35, saturation: 1 },
    // Research R5: handle 0.26 (about 28 px) under a flame at 0.2 (about 21 px) is about 44 px, inside
    // the 64 px wall; the seven fire frames share one scale so the flame keeps its size.
    torch: {
      handle: piece("torch", 0.26, "decor_29.png"),
      fireFrames: [1, 2, 3, 4, 5, 6, 7].map((id) => fire(id, 0.2)),
    },
    props: [
      piece("greenery_1", 0.28),
      piece("greenery_3", 0.22),
      piece("greenery_4", 0.32),
      piece("greenery_6", 0.4),
      piece("greenery_7", 0.34),
      piece("decor_14", 0.26),
      piece("decor_15", 0.4),
      piece("decor_31", 0.4),
      bone(1, 0.18),
      bone(3, 0.16),
      bone(15, 0.16),
      bone(17, 0.15),
      bone(21, 0.16),
      bone(41, 0.17),
    ],
    obstacles: [
      piece("decor_2", 0.22),
      piece("decor_17", 0.26),
      piece("decor_20", 0.29),
      piece("decor_21", 0.26),
      piece("bricks_3", 0.36),
      piece("bricks_5", 0.46),
      piece("bricks_7", 0.32),
      piece("bricks_9", 0.43),
      piece("bricks_10", 0.43),
      piece("stones_4", 0.28),
      piece("stones_6", 0.26),
      piece("stones_7", 0.32),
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
  // Absent when the edge has no lip
  edgeLip?: string
  // Piece key to file path
  props: Record<string, string>
  // Feature 021: obstacle piece key to file path
  obstacles: Record<string, string>
  // Feature 022: the torch handle path and the fire frame key to file path
  torch?: { handle: string; fireFrames: Record<string, string> }
}

export type StageInputCheck =
  | { ok: true; packsDir: string; paths: Record<string, StageLookPaths> }
  | { ok: false; error: string }

export type LookSelection = { ok: true; builds: StageLookBuild[] } | { ok: false; error: string }

// Feature 022 (research R9): the look ids given on the command line. No id selects every entry; an
// unknown id selects nothing. The result keeps the config order and names each look once.
// `available` is the list to select from (the real one by default; a test passes its own).
export function selectLookBuilds(
  args: readonly string[],
  available: readonly StageLookBuild[] = STAGE_LOOK_BUILDS
): LookSelection {
  if (args.length === 0) return { ok: true, builds: [...available] }
  const unknown = args.find((id) => !available.some((build) => build.lookId === id))
  if (unknown !== undefined) return { ok: false, error: `Unknown look: ${unknown}` }
  return { ok: true, builds: available.filter((build) => args.includes(build.lookId)) }
}

export type EdgeCheck = { ok: true } | { ok: false; error: string }

// Pure: the lip fields are set both or neither.
export function checkEdgeBand(edge: EdgeBandSource): EdgeCheck {
  if ((edge.lipFile === undefined) !== (edge.lipRows === undefined)) {
    return { ok: false, error: "Edge band: lipFile and lipRows must be set both or neither." }
  }
  return { ok: true }
}

export interface ImageSize {
  w: number
  h: number
}

// Pure: the crop must lie inside the source tiles. `lipSize` is null for an edge without a lip; the
// lip checks (rows, equal width with the fill) apply only when there is one.
export function checkEdgeCrop(
  edge: EdgeBandSource,
  lipSize: ImageSize | null,
  fillSize: ImageSize
): EdgeCheck {
  const fillTop = edge.fillTop ?? 0
  if (fillTop < 0 || edge.fillRows <= 0) {
    return {
      ok: false,
      error: `Edge fill crop needs fillTop >= 0 and fillRows > 0 (fillTop ${fillTop}, fillRows ${edge.fillRows}).`,
    }
  }
  if (fillTop + edge.fillRows > fillSize.h) {
    return {
      ok: false,
      error: `Edge fill crop is taller than its source tile (fillTop ${fillTop} + fillRows ${edge.fillRows} > ${fillSize.h}).`,
    }
  }
  if (lipSize === null) return { ok: true }
  if ((edge.lipRows ?? 0) <= 0) {
    return { ok: false, error: `Edge lip crop needs lipRows > 0 (lipRows ${edge.lipRows}).` }
  }
  if ((edge.lipRows ?? 0) > lipSize.h) {
    return {
      ok: false,
      error: `Edge lip crop is taller than its source tile (lipRows ${edge.lipRows} > ${lipSize.h}).`,
    }
  }
  if (lipSize.w !== fillSize.w) {
    return {
      ok: false,
      error: `Edge lip and fill differ in width (${lipSize.w}, ${fillSize.w}).`,
    }
  }
  return { ok: true }
}

export interface FireFrameAlignment {
  // The shared canvas: the largest width by the largest height
  canvas: ImageSize
  // Per frame, its top-left corner on the canvas: bottom-aligned and horizontally centred
  offsets: Array<{ x: number; y: number }>
}

// Pure (research R5): every fire frame is composited on one canvas so that all of them have the
// same source size and the same bottom-centre pivot, and the flame does not jump between frames.
export function alignFireFrames(sizes: readonly ImageSize[]): FireFrameAlignment {
  const canvas: ImageSize = {
    w: Math.max(0, ...sizes.map((size) => size.w)),
    h: Math.max(0, ...sizes.map((size) => size.h)),
  }
  return {
    canvas,
    offsets: sizes.map((size) => ({
      x: Math.floor((canvas.w - size.w) / 2),
      y: canvas.h - size.h,
    })),
  }
}

// The pack folder a piece must be found in: its sourceDir's first segment, else the look's pack.
const sourceFolder = (build: StageLookBuild, piece: StagePieceSource): string =>
  piece.sourceDir ? piece.sourceDir.split("/")[0] : build.packFolder

// Pure: `exists` is injected so the check is unit-tested without touching the disk. `builds`
// defaults to every entry; the build script passes the looks named on the command line.
export function checkStageInputs(
  env: Record<string, string | undefined>,
  exists: (path: string) => boolean,
  builds: readonly StageLookBuild[] = STAGE_LOOK_BUILDS
): StageInputCheck {
  const packsDir = env.STAGE_PACKS_DIR || (env.HOME ? `${env.HOME}/Downloads` : "")
  const piecesOf = (build: StageLookBuild): StagePieceSource[] => [
    ...build.props,
    ...build.obstacles,
    ...(build.torch ? [build.torch.handle, ...build.torch.fireFrames] : []),
  ]
  if (!packsDir) {
    const folders = new Set<string>()
    for (const build of builds) {
      folders.add(build.packFolder)
      for (const piece of piecesOf(build)) folders.add(sourceFolder(build, piece))
    }
    return {
      ok: false,
      error: [
        "STAGE_PACKS_DIR is not set (and HOME is not set, so $HOME/Downloads cannot be used).",
        "Point it at the folder that holds the CraftPix packs:",
        ...[...folders].map((folder) => `  ${folder}/`),
        "Example: STAGE_PACKS_DIR=~/Downloads npm run stage-art:build",
      ].join("\n"),
    }
  }
  const problems: string[] = []
  const paths: Record<string, StageLookPaths> = {}
  for (const build of builds) {
    const pngRoot = `${packsDir}/${build.packFolder}/${build.pngDir}`
    // Where a piece's file is read from
    const pathOf = (piece: StagePieceSource): string =>
      `${piece.sourceDir ? `${packsDir}/${piece.sourceDir}` : pngRoot}/${piece.file}`
    const props: Record<string, string> = {}
    for (const prop of build.props) props[prop.key] = pathOf(prop)
    const obstacles: Record<string, string> = {}
    for (const obstacle of build.obstacles) obstacles[obstacle.key] = pathOf(obstacle)
    const look: StageLookPaths = {
      ground: `${pngRoot}/${build.groundFile}`,
      edgeFill: `${pngRoot}/${build.edge.fillFile}`,
      props,
      obstacles,
    }
    if (build.edge.lipFile) look.edgeLip = `${pngRoot}/${build.edge.lipFile}`
    if (build.torch) {
      const fireFrames: Record<string, string> = {}
      for (const frame of build.torch.fireFrames) fireFrames[frame.key] = pathOf(frame)
      look.torch = { handle: pathOf(build.torch.handle), fireFrames }
    }
    paths[build.lookId] = look

    // Every file with the pack folder it lives in, in the order problems are reported
    const files: Array<{ path: string; folder: string }> = [
      { path: look.ground, folder: build.packFolder },
      { path: look.edgeFill, folder: build.packFolder },
      ...(look.edgeLip ? [{ path: look.edgeLip, folder: build.packFolder }] : []),
      ...[...build.props, ...build.obstacles].map((piece) => ({
        path: pathOf(piece),
        folder: sourceFolder(build, piece),
      })),
      ...(build.torch
        ? [build.torch.handle, ...build.torch.fireFrames].map((piece) => ({
            path: pathOf(piece),
            folder: sourceFolder(build, piece),
          }))
        : []),
    ]
    for (const { path, folder } of files) {
      if (!exists(`${packsDir}/${folder}`)) {
        const message = `Missing pack folder: ${packsDir}/${folder}`
        // A missing pack folder is reported once, not once per file
        if (!problems.includes(message)) problems.push(message)
      } else if (!exists(path)) {
        problems.push(`Missing file: ${path}`)
      }
    }
  }
  if (problems.length > 0) return { ok: false, error: problems.join("\n") }
  return { ok: true, packsDir, paths }
}
