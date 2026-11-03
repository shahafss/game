import { readFileSync } from "node:fs"
import { join } from "node:path"
import type { LookId } from "@/types/stageLooks"

// Feature 021: the drawn size of every frame of a shipped atlas, the way `StageLookSystem` reads it
// from the loaded texture frames. `src/data` must not read the atlas, so tests build the
// `frameSizes` argument of `buildPropLayout` from the JSON file the build wrote. Feature 022
// generalised it from the meadow to every look (`lookFrameSizes`).

interface AtlasFrames {
  frames: Record<string, { sourceSize: { w: number; h: number } }>
}

const atlasPath = (lookId: LookId): string =>
  join(import.meta.dirname, "../../src/assets/stages", lookId, "props-atlas.json")

export const lookFrameSizes = (lookId: LookId): Record<string, { w: number; h: number }> => {
  const atlas = JSON.parse(readFileSync(atlasPath(lookId), "utf8")) as AtlasFrames
  const sizes: Record<string, { w: number; h: number }> = {}
  for (const [name, entry] of Object.entries(atlas.frames)) {
    sizes[name] = { w: entry.sourceSize.w, h: entry.sourceSize.h }
  }
  return sizes
}

export const meadowFrameSizes = (): Record<string, { w: number; h: number }> =>
  lookFrameSizes("sunlitMeadow")
