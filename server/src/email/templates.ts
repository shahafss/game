import type { EmailMessage } from "./email-sender"

export type EmailContent = Pick<EmailMessage, "subject" | "text" | "html">

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;")
}

function build(subject: string, sentence: string, link: string, expiry: string, ignore: string) {
  const text = `${sentence}\n\n${link}\n\nThis link expires in ${expiry}. ${ignore}`
  const safeLink = escapeHtml(link)
  const html =
    `<p>${escapeHtml(sentence)}</p>` +
    `<p><a href="${safeLink}">${safeLink}</a></p>` +
    `<p>This link expires in ${expiry}. ${escapeHtml(ignore)}</p>`
  return { subject, text, html } satisfies EmailContent
}

export function buildVerifyEmail(link: string): EmailContent {
  return build(
    "Confirm your Gem Survivor email",
    "Confirm your email address to finish setting up your Gem Survivor account.",
    link,
    "24 hours",
    "If this wasn't you, you can ignore this email."
  )
}

export function buildResetEmail(link: string): EmailContent {
  return build(
    "Reset your Gem Survivor password",
    "Use this link to choose a new password for your Gem Survivor account.",
    link,
    "1 hour",
    "If you didn't ask for this, you can ignore this email."
  )
}
