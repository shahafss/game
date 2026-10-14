import { Logger } from "@nestjs/common"
import { describeError } from "../common/api-error.filter"

export const EMAIL_SENDER = Symbol("EMAIL_SENDER")

export interface EmailMessage {
  to: string
  subject: string
  text: string
  html: string
}

export interface EmailSender {
  /** Resolves false when the message could not be sent. Never throws. */
  send(message: EmailMessage): Promise<boolean>
}

const RESEND_URL = "https://api.resend.com/emails"

type FetchFunction = (input: string, init: RequestInit) => Promise<Response>

export class ResendEmailSender implements EmailSender {
  private readonly logger = new Logger(ResendEmailSender.name)

  constructor(
    private readonly apiKey: string,
    private readonly from: string,
    private readonly fetchFunction: FetchFunction = (input, init) => fetch(input, init)
  ) {}

  async send(message: EmailMessage): Promise<boolean> {
    try {
      const response = await this.fetchFunction(RESEND_URL, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: this.from,
          to: [message.to],
          subject: message.subject,
          text: message.text,
          html: message.html,
        }),
      })
      if (!response.ok) {
        // Never log the response body, the address or the link (Constitution VII).
        this.logger.error(`Email send failed with HTTP status ${response.status}`)
        return false
      }
      return true
    } catch (error) {
      this.logger.error(`Email send failed: ${describeError(error)}`)
      return false
    }
  }
}

// Development and test only: prints the message so the link is visible without Resend.
export class ConsoleEmailSender implements EmailSender {
  private readonly logger = new Logger(ConsoleEmailSender.name)

  async send(message: EmailMessage): Promise<boolean> {
    this.logger.log(`Email to ${message.to}: ${message.subject}\n${message.text}`)
    return true
  }
}

export class InMemoryEmailSender implements EmailSender {
  readonly outbox: EmailMessage[] = []

  async send(message: EmailMessage): Promise<boolean> {
    this.outbox.push(message)
    return true
  }
}
