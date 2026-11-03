export const CONFIG = Symbol("CONFIG")

export interface EmailConfig {
  mode: "resend" | "console"
  resendApiKey: string | null
  from: string | null
}

/** "test" multiplies the per-IP auth-route limits (research R12); only for development and CI. */
export type RateLimitProfile = "default" | "test"

export interface AppConfig {
  nodeEnv: string | undefined
  port: number
  databaseUrl: string
  publicBaseUrl: string
  allowedOrigins: string[]
  jwtAccessSecret: string
  trustProxy: number
  rateLimitProfile: RateLimitProfile
  /**
   * `DEV_TOOLS=1` (research R13). Only `devToolsEnabled` (which also checks NODE_ENV) decides
   * whether the dev tools are on.
   */
  devTools: boolean
  /**
   * `ADMIN_ACCOUNT_IDS` (feature 024, research R1): lowercased account ids that may use the admin
   * panel. Empty = no admins. Read at startup.
   */
  adminAccountIds: readonly string[]
  /**
   * `STARTER_WEAPONS=0` turns off the common weapons a new account (and a dev reset) starts with,
   * so the E2E suite starts from an empty inventory. On by default.
   */
  starterWeapons: boolean
  email: EmailConfig
}

type Env = Record<string, string | undefined>

const JWT_SECRET_MIN_LENGTH = 32
const DEFAULT_PORT = 3000
const DEFAULT_TRUST_PROXY = 1

function requireVariable(env: Env, name: string): string {
  const value = env[name]?.trim()
  if (!value) throw new Error(`Missing required environment variable ${name}`)
  return value
}

function parseNonNegativeInteger(name: string, raw: string | undefined, fallback: number): number {
  if (raw === undefined) return fallback
  if (!/^\d+$/.test(raw.trim())) {
    throw new Error(`Environment variable ${name} must be a non-negative integer`)
  }
  return Number.parseInt(raw.trim(), 10)
}

// The test profile loosens limits, so it is an allow-list: only development and test may use it,
// and an unset NODE_ENV counts as production (the same rule as the email mode).
function parseRateLimitProfile(
  raw: string | undefined,
  isDevelopmentOrTest: boolean
): RateLimitProfile {
  const value = raw?.trim() ?? ""
  if (value === "" || value === "default") return "default"
  if (value !== "test") {
    throw new Error("Environment variable RATE_LIMIT_PROFILE must be 'default' or 'test'")
  }
  if (!isDevelopmentOrTest) {
    throw new Error(
      "Environment variable RATE_LIMIT_PROFILE=test is allowed only when NODE_ENV is development or test"
    )
  }
  return "test"
}

// The dev tools open `/dev/*` routes that hand out currency, so they are an allow-list too:
// `DEV_TOOLS=1` stops startup unless NODE_ENV is development or test (unset counts as production).
function parseDevTools(raw: string | undefined, isDevelopmentOrTest: boolean): boolean {
  if (raw?.trim() !== "1") return false
  if (!isDevelopmentOrTest) {
    throw new Error(
      "Environment variable DEV_TOOLS=1 is allowed only when NODE_ENV is development or test"
    )
  }
  return true
}

// Turning the starter weapons off changes what a new account gets, so it is an allow-list like the
// dev tools: `STARTER_WEAPONS=0` stops startup unless NODE_ENV is development or test.
function parseStarterWeapons(raw: string | undefined, isDevelopmentOrTest: boolean): boolean {
  const value = raw?.trim() ?? ""
  if (value === "" || value === "1") return true
  if (value !== "0") {
    throw new Error("Environment variable STARTER_WEAPONS must be '0' or '1'")
  }
  if (!isDevelopmentOrTest) {
    throw new Error(
      "Environment variable STARTER_WEAPONS=0 is allowed only when NODE_ENV is development or test"
    )
  }
  return false
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

// A comma-separated list of account ids. Allowed in every NODE_ENV: it only names who may use the
// admin panel, and an id that matches no account does nothing.
function parseAdminAccountIds(raw: string | undefined): readonly string[] {
  const ids = (raw ?? "")
    .split(",")
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => entry.length > 0)
  if (ids.some((id) => !UUID_PATTERN.test(id))) {
    throw new Error("Environment variable ADMIN_ACCOUNT_IDS must list account ids (UUIDs)")
  }
  return ids
}

export function loadConfig(env: Env): AppConfig {
  const nodeEnv = env.NODE_ENV
  const databaseUrl = requireVariable(env, "DATABASE_URL")
  const publicBaseUrl = requireVariable(env, "PUBLIC_BASE_URL").replace(/\/+$/, "")
  const allowedOrigins = requireVariable(env, "ALLOWED_ORIGINS")
    .split(",")
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0)
  if (allowedOrigins.length === 0) {
    throw new Error("Missing required environment variable ALLOWED_ORIGINS")
  }

  const jwtAccessSecret = requireVariable(env, "JWT_ACCESS_SECRET")
  if (jwtAccessSecret.length < JWT_SECRET_MIN_LENGTH) {
    throw new Error(
      `Environment variable JWT_ACCESS_SECRET must be at least ${JWT_SECRET_MIN_LENGTH} characters`
    )
  }

  const relaxedEmail = nodeEnv === "development" || nodeEnv === "test"
  const resendApiKey = env.RESEND_API_KEY?.trim() || null
  let email: EmailConfig
  if (resendApiKey === null && relaxedEmail) {
    email = { mode: "console", resendApiKey: null, from: env.EMAIL_FROM?.trim() || null }
  } else {
    email = {
      mode: "resend",
      resendApiKey: requireVariable(env, "RESEND_API_KEY"),
      from: requireVariable(env, "EMAIL_FROM"),
    }
  }

  const rateLimitProfile = parseRateLimitProfile(env.RATE_LIMIT_PROFILE, relaxedEmail)

  return {
    nodeEnv,
    port: parseNonNegativeInteger("PORT", env.PORT, DEFAULT_PORT),
    databaseUrl,
    publicBaseUrl,
    allowedOrigins,
    jwtAccessSecret,
    trustProxy: parseNonNegativeInteger("TRUST_PROXY", env.TRUST_PROXY, DEFAULT_TRUST_PROXY),
    rateLimitProfile,
    devTools: parseDevTools(env.DEV_TOOLS, relaxedEmail),
    adminAccountIds: parseAdminAccountIds(env.ADMIN_ACCOUNT_IDS),
    starterWeapons: parseStarterWeapons(env.STARTER_WEAPONS, relaxedEmail),
    email,
  }
}
