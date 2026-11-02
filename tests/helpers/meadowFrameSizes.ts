import { readFileSync } from "node:fs"
import { join } from "node:path"

// Feature 021: the drawn size of every frame of the shipped meadow atlas, the way `StageLookSystem`
// reads it from the loaded texture frames. `src/data` must not read the atlas, so tests build the
// `frameSizes` argument of `buildPropLayout` from the JSON file the build wrote.

interface AtlasFrames {
  frames: Record<string, { sourceSize: { w: number; h: number } }>
}

const ATLAS_PATH = join(
  import.meta.dirname,
  "../../src/assets/stages/sunlitMeadow/props-atlas.json"
)

export const meadowFrameSizes = (): Record<string, { w: number; h: number }> => {
  const atlas = JSON.parse(readFileSync(ATLAS_PATH, "utf8")) as AtlasFrames
  const sizes: Record<string, { w: number; h: number }> = {}
  for (const [name, entry] of Object.entries(atlas.frames)) {
    sizes[name] = { w: entry.sourceSize.w, h: entry.sourceSize.h }
  }
  return sizes
}
