import type { ApiErrorBody, ApiErrorDetailsByCode } from "@/types/api"

/**
 * The typed `details` of an error body, or `undefined` when the body carries another code (or no
 * details), so callers don't narrow the `details` union by hand.
 */
export function errorDetails<Code extends keyof ApiErrorDetailsByCode>(
  body: ApiErrorBody | undefined,
  code: Code
): ApiErrorDetailsByCode[Code] | undefined {
  if (!body || body.code !== code) return undefined
  // `details` is typed as the union of all codes' details; the server sets it per code.
  return body.details as ApiErrorDetailsByCode[Code] | undefined
}
