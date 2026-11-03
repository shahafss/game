import { css } from "@emotion/css"
import { colors, fontSize, radius, spacing, transition } from "@/styles/tokens"

// Styles shared by the admin panel's components (feature 024).

export const ADMIN_TOUCH_TARGET = "2.75rem"

export const sectionStyle = css({
  display: "flex",
  flexDirection: "column",
  gap: spacing.md,
  padding: spacing.lg,
  boxSizing: "border-box",
  background: colors.bgPanel,
  border: `0.0625rem solid ${colors.border}`,
  borderRadius: radius.lg,
})

export const headingStyle = css({
  margin: `${spacing.sm} 0 0`,
  fontSize: fontSize.md,
  fontWeight: 800,
  color: colors.gold,
  letterSpacing: "0.06em",
  textTransform: "uppercase",
})

export const noticeStyle = css({
  margin: 0,
  fontSize: fontSize.md,
  lineHeight: 1.5,
  color: colors.textMuted,
})

export const errorStyle = css({
  margin: 0,
  fontSize: fontSize.md,
  lineHeight: 1.5,
  color: colors.warning,
})

export const primaryButtonStyle = css({
  width: "100%",
  minHeight: ADMIN_TOUCH_TARGET,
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

export const secondaryButtonStyle = css({
  width: "100%",
  minHeight: ADMIN_TOUCH_TARGET,
  padding: `${spacing.md} ${spacing.xl}`,
  fontSize: fontSize.md,
  fontWeight: 800,
  color: colors.parchment,
  background: "rgba(255, 255, 255, 0.06)",
  border: `0.125rem solid ${colors.borderStrong}`,
  borderRadius: radius.lg,
  cursor: "pointer",
  transition: `transform ${transition.fast}`,
  "&:active": { transform: "scale(0.98)" },
  "&:disabled": { opacity: 0.6, cursor: "default" },
})
