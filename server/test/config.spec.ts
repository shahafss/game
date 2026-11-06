import { describe, expect, it } from "vitest"
import { devToolsEnabled } from "../src/common/dev-tools-flag"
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

  describe("RATE_LIMIT_PROFILE (research R12)", () => {
    it("defaults to the production limits", () => {
      expect(loadConfig(productionEnv()).rateLimitProfile).toBe("default")
      expect(loadConfig(productionEnv({ RATE_LIMIT_PROFILE: "default" })).rateLimitProfile).toBe(
        "default"
      )
    })

    it.each(["development", "test"])("accepts the test profile in %s", (nodeEnv) => {
      const config = loadConfig(productionEnv({ NODE_ENV: nodeEnv, RATE_LIMIT_PROFILE: "test" }))
      expect(config.rateLimitProfile).toBe("test")
    })

    it.each(["production", undefined, "staging", ""])(
      "refuses the test profile when NODE_ENV is %j (unset counts as production)",
      (nodeEnv) => {
        expect(() =>
          loadConfig(productionEnv({ NODE_ENV: nodeEnv, RATE_LIMIT_PROFILE: "test" }))
        ).toThrow("RATE_LIMIT_PROFILE")
      }
    )

    it.each(["fast", "TEST", "1"])("refuses the unknown profile %j", (profile) => {
      expect(() =>
        loadConfig(productionEnv({ NODE_ENV: "test", RATE_LIMIT_PROFILE: profile }))
      ).toThrow("RATE_LIMIT_PROFILE")
    })
  })

  describe("DEV_TOOLS (research R13)", () => {
    it("is off unless DEV_TOOLS=1", () => {
      expect(loadConfig(productionEnv({ NODE_ENV: "test" })).devTools).toBe(false)
      expect(loadConfig(productionEnv({ NODE_ENV: "test", DEV_TOOLS: "0" })).devTools).toBe(false)
      expect(loadConfig(productionEnv({ NODE_ENV: "test", DEV_TOOLS: "true" })).devTools).toBe(
        false
      )
    })

    it.each(["development", "test"])("is on with DEV_TOOLS=1 in %s", (nodeEnv) => {
      const config = loadConfig(productionEnv({ NODE_ENV: nodeEnv, DEV_TOOLS: "1" }))
      expect(config.devTools).toBe(true)
      expect(devToolsEnabled(config)).toBe(true)
    })

    it.each(["production", undefined, "staging", ""])(
      "stops startup with DEV_TOOLS=1 when NODE_ENV is %j (unset counts as production)",
      (nodeEnv) => {
        expect(() => loadConfig(productionEnv({ NODE_ENV: nodeEnv, DEV_TOOLS: "1" }))).toThrow(
          "DEV_TOOLS"
        )
      }
    )

    it.each(["production", undefined, "staging", ""])(
      "starts without DEV_TOOLS when NODE_ENV is %j",
      (nodeEnv) => {
        expect(loadConfig(productionEnv({ NODE_ENV: nodeEnv })).devTools).toBe(false)
        expect(loadConfig(productionEnv({ NODE_ENV: nodeEnv, DEV_TOOLS: "0" })).devTools).toBe(false)
      }
    )

    it("is never enabled for any other NODE_ENV, whatever the config says", () => {
      for (const nodeEnv of ["production", undefined, "staging", ""]) {
        expect(devToolsEnabled({ nodeEnv, devTools: true })).toBe(false)
      }
      expect(devToolsEnabled({ nodeEnv: "test", devTools: false })).toBe(false)
    })
  })

  describe("STARTER_WEAPONS", () => {
    it.each([undefined, "", "1", " 1 "])("is on for %j", (raw) => {
      expect(loadConfig(productionEnv({ STARTER_WEAPONS: raw })).starterWeapons).toBe(true)
    })

    it.each(["development", "test"])("is off with STARTER_WEAPONS=0 in %s", (nodeEnv) => {
      const config = loadConfig(productionEnv({ NODE_ENV: nodeEnv, STARTER_WEAPONS: "0" }))
      expect(config.starterWeapons).toBe(false)
    })

    it.each(["production", undefined, "staging", ""])(
      "stops startup with STARTER_WEAPONS=0 when NODE_ENV is %j (unset counts as production)",
      (nodeEnv) => {
        expect(() =>
          loadConfig(productionEnv({ NODE_ENV: nodeEnv, STARTER_WEAPONS: "0" }))
        ).toThrow("STARTER_WEAPONS=0 is allowed only when NODE_ENV is development or test")
      }
    )

    it.each(["true", "off", "2"])("throws for %j", (raw) => {
      expect(() => loadConfig(productionEnv({ NODE_ENV: "test", STARTER_WEAPONS: raw }))).toThrow(
        "Environment variable STARTER_WEAPONS must be '0' or '1'"
      )
    })
  })

  // Feature 024 T003 (research R1)
  describe("ADMIN_ACCOUNT_IDS", () => {
    const ID_A = "a1b2c3d4-0000-4000-8000-000000000001"
    const ID_B = "c3d4e5f6-0000-4000-8000-000000000002"

    it("is an empty list when missing", () => {
      expect(loadConfig(productionEnv()).adminAccountIds).toEqual([])
    })

    it.each(["", "   ", " , ", ",,"])("is an empty list for %j", (raw) => {
      expect(loadConfig(productionEnv({ ADMIN_ACCOUNT_IDS: raw })).adminAccountIds).toEqual([])
    })

    it("lists the ids, trimmed and lowercased", () => {
      const config = loadConfig(
        productionEnv({ ADMIN_ACCOUNT_IDS: ` ${ID_A.toUpperCase()} , ${ID_B}, ` })
      )
      expect(config.adminAccountIds).toEqual([ID_A, ID_B])
    })

    it("throws for an entry that is not a UUID (for example an email)", () => {
      const message = "Environment variable ADMIN_ACCOUNT_IDS must list account ids (UUIDs)"
      expect(() => loadConfig(productionEnv({ ADMIN_ACCOUNT_IDS: "me@example.com" }))).toThrow(
        message
      )
      expect(() => loadConfig(productionEnv({ ADMIN_ACCOUNT_IDS: `${ID_A}, nope` }))).toThrow(
        message
      )
    })

    it.each(["production", "development", "test", undefined, "staging"])(
      "is accepted when NODE_ENV is %j",
      (nodeEnv) => {
        const config = loadConfig(productionEnv({ NODE_ENV: nodeEnv, ADMIN_ACCOUNT_IDS: ID_A }))
        expect(config.adminAccountIds).toEqual([ID_A])
      }
    )
  })
})
