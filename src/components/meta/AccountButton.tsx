import { computed, defineComponent } from "vue"
import { css } from "@emotion/css"
import { useAuth } from "@/composables/useAuth"
import { colors, fontSize, radius, spacing, transition } from "@/styles/tokens"

export const AccountButton = defineComponent({
  name: "AccountButton",
  setup() {
    const { status, account, openAccountView } = useAuth()

    const label = computed(() => {
      if (status.value === "guest") return "Guest"
      if (status.value === "unknown") return "Signed in"
      if (status.value === "email") {
        return (account.value?.email ?? "?").charAt(0).toUpperCase()
      }
      // The connection screen always covers the lobby while the device has no account.
      return ""
    })
    const showUnverifiedDot = computed(
      () => status.value === "email" && account.value?.emailVerified === false
    )

    return () => (
      <button
        type="button"
        class={buttonStyle}
        onClick={() => openAccountView()}
        aria-label="Account"
        data-testid="account-button"
        data-tutorial-block="account"
        data-status={status.value}
      >
        <span class={labelStyle}>{label.value}</span>
        {showUnverifiedDot.value && <span class={dotStyle} data-testid="account-unverified-dot" />}
      </button>
    )
  },
})

// ─── Styles ──────────────────────────────────────────────────────────────────

const buttonStyle = css({
  position: "absolute",
  top: spacing.md,
  right: spacing.md,
  zIndex: 1,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  minWidth: "2.75rem",
  minHeight: "2.75rem",
  padding: `0 ${spacing.md}`,
  color: colors.parchment,
  background: colors.bgPanel,
  border: `0.0625rem solid ${colors.borderStrong}`,
  borderRadius: radius.pill,
  cursor: "pointer",
  transform: "translateZ(0)",
  transition: `transform ${transition.fast}`,
  "&:active": { transform: "translateZ(0) scale(0.96)" },
})

const labelStyle = css({
  fontSize: fontSize.sm,
  fontWeight: 700,
})

const dotStyle = css({
  position: "absolute",
  top: "0.375rem",
  right: "0.375rem",
  width: "0.5rem",
  height: "0.5rem",
  borderRadius: radius.pill,
  background: colors.warning,
})
