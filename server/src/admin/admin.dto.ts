import { Transform, Type } from "class-transformer"
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from "class-validator"
import {
  ADMIN_CURRENCIES,
  ADMIN_MAX_COPIES,
  ADMIN_MAX_GRANT_LINES,
  ADMIN_MAX_REMOVALS,
  ADMIN_NOTE_MAX_LENGTH,
} from "@/data/admin.config"
import { MAX_ITEM_LEVEL, MIN_ITEM_LEVEL, RARITIES } from "@/types/item"
import type { Rarity } from "@/types/item"
import type {
  AdminChangeRequest,
  AdminCurrency,
  AdminCurrencyChange,
  AdminDirection,
  AdminFindRequest,
  AdminItemGrant,
} from "@/types/admin"

// The wire shapes of the admin routes (contracts/admin-api.md). Validation checks types and sizes;
// whether the account or an item exists is checked by the service.

/** Longest account id or email address accepted as a query. */
export const ADMIN_QUERY_MAX_LENGTH = 320

export class AdminFindRequestDto implements AdminFindRequest {
  @IsString()
  @MaxLength(ADMIN_QUERY_MAX_LENGTH)
  query!: string
}

// The per-currency maximum is checked by the service, which knows the currency.
export class AdminCurrencyChangeDto implements AdminCurrencyChange {
  @IsIn(ADMIN_CURRENCIES) currency!: AdminCurrency
  @IsIn(["grant", "remove"]) direction!: AdminDirection
  @IsInt() @Min(1) amount!: number
}

// Whether `baseId` is in the catalog is checked by the service.
export class AdminItemGrantDto implements AdminItemGrant {
  @IsString() @MaxLength(64) baseId!: string
  @IsIn(RARITIES) rarity!: Rarity
  @IsInt() @Min(MIN_ITEM_LEVEL) @Max(MAX_ITEM_LEVEL) level!: number
  @IsInt() @Min(1) @Max(ADMIN_MAX_COPIES) copies!: number
}

const trimmed = () =>
  Transform(({ value }: { value: unknown }) => (typeof value === "string" ? value.trim() : value))

export class AdminChangeRequestDto implements AdminChangeRequest {
  @IsUUID() requestId!: string

  // The reason is trimmed before it is checked, so spaces alone count as empty.
  @trimmed()
  @IsString()
  @MinLength(1)
  @MaxLength(ADMIN_NOTE_MAX_LENGTH)
  note!: string

  // Without `@Type` the nested validation does not run (the dev.dto.ts pattern).
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(ADMIN_CURRENCIES.length)
  @ValidateNested({ each: true })
  @Type(() => AdminCurrencyChangeDto)
  currencies?: AdminCurrencyChangeDto[]

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(ADMIN_MAX_GRANT_LINES)
  @ValidateNested({ each: true })
  @Type(() => AdminItemGrantDto)
  grantItems?: AdminItemGrantDto[]

  // Unique ids and ownership are checked by the service.
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(ADMIN_MAX_REMOVALS)
  @IsUUID("all", { each: true })
  removeItemIds?: string[]
}
