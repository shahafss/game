import { defineComponent, type PropType } from "vue"
import { css, cx } from "@emotion/css"
import { colors, fontSize, radius, shadow, spacing, transition } from "@/styles/tokens"

export type ButtonVariant = "primary" | "secondary" | "danger" | "ghost"
export type ButtonSize = "sm" | "md" | "lg"

export const Button = defineComponent({
  name: "Button",
  props: {
    variant: {
      type: String as PropType<ButtonVariant>,
      default: "primary",
    },
    size: {
      type: String as PropType<ButtonSize>,
      default: "md",
    },
    disabled: {
      type: Boolean,
      default: false,
    },
    /** A request for this button's action is in flight: disabled, and marked busy. */
    pending: {
      type: Boolean,
      default: false,
    },
    type: {
      type: String as PropType<"button" | "submit" | "reset">,
      default: "button",
    },
    fullWidth: {
      type: Boolean,
      default: false,
    },
  },
  emits: {
    click: (_event: MouseEvent) => true,
  },
  setup(props, { slots, emit }) {
    const handleClick = (event: MouseEvent): void => {
      if (props.disabled || props.pending) return
      emit("click", event)
    }
    return () => (
      <button
        type={props.type}
        disabled={props.disabled || props.pending}
        aria-busy={props.pending}
        data-pending={props.pending}
        class={cx(
          baseStyle,
          variantStyle(props.variant),
          sizeStyle(props.size),
          props.fullWidth ? fullWidthStyle : undefined
        )}
        onClick={handleClick}
      >
        {slots.default?.()}
      </button>
    )
  },
})

const baseStyle = css({
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  gap: spacing.sm,
  border: "0.125rem solid transparent",
  borderRadius: radius.md,
  fontWeight: 600,
  letterSpacing: "0.02em",
  cursor: "pointer",
  transition: `background ${transition.fast}, transform ${transition.fast}, opacity ${transition.fast}`,
  whiteSpace: "nowrap",
  userSelect: "none",
  "&:disabled": {
    opacity: 0.5,
    cursor: "not-allowed",
  },
  "&:not(:disabled):active": {
    transform: "scale(0.97)",
  },
})

const fullWidthStyle = css({ width: "100%" })

const variantStyle = (variant: ButtonVariant) => {
  switch (variant) {
    case "primary":
      return css({
        background: `linear-gradient(135deg, ${colors.accent}, #a17bff)`,
        color: colors.text,
        boxShadow: shadow.glow(colors.accentSoft),
        "&:not(:disabled):hover": { filter: "brightness(1.08)" },
      })
    case "secondary":
      return css({
        background: colors.bgElevated,
        color: colors.text,
        border: `0.125rem solid ${colors.borderStrong}`,
        "&:not(:disabled):hover": { background: "#181833" },
      })
    case "danger":
      return css({
        background: colors.danger,
        color: colors.text,
        "&:not(:disabled):hover": { filter: "brightness(1.08)" },
      })
    case "ghost":
      return css({
        background: "transparent",
        color: colors.textMuted,
        border: `0.125rem solid ${colors.border}`,
        "&:not(:disabled):hover": { color: colors.text, borderColor: colors.borderStrong },
      })
  }
}

const sizeStyle = (size: ButtonSize) => {
  switch (size) {
    case "sm":
      return css({
        padding: `${spacing.xs} ${spacing.md}`,
        fontSize: fontSize.sm,
        minHeight: "2rem",
      })
    case "md":
      return css({
        padding: `${spacing.sm} ${spacing.lg}`,
        fontSize: fontSize.md,
        minHeight: "2.5rem",
      })
    case "lg":
      return css({
        padding: `${spacing.md} ${spacing.xl}`,
        fontSize: fontSize.lg,
        minHeight: "3.25rem",
      })
  }
}
