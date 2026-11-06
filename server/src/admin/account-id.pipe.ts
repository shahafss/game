import { ParseUUIDPipe } from "@nestjs/common"
import type { PipeTransform } from "@nestjs/common"
import { apiErrorException } from "../common/api-error"

/** `:accountId` must be a UUID, else `400 VALIDATION_FAILED`. */
export const accountIdPipe = new ParseUUIDPipe({
  exceptionFactory: () =>
    apiErrorException(400, "VALIDATION_FAILED", "The request is not valid.", {
      accountId: "must be a UUID",
    }),
})

/**
 * The history cursor `?before=`: absent, or a positive integer from an earlier `nextBefore`;
 * anything else is `400 VALIDATION_FAILED` with `fields.before`.
 */
export const historyCursorPipe: PipeTransform<unknown, number | undefined> = {
  transform: (value) => {
    if (value === undefined) return undefined
    if (typeof value === "string" && /^[1-9]\d*$/.test(value)) {
      const cursor = Number(value)
      if (Number.isSafeInteger(cursor)) return cursor
    }
    throw apiErrorException(400, "VALIDATION_FAILED", "The request is not valid.", {
      before: "must be a positive integer",
    })
  },
}
