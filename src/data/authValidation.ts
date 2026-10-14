// Pure credential validation shared by the forms and useAuth (feature 006, FR-013).
// The server keeps its own copies in DTO decorators; contracts/auth-api.md is the source for both.

export const PASSWORD_MIN_LENGTH = 8
export const PASSWORD_MAX_LENGTH = 128
export const EMAIL_MAX_LENGTH = 254

const EMAIL_MIN_LENGTH = 3
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export interface CredentialErrors {
  email?: "invalid"
  password?: "too-short" | "too-long"
}

export const normalizeEmail = (email: string): string => email.trim().toLowerCase()

/** "invalid" when the (normalized) email is not an acceptable address, else null. */
export const validateEmail = (email: string): CredentialErrors["email"] | null => {
  const normalizedEmail = normalizeEmail(email)
  return normalizedEmail.length < EMAIL_MIN_LENGTH ||
    normalizedEmail.length > EMAIL_MAX_LENGTH ||
    !EMAIL_PATTERN.test(normalizedEmail)
    ? "invalid"
    : null
}

export const validateCredentials = (email: string, password: string): CredentialErrors => {
  const errors: CredentialErrors = {}
  if (validateEmail(email) !== null) errors.email = "invalid"
  if (password.length < PASSWORD_MIN_LENGTH) errors.password = "too-short"
  else if (password.length > PASSWORD_MAX_LENGTH) errors.password = "too-long"
  return errors
}
