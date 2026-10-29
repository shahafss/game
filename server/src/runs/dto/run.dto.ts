import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Max,
  Min,
} from "class-validator"
import { MAX_STAGE_TIME_MS } from "@/data/runLimits"
import { BOSS_COUNT } from "@/data/stages.config"

// The wire shapes of the run routes (contracts/player-api.md, feature 015 contracts/api.md).
// Validation checks types and sizes; what a stage, a stage time or an index means is the
// services' call.

const MAX_ID_LENGTH = 64
// Sanity bounds only, far above anything a real run produces; they keep values inside the
// database's integer columns. The plausibility limits are the services' job (research R5).
const MAX_INDEX = 1_000_000
const MAX_KILL_GOLD = 100_000_000

export class StartRunRequestDto {
  @IsUUID() requestId!: string
  @IsString() @MaxLength(MAX_ID_LENGTH) stageId!: string
  @IsIn(["normal", "hard"]) difficulty!: "normal" | "hard"
  @IsOptional() @IsBoolean() dev?: boolean
}

export class AbandonRunRequestDto {
  @IsUUID() requestId!: string
}

export class RunClaimDto {
  @IsIn(["gear", "chest", "miniChest", "stone", "purity", "scroll"]) kind!:
    "gear" | "chest" | "miniChest" | "stone" | "purity" | "scroll"
  @IsInt() @Min(0) @Max(MAX_INDEX) index!: number
  @IsInt() @Min(0) @Max(MAX_STAGE_TIME_MS) stageTimeMs!: number
}

export class EndRunRequestDto {
  @IsUUID() requestId!: string
  @IsIn(["victory", "death", "surrender"]) outcome!: "victory" | "death" | "surrender"
  @IsInt() @Min(0) @Max(MAX_STAGE_TIME_MS) stageTimeMs!: number
  @IsInt() @Min(0) @Max(BOSS_COUNT) bossesKilled!: number
  @IsInt() @Min(0) @Max(MAX_KILL_GOLD) killGold!: number
}
