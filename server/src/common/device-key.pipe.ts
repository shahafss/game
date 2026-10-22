import { Injectable, createParamDecorator } from "@nestjs/common"
import type { ExecutionContext, PipeTransform } from "@nestjs/common"
import type { Request } from "express"
import { isUUID } from "class-validator"
import { apiError } from "./api-error"

export const DEVICE_KEY_HEADER = "x-device-key"

// Validates the `X-Device-Key` header (research R6): absent is allowed (the caller decides whether
// it needs one); present must be a UUID, else 400 VALIDATION_FAILED. The key is returned in lower
// case, the form Postgres stores a uuid in, so it can be compared with a run's device key.
// Handlers take it with the `@DeviceKey()` parameter decorator below (`@Headers` accepts no pipes).
@Injectable()
export class DeviceKeyPipe implements PipeTransform<unknown, string | undefined> {
  transform(value: unknown): string | undefined {
    if (value === undefined) return undefined
    if (typeof value !== "string" || !isUUID(value)) {
      return apiError(400, "VALIDATION_FAILED", "The request is not valid.", {
        "X-Device-Key": "must be a UUID",
      })
    }
    return value.toLowerCase()
  }
}

/** The validated `X-Device-Key` of the request, or undefined when it has none. */
export const DeviceKey = createParamDecorator(
  (_data: unknown, context: ExecutionContext): string | undefined =>
    new DeviceKeyPipe().transform(
      context.switchToHttp().getRequest<Request>().headers[DEVICE_KEY_HEADER]
    )
)

/**
 * The validated `X-Device-Key` of a route that needs one (start, ping, resume, claims, end):
 * a missing header is `400 VALIDATION_FAILED`, like a malformed one.
 */
export const RequiredDeviceKey = createParamDecorator(
  (_data: unknown, context: ExecutionContext): string => {
    const deviceKey = new DeviceKeyPipe().transform(
      context.switchToHttp().getRequest<Request>().headers[DEVICE_KEY_HEADER]
    )
    if (deviceKey === undefined) {
      return apiError(400, "VALIDATION_FAILED", "The request is not valid.", {
        "X-Device-Key": "is required",
      })
    }
    return deviceKey
  }
)
