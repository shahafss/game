import { Type } from "class-transformer"
import {
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ArrayMaxSize,
  ValidateNested,
} from "class-validator"
import { MAX_ITEM_LEVEL, MIN_ITEM_LEVEL, RARITIES } from "@/types/item"
import type { Rarity } from "@/types/item"

// The wire shapes of the dev routes (contracts/player-api.md "Development only"). Validation
// checks types and sizes; whether a base, hero or stage exists is checked by the service.

const MAX_ID_LENGTH = 64
// Far above anything a test needs, and inside the database's integer columns.
export const DEV_MAX_AMOUNT = 100_000_000
const MAX_ITEMS = 100
const MAX_STAGES = 20

export class DevGrantItemDto {
  @IsString() @MaxLength(MAX_ID_LENGTH) baseId!: string
  @IsIn(RARITIES) rarity!: Rarity
  @IsOptional() @IsInt() @Min(MIN_ITEM_LEVEL) @Max(MAX_ITEM_LEVEL) level?: number
}

export class DevGrantRequestDto {
  @IsOptional() @IsInt() @Min(0) @Max(DEV_MAX_AMOUNT) gold?: number
  @IsOptional() @IsInt() @Min(0) @Max(DEV_MAX_AMOUNT) diamonds?: number
  @IsOptional() @IsInt() @Min(0) @Max(DEV_MAX_AMOUNT) rareScrolls?: number
  @IsOptional() @IsInt() @Min(0) @Max(DEV_MAX_AMOUNT) passivePoints?: number
  @IsOptional() @IsObject() heroXp?: Record<string, unknown>

  @IsOptional()
  @ArrayMaxSize(MAX_ITEMS)
  @ValidateNested({ each: true })
  @Type(() => DevGrantItemDto)
  items?: DevGrantItemDto[]

  @IsOptional()
  @ArrayMaxSize(MAX_STAGES)
  @IsString({ each: true })
  @MaxLength(MAX_ID_LENGTH, { each: true })
  unlockStages?: string[]
}

export class DevClaimDebugItemRequestDto {
  @IsString() @MaxLength(MAX_ID_LENGTH) baseId!: string
  @IsIn(RARITIES) rarity!: Rarity
}
