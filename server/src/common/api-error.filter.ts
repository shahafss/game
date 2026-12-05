import { Catch, HttpException, HttpStatus, Logger } from "@nestjs/common"
import type { ArgumentsHost, ExceptionFilter } from "@nestjs/common"
import { ThrottlerException } from "@nestjs/throttler"
import type { Request, Response } from "express"
import { invalidLinkPageForPath, isPageRequest, renderErrorPage, sendPage } from "../auth/pages"
import type { ApiErrorBody, ApiErrorCode } from "@/types/api"

const GENERIC_INTERNAL_MESSAGE = "Something went wrong. Try again later."
const DEFAULT_RETRY_AFTER_SECONDS = "60"

// A Record, so adding a code to ApiErrorCode without listing it here fails the typecheck.
const API_ERROR_CODES: Record<ApiErrorCode, true> = {
  VALIDATION_FAILED: true,
  EMAIL_TAKEN: true,
  INVALID_CREDENTIALS: true,
  TOKEN_EXPIRED: true,
  SESSION_INVALID: true,
  SESSION_EXPIRED: true,
  NOT_GUEST: true,
  RATE_LIMITED: true,
  INTERNAL: true,
  RUN_ACTIVE: true,
  RUN_NOT_RESUMABLE: true,
  RUN_NOT_ACTIVE: true,
  RUN_OTHER_DEVICE: true,
  CLAIM_REFUSED: true,
  NOT_ENOUGH_GOLD: true,
  NOT_ENOUGH_DIAMONDS: true,
  NOT_ENOUGH_SCROLLS: true,
  NOT_ENOUGH_POINTS: true,
  NOT_ENOUGH_STONES: true,
  NOT_ENOUGH_PURITY_STONES: true,
  ITEM_NOT_ENHANCEABLE: true,
  ITEM_ALREADY_ENHANCED: true,
  ITEM_NOT_ENHANCED: true,
  ITEM_NOT_FOUND: true,
  ITEM_IN_RUN: true,
  ITEM_WRONG_CLASS: true,
  NODE_LOCKED: true,
  NODE_MAXED: true,
  NODE_FORK_LOCKED: true,
  STAGE_LOCKED: true,
  HARD_LOCKED: true,
  MAX_LEVEL: true,
  INVALID_ACTION: true,
  ADMIN_ONLY: true,
  PLAYER_NOT_FOUND: true,
  BALANCE_TOO_LOW: true,
  BALANCE_TOO_HIGH: true,
}

function isApiErrorBody(value: unknown): value is ApiErrorBody {
  if (typeof value !== "object" || value === null) return false
  const candidate = value as { code?: unknown; message?: unknown }
  return (
    typeof candidate.message === "string" &&
    typeof candidate.code === "string" &&
    Object.hasOwn(API_ERROR_CODES, candidate.code)
  )
}

function stringProperty(source: unknown, property: string): string | undefined {
  if (typeof source !== "object" || source === null) return undefined
  const value = (source as Record<string, unknown>)[property]
  return typeof value === "string" ? value : undefined
}

function clientErrorStatus(error: unknown): number | undefined {
  if (error instanceof HttpException) {
    const status = error.getStatus()
    return status >= 400 && status < 500 ? status : undefined
  }
  if (typeof error !== "object" || error === null) return undefined
  const { status, statusCode } = error as { status?: unknown; statusCode?: unknown }
  for (const candidate of [status, statusCode]) {
    if (
      Number.isInteger(candidate) &&
      (candidate as number) >= 400 &&
      (candidate as number) < 500
    ) {
      return candidate as number
    }
  }
  return undefined
}

// Constitution VII: log only the error's name, code and constraint. Never message, detail,
// request bodies or anything else the driver may have put key values into.
export function describeError(error: unknown): string {
  const parts: string[] = []
  let current: unknown = error
  for (let depth = 0; depth < 3 && current !== undefined; depth++) {
    const name = stringProperty(current, "name") ?? "UnknownError"
    const code = stringProperty(current, "code")
    const constraint = stringProperty(current, "constraint")
    parts.push(
      [name, code && `code=${code}`, constraint && `constraint=${constraint}`]
        .filter(Boolean)
        .join(" ")
    )
    current =
      typeof current === "object" && current !== null
        ? (current as { cause?: unknown }).cause
        : undefined
  }
  return parts.join(" <- ")
}

function pageErrorStatus(exception: unknown): number {
  return clientErrorStatus(exception) ?? HttpStatus.INTERNAL_SERVER_ERROR
}

@Catch()
export class ApiErrorFilter implements ExceptionFilter {
  private readonly logger = new Logger(ApiErrorFilter.name)

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp()
    const response = http.getResponse<Response>()
    const request = http.getRequest<Request>()

    // Page routes never answer JSON, whatever raised the error (body-parser included).
    if (isPageRequest(request.method, request.path)) {
      const status = pageErrorStatus(exception)
      if (status >= 500) this.logger.error(describeError(exception))
      sendPage(
        response,
        status >= 500 ? renderErrorPage() : invalidLinkPageForPath(request.path),
        status >= 500 ? status : HttpStatus.OK
      )
      return
    }

    if (exception instanceof ThrottlerException) {
      if (!response.getHeader("Retry-After")) {
        // The guard writes "Retry-After-<name>" for throttlers not named "default".
        const named = Object.keys(response.getHeaders()).find((name) =>
          name.startsWith("retry-after-")
        )
        const wait = named ? response.getHeader(named) : undefined
        response.setHeader(
          "Retry-After",
          wait === undefined ? DEFAULT_RETRY_AFTER_SECONDS : String(wait)
        )
      }
      response.status(HttpStatus.TOO_MANY_REQUESTS).json({
        code: "RATE_LIMITED",
        message: "Too many requests. Try again later.",
      } satisfies ApiErrorBody)
      return
    }

    if (exception instanceof HttpException) {
      const body = exception.getResponse()
      if (isApiErrorBody(body)) {
        response.status(exception.getStatus()).json(body)
        return
      }
    }

    // Client errors raised by the framework or by body-parser (malformed JSON, too large, unknown
    // route). body-parser errors are plain errors with a numeric 4xx status.
    const clientStatus = clientErrorStatus(exception)
    if (clientStatus !== undefined) {
      const invalidInput =
        clientStatus === HttpStatus.BAD_REQUEST || clientStatus === HttpStatus.PAYLOAD_TOO_LARGE
      response.status(clientStatus).json({
        code: invalidInput ? "VALIDATION_FAILED" : "INTERNAL",
        message: invalidInput ? "Invalid request." : "Request failed.",
      } satisfies ApiErrorBody)
      return
    }

    this.logger.error(describeError(exception))
    response.status(HttpStatus.INTERNAL_SERVER_ERROR).json({
      code: "INTERNAL",
      message: GENERIC_INTERNAL_MESSAGE,
    } satisfies ApiErrorBody)
  }
}
