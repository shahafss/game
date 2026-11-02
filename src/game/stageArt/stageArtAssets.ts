// Vite URLs of the shipped stage art and its Phaser keys (feature 020, research R10). Only the
// looks that have built art have an entry (sunlitMeadow today). The JSON uses `?url`, and
// vite.config.ts never inlines files under src/assets/stages/ (stageArtInlineLimit), so none of
// this reaches the main bundle: the files are downloaded when a stage of that look starts
// (FR-018). Phaser-only, so it lives under src/game/.

import meadowGround from "../../assets/stages/sunlitMeadow/ground.webp"
import meadowEdge from "../../assets/stages/sunlitMeadow/edge.webp"
import meadowPropsImage from "../../assets/stages/sunlitMeadow/props-atlas.webp"
import meadowPropsJson from "../../assets/stages/sunlitMeadow/props-atlas.json?url"
import type { LookId } from "@/types/stageLooks"

export interface StageArtUrls {
  ground: string
  edge: string
  propsImage: string
  propsJson: string
}

export const STAGE_ART_URLS: Partial<Record<LookId, StageArtUrls>> = {
  sunlitMeadow: {
    ground: meadowGround,
    edge: meadowEdge,
    propsImage: meadowPropsImage,
    propsJson: meadowPropsJson,
  },
}

export const stageGroundKey = (lookId: LookId): string => `stage_${lookId}_ground`
export const stageEdgeKey = (lookId: LookId): string => `stage_${lookId}_edge`
export const stagePropsKey = (lookId: LookId): string => `stage_${lookId}_props`
