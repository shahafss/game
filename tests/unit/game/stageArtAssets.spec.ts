import { describe, expect, it } from "vitest"
import {
  STAGE_ART_URLS,
  stageEdgeKey,
  stageGroundKey,
  stagePropsKey,
} from "@/game/stageArt/stageArtAssets"
import { LOOKS, LOOK_IDS } from "@/data/stageLooks.config"

// Feature 020 (T007, research R10): the Vite URLs and Phaser keys of the stage art. Feature 022
// (FR-001, FR-014): every look has built art, so every look has an entry of four URLs.

describe("STAGE_ART_URLS", () => {
  it("has an entry for every look", () => {
    const withArt = LOOK_IDS.filter((lookId) => LOOKS[lookId].art !== null)
    expect(withArt).toEqual([...LOOK_IDS])
    expect(Object.keys(STAGE_ART_URLS).sort()).toEqual([...LOOK_IDS].sort())
  })

  it.each([...LOOK_IDS])("gives %s four non-empty URLs", (lookId) => {
    const urls = STAGE_ART_URLS[lookId]
    expect(urls).toBeDefined()
    for (const url of [urls.ground, urls.edge, urls.propsImage, urls.propsJson]) {
      expect(typeof url).toBe("string")
      expect(url.length).toBeGreaterThan(0)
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
