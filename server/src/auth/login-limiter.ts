import { Inject, Injectable } from "@nestjs/common"
import { CLOCK } from "../common/clock"
import type { Clock } from "../common/clock"
import { WindowLimiter } from "./window-limiter"

const MAX_FAILURES = 5
const WINDOW_MS = 15 * 60_000

/**
 * Failed password checks per normalized email (5 per 15 minutes). Shared by sign-in and, later,
 * account deletion. A caller reserves a slot BEFORE it verifies and clears the count on success,
 * so parallel requests cannot all pass the check before any failure is recorded.
 */
@Injectable()
export class LoginLimiter {
  private readonly failures: WindowLimiter

  constructor(@Inject(CLOCK) clock: Clock) {
    this.failures = new WindowLimiter(MAX_FAILURES, WINDOW_MS, clock)
  }

  /** Counts one attempt as a failure up front. Returns null when allowed, else the seconds left. */
  reserve(email: string): number | null {
    return this.failures.hit(email)
  }

  /** A success: forgets the failures (and the reserved slot). */
  clear(email: string): void {
    this.failures.clear(email)
  }
}
