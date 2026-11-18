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
  ValidateBy,
  ValidateIf,
} from "class-validator"
import type { ValidationArguments } from "class-validator"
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
// A chest holds at most 5 pieces (3 drops, the gold and the diamonds); the bound leaves room, and
// a piece the chest does not hold is the claim service's refusal (feature 037).
const MAX_CHEST_PIECE = 15

const isChestKind = (kind: unknown): boolean => kind === "chest" || kind === "miniChest"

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
  /**
   * The piece's position in `chestPieces` (feature 037, contracts/loot-claims.md): required for
   * chest and miniChest claims, refused on every other kind.
   */
  @ValidateIf((claim: RunClaimDto) => isChestKind(claim.kind) || claim.piece !== undefined)
  @IsInt()
  @Min(0)
  @Max(MAX_CHEST_PIECE)
  @ValidateBy({
    name: "pieceOnlyOnChests",
    validator: {
      validate: (_piece: unknown, args?: ValidationArguments): boolean =>
        isChestKind((args?.object as Partial<RunClaimDto> | undefined)?.kind),
      defaultMessage: (): string => "piece is allowed only on chest and miniChest claims",
    },
  })
  piece?: number
  @IsInt() @Min(0) @Max(MAX_STAGE_TIME_MS) stageTimeMs!: number
}

export class EndRunRequestDto {
  @IsUUID() requestId!: string
  @IsIn(["victory", "death", "surrender"]) outcome!: "victory" | "death" | "surrender"
  @IsInt() @Min(0) @Max(MAX_STAGE_TIME_MS) stageTimeMs!: number
  @IsInt() @Min(0) @Max(BOSS_COUNT) bossesKilled!: number
  @IsInt() @Min(0) @Max(MAX_KILL_GOLD) killGold!: number
}
