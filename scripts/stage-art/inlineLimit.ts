// Vite's `build.assetsInlineLimit` rule for the stage art (feature 020, FR-018, research R10).
// Pure and import-free so vite.config.ts and the unit test can both load it.

const STAGE_ART_FOLDER = "/src/assets/stages/"

// `false` never inlines the file (stage art is downloaded when its stage starts, so it must not end
// up in the main bundle every player downloads); `undefined` keeps Vite's default 4 KB rule.
export function stageArtInlineLimit(filePath: string): false | undefined {
  return filePath.replaceAll("\\", "/").includes(STAGE_ART_FOLDER) ? false : undefined
}
