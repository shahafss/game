import { describe, expect, it } from "vitest"
import { loadConfig } from "../src/config/config"

const SECRET = "x".repeat(32)

function productionEnv(overrides: Record<string, string | undefined> = {}) {
  return {
    NODE_ENV: "production",
    DATABASE_URL: "postgres://u:p@localhost:5432/db",
    PUBLIC_BASE_URL: "https://api.example.com",
    ALLOWED_ORIGINS: "https://a.example.com, https://b.example.com",
    JWT_ACCESS_SECRET: SECRET,
    RESEND_API_KEY: "re_test_key",
    EMAIL_FROM: "Gem Survivor <noreply@example.com>",
    ...overrides,
  }
}

describe("loadConfig", () => {
  it("returns a typed config for a valid production env", () => {
    const config = loadConfig(productionEnv())
    expect(config.allowedOrigins).toEqual(["https://a.example.com", "https://b.example.com"])
    expect(config.port).toBe(3000)
    expect(config.databaseUrl).toBe("postgres://u:p@localhost:5432/db")
    expect(config.jwtAccessSecret).toBe(SECRET)
    expect(config.email.mode).toBe("resend")
  })

  it.each(["DATABASE_URL", "PUBLIC_BASE_URL", "ALLOWED_ORIGINS"])(
    "throws naming %s when it is missing",
    (name) => {
      expect(() => loadConfig(productionEnv({ [name]: undefined }))).toThrow(name)
    }
  )

  it.each(["RESEND_API_KEY", "EMAIL_FROM"])(
    "throws naming %s in production and with NODE_ENV unset when it is missing",
    (name) => {
      expect(() => loadConfig(productionEnv({ [name]: undefined }))).toThrow(name)
      expect(() => loadConfig(productionEnv({ NODE_ENV: undefined, [name]: undefined }))).toThrow(
        name
      )
    }
  )

  it.each(["development", "test"])("uses console email mode in %s without a key", (nodeEnv) => {
    const config = loadConfig(
      productionEnv({ NODE_ENV: nodeEnv, RESEND_API_KEY: undefined, EMAIL_FROM: undefined })
    )
    expect(config.email.mode).toBe("console")
  })

  it.each(["development", "test"])("uses resend mode in %s with a key", (nodeEnv) => {
    const config = loadConfig(productionEnv({ NODE_ENV: nodeEnv }))
    expect(config.email.mode).toBe("resend")
  })

  it("requires EMAIL_FROM when a key is set, even in development", () => {
    expect(() =>
      loadConfig(productionEnv({ NODE_ENV: "development", EMAIL_FROM: undefined }))
    ).toThrow("EMAIL_FROM")
  })

  it("throws for an invalid PORT", () => {
    expect(() => loadConfig(productionEnv({ PORT: "abc" }))).toThrow("PORT")
    expect(loadConfig(productionEnv({ PORT: "8080" })).port).toBe(8080)
  })

  it("defaults TRUST_PROXY to 1 and accepts a non-negative integer", () => {
    expect(loadConfig(productionEnv()).trustProxy).toBe(1)
    expect(loadConfig(productionEnv({ TRUST_PROXY: "0" })).trustProxy).toBe(0)
    expect(loadConfig(productionEnv({ TRUST_PROXY: "3" })).trustProxy).toBe(3)
  })

  it.each(["-1", "1.5", "abc", "true", ""])("throws for TRUST_PROXY=%j", (value) => {
    expect(() => loadConfig(productionEnv({ TRUST_PROXY: value }))).toThrow("TRUST_PROXY")
  })

  it("stores PUBLIC_BASE_URL without a trailing slash", () => {
    const config = loadConfig(productionEnv({ PUBLIC_BASE_URL: "https://api.example.com/" }))
    expect(config.publicBaseUrl).toBe("https://api.example.com")
  })

  it("requires JWT_ACCESS_SECRET of at least 32 characters", () => {
    expect(() => loadConfig(productionEnv({ JWT_ACCESS_SECRET: undefined }))).toThrow(
      "JWT_ACCESS_SECRET"
    )
    expect(() => loadConfig(productionEnv({ JWT_ACCESS_SECRET: "short" }))).toThrow(
      "JWT_ACCESS_SECRET"
    )
  })
})
