import { Type } from "class-transformer"
import {
  IsIn,
  IsInt,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ArrayMaxSize,
  ValidateNested,
} from "class-validator"
import { ITEM_OPTIONS } from "@/data/itemOptions.config"
import { MAX_ITEM_LEVEL, MIN_ITEM_LEVEL, RARITIES } from "@/types/item"
import type { ItemOptionKind, Rarity } from "@/types/item"

// The wire shapes of the dev routes (contracts/player-api.md "Development only"). Validation
// checks types and sizes; whether a base, hero or stage exists is checked by the service.

const MAX_ID_LENGTH = 64
// Far above anything a test needs, and inside the database's integer columns.
export const DEV_MAX_AMOUNT = 100_000_000
const MAX_ITEMS = 100
const MAX_STAGES = 50
const MAX_DROP_OPTIONS = 3

const OPTION_KINDS = ITEM_OPTIONS.map((definition) => definition.kind)

// Whether kinds repeat, the value fits the cap and the slot can be enhanced is checked by the
// service, which also has the item's slot.
export class DevGrantItemOptionDto {
  @IsIn(OPTION_KINDS) kind!: ItemOptionKind
  @IsNumber({ allowNaN: false, allowInfinity: false }) value!: number
}

export class DevGrantItemDto {
  @IsString() @MaxLength(MAX_ID_LENGTH) baseId!: string
  @IsIn(RARITIES) rarity!: Rarity
  @IsOptional() @IsInt() @Min(MIN_ITEM_LEVEL) @Max(MAX_ITEM_LEVEL) level?: number

  @IsOptional()
  @ArrayMaxSize(OPTION_KINDS.length)
  @ValidateNested({ each: true })
  @Type(() => DevGrantItemOptionDto)
  options?: DevGrantItemOptionDto[]

  // At most 3, like a chest's roll (feature 014); the service checks the rest.
  @IsOptional()
  @ArrayMaxSize(MAX_DROP_OPTIONS)
  @ValidateNested({ each: true })
  @Type(() => DevGrantItemOptionDto)
  dropOptions?: DevGrantItemOptionDto[]
}

export class DevGrantRequestDto {
  @IsOptional() @IsInt() @Min(0) @Max(DEV_MAX_AMOUNT) gold?: number
  @IsOptional() @IsInt() @Min(0) @Max(DEV_MAX_AMOUNT) diamonds?: number
  // Keys and counts are checked by the service (the six material ids, whole numbers 0..max).
  @IsOptional() @IsObject() materials?: Record<string, unknown>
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

  // Feature 042 (contract C6, research R10): stages to record as won on Normal (they are unlocked
  // too), so tests reach a stage with Hard open without a 15-minute run.
  @IsOptional()
  @ArrayMaxSize(MAX_STAGES)
  @IsString({ each: true })
  @MaxLength(MAX_ID_LENGTH, { each: true })
  winStagesOnNormal?: string[]
}

export class DevClaimDebugItemRequestDto {
  @IsString() @MaxLength(MAX_ID_LENGTH) baseId!: string
  @IsIn(RARITIES) rarity!: Rarity
}
