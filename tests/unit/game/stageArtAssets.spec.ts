import { describe, expect, it } from "vitest"
import {
  STAGE_ART_URLS,
  stageEdgeKey,
  stageGroundKey,
  stagePropsKey,
} from "@/game/stageArt/stageArtAssets"
import { LOOKS, LOOK_IDS } from "@/data/stageLooks.config"

// Feature 020 (T007, research R10): the Vite URLs and Phaser keys of the stage art. Every look
// with built art has an entry, and only those.

describe("STAGE_ART_URLS", () => {
  it("has an entry exactly for the looks that have art", () => {
    const withArt = LOOK_IDS.filter((lookId) => LOOKS[lookId].art !== null)
    expect(Object.keys(STAGE_ART_URLS).sort()).toEqual([...withArt].sort())
    expect(Object.keys(STAGE_ART_URLS)).toEqual(["sunlitMeadow"])
  })

  it("gives the meadow four non-empty URLs", () => {
    const urls = STAGE_ART_URLS.sunlitMeadow
    expect(urls).toBeDefined()
    for (const url of [urls?.ground, urls?.edge, urls?.propsImage, urls?.propsJson]) {
      expect(typeof url).toBe("string")
      expect(url?.length ?? 0).toBeGreaterThan(0)
    }
  })
})

describe("stage art keys", () => {
  it("names the ground, edge and props textures after the look", () => {
    expect(stageGroundKey("sunlitMeadow")).toBe("stage_sunlitMeadow_ground")
    expect(stageEdgeKey("sunlitMeadow")).toBe("stage_sunlitMeadow_edge")
    expect(stagePropsKey("sunlitMeadow")).toBe("stage_sunlitMeadow_props")
  })
})
