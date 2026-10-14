import { css } from "@emotion/css"
import { colors, fontSize, radius, spacing, transition } from "@/styles/tokens"

// Shared by the credentials form and the forgot-password form.

export const formStyle = css({
  display: "flex",
  flexDirection: "column",
  gap: spacing.md,
  width: "100%",
})

export const labelStyle = css({
  display: "flex",
  flexDirection: "column",
  gap: spacing.xs,
  fontSize: fontSize.md,
  fontWeight: 700,
  color: colors.parchment,
})

export const inputStyle = css({
  minHeight: "3rem",
  padding: `${spacing.sm} ${spacing.md}`,
  boxSizing: "border-box",
  fontSize: "1rem",
  color: colors.text,
  background: "rgba(255, 255, 255, 0.06)",
  border: `0.125rem solid ${colors.borderStrong}`,
  borderRadius: radius.lg,
  "&:focus": { outline: "none", borderColor: colors.gold },
})

export const fieldErrorStyle = css({
  margin: 0,
  fontSize: fontSize.sm,
  color: colors.warning,
})

export const submitStyle = css({
  width: "100%",
  minHeight: "3rem",
  padding: `${spacing.md} ${spacing.xl}`,
  fontSize: fontSize.md,
  fontWeight: 800,
  color: colors.bg,
  background: colors.gold,
  border: `0.125rem solid ${colors.gold}`,
  borderRadius: radius.lg,
  cursor: "pointer",
  transition: `transform ${transition.fast}`,
  "&:active": { transform: "scale(0.98)" },
  "&:disabled": { opacity: 0.6, cursor: "default" },
})

export const linkButtonStyle = css({
  alignSelf: "flex-start",
  minHeight: "2.75rem",
  padding: `${spacing.sm} 0`,
  fontSize: fontSize.md,
  fontWeight: 700,
  color: colors.gold,
  background: "none",
  border: "none",
  textDecoration: "underline",
  cursor: "pointer",
})
