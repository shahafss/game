import type { Response } from "express"

// Server-rendered pages for the email links (research R8). Pure functions returning HTML
// strings: every interpolated value is escaped, the CSS is inline and there is no script.

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;")
    .replaceAll("`", "&#96;")
}

const STYLES =
  "body{margin:0;padding:24px 16px;font-family:system-ui,-apple-system,sans-serif;" +
  "background:#14121f;color:#f2eefc;line-height:1.5}" +
  "main{max-width:420px;margin:0 auto}" +
  "h1{font-size:1.4rem;margin:0 0 12px}" +
  "p{margin:0 0 16px}" +
  "label{display:block;margin-bottom:6px}" +
  "input[type=password]{box-sizing:border-box;width:100%;padding:12px;font-size:1rem;" +
  "border-radius:8px;border:1px solid #6b5fa8;background:#1f1b33;color:inherit}" +
  "button{margin-top:16px;width:100%;padding:12px;font-size:1rem;border:0;border-radius:8px;" +
  "background:#8b6cf6;color:#fff;cursor:pointer}" +
  ".error{color:#ff9aa8}"

const PAGE_HEADERS: Record<string, string> = {
  "Content-Type": "text/html; charset=utf-8",
  "Cache-Control": "no-store",
  "Referrer-Policy": "no-referrer",
  "Content-Security-Policy":
    "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
}

/** Sends an HTML page with the headers every page route carries (contracts/auth-api.md). */
export function sendPage(response: Response, html: string, status = 200): void {
  response.status(status)
  for (const [name, value] of Object.entries(PAGE_HEADERS)) response.setHeader(name, value)
  response.send(html)
}

/** The routes that must always answer HTML, even for errors raised outside their handlers. */
export function isPageRequest(method: string, path: string): boolean {
  const normalized = normalizePagePath(path)
  // Express answers HEAD with the GET handler, so HEAD is a page request too.
  const isRead = method === "GET" || method === "HEAD"
  if (normalized === "/auth/password-reset") return isRead || method === "POST"
  return normalized === "/auth/verify-email" && isRead
}

// Express routes are case-insensitive and ignore a trailing slash, so the match does too.
function normalizePagePath(path: string): string {
  const trimmed = path.length > 1 ? path.replace(/\/+$/, "") : path
  return trimmed.toLowerCase()
}

function page(title: string, body: string): string {
  const safeTitle = escapeHtml(title)
  return (
    '<!doctype html><html lang="en"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">' +
    `<title>${safeTitle}</title><style>${STYLES}</style></head>` +
    `<body><main><h1>${safeTitle}</h1>${body}</main></body></html>`
  )
}

export interface ResetFormOptions {
  token: string
  /** A message to show above the field, or null. */
  error: string | null
}

export function renderResetFormPage({ token, error }: ResetFormOptions): string {
  const errorHtml = error === null ? "" : `<p class="error" role="alert">${escapeHtml(error)}</p>`
  return page(
    "Choose a new password",
    `${errorHtml}` +
      '<form method="post" action="/auth/password-reset">' +
      `<input type="hidden" name="token" value="${escapeHtml(token)}">` +
      '<label for="password">New password (8 to 128 characters)</label>' +
      '<input id="password" type="password" name="password" minlength="8" maxlength="128" ' +
      'autocomplete="new-password" required>' +
      '<button type="submit">Change password</button></form>'
  )
}

export function renderPasswordChangedPage(): string {
  return page(
    "Password changed",
    "<p>Password changed. Sign in with your new password in the game. " +
      "You were signed out on all your devices.</p>"
  )
}

export function renderInvalidLinkPage(): string {
  return page(
    "Link no longer valid",
    "<p>This link is no longer valid. Request a new reset from the game's sign-in screen.</p>"
  )
}

export function renderEmailVerifiedPage(): string {
  return page("Email verified", "<p>Email verified. You can return to the game.</p>")
}

export function renderVerifyInvalidLinkPage(): string {
  return page(
    "Link no longer valid",
    "<p>This link is no longer valid. Open the game's account screen to send a new one.</p>"
  )
}

/** The invalid-link page of the route a request path belongs to. */
export function invalidLinkPageForPath(path: string): string {
  return normalizePagePath(path) === "/auth/verify-email"
    ? renderVerifyInvalidLinkPage()
    : renderInvalidLinkPage()
}

export function renderErrorPage(): string {
  return page("Something went wrong", "<p>Something went wrong. Try again later.</p>")
}
