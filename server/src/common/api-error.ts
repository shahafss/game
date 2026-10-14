import { HttpException } from "@nestjs/common"
import type { ApiErrorBody, ApiErrorCode } from "@/types/api"

export function apiErrorException(
  status: number,
  code: ApiErrorCode,
  message: string,
  fields?: Record<string, string>
): HttpException {
  const body: ApiErrorBody = fields ? { code, message, fields } : { code, message }
  return new HttpException(body, status)
}

export function apiError(
  status: number,
  code: ApiErrorCode,
  message: string,
  fields?: Record<string, string>
): never {
  throw apiErrorException(status, code, message, fields)
}
