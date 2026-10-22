import { HttpException } from "@nestjs/common"
import type { ApiErrorBody, ApiErrorCode, ApiErrorDetailsByCode } from "@/types/api"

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

/** Like `apiError`, for the codes that carry typed `details` (the filter passes them through). */
export function apiErrorWithDetails<Code extends keyof ApiErrorDetailsByCode>(
  status: number,
  code: Code,
  message: string,
  details: ApiErrorDetailsByCode[Code]
): never {
  const body: ApiErrorBody = { code, message, details }
  throw new HttpException(body, status)
}
