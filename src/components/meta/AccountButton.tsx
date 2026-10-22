import { computed, defineComponent } from "vue"
import { css } from "@emotion/css"
import { useAuth } from "@/composables/useAuth"
import { colors, fontSize, radius, spacing, transition } from "@/styles/tokens"

const CloudOffIcon = () => (
  <svg
    class={iconStyle}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="2"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <path d="M18 18H7a4 4 0 0 1-.9-7.9A6 6 0 0 1 9 5.4" />
    <path d="M13 5.1A6 6 0 0 1 17.7 9.5 4 4 0 0 1 18 18" />
    <path d="M3 3l18 18" />
  </svg>
)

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
      return null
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
        data-status={status.value}
      >
        {label.value === null ? <CloudOffIcon /> : <span class={labelStyle}>{label.value}</span>}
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

const iconStyle = css({
  width: "1.25rem",
  height: "1.25rem",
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
