// apiRequest: the single entry point for server calls. Wraps Axios into an ApiResult and never throws.
import { isApiEnabled, sendRequest, toApiFailure } from "@/api/http"
import type { ApiResult, AuthMode, HttpMethod } from "@/api/http"

export type { ApiFailure, ApiResult, AuthMode, HttpMethod } from "@/api/http"

/** Overall deadline for one call, including the lock wait, early refresh and retry (SC-006). */
const API_DEADLINE_MS = 12_000

export interface ApiRequestOptions {
  body?: unknown
  auth?: AuthMode
}

export const apiRequest = async <T>(
  method: HttpMethod,
  path: string,
  options: ApiRequestOptions = {}
): Promise<ApiResult<T>> => {
  if (!isApiEnabled()) return { ok: false, error: { kind: "disabled" } }
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return { ok: false, error: { kind: "offline" } }
  }

  // AbortController + setTimeout (not AbortSignal.timeout) so fake timers drive the deadline.
  const controller = new AbortController()
  let timerId: ReturnType<typeof setTimeout> | undefined
  const deadline = new Promise<ApiResult<T>>((resolve) => {
    timerId = setTimeout(() => {
      controller.abort()
      resolve({ ok: false, error: { kind: "timeout" } })
    }, API_DEADLINE_MS)
  })

  try {
    return await Promise.race([
      sendRequest<T>({
        method,
        path,
        body: options.body,
        auth: options.auth,
        signal: controller.signal,
      }),
      deadline,
    ])
  } catch (error) {
    return { ok: false, error: toApiFailure(error, controller.signal) }
  } finally {
    clearTimeout(timerId)
  }
}
