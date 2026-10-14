import { Transform } from "class-transformer"
import { IsString, Matches, MaxLength, MinLength } from "class-validator"
import type { CredentialsRequest } from "@/types/api"

export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

// Trims and lower-cases strings only; anything else passes through so @IsString rejects it (400).
export const normalizeEmail = ({ value }: { value: unknown }): unknown =>
  typeof value === "string" ? value.trim().toLowerCase() : value

export class CredentialsDto implements CredentialsRequest {
  @Transform(normalizeEmail)
  @IsString()
  @MinLength(3)
  @MaxLength(254)
  @Matches(EMAIL_PATTERN)
  email!: string

  @IsString()
  @MinLength(8)
  @MaxLength(128)
  password!: string
}
