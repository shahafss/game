export const CONFIG = Symbol("CONFIG")

export interface EmailConfig {
  mode: "resend" | "console"
  resendApiKey: string | null
  from: string | null
}

export interface AppConfig {
  nodeEnv: string | undefined
  port: number
  databaseUrl: string
  publicBaseUrl: string
  allowedOrigins: string[]
  jwtAccessSecret: string
  trustProxy: number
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

  return {
    nodeEnv,
    port: parseNonNegativeInteger("PORT", env.PORT, DEFAULT_PORT),
    databaseUrl,
    publicBaseUrl,
    allowedOrigins,
    jwtAccessSecret,
    trustProxy: parseNonNegativeInteger("TRUST_PROXY", env.TRUST_PROXY, DEFAULT_TRUST_PROXY),
    email,
  }
}
