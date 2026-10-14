// The only place where auth error kinds become player text (feature 006, FR-025).
// Raw server text is never displayed.
import type { CredentialErrors } from "@/data/authValidation"
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "@/data/authValidation"
import type { AuthErrorKind } from "@/types/auth"

const GENERIC_MESSAGE = "Something went wrong. Try again."
const UNREACHABLE_MESSAGE = "Can't reach the server right now. Try again later."

const MESSAGES: Partial<Record<AuthErrorKind, string>> = {
  offline: "You're offline. Connect to the internet and try again.",
  timeout: UNREACHABLE_MESSAGE,
  unreachable: UNREACHABLE_MESSAGE,
  disabled: "Accounts aren't available in this version.",
  INVALID_CREDENTIALS: "Email or password is incorrect.",
  EMAIL_TAKEN: "That email already has an account.",
  RATE_LIMITED: "Too many attempts. Wait a few minutes and try again.",
  SESSION_EXPIRED: "Your session expired. Sign in again.",
  VALIDATION_FAILED: "Check the details you entered and try again.",
  SESSION_INVALID: "You've been signed out. Sign in again.",
}

export type AuthMessageContext = "delete"

// Account deletion asks for the password only, so a wrong one doesn't mention the email.
export const messageFor = (kind: AuthErrorKind, context?: AuthMessageContext): string =>
  context === "delete" && kind === "INVALID_CREDENTIALS"
    ? "The password is incorrect."
    : (MESSAGES[kind] ?? GENERIC_MESSAGE)

export const emailFieldMessage = (_code: NonNullable<CredentialErrors["email"]>): string =>
  "Enter a valid email address."

export const passwordFieldMessage = (code: NonNullable<CredentialErrors["password"]>): string =>
  code === "too-short"
    ? `Password must be at least ${PASSWORD_MIN_LENGTH} characters.`
    : `Password must be at most ${PASSWORD_MAX_LENGTH} characters.`
