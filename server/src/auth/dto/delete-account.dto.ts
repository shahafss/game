import { IsOptional, IsString, MaxLength } from "class-validator"
import type { DeleteAccountRequest } from "@/types/api"

export class DeleteAccountDto implements DeleteAccountRequest {
  @IsOptional()
  @IsString()
  @MaxLength(128)
  password?: string
}
