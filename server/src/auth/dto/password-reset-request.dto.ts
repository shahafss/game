import { Transform } from "class-transformer"
import { IsString, Matches, MaxLength, MinLength } from "class-validator"
import { EMAIL_PATTERN, normalizeEmail } from "./credentials.dto"
import type { PasswordResetRequest } from "@/types/api"

export class PasswordResetRequestDto implements PasswordResetRequest {
  @Transform(normalizeEmail)
  @IsString()
  @MinLength(3)
  @MaxLength(254)
  @Matches(EMAIL_PATTERN)
  email!: string
}
