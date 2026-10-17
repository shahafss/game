import { describe, expect, it } from "vitest"
import { errorDetails } from "@/api/errorDetails"
import type { ApiErrorBody } from "@/types/api"

// Feature 007 T068: a typed read of `ApiErrorBody.details`, so callers don't narrow the union.

describe("errorDetails", () => {
  const runActive: ApiErrorBody = {
    code: "RUN_ACTIVE",
    message: "A run is active.",
    details: { runId: "run-1", sameDevice: true },
  }
  const notResumable: ApiErrorBody = {
    code: "RUN_NOT_RESUMABLE",
    message: "The run can't be resumed.",
    details: { reason: "other_device" },
  }

  it("returns the details of the asked code, typed for that code", () => {
    const active = errorDetails(runActive, "RUN_ACTIVE")
    const resumable = errorDetails(notResumable, "RUN_NOT_RESUMABLE")

    expect(active?.sameDevice).toBe(true)
    expect(active?.runId).toBe("run-1")
    expect(resumable?.reason).toBe("other_device")
  })

  it("returns undefined when the body carries another code", () => {
    expect(errorDetails(runActive, "RUN_NOT_RESUMABLE")).toBeUndefined()
    expect(errorDetails(notResumable, "RUN_ACTIVE")).toBeUndefined()
  })

  it("returns undefined when the body has no details", () => {
    const bare: ApiErrorBody = { code: "RUN_ACTIVE", message: "A run is active." }

    expect(errorDetails(bare, "RUN_ACTIVE")).toBeUndefined()
  })

  it("returns undefined for a body that is not an api error body", () => {
    expect(errorDetails(undefined, "RUN_ACTIVE")).toBeUndefined()
  })
})
