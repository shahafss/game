// Vite URLs of the shipped stage art and its Phaser keys (feature 020, research R10). Every look has
// built art since feature 022, so every look has an entry. The JSON uses `?url`, and
// vite.config.ts never inlines files under src/assets/stages/ (stageArtInlineLimit), so none of
// this reaches the main bundle: the files are downloaded when a stage of that look starts
// (FR-018). Phaser-only, so it lives under src/game/.

import meadowGround from "../../assets/stages/sunlitMeadow/ground.webp"
import meadowEdge from "../../assets/stages/sunlitMeadow/edge.webp"
import meadowPropsImage from "../../assets/stages/sunlitMeadow/props-atlas.webp"
import meadowPropsJson from "../../assets/stages/sunlitMeadow/props-atlas.json?url"
import autumnGround from "../../assets/stages/autumnForest/ground.webp"
import autumnEdge from "../../assets/stages/autumnForest/edge.webp"
import autumnPropsImage from "../../assets/stages/autumnForest/props-atlas.webp"
import autumnPropsJson from "../../assets/stages/autumnForest/props-atlas.json?url"
import jungleGround from "../../assets/stages/emeraldJungle/ground.webp"
import jungleEdge from "../../assets/stages/emeraldJungle/edge.webp"
import junglePropsImage from "../../assets/stages/emeraldJungle/props-atlas.webp"
import junglePropsJson from "../../assets/stages/emeraldJungle/props-atlas.json?url"
import frostGround from "../../assets/stages/frostpeakPass/ground.webp"
import frostEdge from "../../assets/stages/frostpeakPass/edge.webp"
import frostPropsImage from "../../assets/stages/frostpeakPass/props-atlas.webp"
import frostPropsJson from "../../assets/stages/frostpeakPass/props-atlas.json?url"
import cryptGround from "../../assets/stages/darkCrypt/ground.webp"
import cryptEdge from "../../assets/stages/darkCrypt/edge.webp"
import cryptPropsImage from "../../assets/stages/darkCrypt/props-atlas.webp"
import cryptPropsJson from "../../assets/stages/darkCrypt/props-atlas.json?url"
import type { LookId } from "@/types/stageLooks"

export interface StageArtUrls {
  ground: string
  edge: string
  propsImage: string
  propsJson: string
}

export const STAGE_ART_URLS: Record<LookId, StageArtUrls> = {
  sunlitMeadow: {
    ground: meadowGround,
    edge: meadowEdge,
    propsImage: meadowPropsImage,
    propsJson: meadowPropsJson,
  },
  autumnForest: {
    ground: autumnGround,
    edge: autumnEdge,
    propsImage: autumnPropsImage,
    propsJson: autumnPropsJson,
  },
  emeraldJungle: {
    ground: jungleGround,
    edge: jungleEdge,
    propsImage: junglePropsImage,
    propsJson: junglePropsJson,
  },
  frostpeakPass: {
    ground: frostGround,
    edge: frostEdge,
    propsImage: frostPropsImage,
    propsJson: frostPropsJson,
  },
  darkCrypt: {
    ground: cryptGround,
    edge: cryptEdge,
    propsImage: cryptPropsImage,
    propsJson: cryptPropsJson,
  },
}

export const stageGroundKey = (lookId: LookId): string => `stage_${lookId}_ground`
export const stageEdgeKey = (lookId: LookId): string => `stage_${lookId}_edge`
export const stagePropsKey = (lookId: LookId): string => `stage_${lookId}_props`
