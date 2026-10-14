import type { INestApplication, ModuleMetadata, Type } from "@nestjs/common"
import { Test } from "@nestjs/testing"
import request from "supertest"
import { AppModule } from "../../src/app.module"
import { AccessTokensService } from "../../src/auth/access-tokens.service"
import { SessionsService } from "../../src/auth/sessions.service"
import { CLOCK } from "../../src/common/clock"
import type { Clock } from "../../src/common/clock"
import { configureApp } from "../../src/configure-app"
import { CONFIG } from "../../src/config/config"
import type { AppConfig } from "../../src/config/config"
import type { AccountKind } from "@/types/api"
import { DB } from "../../src/db/db.module"
import { EMAIL_SENDER, InMemoryEmailSender } from "../../src/email/email-sender"
import { insertAccount } from "./fixtures"
import { createTestDb } from "./testDb"
import type { TestDb } from "./testDb"

export const TEST_CONFIG: AppConfig = {
  nodeEnv: "test",
  port: 3000,
  databaseUrl: "pglite://in-memory",
  publicBaseUrl: "http://localhost:3000",
  allowedOrigins: ["http://localhost:5173"],
  jwtAccessSecret: "test-secret-test-secret-test-secret-test-secret-",
  trustProxy: 1,
  email: { mode: "console", resendApiKey: null, from: null },
}

export interface TestAppOptions {
  /** Test-only controllers added to the root module. */
  controllers?: Type<unknown>[]
  /** Extra modules for the root module (for example a test-only throttler setup). */
  imports?: NonNullable<ModuleMetadata["imports"]>
  config?: Partial<AppConfig>
  clock?: Clock
}

export interface TestSession {
  accountId: string
  sessionId: string
  accessToken: string
  refreshToken: string
}

export interface TestApp {
  app: INestApplication
  http: ReturnType<typeof request.agent>
  db: TestDb["db"]
  clock: Clock
  /** Inserts an account and a session through the services and returns a signed-in caller. */
  createSession: (kind: AccountKind) => Promise<TestSession>
  outbox: InMemoryEmailSender["outbox"]
  close: () => Promise<void>
}

// The real AppModule against a fresh in-process PGlite database with every migration applied.
// Each spec creates its own app and closes it, so nothing leaks between tests.
export async function createTestApp(options: TestAppOptions = {}): Promise<TestApp> {
  const testDb = await createTestDb()
  const config: AppConfig = { ...TEST_CONFIG, ...options.config }
  const clock: Clock = options.clock ?? (() => new Date())
  const emailSender = new InMemoryEmailSender()

  const moduleRef = await Test.createTestingModule({
    imports: [AppModule, ...(options.imports ?? [])],
    controllers: options.controllers ?? [],
  })
    .overrideProvider(CONFIG)
    .useValue(config)
    .overrideProvider(DB)
    .useValue(testDb.db)
    .overrideProvider(CLOCK)
    .useValue(clock)
    .overrideProvider(EMAIL_SENDER)
    .useValue(emailSender)
    .compile()

  const app = moduleRef.createNestApplication()
  configureApp(app)
  await app.init()

  const sessionsService = app.get(SessionsService)
  const accessTokens = app.get(AccessTokensService)
  const createSession = async (kind: AccountKind): Promise<TestSession> => {
    const accountId = await insertAccount(testDb.db, kind, clock())
    const { sessionId, refreshToken } = await sessionsService.create(accountId, kind)
    const { token } = accessTokens.issue({ accountId, sessionId, kind })
    return { accountId, sessionId, accessToken: token, refreshToken }
  }

  return {
    app,
    http: request.agent(app.getHttpServer()),
    db: testDb.db,
    clock,
    createSession,
    outbox: emailSender.outbox,
    close: async () => {
      await app.close()
      await testDb.close()
    },
  }
}
