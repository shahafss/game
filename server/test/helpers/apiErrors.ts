import { HttpException } from "@nestjs/common"
import { expect } from "vitest"
import type { ApiErrorCode } from "@/types/api"

// Asserts that a synchronous call throws an apiError with the given code.
export function expectApiErrorSync(call: () => unknown, code: ApiErrorCode): void {
  try {
    call()
  } catch (error) {
    expect(error).toBeInstanceOf(HttpException)
    expect((error as HttpException).getResponse()).toMatchObject({ code })
    return
  }
  expect.fail(`expected an ${code} error but nothing was thrown`)
}

// Asserts that a promise rejects with an apiError with the given code.
export async function expectApiError(promise: Promise<unknown>, code: ApiErrorCode): Promise<void> {
  try {
    await promise
  } catch (error) {
    expect(error).toBeInstanceOf(HttpException)
    expect((error as HttpException).getResponse()).toMatchObject({ code })
    return
  }
  expect.fail(`expected an ${code} error but nothing was thrown`)
}
