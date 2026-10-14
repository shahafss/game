import { Module } from "@nestjs/common"
import { CONFIG } from "../config/config"
import type { AppConfig } from "../config/config"
import { ConsoleEmailSender, EMAIL_SENDER, ResendEmailSender } from "./email-sender"
import type { EmailSender } from "./email-sender"

export function createEmailSender(config: AppConfig): EmailSender {
  const { mode, resendApiKey, from } = config.email
  if (mode === "resend") {
    // loadConfig guarantees both; refuse to fall back to console silently if that ever breaks.
    if (resendApiKey === null) throw new Error("RESEND_API_KEY is required in resend mode")
    if (from === null) throw new Error("EMAIL_FROM is required in resend mode")
    return new ResendEmailSender(resendApiKey, from)
  }
  return new ConsoleEmailSender()
}

@Module({
  providers: [{ provide: EMAIL_SENDER, inject: [CONFIG], useFactory: createEmailSender }],
  exports: [EMAIL_SENDER],
})
export class EmailModule {}
