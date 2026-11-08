import { ValidationPipe } from "@nestjs/common"
import type { INestApplication } from "@nestjs/common"
import type { ValidationError } from "class-validator"
import type { Application } from "express"
import { apiErrorException } from "./common/api-error"
import { ApiErrorFilter } from "./common/api-error.filter"
import { CONFIG } from "./config/config"
import type { AppConfig } from "./config/config"

// The first message of an error, or of its first nested error (an item of a list, for example).
function firstMessage(error: ValidationError): string | undefined {
  const [message] = Object.values(error.constraints ?? {})
  if (message !== undefined) return message
  for (const child of error.children ?? []) {
    const nested = firstMessage(child)
    if (nested !== undefined) return nested
  }
  return undefined
}

// Nested errors are reported on the top-level property that holds them (contracts/admin-api.md).
function firstMessagePerProperty(errors: ValidationError[]): Record<string, string> {
  const fields: Record<string, string> = {}
  for (const error of errors) {
    const message = firstMessage(error)
    if (message !== undefined) fields[error.property] = message
  }
  return fields
}

// Shared by main.ts and the test harness.
export function configureApp(app: INestApplication): void {
  const config = app.get<AppConfig>(CONFIG)
  const express: Application = app.getHttpAdapter().getInstance()

  express.set("trust proxy", config.trustProxy)
  express.disable("x-powered-by")

  app.useGlobalFilters(new ApiErrorFilter())
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      exceptionFactory: (errors) =>
        apiErrorException(
          400,
          "VALIDATION_FAILED",
          "The request is not valid.",
          firstMessagePerProperty(errors)
        ),
    })
  )
  app.enableCors({
    origin: config.allowedOrigins,
    allowedHeaders: ["Authorization", "Content-Type", "X-Device-Key"],
    credentials: false,
    // Let the browser cache a preflight, so the calls after the first skip the extra round trip.
    // 600 s is the most WebKit honours (Chrome allows more, Safari caps it at 10 minutes).
    maxAge: 600,
  })
}
