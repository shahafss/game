import { IsBoolean, IsIn, IsInt, IsOptional, IsString, IsUUID, MaxLength, Max, Min } from "class-validator"

// The wire shapes of the run routes (contracts/player-api.md). Validation checks types and sizes;
// what a stage, a wave or an index means is the services' call.

const MAX_ID_LENGTH = 64
// Sanity bounds only, far above anything a real run produces; they keep values inside the
// database's integer columns. The plausibility limits are the services' job (research R5).
const MAX_WAVE = 10_000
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
  @IsIn(["gear", "elite", "chest", "stone", "purity", "scroll"]) kind!:
    | "gear"
    | "elite"
    | "chest"
    | "stone"
    | "purity"
    | "scroll"
  @IsInt() @Min(0) @Max(MAX_INDEX) index!: number
  @IsInt() @Min(1) @Max(MAX_WAVE) wave!: number
}

export class EndRunRequestDto {
  @IsUUID() requestId!: string
  @IsIn(["victory", "death", "surrender"]) outcome!: "victory" | "death" | "surrender"
  @IsInt() @Min(0) @Max(MAX_WAVE) survivedWaves!: number
  @IsInt() @Min(0) @Max(MAX_KILL_GOLD) killGold!: number
}
