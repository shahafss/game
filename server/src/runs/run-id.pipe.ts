import { ParseUUIDPipe } from "@nestjs/common"
import { apiErrorException } from "../common/api-error"

/** `:runId` must be a UUID, else `400 VALIDATION_FAILED`. */
export const runIdPipe = new ParseUUIDPipe({
  exceptionFactory: () =>
    apiErrorException(400, "VALIDATION_FAILED", "The request is not valid.", {
      runId: "must be a UUID",
    }),
})
