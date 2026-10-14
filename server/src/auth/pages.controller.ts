import { Body, Controller, Get, Inject, Post, Query, Res } from "@nestjs/common"
import { SkipThrottle } from "@nestjs/throttler"
import type { Response } from "express"
import {
  renderEmailVerifiedPage,
  renderInvalidLinkPage,
  renderPasswordChangedPage,
  renderResetFormPage,
  renderVerifyInvalidLinkPage,
  sendPage,
} from "./pages"
import { AuthService } from "./auth.service"
import { PasswordResetService, passwordProblem } from "./password-reset.service"

// A token is 32 random bytes in base64url. Anything else cannot match, so no lookup is made.
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/

function validToken(value: unknown): string | null {
  return typeof value === "string" && TOKEN_PATTERN.test(value) ? value : null
}

function formField(body: unknown, name: string): unknown {
  return typeof body === "object" && body !== null
    ? (body as Record<string, unknown>)[name]
    : undefined
}

// Page routes always answer HTML (contracts/auth-api.md "Page routes"): input is validated by
// hand, there is no DTO parameter (so the global ValidationPipe has nothing to reject), and
// nothing here throws an HttpException.
@Controller("auth")
@SkipThrottle()
export class PagesController {
  constructor(
    @Inject(PasswordResetService) private readonly reset: PasswordResetService,
    @Inject(AuthService) private readonly auth: AuthService
  ) {}

  /** Verifies on GET: a mail scanner's prefetch only verifies an address the owner got mail at. */
  @Get("verify-email")
  async verifyEmail(@Query("token") rawToken: unknown, @Res() response: Response): Promise<void> {
    const token = validToken(rawToken)
    if (token === null || !(await this.auth.verifyEmail(token))) {
      return sendPage(response, renderVerifyInvalidLinkPage())
    }
    sendPage(response, renderEmailVerifiedPage())
  }

  /** Renders the form. Does not consume the token (mail scanners prefetch links). */
  @Get("password-reset")
  async form(@Query("token") rawToken: unknown, @Res() response: Response): Promise<void> {
    const token = validToken(rawToken)
    if (token === null || !(await this.reset.isTokenUsable(token))) {
      return sendPage(response, renderInvalidLinkPage())
    }
    sendPage(response, renderResetFormPage({ token, error: null }))
  }

  @Post("password-reset")
  async submit(@Body() body: unknown, @Res() response: Response): Promise<void> {
    const token = validToken(formField(body, "token"))
    if (token === null) return sendPage(response, renderInvalidLinkPage())
    const password = formField(body, "password")
    const problem = passwordProblem(password)
    if (problem !== null || typeof password !== "string") {
      // The token is not consumed; the form is shown again only for a link that still works.
      if (!(await this.reset.isTokenUsable(token))) {
        return sendPage(response, renderInvalidLinkPage())
      }
      return sendPage(response, renderResetFormPage({ token, error: problem }))
    }
    const outcome = await this.reset.resetPassword(token, password)
    sendPage(
      response,
      outcome === "changed" ? renderPasswordChangedPage() : renderInvalidLinkPage()
    )
  }
}
