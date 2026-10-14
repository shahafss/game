import { sql } from "drizzle-orm"
import { check, index, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core"
import type { AccountKind } from "@/types/api"

// Timestamps have no database default: services write every value from CLOCK (data-model.md).

export const accounts = pgTable(
  "accounts",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    kind: text("kind").$type<AccountKind>().notNull(),
    email: text("email").unique("accounts_email_unique"),
    passwordHash: text("password_hash"),
    emailVerifiedAt: timestamp("email_verified_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    upgradedAt: timestamp("upgraded_at", { withTimezone: true }),
  },
  (table) => [
    check("accounts_kind_check", sql`${table.kind} IN ('guest','email')`),
    check("accounts_guest_email_check", sql`(${table.kind} = 'guest') = (${table.email} IS NULL)`),
    check(
      "accounts_guest_password_check",
      sql`(${table.kind} = 'guest') = (${table.passwordHash} IS NULL)`
    ),
  ]
)

export interface RetiredRefreshToken {
  hash: string
  retiredAt: string
}

export const sessions = pgTable(
  "sessions",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    accountId: uuid("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    refreshTokenHash: text("refresh_token_hash")
      .notNull()
      .unique("sessions_refresh_token_hash_unique"),
    previousRefreshTokenHash: text("previous_refresh_token_hash"),
    retiredRefreshTokens: jsonb("retired_refresh_tokens")
      .$type<RetiredRefreshToken[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    rotatedAt: timestamp("rotated_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }).notNull(),
    absoluteExpiresAt: timestamp("absolute_expires_at", { withTimezone: true }),
  },
  (table) => [
    index("sessions_account_id_idx").on(table.accountId),
    index("sessions_previous_refresh_token_hash_idx").on(table.previousRefreshTokenHash),
  ]
)

export const emailTokens = pgTable(
  "email_tokens",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    accountId: uuid("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    purpose: text("purpose").notNull(),
    tokenHash: text("token_hash").notNull().unique("email_tokens_token_hash_unique"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    index("email_tokens_account_id_idx").on(table.accountId),
    check("email_tokens_purpose_check", sql`${table.purpose} IN ('verify_email','reset_password')`),
  ]
)
