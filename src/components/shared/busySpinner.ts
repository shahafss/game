import { css, keyframes } from "@emotion/css"
import { fontSize } from "@/styles/tokens"

const spin = keyframes({
  from: { transform: "translateZ(0) rotate(0deg)" },
  to: { transform: "translateZ(0) rotate(360deg)" },
})

// Same box as the icon's line height, so the button keeps its size. Only transform animates.
export const busySpinnerStyle = css({
  display: "inline-block",
  width: fontSize.lg,
  height: fontSize.lg,
  boxSizing: "border-box",
  border: "0.15rem solid currentColor",
  borderTopColor: "transparent",
  borderRadius: "50%",
  transform: "translateZ(0)",
  animation: `${spin} 0.8s linear infinite`,
})
