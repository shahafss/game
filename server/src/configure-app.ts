import { ValidationPipe } from "@nestjs/common"
import type { INestApplication } from "@nestjs/common"
import type { ValidationError } from "class-validator"
import type { Application } from "express"
import { apiErrorException } from "./common/api-error"
import { ApiErrorFilter } from "./common/api-error.filter"
import { CONFIG } from "./config/config"
import type { AppConfig } from "./config/config"

function firstMessagePerProperty(errors: ValidationError[]): Record<string, string> {
  const fields: Record<string, string> = {}
  for (const error of errors) {
    const messages = Object.values(error.constraints ?? {})
    if (messages.length > 0) fields[error.property] = messages[0]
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
  })
}
